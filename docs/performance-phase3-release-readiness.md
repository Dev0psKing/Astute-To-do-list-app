# Phase 3 Release Readiness Review

**Date:** 2026-12-21 · **Scope:** commits `25ee3dd`, `0b4919b`, `be9b919` on `feat/preset-labelling-p0`
(local only, ahead of origin by 9, not pushed) and `docs/performance-phase3-report.md`.
**Method:** read-only inspection of all three diffs and the committed results files; no code,
threshold, or configuration changes were made for this review. No push, merge, deploy, or release.

## Overall verdict: **BLOCKED for release** (code-safety review PASS; release gates FAIL on disposition)

| Dimension | Verdict |
|---|---|
| Scope & authorisation compliance | **PASS** |
| Performance thresholds integrity | **PASS** (unchanged numbers; see §2 caveat) |
| Correctness / focus / drag / sync review | **PASS** (3 minor observations, none blocking) |
| Security & account isolation | **PASS** (no new exposure identified) |
| Acceptance gates (Phase 3 §7) | **FAIL** - criteria 2 and 5(red) remain red, §5 |
| **Release readiness** | **BLOCKED** on disposition of blockers B1/B2 (§6) |

This is not a code-quality fail: no safety, correctness, or security blocker was found. Release is
blocked because two acceptance criteria fail their strict gates in the full local matrix, and this
constitution does not permit silently shipping past a red gate or redefining it after the fact.

## 1. Commit & scope audit (evidence)

| Commit | Contents | Scope check |
|---|---|---|
| `25ee3dd` perf: incremental reconciliation and progressive board rendering | `frontend/src/boardView.ts`, `cardView.ts`, `offline.ts` only | Within Phase 3 authorisation (incremental/progressive rendering). No schema, auth, permission, flag, SW, dependency, or visual changes. |
| `0b4919b` test(perf): phase3 initial/full harness, 100-card board and phase3 gates | `restoration.spec.mjs`, `check-gates.mjs`, `seed_perf.py`, `verify-phase3.mjs`, 5 results JSONs, `ci.yml` step | Harness/gate additions only; thresholds sourced from unchanged baseline (see §2). Seed adds a throwaway perf board to the test DB only. |
| `be9b919` docs: add Phase 3 incremental rendering report | `docs/performance-phase3-report.md` only | Report matches committed results files (spot-checked numbers). |

- `git diff beb2d8b..HEAD --name-only` (14 files) contains **no** `tasks/models`, migrations,
  `permissions`/auth code, `static/js/sw.js`, `requirements`, `Cargo.*`, `config/settings`, or
  `flags.ts` paths. No IndexedDB, no offline-queue generalisation, no new framework/dependency.
- **`package.json` untouched by Phase 3:** absent from all three commits (`git show` for each commit
  is empty for that path). The working tree still carries exactly the pre-existing unstaged one-line
  `dev` script edit (base blob `40edc83`, present before Phase 3 began) - not staged, not committed.
- Branch state: `feat/preset-labelling-p0` is **ahead 9** of `origin/feat/preset-labelling-p0`
  (Phase 1 cherry-picks already on `main` are separate); nothing was pushed in this review.
- Untracked leftovers are pre-existing only (`.unslop-anything/visits/`, `db.sqlite3-shm/wal`).

## 2. Performance-threshold integrity

- `tests-perf/baseline.json` is **byte-identical** before/after Phase 3 (`git diff beb2d8b..HEAD`
  for the file is empty). Budgets remain `warm_switch_commit_p95_max_ms: 50`,
  `warm_switch_requests_median_max: 4`, `reload2g_first_card_p95_max_ms: 600`.
- `--mode phase2` in `check-gates.mjs` is unchanged (diff is a pure insertion of the new
  `--mode phase3` block before it). Phase 3 mode reads the *same* numbers from
  `baseline.phase2Budgets` and applies them to initial-usable commit - the authorised Phase 3
  definition, stated in code comments, with full completion still measured and printed.
- CI (`.github/workflows/ci.yml`) switched the restoration step from `--mode phase2` to
  `--mode phase3`. **Caveat filed as observation O2 below:** the CI subset is desktop/30 only, where
  initial == full (sync render ≤60 cards), so the CI step is not weakened *for its subset* - but a
  green CI subset must not be read as a green Phase 3 acceptance gate. The full-matrix phase3 gate
  is red (2 criteria) and that is the release-relevant signal.
- Re-ran committed gates during this review: `--mode phase3` on `results-phase3-final.json` →
  `FAIL (2)` (exact lines in §5); `--mode stage3` on `results-phase3-perf.json` → `PASS`.

## 3. Correctness review (progressive rendering, focus, drag, sync)

Reviewed the committed `boardView.ts` paths (`renderBoard`, `renderBoardProgressive`,
`runPendingChunk`, `reconcile*`, `setupSortables`, `flushPendingRender`) plus `cardSignature`:

- **Stale-batch safety - PASS.** Every `renderBoard` bumps the generation token and cancels pending
  batches; batches additionally check `pending.boardId === state.board.id` and verify the container
  still holds a prefix of the *live* displayed order before appending. Any local mutation that breaks
  the prefix (check-ack reorder, move, create) cancels streaming and reconciles from live state -
  no stale/Duplicate append path was found. Verified behaviourally by `verify-phase3.mjs` (all PASS,
  including switch-away-mid-stream and create-during-pending landing exactly once).
- **Focus - PASS with minor observation O1.** Node reuse preserves focus on the common paths;
  capture/restore (card/check/pin/edit) matches the pre-existing contract, and deferred targets are
  restored when their batch lands or flushed on flash. *O1 (minor, non-blocking):* if a second board
  render intervenes while a deferred focus-restore is still pending, the stash is cleared by the new
  render's cancel and focus can fall to `<body>`. Reachability is narrow (requires a focus-bearing
  switch plus another render within the ~350–650 ms streaming window; sidebar/palette switches
  normally carry focus outside `#board`), with no data-loss consequence. Recommend a follow-up test,
  not a release blocker.
- **Drag-and-drop - PASS.** Sortables are keyed by list, reused across ordinary updates
  (measured 0 create/destroy for search/check/pin), destroyed only on genuine container/board
  change, and disabled per-list while its tail streams so DOM indices cannot corrupt state order.
  Mouse drag and Ctrl+Arrow move verified after completion; S4 e2e PASS.
- **Sync races - PASS.** Remote applies while editing remain deferred by the pre-existing controller
  logic; a non-editing remote apply renders through `renderBoard`, which cancels chunks first.
  Revalidation-unchanged path suppresses re-render without cancelling streaming. Idle sync measured
  0 board/sidebar/card DOM mutations over 32 s.
- **Quick-add / rename / drawer state - PASS.** Reconciliation preserves the quick-add form (text +
  focus), new-list form, inline list-rename input, and open column menus by updating headers in
  place; full-rebuild fallbacks inherit the pre-existing focus/flash handling. *O3 (minor):* the
  phase3 gate falls back to `firstCardWallMs` if `initialUsableWallMs` is absent (old/malformed
  results only; warm-initial is still required, so this cannot produce a false PASS on current results).
- **Pre-existing issue confirmed not introduced here:** `selectBoard` resets view filters and
  replaces the board object when its revalidation fetch resolves, so search/optimistic edits made in
  the first ~100–500 ms after a switch can be reset by that resolution. Phase 3's guards still
  guarantee the painted board converges to live state consistently. Track separately; do not attribute
  to Phase 3.

## 4. Security & account-isolation review

- No auth, permission, tenant-isolation, session, or CSRF paths were modified (diff evidence §1).
- All new HTML insertion uses the pre-existing escaped `cardHTML` output (`esc()` on every user field),
  via `innerHTML`/`insertAdjacentHTML`/`<template>` parsing exactly as before. `cardSignature` output
  is only stored in a `WeakMap` and compared - never rendered. IDs interpolated into attribute
  selectors are server/`crypto.randomUUID()` UUIDs (pre-existing pattern throughout the codebase).
- Snapshot protections from Phase 2 are untouched and still enforced (user-keyed, shared-device off,
  7-day expiry, logout/401 purge); pending batches can only append cards from the *current*
  `state.board` objects and are token/board gated, so no cross-user paint channel was introduced.
  Account-switch harness result remains PASS (snapshot cleared on logout; no cross-user paint observed).
- The `data-render-state` marker exposes only render progress, no data.

## 5. Performance evidence recap (committed results)

| Gate / suite | Result |
|---|---|
| Phase 3 full-matrix gate (`--mode phase3`, `results-phase3-final.json`) | **FAIL (2)**: `desktop/size300 modal-create commit p95 <10ms -- p95=17.5 median=6.4`; `desktop/size300 reload-2G initial-usable p95 < 600ms -- p95=708 median=480 max=708` |
| Warm initial (criterion 1) | PASS all configs (p95 13.1–24.2 ms vs 50) |
| Reload initial (criterion 2) | PASS except desktop/300 p95 (median 480; reps 434/468/480/538/708) |
| 30-card budgets (criterion 3) | PASS (warm 24.2 ms; reload 405 ms desktop / 426 ms mobile) |
| Full completion reported (criterion 4) | PASS (300-card p95 662–670 ms desktop/mobile, streamed by design) |
| Stage-3 interaction budgets | PASS (check/pin/create/move p95 ≤9.8 ms, req median ≤1) |
| CI subsets (baseline + phase3) | PASS (desktop/30 subset only - see §2 caveat) |
| Django suite + query ceilings | PASS (241 tests; all 10 ceilings) |
| S1–S8 e2e | PASS (run twice during Phase 3, exit 0) |
| TypeScript + production build | PASS (bundle 237.6 KB) |

## 6. Exact blockers

- **B1 - Desktop/300 cached-reload p95 gate (criterion 2).** 708 ms > 600 ms budget on n=5 (p95 = max);
  median 480 ms and 4/5 reps pass. Local profiling attributes the variance to dev-server/static-serving
  jitter (app.js fetch 45–318 ms across reps; app-side paint-to-first-card 17–52 ms), i.e. the local
  harness cannot currently prove or disprove the production number. **Disposition required:** either
  (a) production/staging measurement per `docs/performance-production-investigation-plan.md` showing
  p95 <600 ms, or (b) a written constitution exception (rationale, measured impact, approval, expiry)
  - not a silent threshold change.
- **B2 - Modal-create strict p95 at 300 cards (criterion 5, sub-item).** 17.5 ms > 10 ms on n=10
  (median 6.4 ms; 8/10 reps ≤8 ms in the subset run). Pre-existing marginal fail since Phase 2
  (16.4 ms then) on the same strict criterion; quick-add create (same optimistic path) passes <10 ms
  p95 in every config. **Disposition required:** further modal-path optimisation with re-measurement,
  or a written exception (as B1). It must not be quietly dropped from the gate.
- **Non-blocking observations:** O1 deferred-focus edge (§3), O2 CI-subset vs full-gate reading (§2),
  O3 gate fallback for malformed results (§3), plus the pre-existing `selectBoard` revalidation reset
  race (§3). None blocks code safety; all should be tracked as follow-ups.

## 7. Readiness recommendation

**Do not release Phase 3 yet.** The code is safe to ship from a correctness/security standpoint, but
the constitution requires the gates to be green or explicitly excepted. Recommended sequence:
(1) run the production/staging investigation in the companion plan to disposition B1 with real
hosting numbers; (2) disposition B2 by optimisation or formal exception; (3) re-run the full local
matrix + gates and update `docs/performance-phase3-report.md` §12 verdicts; (4) only then take a
release decision. Visual redesign stays blocked until then.
