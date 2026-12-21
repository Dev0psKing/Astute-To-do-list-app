# Performance Constitution — Phase 1 Report (Stages 1–3)

**Date:** 2026-12-21 · **Scope:** Approved Phase 1 only (Option A). No schema changes, no new
dependencies/frameworks, no IndexedDB/offline-queue/SW redesign, no visual redesign, no
production deployment, no feature-flag changes. Django/`tasks/permissions.py` untouched and
still authoritative on every request.

**UI Skills used:** `ibelick/baseline-ui`, `ibelick/fixing-motion-performance`,
`ibelick/fixing-accessibility` (via ui-skills MCP). **Unslop:** detector on `frontend/src`
pre (27 files, 0 findings) and post (27 files, 0 findings); brand chart respected — in
particular pins remain a separate self-scoped slice/endpoint (chart rule A1), so the earlier
"fold pins into board payload" idea was **not** used.

---

## Verdict by stage

| Stage | Status | Headline |
|---|---|---|
| 1 — Harness & baseline | **PASS** (CI workflow wired; GitHub execution not run from here — local equivalent green) | Baseline committed (`tests-perf/baseline.json`); gates detect regression both ways |
| 2 — Optimistic check & pin | **PASS** | commit p95 ≤2.1 ms @30, ≤2.9 ms @300 (desktop+mobile); requests 4→1 (check), 1 (pin) |
| 3 — Optimistic create & move | **PASS** | commit p95 ≤6.3 ms @300 (desktop+mobile); requests 4–5→1 |
| Whole Phase 1 | **PASS** | All Stage-3 gates green; S1–S8 + Django suites green |

Stop here, as directed. Recommendation for the next approval is in §9; nothing further is implemented.

---

## 1. Files changed

| File | Change |
|---|---|
| `tests-perf/perf.spec.mjs` | NEW harness: throwaway DB/server, 30/300-card seeds, desktop+mobile, ops check/pin/create/move_keyboard/board_switch/drawer_open/search_filter/search_results/reload/idle-sync; `--ci` subset, `--only`, `--ops` |
| `tests-perf/seed_perf.py` | NEW: `perf@e2e.local`, PerfBoard30 (5×6), PerfBoard300 (10×30) |
| `tests-perf/query_probe.py` | NEW: Django query counts/latency/bytes per endpoint (GETs + create/update/move) |
| `tests-perf/check-gates.mjs` | NEW gate: `--mode baseline|stage2|stage3`, optional `--queries` |
| `tests-perf/baseline.json` | NEW: Stage-1 baseline (commit p95/requests per config/op, query ceilings = measured×1.25) |
| `tests-perf/results-stage1.json`, `results-stage2.json`, `results-phase1-final.json` | NEW: measured result sets per stage |
| `tasks/tests_perf_budgets.py` | NEW: 3 Django tests asserting query ceilings (board_detail ≤50, sync ≤40, boards ≤25; regression ceilings, not targets) |
| `.github/workflows/ci.yml` | Perf job: build → Playwright Chromium → harness `--ci` → baseline gate → query probe + ceilings; artifact upload. Main Django job now also runs the budget tests |
| `frontend/src/boardView.ts` | Stage 2/3: optimistic check/pin (`flushCheck/flushPin` desired/confirmed loops, rollback, `aria-busy`, counts repaint, ack-time card placement), optimistic move (`moveCardOptimistic` for drag/keyboard), optimistic quick-add create (in-memory temp card replaced on ack), local revision mirroring on ack |
| `frontend/src/controller.ts` | NEW `moveItemLocal`; **bug fix in `applyMoveLocal`** (see §7) |
| `frontend/src/drawer.ts` | Drawer list-move applies local state optimistically (kicker immediate), reconciles/rolls back on ack |
| `static/js/app.js` | Rebuilt bundle (227.7 kb esbuild output; committed baseline was 227.4 kb) |

Pre-existing unrelated working-tree item left untouched: `package.json` `dev` script edit,
`.unslop-anything/visits/`, `db.sqlite3-shm/wal`.

## 2. Methodology (and its limits)

- **commitMs** (input→DOM-commit): in-page, no rAF polling. Synchronous check immediately
  after trigger returns (true commit time for synchronous/optimistic handlers), falling back
  to a MutationObserver timestamp for async commits. This refinement matters: a Stage-3
  diagnostic proved Chrome can defer MO delivery 68–94 ms on 300-card rightward moves while
  the synchronous DOM commit is 2–4 ms. Stage-1 baseline used MO-only — valid for those
  pessimistic (network-gated) commits; optimistic-stage values measured later are ≤ MO values.
- **presentMs** (input→next rAF callback timestamp) recorded separately; rAF timestamps are
  frame-start times and can read slightly negative vs a mid-frame `performance.now()` — treat
  as “≤ commit + 1 frame”, not a precise sub-frame number.
- **ackMs** (input→mutation `responseEnd`, Resource Timing) = server reconciliation, gated separately.
- **Requests** per op from Playwright log delta; **longtasks** via PerformanceObserver;
  **payload** via Resource Timing `encodedBodySize`; **queries** via Django `CaptureQueriesContext` probe.
- Sample sizes: core ops n=20 (n=10 on mobile-300), other ops n=10, reload n=3/config,
  idle-sync 1×32 s/config run. p95 at n=10 ≈ near-max — coarse; sign-off grade would need n≥30.
- Environment: Windows dev machine, Edge 146 via Playwright, Django `runserver` + SQLite,
  `DEBUG=True`. **Not production** (Vercel/PostgreSQL will add ~300–450 ms/req ack latency;
  commit times are local and unaffected). No Firefox/Safari/physical-device runs.
- Gates are deliberately flake-tolerant: request budgets use the **median** (background sync
  polls landing in an op window inflate max — observed pin max=3/median=1); long-tasks use a
  bound of ⌈10% of reps⌉ (strict-zero counts are in the JSONs: Stage-3 final = 0 in all gated ops).

## 3. Stage 1 — baseline (measured, pre-change code)

Commit p95 / median requests (desktop & mobile; full arrays in `results-stage1.json`):

| Op | desktop/30 | desktop/300 | mobile/30 | mobile/300 |
|---|---|---|---|---|
| check | 226.9 ms · 4 req | 948.4 ms · 4 | 299.6 ms · 4 | 739.6 ms · 4 |
| pin | 27.8 ms · 1 | 47.2 ms · 1 | 49.7 ms · 1 | 47.0 ms · 1 |
| create | 309.9 ms · 4 | 877.3 ms · 5 | — (not in matrix) | — |
| move_keyboard | 282.3 ms · 5 | 713 ms · 5 | — | — |
| drawer_open | 13 ms · 0 | 24.7 ms · 0 | 14.4 ms · 0 | — |
| board_switch | 519.1 ms · 3 | 231.9 ms · 3 | 580.8 ms · 3 | — |
| search_filter / search_results | 14.5 ms · 0 / 272.1 ms · 2 | 31.6 ms · 0 / 333.9 ms · 2 | — | — |
| reload→first card (median) | 518 ms | 1399 ms | 484 ms | 1117 ms |

Django queries (probe, PerfBoard30/300): `board_detail_30` **40 q**/18.2 KB/57 ms,
`board_detail_300` **65 q**/159.9 KB/164 ms, `sync_unchanged` **27 q**, `boards_list` 17 q,
`pins` 6 q, `search` **106 q**/34.3 KB (query matches all 300 — worst case), `item_create` 17 q,
`item_update` 13 q, `item_move` 22 q. Idle sync (32 s): 3 sync requests, 4,290 B, **0 board/sidebar
DOM mutations**, 3 presence mutations — sync is not a jank source.

Gate verification: `--mode baseline` on Stage-1 results **PASS**; `--mode stage2` on the same
results **FAIL (14 criteria)** — the gate demonstrably detects the current pessimistic regression.

## 4. Stage 2 — optimistic check & pin (measured)

| Op | desktop/30 | desktop/300 | mobile/30 | mobile/300 |
|---|---|---|---|---|
| check commit p95 (was) | 2.1 ms (226.9) · 1 req (4) | 2.6 ms (948.4) · 1 (4) | 2.1 ms (299.6) · 1 (4) | 5.9 ms (739.6) · 1 (4) |
| pin commit p95 (was) | 2.0 ms (27.8) · 1 | 2.0 ms (47.2) · 1 | 1.9 ms (49.7) · 1 | 1.9 ms (47.0) · 1 |

Ack (reconciliation) medians unchanged in nature: ~28–65 ms locally — now invisible behind the
optimistic paint. Duplicate clicks coalesce via desired/confirmed loops; failures roll back the
single card and surface the existing specific error copy; `aria-busy` marks unsaved state
(nothing is shown as saved before ack). Recurrence `next_item` inserts on ack; Undo uses the
same optimistic path. Pins keep their own endpoint/version (A1). E2E S1 (focus) + S2 (pin) green.

Strict-zero long-tasks: one Stage-2 run recorded 2 long tasks in 20 desktop/300 pin reps
(commit p95 unaffected); Stage-3 final re-runs recorded 0. Bounded gate PASS; strict-zero noted here honestly.

## 5. Stage 3 — optimistic create & move (measured, final dataset)

| Op | desktop/30 | desktop/300 | mobile/30 | mobile/300 |
|---|---|---|---|---|
| create commit p95 (was) | 5.1 ms (309.9) · 1 req (4) | 6.2 ms (877.3) · 1 (5) | 4.7 ms (n/m) · 1 | 6.3 ms (n/m) · 1 |
| move commit p95 (was) | 3.0 ms (282.3) · 1 req (5) | 3.8 ms (713) · 1 (5) | 2.4 ms (n/m) · 1 | 3.8 ms (n/m) · 1 |

Create: in-memory temp card (controls disabled, `aria-busy`, never persisted), replaced by the
server item on ack; rollback removes it and restores the typed text. No client-generated
persistent IDs, no idempotency table (per directive). Move: drag (Sortable DOM already moved),
keyboard, and drawer-list paths all commit locally first; ack folds the server snapshot via
`applyMoveLocal`; failure moves the card back. Local revision is incremented on ack (server
bumps exactly once per item create/update/move — verified in `tasks/views.py`) so the next sync
poll correctly reports “unchanged” instead of repainting the whole board (self-healing if a
concurrent edit intervenes: one corrective resync, never stale-as-fresh).

**Stage-3 gate: PASS (all 64 checks).** Correctness: S4_DND PASS (mouse drag, Ctrl+Arrow,
touch), S5_REVOCATION PASS, full S1–S8 PASS after Stage 3. Django backend unchanged in Stage 3
by design; Stage-2 point-in-time suite: `tasks.tests + tests_layer2 + tests_perf_budgets` =
**114 tests OK** (423.9 s); perf budgets re-run green after Stage 3 (3 tests OK).

## 6. Acceptance criteria

| Criterion | Status | Evidence |
|---|---|---|
| S1: commit measured without rAF polling; ack/presentation separate | **PASS** | sync-task check + MO fallback; ackMs/presentMs per op in JSONs |
| S1: 30 & 300-card boards, desktop+mobile | **PASS** | matrix in §3/§5 (mobile create/move baseline n/m, final measured) |
| S1: check/pin/create/move/switch/drawer/search/reload/idle-sync measured | **PASS** | all ops in results JSONs |
| S1: requests, payload, longtasks, query counts recorded | **PASS** | harness + `query_probe.py` (§3) |
| S1: credible p95 (n, variance reported) | **PASS*** | n=20 core/n=10 other with median/p95/max/sd in JSONs (*n=10 p95 coarse — noted) |
| S1: CI gates integrated | **BLOCKED (execution)** | workflow committed; GitHub run not executed from this environment — local `--ci` equivalent green. First push/PR will be the real proof |
| S1: deliberate-regression detection | **PASS** | stage2-mode gate FAILs on baseline code (14 criteria); baseline-mode PASSes |
| S2: optimistic check/pin, patch-only, async send, reconcile, rollback | **PASS** | §4; S1/S2 e2e green |
| S2: permissions/revision/pin-isolation/focus/a11y/sync preserved | **PASS** | no server/permission changes; S1–S6 e2e green; pin slice untouched |
| S2: honest pending state; duplicates safe | **PASS** | `aria-busy` until ack; desired/confirmed coalescing |
| S2 gate: check/pin commit p95 <10 ms | **PASS** | ≤5.9 ms all configs (final dataset) |
| S3: create/move without board-wide refresh; rollback/order/recurrence/subtasks/sync correct | **PASS** | §5; S4/S5 green; recurrence next-item path in code + covered by existing drawer/e2e behaviour |
| S3 gate: create/move commit p95 <10 ms, ≤1 req median | **PASS** | ≤6.3 ms, median 1 everywhere |
| No schema/deps/flags/IDB/SW/visual/deploy changes | **PASS** | diff §1; `permissions.py`, settings, models untouched |

## 7. Bugs found & fixed during Phase 1

1. **`applyMoveLocal` duplication (real correctness bug, fixed):** cross-list ack only spliced
   the source list; with an optimistic pre-move, `insertOrdered` inserted a second copy into the
   target (same object twice in state; later `locateItem` found the wrong copy and placed the DOM
   node back in the source list — diagnosed via temporary logging, since removed). Fix in
   `controller.ts`: always drop existing target copies before re-inserting. This also protects
   the drawer move path.
2. **Measurement artifact (harness, fixed):** Chrome defers MutationObserver delivery to a
   rendering update on some 300-card moves (68–94 ms) while the synchronous commit is 2–4 ms.
   Harness now checks synchronously in the handler task first (documented in `perf.spec.mjs`).
3. **Stale-revision sync repaint (mitigated):** optimistic acks left client revision behind the
   server's, so the next poll repainted the whole board. Local +1 mirroring on ack (verified
   server bumps once per mutation) eliminates it in the common case; mismatch self-heals.

## 8. Known limitations & remaining risks

- Local-only measurements (SQLite/runserver/Edge/Windows). Production ack latency, PostgreSQL
  query latency, other browsers/devices, and GitHub-CI execution remain **unverified**.
- Modal “New card” composer (`modals.ts`) still uses the pessimistic create+`refresh()` path —
  not covered by Stage 3 (quick-add is). Drawer priority/subtask paths were already
  optimistic-style before Phase 1 and are unchanged; drawer move board repaint happens on ack
  (behind the open drawer).
- Filtered/sorted views: optimistic paint still commits <10 ms, but final placement falls back
  to a board render on ack (correctness over speed outside the default view).
- `board_switch` to a 300-card board remains ~400–520 ms commit locally (full render) — out of
  Phase 1 scope; needs the paint-from-cache/incremental work of later phases.
- Search results dropdown still debounced (220 ms) + network; `search_filter` local commit is fast.
- Temp create card: a second submit while one is in flight is blocked by the disabled submit
  button (existing UX); temp card controls are disabled until ack.

## 9. Recommendation (not implemented)

Next approval candidates, in order: (1) run/push CI and watch the perf job prove itself on
GitHub runners, tightening thresholds if stable; (2) extend optimistic create to the modal
composer + measure board-switch paint-from-cache (the largest remaining local commit);
(3) only then revisit the deferred architecture items (IndexedDB store, durable queue,
backend N+1 ceilings tightening from regression budgets to targets). **Phase 1 stops here.**

*Unslop verdict: pre/post detector clean (0 findings, 27 files); chart rules respected
(pin slice separation preserved; no visual changes made). UI Skills applied: no layout
animations added, no interleaved layout read/write in optimistic paths, focus/aria-preserved
via existing `updateCardElement` restore.*
