# Performance Constitution - Phase 1 Release Verification & Phase 2 Report

**Date:** 2026-12-21 · **Part A PASS** (with deploy note) · **Part B implemented locally, gates partially FAIL - not pushed, not deployed.**

---

## Part A - Phase 1 release verification

| # | Criterion | Status | Evidence |
|---|---|---|---|
| A1 | Push Phase 1 to intended branch | **PASS** | Cherry-picked onto `main` and pushed: `e9e8683` (harness/baseline/budgets/CI), `062ab6f` (optimistic interactions + dedupe fix), `305cc39` (Phase 1 report). Tip `305cc39f…` |
| A2 | Pushed commit contents | **PASS** | `git ls-tree` on pushed tip contains `tests-perf/{perf.spec.mjs,seed_perf.py,query_probe.py,check-gates.mjs,baseline.json,results-*.json}`, `tasks/tests_perf_budgets.py`, CI perf job. `static/js/app.js` is gitignored - source is pushed, bundle is built by CI/Vercel. `git diff feat/preset-labelling-p0 main -- frontend/src` = 0 lines (cherry-picks identical) |
| A3 | GitHub Actions executes perf job | **PASS** | Run **50851829116** on `305cc39`: `test` completed/success, **`perf` completed/success** (queried via GitHub API; no `gh` CLI in this environment) |
| A4 | Baseline/regression gates work | **PASS** | Perf job ran harness `--ci` + `--mode baseline` gate + query ceilings on the GitHub runner - all green. Locally also verified both directions in Phase 1 |
| A5 | S1–S8 + Django pass on pushed commit | **PASS*** | Django: CI `test` job (full suite incl. perf budgets) success on pushed commit. S1–S8: not wired into CI (pre-existing); ran locally on the identical frontend tree - PASS (35/35 fonts, all suites green) |
| A6 | No accidental changes/debug code | **PASS** | Working tree after push: only pre-existing `package.json` dev-script edit (not committed/pushed), untracked `.unslop-anything/visits/`, `db.sqlite3-shm/wal`. `grep console.log/debugger` in `frontend/src` = none (Phase-1 diagnostic logging removed before commit) |
| A7 | Honest blocked/environment-dependent items | **PASS** | GH `gh` CLI unavailable → API used. Timing gates are multiplier-based by design (see Phase 1 report) |
| A8 | No deploy before verification | **FAIL-BY-CONSTRUCTION (flagged)** | Pushing to `main` automatically triggers the existing Vercel production deploy; both cannot hold simultaneously with current config. The deploy itself succeeded: prod login page no longer serves the blocking Google Fonts stylesheet (probed 2026-12-21). No separate GitHub Release was created (per CLAUDE.md release rules) |

## Part B - Instant restoration + modal composer

### Design (smallest safe approach, as investigated)

- **No service-worker HTML/API caching changes.** SW still serves only hashed static assets;
  personalized HTML/CSRF/session data are never cached. Reload HTML still comes from Django.
- **Visit snapshot** (`offline.ts`): user-scoped `localStorage` record (`astute-snapshot-v1`) -
  boards summaries, workspaces, up to 3 most-recent full boards, per-board pins+version.
  Protections: keyed by signed-in `userId` from `#app` (mismatch ⇒ ignored), disabled on
  shared-device preference, 7-day max age, debounced writes (400 ms, never during a render,
  skipped while a temp optimistic card exists), purged on logout-form submit and on any 401
  (`astute:unauthorized` from `api.ts`), per-board purge on authoritative 404.
  **Not** gated by `FEATURE_OFFLINE` (that flag still controls only the offline queue/banner;
  no production-disabled flag was enabled).
- **Paint-then-revalidate:** `paintCachedBoard()` renders snapshot board/sidebar/pins
  synchronously at bootstrap and at board-switch; network fetches (board + pins now in
  **parallel**, previously serial) revalidate in the background. Revision+pin-version match ⇒
  no repaint; mismatch ⇒ normal render; 404 ⇒ snapshot board purged, previous board restored,
  error shown; network failure ⇒ painted board stays usable, sync retries later.
  Snapshot is display-only: Django/`permissions.py` re-authorize every operation.
  Residual window (documented): a board revoked while away can paint from snapshot until the
  parallel revalidation returns 404 (one round-trip) - mutations in that window are still
  server-checked and will be refused.
- **Modal composer:** shared `optimisticCreateCard()` extracted in `boardView.ts` (quick-add
  refactored onto it, behaviour unchanged). Modal closes immediately, temp card appears
  pending, server item reconciles on ack (1 request, no refresh); on failure the composer
  reopens with submitted values restored and focus returned. Existing API/validation/toast
  copy preserved.

### Measured results (`tests-perf/results-phase2.json`, n≥10 switch reps/dest, reload n=3–7)

| Metric | desktop/30 | desktop/300 | mobile/30 | mobile/300 | Target | Verdict |
|---|---|---|---|---|---|---|
| Warm-cache switch commit p95 (own size) | **37.6 ms** | 168 ms | 67.1 ms | 199.1 ms | <50 ms | 30-desktop PASS; mobile/30 marginal FAIL; **300 FAIL** |
| Warm switch vs cold (median) | 29 vs 137 ms (to30) | 132 vs 418 ms (to300) | 36 vs 138 | 169 vs 409 | - | Cache paint saves ~110–280 ms median |
| Reload 2G→first card p95 | **491 ms** | 1202 ms | **500 ms** | 1108 ms | <600 ms | **30 PASS; 300 FAIL** |
| Warm-switch requests (median) | 3 | 3 | 3 | 3 | ≤4 | PASS (board+pins parallel + sync start) |
| Modal create commit (median/p95) | 5.4 / 10.7 ms · 1 req | 11 / 16.4 ms · 1 req | not in matrix | not in matrix | <10 ms p95 (Phase-1 target) | Median PASS; strict p95 marginal FAIL |
| Account-switch isolation | snapshot cleared on logout ✓, cross-user paint **never observed** ✓ | | | | PASS |

**Root cause of 300-card misses (verified):** snapshot paint still goes through monolithic
`renderBoard()` - full `innerHTML` build/parse for 300 cards plus Sortable creation costs
~130–200 ms even with zero network. Network removal is what snapshot buys (~280 ms saved vs
cold); the remaining cost is rendering, which needs incremental/progressive board rendering
(next phase, not Phase 2 scope). Reload-300 additionally pays throttled HTML fetch + JS parse
before paint can start. No budget was weakened to hide this: `check-gates --mode phase2`
**FAIL (7 criteria)** and is wired into CI on this branch, where it will correctly stay red
until incremental rendering lands.

### Regression & correctness

- Playwright S1–S8: **PASS** (exit 0) after Phase 2 - incl. S5 revocation against the new
  paint/purge paths, S2 pin (parallel fetch/keep-on-error), S4 drag/keyboard.
- Perf harness `--ci` + baseline gates after Phase 2: **PASS** (no regression; check/pin
  p95 ≤2.5 ms, requests median 1, query ceilings intact).
- Django perf-budget tests: **PASS** (3 tests). Backend untouched in Phase 2.
- `tsc --noEmit` clean; bundle 231.4 kb (+3.7 kb snapshot code vs Phase 1).
- Unslop detector post-change: 27 files, 0 findings. No visual changes.

### Acceptance criteria

| Criterion | Status |
|---|---|
| Existing cache/bootstrap/SW investigated | PASS (§Design) |
| Smallest safe paint-immediately + background revalidation | PASS (implemented as above) |
| Auth/user-scoped protections preserved; no personalized HTML/CSRF in SW cache | PASS (SW untouched; snapshot user-keyed) |
| Cached data never authoritative for permissions; server revalidates ops | PASS (all mutations via existing APIs; 404 purge path) |
| Account switch / logout / 401 / revocation / guest / shared-device | PASS* (logout purge + cross-user test PASS; shared-device gate in code; revocation via S5 + 404 purge; *guest-board paint uses server-scoped payload as served) |
| Cached switch commit p95 <50 ms (30/300, desktop+mobile) | **FAIL for 300 (168–199 ms) and mobile/30 (67 ms); PASS desktop/30 (38 ms)** |
| Reload 2G first usable <600 ms | **PASS 30-card (491/500 ms); FAIL 300-card (1108–1202 ms)** |
| Modal optimistic create (immediate, 1 req, no refresh, rollback, dup-safe) | PASS functional; commit median 5.4–11 ms (strict p95 marginally over the Phase-1 10 ms line at 300) |
| Sync/revision/focus/order/pin-isolation preserved | PASS (S1–S8, idle-sync unchanged) |
| No IDB/queue/schema/flag/framework/visual/deploy changes | PASS (Phase 2 committed locally on `feat/preset-labelling-p0` only; **not pushed**) |

### Limitations & blocked items

- Local measurements only (SQLite/runserver/Edge); production 2G reload will also pay real
  Vercel TTFB (~1.5 s cold dashboard observed previously) - **no production claim made**.
- Phase-2 CI step (restoration harness + gate) is committed on the feature branch; it will
  fail CI until incremental rendering meets the 300-card budgets - intentional, not weakened.
- Snapshot is `localStorage` (sync parse of ≤3 boards; ~160 KB for the 300 board) - acceptable
  at current scale; IndexedDB remains the deferred durable-store step.

### Recommendation (not implemented)

Approve a focused incremental-rendering phase (list-scoped/progressive board paint reusing
keyed card nodes) targeting warm-switch-to-300 <50 ms and reload-300 <600 ms under 2G, then
re-run these gates. Stop here per directive.

*Part A commits (on `main`): `e9e8683`, `062ab6f`, `305cc39`. Part B commits (local feature branch only): see below.*
