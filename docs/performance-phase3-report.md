# Performance Constitution — Phase 3 Report: Incremental & Progressive Board Rendering

**Date:** 2026-12-21 · **Branch:** `feat/preset-labelling-p0` (local only — not pushed, not deployed) ·
**Work commits:** `25ee3dd` (implementation), `0b4919b` (harness/gates/results), this report's commit (HEAD)

**Verdict in one line:** warm-switch initial-usable targets **PASS** at 30/100/300 cards on desktop and mobile
(p95 13–24 ms vs 50 ms budget); cached-reload initial-usable **PASS at 30/100 and mobile/300, FAIL on
desktop/300 p95** (708 ms vs 600 ms budget; median 480 ms, 4/5 reps pass — remaining variance is local
dev-server/static-serving jitter, analysed below); modal-create strict p95 at 300 remains a pre-existing
marginal FAIL (median passes). No budget was weakened; the Phase 3 gate is red on those two criteria by design.

---

## 1. Investigation findings (Stage A — measured before modifying)

Baseline code path was a monolithic `renderBoard()`: `renderHeader`, then
`root.innerHTML = lists.map(columnHTML).join("")`, destroy + recreate every Sortable, `updateHint`,
and a **synchronous** `syncBoardDots()`. Single-card paths (`updateCardElement`, optimistic
check/pin/create/move) already existed from Phases 1–2 and were not the bottleneck for board paints.

Temporary in-page instrumentation (removed before commit) split one warm 30→300 paint:

| Phase | 300 cards | 30 cards |
|---|---:|---:|
| `renderHeader` | ~1 ms | ~1 ms |
| HTML generation (`columnHTML`+`cardHTML` ×300) | 3.7–19 ms | 0.3 ms |
| `innerHTML` parse/attach (581 KB) | 11–32 ms | 5–9 ms |
| Sortable destroy+create (10 containers) | 0.1–0.6 ms | 0.1–0.2 ms |
| `updateHint` | ~0.1 ms | ~0.1 ms |
| **`syncBoardDots()` (layout reads)** | **72–150 ms** | 4–12 ms |

Findings:

1. **Dominant cost was `syncBoardDots()`**, not HTML parsing: reading column/`getBoundingClientRect()`
   immediately after `innerHTML` insertion forces style/layout over the whole board before first paint.
   Measured 72–150 ms of the ~100–170 ms warm-switch commit.
2. DOM size: **30 cards = 794 nodes / 78 KB HTML; 100 = 2,194 nodes; 300 = 6,384 nodes / 579 KB**
   (~21 nodes and ~1.9 KB per card; inline SVG icons repeat per card).
3. Sortable creation is negligible (~0.5 ms for 10 containers) — recreating them per render was
   wasteful in principle (breaks node identity/focus) but not a timing factor.
4. Snapshot `localStorage` parse is trivial (162 KB ≈ 0.8 ms) — reload cost is *not* storage.
5. Reload breakdown (300-card, throttled 2G profile): document/CSS/JS discovery waterfall dominates
   (~200–320 ms timeline to first card after app.js executes); app.js network-first fetch from the
   local dev server varied 45–318 ms across reps, while app-side script-exec→first-card was 17–52 ms.
   Rendering the full board synchronously added layout/paint of 6,384 nodes inside that window.
6. Existing keyed mechanism (`updateCardElement`) replaces one card's `outerHTML` and restores focus
   to card/check/pin/edit controls — reused by reconciliation. Its focus-preservation contract is kept.
7. Search/filter/sort/drawer-save/sync-revision all funnel through `renderBoard()` (full rebuild),
   so same-board re-renders paid the full cost even when one field changed.
8. Progressive split is safe here: column shells (header, counts, progress, menus, add-area) are
   cheap and independent of card count; counts in headers are computed from state, so they are correct
   before the tail streams in. Delegated click handling on `#board` makes initial cards interactive
   without Sortable. Drag is the only operation whose DOM indices would mislead while a list is
   incomplete, so per-list drag is disabled until that list completes (keyboard move stays available
   and self-heals via the chunk guard below).
9. Layout shift from streaming appends measured **CLS 0** (appends land at the end of each column's
   own scroll area; visible cards never move). No virtualisation is needed for the targets (see §8).

Smallest safe implementation chosen: defer the dots layout reads, add keyed same-board reconciliation,
and add progressive initial+deferred rendering only above 60 displayed cards. No architecture replacement,
no new dependencies, no visual changes.

## 2. Architecture & implementation decisions

- **Deferred dots:** `syncBoardDots` now runs after the next paint (rAF + timeout). Scroll/resize
  syncs were already rAF-scheduled and run on a clean layout.
- **Keyed reconciliation (same board):** when board id, shell signature (manage-lists + preset) and
  column structure are unchanged and no progressive render is in flight, `renderBoard` reuses column
  and card nodes: per-card signature (`cardSignature` in `cardView.ts`, covering every field that
  affects `cardHTML` plus pinned/editable) decides keep/update/create; order is fixed by moving nodes;
  deletions removed; column headers/counts/progress/colour, quick-add area and new-list footer are
  reconciled in place (preserving open menus, quick-add text/focus and list-rename inputs).
  Sortable instances are keyed by list id and reused; only their `disabled` option is refreshed.
- **Progressive rendering (board switch / structural change, >60 displayed cards):** column shells +
  first **32 cards** (round-robin across lists) commit synchronously; the tail appends in
  idle/time-sliced batches (≤6 cards/list/slice, 8 ms budget, first batch after 350 ms so first paint
  and revalidation win the initial frames, flash/search flush on demand). `#board[data-render-state]`
  is `initial` then `complete` — the harness gates on the former, reports the latter separately.
  Guards: every render bumps a generation token (stale batches can never commit); each batch verifies
  the container still holds a prefix of the live displayed order, else cancels and reconciles from
  live state. Focus captured before rebuild is restored on the replacement node, or deferred until
  its chunk lands. Per-list Sortable stays disabled while that list streams.
- **Snapshot persist** now defers while `renderState === "initial"` (one debounce retry), keeping the
  233 KB stringify out of the first-paint window.
- **Create hot path** (behaviour-identical): `insertCardElement` returns the inserted node (callers
  reuse it instead of re-querying), `placeCardInListOrder` accepts it and uses list order directly in
  the default view, and `paintCountsAfterLocalChange` uses a single-pass count when no
  search/feature filters are active. Modal/quick-add create commit medians improved (see §5).

## 3. Exact files changed

| File | Change |
|---|---|
| `frontend/src/boardView.ts` | Reconciliation, progressive rendering + guards, Sortable-by-list lifecycle, deferred dots, create-path query reduction |
| `frontend/src/cardView.ts` | `cardSignature()` for keyed reuse decisions |
| `frontend/src/offline.ts` | Defer snapshot persist while a board is streaming |
| `tests-perf/restoration.spec.mjs` | Measures initial-usable **and** full completion (`__perfMeasureSwitch`, sync-first/MO-fallback, no rAF polling); reload initial-usable wall; 100-card config |
| `tests-perf/check-gates.mjs` | New `--mode phase3` (same 50 ms / 600 ms thresholds from `baseline.phase2Budgets`, applied to initial-usable; full completion always reported) |
| `tests-perf/seed_perf.py` | Adds `PerfBoard100` (5×20) |
| `tests-perf/verify-phase3.mjs` | New Phase 3 correctness harness (pending-window interactions) |
| `tests-perf/results-phase3-*.json` | Baseline (pre-change subset), final full matrix, full perf run, CI-subset runs |
| `.github/workflows/ci.yml` | Restoration step now runs `--mode phase3` |
| `docs/performance-phase3-report.md` | This report |

Not changed: schema, permissions/auth, flags, service worker, dependencies/framework, any visual
styling. The pre-existing uncommitted `package.json` dev-script edit was left unstaged and untouched.

## 4. Local commits

- `25ee3dd` — `perf: incremental reconciliation and progressive board rendering`
- `0b4919b` — `test(perf): phase3 initial/full harness, 100-card board and phase3 gates`
- HEAD — `docs: add Phase 3 incremental rendering report`

All on `feat/preset-labelling-p0`, **not pushed**.

## 5. Before-and-after measurements

Local harness (SQLite + runserver + Edge/Chromium), warm = snapshot-primed switch.
Phase 2 recorded values are from `docs/performance-phase2-report.md`; "before" is a same-machine
pre-change subset run (`results-phase3-baseline.json`).

| Metric | Target | Phase 2 | Before (this machine) | Phase 3 final |
|---|---:|---:|---:|---:|
| Warm switch→300 initial commit p95 (desktop) | <50 ms | 168 ms (full) | 121 ms (full) | **13.1 ms** |
| Warm switch→300 full completion p95 (desktop) | report only | = commit above | 121 ms | 662 ms (by design, streamed) |
| Warm switch→30 commit p95 (desktop) | <50 ms | 37.6 ms | — | **24.2 ms** |
| Reload 2G→300 initial p95 (desktop) | <600 ms | 1,202 ms | 935 ms | **708 ms FAIL** (median 480) |
| Reload 2G→30 initial p95 (desktop) | <600 ms | 491 ms | — | **405 ms** |

Full streaming completion (~0.55–0.67 s at 300 cards) is the deliberate trade: initial usable content
in ~10 ms, tail appended in idle slices with **zero measured layout shift** and no long-task spikes
beyond one >50 ms frame per switch in the lifecycle probe (chunk slices are time-boxed to 8 ms).

## 6. Results by board size (own-destination, median/p95)

| Config | Warm initial | Warm full | Cold initial | Cold full | Reload 2G initial (n) |
|---|---:|---:|---:|---:|---:|
| desktop/30 | 13.7 / **24.2** | 13.7 / 24.2 | 62.7 / 111.6 | 62.8 / 111.6 | 317 / **405** (7) |
| desktop/100 | 13.3 / **15.0** | 444.5 / 485.5 | 114.7 / 131.5 | 565.9 / 576.3 | 299 / **305** (3) |
| desktop/300 | 10.3 / **13.1** | 546.3 / 662 | 286.5 / 344.7 | 962.7 / 968.9 | 480 / **708 FAIL** (5) |
| mobile/30 | 14.7 / **18.8** | 14.7 / 18.8 | 88.6 / 90.9 | 88.6 / 90.9 | 349 / **426** (5) |
| mobile/300 | 10.8 / **21.6** | 606.1 / 664.9 | 332.8 / 364.2 | 957.2 / 1,025.9 | 496 / **564** (3) |

Warm-switch requests median = 3 (≤4 budget) and zero errors in every config.
Desktop/300 reload reps: `[434, 468, 480, 538, 708]` — median and 4/5 reps pass; the max rep is a
dev-server arrival outlier (see §11). Mobile/300 (n=3) max 564 passes.

## 7. Interaction budgets (Phase 1 harness, full run)

Stage-3 absolute budgets (`--mode stage3`): **PASS** in all configs — check p95 ≤2.6 ms,
pin ≤2.8 ms, quick-add create ≤9.8 ms, move_keyboard ≤8.2 ms, request medians ≤1, zero errors.
Idle sync (32 s): **0 board/sidebar/card mutations**, 3 sync requests, 6,156 bytes.
Baseline-regression mode on the CI subset: **PASS**. (Full-matrix baseline mode reports 6
"baseline-present" gaps for mobile ops that were never baselined in Phase 1 — pre-existing, unrelated.)

Modal-create (restoration harness, strict p95 <10 ms): desktop/30 4.2/9.2 PASS, desktop/100 4.0/8.9 PASS,
desktop/300 **6.4/17.5 FAIL** (median passes; 8/10 reps ≤8 ms in the subset run — two jitter outliers).
This strict-p95-at-300 item was already marginal-failing in Phase 2 (16.4 ms then); it improved but did not clear.

## 8. DOM, Sortable lifecycle, long tasks, layout shift

Measured with temporary counters (removed before commit) + `verify-phase3.mjs`:

- DOM nodes in `#board`: 30 cards → 794; initial chunk (32 cards, 300-board) → 1,024;
  100 → 2,194; 300 → 6,384.
- Sortable create/destroy: **0/0** for search re-render (reconcile), check toggle+ack, pin toggle+ack.
  Genuine switches destroy/create exactly the old/new list counts (300→30: destroy 10, create 5;
  30→300: destroy 5, create 10). Card and column **node identity is preserved** across reconciles.
- Long tasks: 0 in all gated perf ops; 1 (>50 ms) during one switch-to-complete streaming window;
  reload profiles show 1–2 tasks of 50–110 ms around script execution/first paint (environment).
- Layout shift: **CLS 0** across initial→complete streaming on both viewports; check-ack reorder 0.008–0.015.

## 9. Virtualisation decision

**Not introduced.** Incremental + progressive rendering meets the warm initial targets with 2–4× margin
at 300 cards without removing any card from the DOM, so Sortable indices, keyboard order, search-find,
focus and screen-reader browse order are unchanged after streaming completes. Virtualisation would put
all of those at risk for no gated benefit today. Revisit only if boards grow far beyond 300 or a
full-completion budget is adopted; that would be a separate architectural proposal.

## 10. Correctness, focus, interaction & isolation

- `tests-perf/verify-phase3.mjs`: **all PASS** — order intact at 300; node reuse + focus preserved on
  reconcile; initial state observed with 32/300 cards; check during pending persists done with no
  duplicates; search during pending filters and clear restores 300 unique; stale batches never paint
  onto the board switched to; search jump to a deep card flushes, flashes and opens its drawer;
  keyboard move and mouse drag across lists work after completion; quick-add submitted **during**
  pending lands exactly once (101 unique cards on the 100 board).
- S1–S8 e2e (`npm run test:e2e`): **PASS (exit 0)**, including drag/keyboard (S4), pinning (S2) and
  revocation (S5) against the new render paths.
- Account isolation (`restoration.spec.mjs`): snapshot cleared on logout, **no cross-user paint** observed.
- Django: **241 tests PASS** (exit 0); query-ceiling probe PASS (all 10 ceilings, e.g. board_detail_300 = 65 ≤ 82).
- `tsc --noEmit` clean; production build passes (bundle 237.6 KB, +6.2 KB vs Phase 2 for the new render paths).

UI process note: `baseline-ui` (UI Skills) was consulted; its stack/animation rules do not apply because
Phase 3 forbids visual/styling changes and the app has no Tailwind/motion stack — deliberate deviation,
recorded here. Unslop detector over `frontend/src`: 27 files, **0 findings**.

## 11. Known limitations & remaining bottlenecks

1. **Desktop/300 reload p95 (708 ms) is environment-bound.** App-side initial paint is ~10–15 ms
   (warm-proven); the reload wall is dominated by document/CSS/JS arrival from the single-process local
   dev server (app.js fetch alone varied 45–318 ms across reps; first-card timeline tracks its
   completion). Production serves hashed assets cache-first via the service worker, so this local
   number should not be extrapolated either way — it needs a production/staging measurement before any
   further optimisation is justified. The gate stays red until then; it was not weakened to pass.
2. **Modal-create strict p95 at 300** (17.5 ms, median 6.4 ms): two outlier reps in ten; the commit path
   now avoids duplicate DOM scans. Pre-existing Phase 2 marginal fail, improved but not cleared.
3. **Full completion is streamed** (~0.55–0.67 s at 300): counts and headers are correct immediately,
   but cards beyond the first chunk are absent from the DOM/tab order until their batch lands
   (search, jump-to-card and flash flush synchronously on demand). Per-list drag is disabled only until
   that list finishes streaming (<1 s worst case).
4. **Pre-existing race (not introduced here):** interactions made in the first ~100–500 ms after a board
   switch can still be reset when the revalidation fetch resolves (it replaces the board object and
   resets view filters in `selectBoard`). Phase 3's guards guarantee the *rendered* board always
   converges to live state with no duplicates or corruption; the verify harness waits for revalidation
   responses before interacting for exactly this reason.
5. CI restoration subset covers desktop/30 only (Phase 1/2 convention); the 300-card gates run in the
   full local matrix reported here and will run in full CI/pull-request contexts where configured.

## 12. Acceptance criteria (Phase 3 §7)

| # | Criterion | Verdict |
|---|---|---|
| 1 | Warm 300 switch p95 <50 ms to initial usable | **PASS** (13.1 desktop / 21.6 mobile) |
| 2 | Cached 300 reload 2G initial <600 ms | **FAIL** desktop p95 708 (median 480, 4/5 pass); mobile PASS (564) |
| 3 | 30-card budgets preserved | **PASS** (24.2 warm / 405 reload) |
| 4 | Full completion measured & reported | **PASS** (546–662 ms p95 at 300, §6) |
| 5 | Local interaction budgets green | **FAIL (strict modal p95@300 only, pre-existing)**; check/pin/quick-create/move stage-3 PASS |
| 6 | Perf regression gates active & pass | **PASS** mechanism (stage3 + CI baseline + queries green); phase3 gate itself red on #2/#5 by design |
| 7 | No duplicates/stale nodes/corrupt order | **PASS** (verify harness) |
| 8 | Drag-and-drop correct | **PASS** (mouse + keyboard; disabled only while a list streams) |
| 9 | Focus & keyboard correct | **PASS** (node reuse + capture/restore incl. deferred targets) |
| 10 | Search/filter/drawer/sync correct | **PASS** (verify + idle-sync 0 mutations) |
| 11 | No cross-user leakage | **PASS** (account-switch isolation) |
| 12 | No unapproved schema/dep/framework/permission changes | **PASS** |
| 13 | S1–S8 pass | **PASS** |
| 14 | Django + query budgets pass | **PASS** (241 tests; ceilings green) |
| 15 | TypeScript + production build pass | **PASS** |

**Phase 3 overall: FAIL on criteria 2 and 5 (strict readings), PASS on the other thirteen.**
No budget was altered to obtain these results; thresholds in `baseline.json` are untouched.

## 13. Recommendation for the next phase

1. **Measure reload on production/staging** (real CDN/SW asset serving) before optimising further —
   the local desktop/300 reload p95 is dominated by dev-server jitter, and guessing from here would
   misdirect effort. If production also exceeds 600 ms, the next lever is asset-delivery (hashed,
   cache-first versioned assets), which needs its own reviewed proposal.
2. **Modal-create p95@300:** either accept a median-based budget through the constitution's written
   exception process (rationale + expiry), or profile the modal close path on a quiet machine.
3. The visual redesign may proceed only with these gates wired in: the Phase 3 CI step will stay red
   on desktop/300-class checks until (1)/(2) are resolved — that is the constitution working as intended.

_Performance is permanent: harness, budgets and this reporting cadence carry into every future phase._
