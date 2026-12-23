# Performance Regression Report - Astute To-Do App

**Date:** 2026-12-21
**Scope:** Read-only performance regression investigation of the Astute Django + TypeScript app after the redesign and Phase 2 layers.
**Measured commit:** `1de488002661b075e6863370cd509dbc78d7c7e5` (`main`, merge of Phase 2 Layer 5).
**Current branch:** `feat/preset-labelling-p0` at `e3629cc6c6a5ab018b6f0593b81863eceeb7f10c`, one commit ahead of `main`; that commit is not included in the measurements and production assets match `1de4880`.
**Baseline:** `62b3218^` = `d2cffaab6a956c8c1ee42e944a67ea5f8bcfffd0` (2026-12-17), immediately before redesign phase 1.

No application code, settings, schemas, queries, CSS/JS, dependencies, or deployment configuration were changed during this investigation. This report is the only deliverable.

---

## 1. Executive Summary

The application is not architecturally broken, and Django is not the main bottleneck for steady-state in-app interaction. The worst user-visible latency comes from three separate places: (1) a pre-existing parser-blocking Google Fonts stylesheet with no timeout, which turns into a ~21 second blank-screen hang when `fonts.googleapis.com` is unreachable; (2) the login flow, where Django's synchronous PBKDF2 password hashing costs ~1.0 s per login locally and production adds serverless/network time; and (3) serial client request chains plus full-board refreshes after mutations, multiplied by ~300-450 ms per API round trip on the deployed Vercel setup.

The redesign Phases 1-6 (referred to as "Layers 1-6" in the brief; commit span `62b3218..282ea42`) did cause measurable, but modest, client-side regressions: more CSS and JavaScript, a ~34% larger board payload, more DOM, and slower full repaints (theme toggle, search main-thread task, board switch, return, drag, reload paint). Login-to-board was essentially flat because it is dominated by password hashing and TTFB. The later performance commits (`5b367c7`, `8108826`, `0d950a1`) clearly improved backend endpoint time, query counts, gzip transfer, reload paint, and mutation latency. Phase 2 Layers 1-5 (`f4cd2ee..1de4880`) then added a second serial `/pins/` request on board switch/return and more DOM, adding roughly 20-30 ms to several local interactions while keeping the pin feature itself cheap (~44-55 ms). None of these findings justify replacing Django or the frontend architecture.

### Direct answers

| Question | Answer |
|---|---|
| Is Django the bottleneck? | Partially. Django dominates **login** (synchronous PBKDF2 at 1.5M iterations: `check_password` median 1.00-1.02 s; login POST median 1.78-1.82 s locally; ~1.5-1.7 s dashboard TTFB in production is platform/DB/network, not template CPU). Django also adds 40-45 queries and ~92-105 ms per `board_detail` call locally and 32-37 queries per sync poll. But Django template rendering is fast (dashboard 10-23 ms local) and production in-app latency is dominated by ~300-450 ms network/serverless round trips multiplied by serial client requests. |
| Did Layers 1-6 regress? | Yes, modestly, in client work: JS +5.4%, dashboard CSS +18.5% (board CSS +27.8%), board payload +34.1% (14,519 -> 19,477 B decoded), theme toggle +27% desktop / +38% mobile, search main-thread task +50.6% desktop, board switch +25.8%, return +17.5%, drag +11.0%, reload first-card-paint +20.7% at 1280. Login-to-board was flat within noise (+6.0% at 1280, -1.7% at 375). The later Phase 2 Layers 1-5 added a serial `/pins/` request; head also has +38% DOM nodes versus baseline (not isolated to Phase 2), adding ~10-30 ms to some interactions. |
| Biggest perceived slowness? | When Google Fonts is unreachable: parser-blocking stylesheet makes login-to-card go from ~2.6 s to ~23.7 s locally, and production navigation to first paint hangs ~21-22 s. In normal conditions: production login-to-board ~3.1-3.6 s median (PBKDF2 + dashboard TTFB ~1.5-1.7 s + serial requests); production board switch/return ~0.7-0.9 s; mutations that trigger a 4-request full refresh (212-303 ms locally on a 30-card board; production write path was not measured and is likely worse). |
| Fix first? | 1) Make Google Fonts non-blocking or self-host it (removes the 21 s failure mode). 2) Fetch pins concurrently with the board instead of serially. 3) Stop refetching boards + workspaces + full board after every mutation. 4) Reduce `board_detail`/sync query counts and payload. 5) Evaluate Vercel region routing and login-alert email off the request path. Do not weaken password hashing without an explicit security decision. |
| Do not change? | Keep focus preservation (`9566d83`, `cardView.ts`/`boardView.ts` focus restore), sync safeguards (revision checks, `pendingLocalRequests`, editing deferral, revocation 404 purge), pin slice isolation (self-scoped, does not bump board revision), permission helpers, gzip/immutable/hashed asset caching, and service worker caching. Do not remove polling entirely or replace Django. |
| Realistic performance without replacing architecture? | Yes. Targets to verify after remediation: local login-to-board ~1.5-2.0 s (bounded by ~1.0 s PBKDF2), reload first-card-paint ~350-500 ms, board switch ~60-100 ms, create/drag ~150-200 ms; production login-to-board ~2.0-2.5 s with fonts fixed, reload ~800-900 ms, board switch ~400-500 ms if serial requests and region/network are addressed, mutations ~500-700 ms if the full refresh is removed. These are acceptance targets, not current measurements. |

### Verdict in one line

The redesign added real but secondary client cost; the dominant costs are pre-existing blocking fonts, password hashing, and serial full-refresh request patterns amplified by production network latency.

---

## 2. Before/After: What Changed and Verdicts

### 2.1 Commit mapping

| Label used here | Commit(s) | Meaning |
|---|---|---|
| Baseline | `d2cffaa` (`62b3218^`) | Immediately before redesign phase 1. |
| Redesign Phases 1-6 ("Layers 1-6" in the brief) | `62b3218..282ea42` | Phase commits `62b3218` (phase 1 foundation/theme), `292e4ae` (phase 2 shell), `045bdcd` (phase 3 board), `83d4f0b` (phase 4 interactions/drag), `5a53046` (phase 5 drawer), `282ea42` (phase 6 supporting UI), plus interleaved feature commits `3e4f9a6`, `f359e06`, `aefb248`, `b8b46cf`, `1824881`, `074e3c6`. |
| Between phase 6 and perf | `43335e8`, `9566d83`, `2c47fc2` | Mobile kanban, focus preservation, phase 8 fixes. These are included in the `perf` and `head` variants but not in `phase6`. |
| Performance fixes | `5b367c7`, `8108826`, `64a5d67`, `0d950a1`, `a7bb122`, `9a345d3`, `445f60e` | Parallel bootstrap, 10 s/30 s sync polling, gzip, iad1 pinning, immutable/hashed asset caching, `CONN_MAX_AGE=600`, `SESSION_SAVE_EVERY_REQUEST=False`, presence throttle. |
| Phase 2 Layers 1-5 | `f4cd2ee..1de4880` | Pin slice/version (`f4cd2ee`), preset marker/review (`8514804`), approval state (`a061212`), pin affordance/identity (`efa6e9a`), drawer approval (`0ca531e`), layer 3 hardening (`33e6f6f`), layer 4 residuals (`f54fd18`), email quota fix (`d327510`), layer 5 preset UI (`a3760c1`), merges `010379f`, `949f4c3`, `1de4880`, plus test/docs commits. |
| Measured HEAD | `1de4880` | Merge of Phase 2 Layer 5; production assets decoded sizes match this commit. |
| Current branch HEAD | `e3629cc` | One commit ahead of `main` (preset/workspace/visibility label fix); not benchmarked. |

Four clean `git archive` trees were benchmarked: `baseline` (`d2cffaa`), `phase6` (`282ea42`), `perf` (`0d950a1`), and `head` (`1de4880`). The `perf` variant is therefore not purely performance commits; it also contains the mobile kanban, focus preservation, and phase 8 fixes that sit between `phase6` and `5b367c7`.

### 2.2 Bundle and payload sizes (measured)

| Artifact | baseline | phase6 | perf | head | head vs baseline |
|---|---:|---:|---:|---:|---:|
| Minified JS `static/js/app.js` | 203,632 B | 214,538 B | 217,896 B | 226,964 B | +23,332 B (+11.5%) |
| Dashboard CSS total (theme + board + features) | 143,645 B | 170,280 B | 173,284 B | 179,191 B | +35,546 B (+24.7%) |
| `theme.css` | 21,132 B | 23,088 B | 23,088 B | 23,099 B | +1,967 B (+9.3%) |
| `board.css` | 87,968 B | 112,454 B | 115,458 B | 121,161 B | +33,193 B (+37.7%) |
| `features.css` | 34,545 B | 34,738 B | 34,738 B | 34,931 B | +386 B (+1.1%) |
| `docs.css` | 20,974 B | 21,683 B | 21,683 B | 21,683 B | +709 B (+3.4%) |
| `auth.css` | 21,353 B | 21,880 B | 21,880 B | 21,880 B | +527 B (+2.5%) |
| Login page decoded HTML | 10,995 B | 10,995 B | 11,011 B | 11,011 B | +16 B |
| Dashboard decoded HTML | 25,719 B | 25,776 B | 25,939 B | 26,493 B | +774 B (+3.0%) |
| `/api/boards/` decoded | 1,666 B | 1,765 B | 1,765 B | 1,909 B | +243 B (+14.6%) |
| Primary board detail decoded (30 items) | 14,519 B | 19,477 B | 19,477 B | 19,525 B | +5,006 B (+34.5%) |
| Secondary board detail decoded (12 items) | 6,642 B | 8,658 B | 8,658 B | 8,706 B | +2,064 B (+31.1%) |
| `/sync/` unchanged decoded | 1,820 B | 1,919 B | 1,919 B | 2,081 B | +261 B (+14.3%) |
| `/api/search/` decoded | 590 B | 752 B | 752 B | 752 B | +162 B (+27.5%) |
| `/api/items/` create decoded | 406 B | 648 B | 648 B | 648 B | +242 B (+59.6%) |
| `/api/items/<id>/` update decoded | 461 B | 623 B | 624 B | 624 B | +163 B (+35.4%) |
| `/api/items/<id>/move/` decoded | 579 B | 741 B | 741 B | 741 B | +162 B (+28.0%) |

Gzip is enabled only in `perf` and `head` (`GZipMiddleware`, `8108826`). With gzip, primary board detail drops from 19,525 B decoded to 2,070 B; sync from 2,081 B to 615 B; `/api/boards/` from 1,909 B to 547 B; dashboard HTML from 26,493 B to 5,461 B. In production, Brotli/gzip static assets are much smaller (see Section 9): `app.js` 66,295 B br, theme 6,255 B, board 23,929 B, features 6,630 B, auth 6,135 B.

### 2.3 Regression attribution summary (measured medians)

| Metric | baseline -> phase6 (Phases 1-6) | phase6 -> perf (includes perf + focus/mobile fixes) | perf -> head (Phase 2 Layers 1-5) | baseline -> head |
|---|---|---|---|---|
| Login -> card, 1280x800 | 2,317 -> 2,457 ms (+6.0%) | 2,457 -> 2,436 (-0.9%) | 2,436 -> 2,404 (-1.3%) | 2,317 -> 2,404 (+3.8%) |
| Login -> card, 375x667 | 2,438 -> 2,396 ms (-1.7%) | 2,396 -> 2,361 (-1.5%) | 2,361 -> 2,365 (+0.2%) | 2,438 -> 2,365 (-3.0%) |
| Reload first card paint, 1280 | 390.4 -> 471.1 ms (+20.7%) | 471.1 -> 351.8 (-25.3%) | 351.8 -> 349.1 (-0.8%) | 390.4 -> 349.1 (-10.6%) |
| Reload first card paint, 375 | 475.9 -> 461.3 ms (-3.1%) | 461.3 -> 357.7 (-22.5%) | 357.7 -> 410.8 (+14.8%) | 475.9 -> 410.8 (-13.7%) |
| Board switch, 1280 | 64 -> 80.5 ms (+25.8%) | 80.5 -> 64.6 (-19.8%) | 64.6 -> 91 (+40.9%) | 64 -> 91 (+42.2%) |
| Board switch, 375 | 96.1 -> 122.1 ms (+27.1%) | 122.1 -> 101.2 (-17.1%) | 101.2 -> 111.9 (+10.6%) | 96.1 -> 111.9 (+16.4%) |
| Return board, 1280 | 115.3 -> 135.5 ms (+17.5%) | 135.5 -> 130.4 (-3.8%) | 130.4 -> 154.6 (+18.6%) | 115.3 -> 154.6 (+34.1%) |
| Return board, 375 | 145.2 -> 151.7 ms (+4.5%) | 151.7 -> 174.7 (+15.2%) | 174.7 -> 167.7 (-4.0%) | 145.2 -> 167.7 (+15.5%) |
| Drawer open, 1280 | 14 -> 18.3 ms (+30.7%) | 18.3 -> 16.7 (-8.7%) | 16.7 -> 27.2 (+62.9%) | 14 -> 27.2 (+94.3%) |
| Drawer open, 375 | 20.4 -> 30.7 ms (+50.5%) | 30.7 -> 27.4 (-10.7%) | 27.4 -> 30.5 (+11.3%) | 20.4 -> 30.5 (+49.5%) |
| Edit title, 1280 | 96.1 -> 113.4 ms (+18.0%) | 113.4 -> 126.8 (+11.8%) | 126.8 -> 115.8 (-8.7%) | 96.1 -> 115.8 (+20.5%) |
| Edit title, 375 | 114.4 -> 111.0 ms (-3.0%) | 111.0 -> 119.4 (+7.6%) | 119.4 -> 104.8 (-12.2%) | 114.4 -> 104.8 (-8.4%) |
| Create card, 1280 | 303.5 -> 338.1 ms (+11.4%, n=4) | 338.1 -> 212.4 (-37.2%) | 212.4 -> 234.0 (+10.2%) | 303.5 -> 234.0 (-22.9%) |
| Create card, 375 | 316.8 -> 303.1 ms (-4.3%) | 303.1 -> 230.0 (-24.1%) | 230.0 -> 225.9 (-1.8%) | 316.8 -> 225.9 (-28.7%) |
| Drag/drop, 1280 | 245.7 -> 272.8 ms (+11.0%) | 272.8 -> 241.5 (-11.5%) | 241.5 -> 223.9 (-7.3%) | 245.7 -> 223.9 (-8.9%) |
| Drag/drop, 375 | 279.7 -> 296.9 ms (+6.1%) | 296.9 -> 254.1 (-14.4%) | 254.1 -> 253.8 (-0.1%) | 279.7 -> 253.8 (-9.3%) |
| Theme toggle, 1280 | 36.5 -> 46.4 ms (+27.1%) | 46.4 -> 54.0 (+16.4%) | 54.0 -> 57.0 (+5.6%) | 36.5 -> 57.0 (+56.2%) |
| Theme toggle, 375 | 34.2 -> 47.3 ms (+38.3%) | 47.3 -> 50.1 (+5.9%) | 50.1 -> 65.4 (+30.5%) | 34.2 -> 65.4 (+91.2%) |
| Search, 1280 | 301.1 -> 296.6 ms (-1.5%) | 296.6 -> 299.4 (+0.9%) | 299.4 -> 297.9 (-0.5%) | 301.1 -> 297.9 (-1.1%) |
| Search, 375 | 281.7 -> 276.1 ms (-2.0%) | 276.1 -> 279.3 (+1.2%) | 279.3 -> 277.3 (-0.7%) | 281.7 -> 277.3 (-1.6%) |

Interpretation:

- **Phases 1-6** clearly increased per-interaction client work. The pattern is consistent with CSS/DOM/payload growth and full-board repaints, not with a backend regression: backend endpoints were flat or slightly faster, while browser task/style/layout costs rose.
- **Performance fixes** improved backend latency, reload, and create/drag noticeably, but did not touch login cost (PBKDF2 unchanged) and slightly increased theme/edit cost in the `perf` tree (which also includes focus-preservation and mobile changes).
- **Phase 2 Layers 1-5** added the second serial `/pins/` request and extra card/identity DOM, producing clear local regressions on board switch/return, drawer open, and mobile theme toggle. The pin action itself is efficient (~44-55 ms, 1 request, ~85 B).

---

## 3. Baseline

### 3.1 Historical baseline definition

The baseline is the last commit before the redesign began: `62b3218^` = `d2cffaab6a956c8c1ee42e944a67ea5f8bcfffd0` (2026-12-17). It was extracted with `git archive` into a clean tree, `static/js/app.js` was rebuilt from its own sources, and a fresh SQLite database was seeded for it. No baseline code was mixed with later variants.

### 3.2 Baseline environment and data set

- Local server: Django 6.1.4 development server (`runserver`) on `127.0.0.1`, one server per variant.
- Database: SQLite (`baseline.sqlite3` etc.); local machine has no PostgreSQL. Seed data: 3 boards; Benchmark Board with 5 lists x 6 items = 30 items; Secondary Board 3 lists x 4 items = 12 items; Tertiary Board 2 lists x 2 items = 4 items. User `bench@local.test` / username `bench`.
- Browser: system Edge v146 driven by Playwright; local runs block all external requests (Google Fonts is recorded as a blocked request).
- Viewports: 1280x800 desktop and 375x667 mobile (`isMobile: true`, `hasTouch: true`, `deviceScaleFactor: 2`).
- Runs: 5 per operation/viewport for the local benchmark (a few operations have n=4 after one harness timeout; see Diagnostics).
- Login baseline had no `/pins/` endpoint (404) and no pin feature; pin operations are only meaningful for `head`.

### 3.3 Baseline measured values (summary)

| Operation (baseline) | 1280x800 median / p95 | 375x667 median / p95 |
|---|---:|---:|
| Login -> card | 2,317 / 2,526 ms | 2,438 / 2,700 ms |
| Login -> paint | 2,357 / 2,562 ms | 2,518 / 2,753 ms |
| Login nav TTFB | 1,931.3 ms | 1,899.0 ms |
| First card paint after login | 2,353.4 / 2,559.4 ms | 2,512 / 2,745.5 ms |
| Full reload first card paint | 390.4 / 540.7 ms | 475.9 / 567.1 ms |
| Board switch | 64 / 86.7 ms | 96.1 / 160.5 ms |
| Return to board | 115.3 / 134.9 ms | 145.2 / 205.5 ms |
| Task drawer open | 14 / 42 ms | 20.4 / 87.7 ms |
| Edit title | 96.1 / 202.5 ms | 114.4 / 123.7 ms |
| Create card | 303.5 / 399.4 ms | 316.8 / 380 ms |
| Drag/drop | 245.7 / 277.6 ms | 279.7 / 334.2 ms |
| Theme toggle | 36.5 / 59.6 ms | 34.2 / 128 ms |
| Search (includes 220 ms debounce) | 301.1 / 303.9 ms | 281.7 / 284.6 ms |
| Pin | not available (404 / skipped) | not available |

Baseline backend medians (local, SQLite, 7 iterations): login POST fresh device 1,784.87 ms (q=17), known device 1,788.20 ms (q=13); `check_password` 1,018.21 ms; dashboard 23.0 ms (q=9); `/api/boards/` 52.19 ms (q=24); `/api/workspaces/` 20.2 ms (q=9); primary `board_detail` 93.64 ms (q=44); secondary `board_detail` 70.04 ms (q=34); sync unchanged 74.7 ms (q=34); sync changed 69.9 ms (q=33); search 25.81 ms (q=11); item create 75.39 ms (q=19); item update 48.44 ms (q=16); item move 51.15 ms (q=25). Baseline already had the parser-blocking Google Fonts stylesheet and Django 6.1's default `pbkdf2_sha256` at 1,500,000 iterations. Those are pre-existing costs, not redesign regressions.

---

## 4. Methodology

### 4.1 Variant construction

1. `git archive --format=zip` for each commit: `d2cffaa` (baseline), `282ea42` (phase6), `0d950a1` (perf), `1de4880` (head), extracted under `C:\Users\USER\AppData\Local\Temp\opencode\perf-bench\{baseline,phase6,perf,head}`.
2. `node_modules` linked from the main repo; `npm run build:ts` run inside each tree to generate that variant's `static/js/app.js` from its own TypeScript.
3. Fresh seeded SQLite database per variant (`baseline.sqlite3`, `phase6.sqlite3`, `perf.sqlite3`, `head.sqlite3`) using the same seed script and item counts.
4. Django dev server per variant on separate localhost ports; Playwright harness (`bench.cjs`) drives system Edge v146.

### 4.2 Local browser measurements

- **Login -> board arrival:** fresh browser context per run, navigate to `/accounts/login/`, fill credentials, instrument submit start, click submit, wait for `#board .card`, then two `requestAnimationFrame` ticks. Recorded: login-to-card wall time, login-to-paint, navigation TTFB/DCL/load, FCP, first-card paint, long tasks (PerformanceObserver, >50 ms), request count, decoded JS/CSS bytes, encoded HTML, app errors.
- **Full reload:** persistent context (service worker active after first load), reload page, wait for cards and rAF, record same metrics. External requests blocked.
- **In-app operations:** persistent context, logged-in seeded board, 5 runs each: board switch (to Secondary Board and back), return to board, task drawer open, edit title (PATCH), create card (quick add), drag/drop (card moved to another list), pin (head only), theme toggle, search (query "Backlog card 2" with 220 ms debounce).
- **Per-operation instrumentation:** wall time (`ms`), state-change time (`stateMs`, when the expected DOM state is reached, before rAF), CDP `Performance.getMetrics` deltas for Script, Layout, Style, Task, long tasks, resource timing entries for requests during the operation, DOM counts where applicable.
- **Idle sync experiment:** 35 s desktop idle with a MutationObserver on board, sidebar, and presence; counts `/sync/` requests, bytes, DOM mutations, CDP script/task/style, long tasks, and DOM node count before/after. Run for `baseline` and `head` only.
- **Fonts experiment:** baseline only, 3 runs per condition at 1280x800: `blocked` (external requests blocked), `allowed` (fonts.googleapis.com permitted; it is unreachable from this environment and hangs ~21 s), `delay1500` (requests delayed 1500 ms). This isolates the parser-blocking stylesheet effect. A single production probe (`prod_fonts_once.cjs`) with fonts allowed confirmed the same hang against production.

### 4.3 Backend profiling

- Django test `Client` against each variant's seeded SQLite DB with `CaptureQueriesContext`; 7 iterations per endpoint; medians and p95; recorded status, wall ms, SQL ms, query count, response bytes, content encoding, and decoded bytes.
- Password hashing measured directly via `check_password` (3 samples per variant) and a cProfile run of the login view; `pbkdf2_hmac` time extracted.
- Query samples captured for `board_detail`, `sync`, `item_create`, `item_update`, `item_move` to identify N+1/duplicate queries.
- Local benchmark used Django's `locmem` email backend (with `RESEND_API_KEY` empty) so email network latency is excluded; production may use Resend (`EMAIL_TIMEOUT=10`) and that path was not measured.

### 4.4 Production measurements (read-only)

- Harness `production_bench.cjs` against `https://www.todo.uwabor.me` with `BLOCK_FONTS=1`, 3 runs per viewport (1280x800 and 375x667), demo account (`judge@todoapp.demo`), 2 boards both named "P".
- Measured read-only: login page load and login -> board arrival, full reload, board switch, return to board, drawer open, theme toggle, search. **No write operations** (create/edit/drag/pin) were performed in production to avoid mutating demo data.
- Response headers and asset byte sizes verified with browser response headers and direct `curl` probes; `curl` latency probes to `/health` and asset URLs; one fonts-allowed probe.
- Service worker is active after login (`swControlled: true`); `transferSize` is 0 under the service worker, so encoded/decoded body sizes are used.

### 4.5 Evidence rules and limitations

- All numbers below are measured unless explicitly labelled hypothesis. Derived percentages are calculated from measured medians.
- Sample sizes are small: 5 local runs per operation/viewport, 3 production runs per viewport. p95 on these samples is effectively the maximum or near-maximum observation and should be treated as coarse.
- Local results use `runserver` + SQLite on a developer machine; production uses Vercel serverless functions + managed database. Local absolute times are not a proxy for production DB latency, and production wall times include geographic network latency.
- `fonts-head.json` does not exist; the incomplete `fonts-head.log` was not used. Font experiment results are baseline-only, but the blocking `<link>` is still present in `head`'s `templates/base.html`.
- Negative CDP deltas across a navigation were discarded (navigation resets metrics); only non-negative operation deltas are reported.
- No concurrency/load testing, no Firefox/Safari, no production write path measurement, no production idle-sync measurement, no production DB access, no local PostgreSQL.

### 4.6 Local benchmark diagnostics

| Variant | Harness errors | Page errors | Console errors | Failed requests | Notes |
|---|---|---:|---|---:|---|
| baseline | 0 | 0 | 7-8 blocked-font messages | 7 (fonts) | app errors 0 |
| phase6 | 1 | 0 | 8 (fonts) | 7 (fonts) | `create_card` run 2 at 1280 wait timeout (n=4) |
| perf | 0 | 0 | 7 (fonts) | 7 (fonts) | app errors 0 |
| head | 1 | 0 | 7 (fonts) | 7 (fonts) | `edit_title` run 3 at 375 wait timeout (n=4) |

Production: `errors=[]`, 11 console errors and 11 failed requests, all blocked Google Fonts. No application errors were observed in any variant.

---

## 5. Per-Operation Measurements

### 5.1 Local 1280x800 (median / p95 ms)

| Operation | baseline | phase6 | perf | head |
|---|---:|---:|---:|---:|
| Login -> card | 2,317 / 2,526 | 2,457 / 2,601 | 2,436 / 2,543 | 2,404 / 2,540 |
| Login -> paint | 2,357 / 2,562 | 2,509 / 2,638 | 2,457 / 2,552 | 2,416 / 2,557 |
| First card paint (login) | 2,353.4 / 2,559.4 | 2,504.1 / 2,632.5 | 2,446.4 / 2,545.4 | 2,412.4 / 2,548.3 |
| Login nav TTFB | 1,931.3 | 1,963.9 | 2,032.4 | 1,960.1 |
| Login FCP | 2,124 | 2,156 | 2,196 | 2,116 |
| Full reload first card paint | 390.4 / 540.7 | 471.1 / 482.4 | 351.8 / 382.5 | 349.1 / 481.7 |
| Board switch | 64 / 86.7 | 80.5 / 89.4 | 64.6 / 100.7 | 91 / 173.3 |
| Return to board | 115.3 / 134.9 | 135.5 / 174.5 | 130.4 / 136.5 | 154.6 / 177.1 |
| Drawer open | 14 / 42 | 18.3 / 53 | 16.7 / 50.5 | 27.2 / 52.1 |
| Edit title | 96.1 / 202.5 | 113.4 / 134.4 | 126.8 / 167.8 | 115.8 / 131.6 |
| Create card | 303.5 / 399.4 | 338.1 / 361.5 (n=4) | 212.4 / 249.1 | 234 / 244.8 |
| Drag/drop | 245.7 / 277.6 | 272.8 / 280.7 | 241.5 / 261.1 | 223.9 / 286.3 |
| Pin | n/a | n/a | n/a | 54.6 / 64.5 |
| Theme toggle | 36.5 / 59.6 | 46.4 / 56.2 | 54 / 57.9 | 57 / 77.9 |
| Search (includes debounce) | 301.1 / 303.9 | 296.6 / 313.3 | 299.4 / 319.5 | 297.9 / 304.5 |

### 5.2 Local 375x667 (median / p95 ms)

| Operation | baseline | phase6 | perf | head |
|---|---:|---:|---:|---:|
| Login -> card | 2,438 / 2,700 | 2,396 / 2,633 | 2,361 / 2,486 | 2,365 / 2,443 |
| Login -> paint | 2,518 / 2,753 | 2,438 / 2,699 | 2,381 / 2,510 | 2,383 / 2,469 |
| First card paint (login) | 2,512 / 2,745.5 | 2,432.2 / 2,693.6 | 2,374.7 / 2,504.9 | 2,377.4 / 2,464 |
| Login nav TTFB | 1,899 | 2,004.4 | 1,920.4 | 1,895.2 |
| Login FCP | 2,068 | 2,156 | 2,096 | 2,056 |
| Full reload first card paint | 475.9 / 567.1 | 461.3 / 584.4 | 357.7 / 408.2 | 410.8 / 495.8 |
| Board switch | 96.1 / 160.5 | 122.1 / 141.9 | 101.2 / 166.5 | 111.9 / 162.2 |
| Return to board | 145.2 / 205.5 | 151.7 / 198.7 | 174.7 / 255.7 | 167.7 / 214.8 |
| Drawer open | 20.4 / 87.7 | 30.7 / 74.1 | 27.4 / 72 | 30.5 / 75.2 |
| Edit title | 114.4 / 123.7 | 111 / 127.3 | 119.4 / 130.6 | 104.8 / 114.5 (n=4) |
| Create card | 316.8 / 380 | 303.1 / 308.5 | 230 / 277.8 | 225.9 / 245.5 |
| Drag/drop | 279.7 / 334.2 | 296.9 / 339.6 | 254.1 / 313.3 | 253.8 / 308.1 |
| Pin | n/a | n/a | n/a | 44.3 / 49.8 |
| Theme toggle | 34.2 / 128 | 47.3 / 56.2 | 50.1 / 85.3 | 65.4 / 73.4 |
| Search (includes debounce) | 281.7 / 284.6 | 276.1 / 281.1 | 279.3 / 290.3 | 277.3 / 287.7 |

### 5.3 Local operation breakdown: main-thread work and requests

CDP deltas are medians over 5 runs (4 where noted). `Task` is total main-thread task time during the measured window; long-task count was 0 for every in-app operation in all variants.

| Operation / metric | baseline | phase6 | perf | head |
|---|---:|---:|---:|---:|
| Board switch Task (1280 / 375) | 18.9 / 25.2 ms | 22.5 / 34.4 | 20 / 33.6 | 27.2 / 33.2 |
| Return board Task (1280 / 375) | 26.9 / 41.9 | 36.2 / 39.4 | 34.8 / 56.8 | 44.6 / 51.9 |
| Drawer open Task (1280 / 375) | 19.3 / 31.6 | 29.8 / 32.9 | 24.6 / 45.7 | 47 / 40.2 |
| Drawer open Style (1280 / 375) | 7.5 / 13.3 | 13.6 / 13.9 | 10.9 / 19.5 | 17.7 / 16.9 |
| Edit title Task (1280 / 375) | 54.8 / 73 | 65.9 / 60 | 79.2 / 67 | 93.3 / 77.4 |
| Create card Task (1280 / 375) | 50.1 / 69.9 | 60.6 / 58.1 | 66.1 / 65.3 | 70.2 / 67.3 |
| Drag/drop Task (1280 / 375) | 79.5 / 58.2 | 87.9 / 104.7 | 104.9 / 134.6 | 111.2 / 149.6 |
| Drag/drop Style (1280 / 375) | 11.1 / 11.3 | 26.4 / 29.3 | 30.5 / 34.9 | 30 / 41.7 |
| Theme toggle Task (1280 / 375) | 39.1 / 35.2 | 48 / 48.6 | 58.6 / 58.8 | 62.9 / 67 |
| Theme toggle Style (1280 / 375) | 24.9 / 23.8 | 32.2 / 32.9 | 34.7 / 35 | 39 / 45.3 |
| Search Task (1280 / 375) | 78.1 / 27.3 | 117.6 / 27.3 | 115.1 / 34.1 | 115.5 / 31.5 |
| Search Style (1280 / 375) | 21.8 / 4.2 | 44.5 / 3.8 | 40.5 / 4.6 | 44.2 / 4.3 |
| Requests: board switch / return | 1 / 1 | 1 / 1 | 1 / 1 | 2 / 2 |
| Requests: create / drag | 4 / 4 | 4 / 4 | 4 / 4 | 4 / 4 |
| Requests: search / pin / theme / drawer | 1 / n/a / 0 / 0 | 1 / n/a / 0 / 0 | 1 / n/a / 0 / 0 | 1 / 1 / 0 / 0 |
| Login requests (1280 / 375) | 13 / 13 | 13 / 13 | 13 / 13 | 13 / 14 |
| Reload requests (1280 / 375) | 13 / 13 | 13 / 13 | 13 / 13 | 14 / 14 |

Request payloads for key operations (head, decoded): board switch secondary board 8,706 B plus pins 30 B; return primary board 19,525 B plus pins 31 B; create card item response 648 B then boards 1,910 B, workspaces 18 B, board detail 20,151 B; drag move response 741 B then the same three refresh calls; pin POST 86 B and pins list 85 B; search response 752 B.

Login long tasks: baseline 0; phase6/perf/head median 1 long task, total 52-88 ms at 375 and 69-81 ms at 1280. Reload long tasks 0 everywhere. In-app long tasks 0 everywhere locally.

### 5.4 Production read-only measurements (fonts blocked, 3 runs per viewport)

| Metric | 1280x800 median / p95 | 375x667 median / p95 |
|---|---:|---:|
| Login page goto | 1,937 / 3,196 ms | 1,222 / 1,782 ms |
| Login page FCP | 1,980 / 3,408 ms | 1,240 / 1,820 ms |
| Login page TTFB | 805.3 / 907.7 ms | 709.3 / 848 ms |
| Login -> card | 3,588 / 3,911 ms | 3,084 / 3,441 ms |
| Login -> paint | 3,597 / 3,917 ms | 3,097 / 3,452 ms |
| First card paint after login | 3,589.8 / 3,905.3 ms | 3,088.8 / 3,445 ms |
| Dashboard nav TTFB | 1,684.1 / 1,734.4 ms | 1,564.6 / 1,732.3 ms |
| Dashboard DCL | 2,312.9 / 2,486.2 ms | 2,028.1 / 2,253 ms |
| Dashboard load | 2,318.4 / 2,489.7 ms | 2,030.3 / 2,256.3 ms |
| Dashboard FCP | 2,072 / 2,400 ms | 1,980 / 2,232 ms |
| Dashboard long tasks | 1 task, 69-73 ms | 0 median; one run 71 ms |
| Dashboard requests | 12 | 12 |
| Full reload total / first card paint | 1,145.7 / 1,151.7 ms | 1,103.6 / 1,118.8 ms |
| Reload nav TTFB | 334.4 / 384.1 ms | 318.8 / 324.3 ms |
| Reload DCL | 450.1 / 482.2 ms | 398 / 436.6 ms |
| Reload load | 668.5 / 706.3 ms | 652.5 / 666.9 ms |
| Reload FCP | 484 / 504 ms | 408 / 452 ms |
| Board switch | 840.4 / 989.6 ms | 688.9 / 698.6 ms |
| Return to board | 800.9 / 898.7 ms | 789.4 / 900.9 ms |
| Drawer open | 43.8 / 62.1 ms | 13.3 / 21.6 ms |
| Theme toggle | 18.3 / 23.5 ms | 37.1 / 41.3 ms |
| Search | 578.9 / 616.7 ms | 578.1 / 711.1 ms |
| Reload requests | 12 | 12 |

Production operation details:

- **Board switch / return:** state is reached at ~836 ms (1280) and ~684 ms (375) for switch, ~794 / ~782 ms for return. Each operation makes 2 requests: board detail then `/pins/`. Median resource durations were board detail ~335-554 ms and pins ~263-634 ms across runs; the harness awaits the pins call after the board call (`selectBoard`), so the two round trips add up.
- **Search:** 2 requests: `/api/avatars/1/` (260-594 ms) and `/api/search/` (300-468 ms). Median total ~579 ms, which is ~300 ms above local search (where only `/api/search/` is fetched); the extra avatar request is a production-only visible cost (hypothesis: result rendering triggers an avatar fetch not cached in this fresh context; not verified in code beyond the resource trace).
- **Reload:** 12 requests. Static assets from service worker/cache take ~2-7 ms; API requests take ~266-372 ms each (`/api/boards/` 317-333 ms, board detail 361-372 ms, workspaces 316-319 ms, pins 266-273 ms, stats 316-331 ms, avatar 282-301 ms). Reload is dominated by API round trips, not asset transfer.
- **Dashboard TTFB:** ~1.5-1.7 s vs local Django dashboard render 10 ms. That gap is platform/serverless/DB/network latency, not template CPU.
- **Long tasks:** one 65-73 ms long task on the 1280 dashboard login runs, one 58 ms long task during a 1280 drawer run; other operations 0.

### 5.5 Google Fonts experiment (baseline, 1280x800, 3 runs per condition)

| Condition | Login FCP | Login TTFB | Login DCL | Login -> card | Login -> paint | Dashboard FCP | Dashboard first card | Reload FCP | Reload first card | Font CSS duration | Console errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Blocked | 208 ms | 26.8 ms | 160 ms | 2,583 ms | 2,635 ms | 2,256 ms | 2,627.6 ms | 164 ms | 417.1 ms | 45.5 ms | 3 |
| Allowed (unreachable, hangs) | 21,376 ms | 21.7 ms | 21,334 ms | 23,747 ms | 23,789 ms | 23,420 ms | 23,783.2 ms | 21,208 ms | 21,514.8 ms | 21,122.7 ms | 3 |
| Delay 1500 ms | 22,828 ms | 25.8 ms | 22,793 ms | 25,084 ms | 25,121 ms | 24,820 ms | 25,115.4 ms | 22,648 ms | 22,961.3 ms | 22,580.3 ms | 3 |

The "allowed" condition is not representative of fast Google Fonts; it is a measured failure mode in this environment where `fonts.googleapis.com` does not respond and the browser waits ~21 s before timing out. Because the stylesheet is parser-blocking in `<head>`, the entire page stays blank for that duration. The production probe with fonts allowed showed the same behavior: page goto 21,835 ms, FCP 21,988 ms, font CSS duration 21,036 ms. Production benchmarks otherwise used `BLOCK_FONTS=1`; a real user with normal Google Fonts reachability would see an intermediate delay (not measured), while a user behind a firewall/proxy that blackholes the request would see the ~21 s hang.

### 5.6 Idle sync experiment (35 s, desktop, fonts blocked)

| Metric | baseline | head |
|---|---:|---:|
| `/sync/` requests in 35 s | 9 | 3 |
| Observed interval | 4.06-4.09 s | 10.07 s |
| Total sync encoded/decoded bytes | 16,398 B | 6,249 B |
| DOM mutations total | 18 | 6 |
| Presence mutations | 18 | 6 |
| Board / sidebar mutations | 0 / 0 | 0 / 0 |
| CDP script / task / style | 7.3 / 64.7 / 0.7 ms | 3.7 / 46.8 / 0.2 ms |
| Long tasks | 0 | 0 |
| DOM nodes before -> after | 912 -> 912 | 1,256 -> 1,256 |
| Cards before -> after | 30 -> 30 | 30 -> 30 |

Head's idle sync is ~62% lower in request count and bytes over the same window (due to 10 s polling) and produces presence-only DOM changes. Head also has ~38% more DOM nodes at idle (1,256 vs 912) on the same 30-card board, which contributes to the higher repaint/style costs measured elsewhere. Per-poll payload grew from 1,822 B to 2,083 B (+14%), and backend sync query count is still 32-37 per poll (see Section 8).

---

## 6. Frontend

### 6.1 Rendering architecture and measured cost

- **Full board repaint:** `renderBoard()` in `frontend/src/boardView.ts` (around line 949) destroys all Sortable instances, saves the focused card/check/action control, replaces the entire `#board` `innerHTML` (around line 993), restores focus with `preventScroll`, resets scroll, and recreates Sortable on every `.cards[data-cards-for]` container (around lines 1052-1065). This is the main reason per-interaction main-thread task/style/layout time scales with CSS and DOM size.
- **Focus preservation is working as designed:** commit `9566d83` and the focus restore blocks in `boardView.ts` (around line 1045) and `cardView.ts` (`updateCardElement`, around lines 19-56) keep keyboard focus on card/check/pin/action controls across repaints. The benchmark did not observe focus loss; this safeguard should not be removed.
- **Single-card pin path is the good pattern:** `togglePin` (around line 1127) patches one card through `updateCardElement` (replacing only `card.outerHTML` and restoring focus with `preventScroll`) without a full refresh. Measured: 54.6/64.5 ms at 1280 and 44.3/49.8 ms at 375, 1 request (~85 B), script 0.9-1.1 ms, style 0.5-0.6 ms.
- **Full refresh after mutations:** most actions call `await refresh()` (e.g. drag end around line 1104, plus create/edit/delete/check/move/preset call sites around lines 1112-1467). `refresh()` in `frontend/src/controller.ts` (around line 120) calls `loadBoards()` and `loadWorkspaces()` in parallel, then `fetchBoard(id)` serially. That produces the measured 4 requests per create/drag (item write + `/api/boards/` + `/api/workspaces/` + `/api/boards/<id>/`) and 212-303 ms local operation time on a 30-card board. In production, where a single API request measured ~300-450 ms, the same 4-request pattern is likely to be >1 s (hypothesis; production writes were not measured).
- **Bootstrap / board switching serialization:** `bootstrap()` (around line 187) now fetches the remembered board concurrently with boards/workspaces (improvement from `5b367c7`), but then `await loadPins(board.id)` (around line 217) before render. `selectBoard()` (around line 99) fetches the board, then `await loadPins` (around line 110), then renders. Head therefore makes 2 serial requests on board switch/return; local state time rose from 61.8 ms (`perf`) to 83.9 ms (`head`) at 1280 and pins added ~14-18 ms per operation locally. In production the two requests are each ~300-450 ms and the total board switch is ~0.69-0.84 s.
- **Search:** `frontend/src/search.ts` uses a 220 ms debounce. Local total is ~276-301 ms across variants, mostly debounce + network; the desktop main-thread task grew from 78.1 ms (baseline) to 117.6 ms (phase6) and stayed ~115 ms in head, with style time 21.8 -> 44.5 ms. In production search adds a second request (`/api/avatars/1/`) and measures ~579 ms.
- **Drawer:** notes debounce is 650 ms with blur flush (`frontend/src/drawer.ts`, `NOTES_DEBOUNCE_MS = 650`, timer around line 881, blur around line 890); title edits PATCH on blur. Drawer open is purely local (0 requests): 14 -> 27.2 ms at 1280, 20.4 -> 30.5 ms at 375 across baseline -> head. Production drawer open is 13-44 ms. Small in absolute terms; the task cost grew because of the larger DOM/CSS.
- **Theme toggle:** no requests; full document restyle. Local 36.5 -> 57 ms at 1280 and 34.2 -> 65.4 ms at 375 across baseline -> head; CDP style 24.9 -> 39 ms / 23.8 -> 45.3 ms. Production measured 18.3 / 37.1 ms, still not a user-visible bottleneck, but the trend is consistent with CSS growth.
- **Bundle sizes and caching:** minified JS 203.6 -> 227.0 KB (+11.5%), dashboard CSS 143.6 -> 179.2 KB (+24.7%), board CSS 88.0 -> 121.2 KB (+37.7%). Gzip/Brotli and hashed immutable assets keep transfer much smaller (production: app.js 66,295 B br, dashboard CSS total 36,814 B br) and the service worker caches hashed assets cache-first. Local fonts-blocked reload first-card paint improved from 390.4 -> 349.1 ms (1280) and 475.9 -> 410.8 ms (375) across baseline -> head, despite larger bundles; this is a real win from the perf/cache work. Production reload is ~1.1 s and is dominated by API round trips (~266-372 ms each), not asset transfer (~2-7 ms from SW/cache).

### 6.2 Frontend regression conclusion

The client-side regressions are real but bounded: tens of milliseconds per interaction, with the largest increases in drag repaint task time (+31.7 ms desktop, +91.4 ms mobile), search main-thread task (+37.4 ms desktop), and theme restyle (+14.1 ms desktop, +21.5 ms mobile). They do not create long tasks during in-app operations locally and do not explain the multi-second production waits, which come from fonts, login, and network round trips. They do make the app feel heavier and will worsen as card counts grow.

---

## 7. Backend and Database

### 7.1 Login and password hashing

| Metric | baseline | phase6 | perf | head |
|---|---:|---:|---:|---:|
| Django / password hasher | 6.1.4 / pbkdf2_sha256 | same | same | same |
| PBKDF2 iterations | 1,500,000 | 1,500,000 | 1,500,000 | 1,500,000 |
| `check_password` median (3 samples) | 1,018.21 ms | 1,013.42 ms | 1,015.55 ms | 1,003.83 ms |
| Login POST fresh device median / p95 | 1,784.87 / 1,800.62 ms | 1,794.12 / 1,816.49 ms | 1,781.06 / 1,858.50 ms | 1,820.60 / 2,029.91 ms |
| Fresh device queries / SQL ms | 17 / 30 ms | 17 / 31 ms | 17 / 30 ms | 17 / 32 ms |
| Login POST known device median / p95 | 1,788.20 / 1,801.35 ms | 1,793.68 / 1,827.84 ms | 1,760.57 / 1,791.51 ms | 1,808.42 / 1,860.25 ms |
| Known device queries / SQL ms | 13 / 31 ms | 13 / 32 ms | 13 / 33 ms | 13 / 32 ms |

- Password hashing accounts for ~1.0 s of the ~1.8 s local login POST; the cProfile of the login path showed `_hashlib.pbkdf2_hmac` at 1.03-1.70 s of ~1.59-1.80 s wall. The third `check_password` sample in each variant was 1,651-1,689 ms, suggesting occasional CPU contention/outliers; medians use the ~1.0 s samples.
- Fresh vs known device adds 4 queries (~14 ms) but does not materially change median wall time locally. On an unseen device after the first recorded device, `tasks/notifications.py` calls `send_login_alert` synchronously via the `user_logged_in` receiver (`record_login_device` around line 212, `send_login_alert` around line 355, receiver around lines 633-634). Local profiling used `locmem` email; production may call Resend over HTTPS with `EMAIL_TIMEOUT=10`. A slow email provider could therefore add up to ~10 s to a new-device login; this was not measured and is flagged as a risk, not a finding.
- Django `LoginRateLimitMiddleware` adds a cache throttle check on POST `/accounts/login/`; it was not a measurable bottleneck.
- Production login -> board median 3.1-3.6 s (fonts blocked) combines login page load (~1.2-1.9 s), login POST with PBKDF2 + serverless/network time, dashboard HTML TTFB (~1.5-1.7 s), and then board API calls. Local Django work explains ~1.8 s of login POST plus ~10-23 ms of dashboard render; the rest is platform/network.

### 7.2 Endpoint latency, query counts, and payload (local medians)

Wall times in ms, queries in count, body in decoded bytes (gzip bytes in parentheses where enabled). Full p95 values are in Section 5 tables and in the per-endpoint notes below.

| Endpoint | baseline | phase6 | perf | head |
|---|---|---|---|---|
| `/accounts/login/` page | 5.42 ms q1 10,995 B | 5.28 q1 10,995 B | 7.53 q1 3,442 B gzip (11,011 dec) | 5.92 q1 3,440 B gzip (11,011 dec) |
| Dashboard `/` | 23.0 ms q9 25,719 B | 22.48 q10 25,776 B | 9.66 q5 5,383 B gzip (25,939 dec) | 10.0 q5 5,461 B gzip (26,493 dec) |
| `/api/boards/` | 52.19 ms q24 1,666 B | 51.67 q27 1,765 B | 42.4 q22 468 B gzip (1,765 dec) | 44.69 q22 547 B gzip (1,909 dec) |
| `/api/workspaces/` | 20.2 ms q9 18 B | 19.02 q9 18 B | 6.88 q4 18 B | 7.94 q4 18 B |
| Primary `board_detail` | 93.64 ms q44 14,519 B | 105.29 q45 19,477 B | 91.45 q40 2,050 B gzip (19,477 dec) | 91.98 q40 2,070 B gzip (19,525 dec) |
| Secondary `board_detail` | 70.04 ms q34 6,642 B | 77.42 q35 8,658 B | 66.2 q30 1,323 B gzip (8,658 dec) | 66.92 q30 1,354 B gzip (8,706 dec) |
| `board_detail` identity variant | 90.88 ms q44 | 103.82 q45 | 121.12 q40 | 92.52 q40 |
| `/api/boards/<id>/pins/` | 404 (28.4 ms q8) | 404 (26.9 ms q8) | 404 (22.73 ms q3) | 200 17.42 ms q6 30 B |
| Sync unchanged | 74.7 ms q34 1,820 B | 73.27 q37 1,919 B | 65.21 q32 508 B gzip (1,919 dec) | 61.81 q33 615 B gzip (2,081 dec) |
| Sync changed | 69.9 ms q33 1,820 B | 71.53 q36 1,919 B | 56.56 q31 524 B gzip (1,919 dec) | 59.99 q32 534 B gzip (2,081 dec) |
| `/api/search/` | 25.81 ms q11 590 B | 28.56 q13 752 B | 16.13 q8 503 B gzip (752 dec) | 19.54 q8 503 B gzip (752 dec) |
| `POST /api/lists/<id>/items/` | 75.39 ms q19 406 B | 73.0 q22 648 B | 55.55 q17 369 B gzip (648 dec) | 58.75 q17 363 B gzip (648 dec) |
| `PATCH /api/items/<id>/` | 48.44 ms q16 461 B | 50.72 q18 623 B | 36.86 q13 429 B gzip (624 dec) | 38.95 q13 466 B gzip (624 dec) |
| `POST /api/items/<id>/move/` | 51.15 ms q25 579 B | 47.57 q27 741 B | 35.75 q22 438 B gzip (741 dec) | 39.39 q22 436 B gzip (741 dec) |
| `POST /api/pins/` | 404 (29.61 ms q8) | 404 (27.08 q8) | 404 (17.07 q3) | 200 19.24 ms q10 86 B |

Observations:

- **Perf commits improved backend latency broadly:** dashboard 22.48 -> 9.66 ms, workspaces 19.02 -> 6.88 ms, boards 51.67 -> 42.4 ms, sync unchanged 73.27 -> 65.21 ms, search 28.56 -> 16.13 ms, create 73.0 -> 55.55 ms, update 50.72 -> 36.86 ms, move 47.57 -> 35.75 ms. SQL time fell to 0-11 ms per endpoint in perf/head because of fewer queries and/or connection reuse (`CONN_MAX_AGE=600`), and gzip cut transfer bytes.
- **Head is close to perf on backend latency:** board detail 91.45 -> 91.98 ms, sync unchanged 65.21 -> 61.81 ms, boards 42.4 -> 44.69 ms, search 16.13 -> 19.54 ms, create 55.55 -> 58.75 ms, update 36.86 -> 38.95 ms, move 35.75 -> 39.39 ms. The new pin endpoints are fast (17.42 ms list, 19.24 ms set).
- **Query counts remain high:** primary board detail still executes 40 queries for a 30-item board; secondary 30; `/api/boards/` 22; sync 32-33. SQL wall time is small on SQLite (2-8 ms), but in production each query may involve a network round trip to the managed database, so query count is a portable risk even though local SQLite hides it.
- **`board_detail` query pattern:** sampled SQL shows prefetching items and then a duplicate `_active_items` items query, duplicate card-label queries, per-list list-share queries, and per-item label/assignee link queries (`_item_label_links` around line 315, `_item_assignee_links` around line 336, `_active_items` around line 420, `_serialize_list` around line 641, `_serialize_board` around line 741, `board_detail` around line 1154). The phase 1-6 redesign added avatars/covers/labels to the payload (board detail +34%) and added queries (+1 on the main board detail, +3 on boards), but did not change the underlying N+1 structure.
- **`item_move`:** executes per-sibling `UPDATE position` statements in a loop and bumps board revision (q22-27, 35-51 ms locally). It is the write path most affected by the full-refresh follow-up on the client.
- **Sync query pattern:** presence update/delete, boards list, `_board_roles_map`, per-board serialization (`visible_lists.count`, open count, members, pending invites, pin version), and `pin_version_for` (`tasks/pin_views.py` around line 21) adds a query on the sync hot path in head (head q33 vs perf q32 for unchanged sync).
- **SQLite limitation:** local profiling cannot show PostgreSQL latency, connection pool behavior, cold starts, or real production query plans. Query counts and payload sizes are directly comparable; wall times are not.

### 7.3 Is Django the bottleneck?

No for template rendering and steady-state API CPU: dashboard render is 10-23 ms locally, API endpoints are 7-105 ms locally, and production per-request times are ~300-450 ms network/serverless round trips rather than server compute. Yes for two specific things: (1) login is dominated by synchronous PBKDF2 (~1.0 s CPU per login; unavoidable without a security/hashing decision), and (2) query counts (40-45 on board detail, 32-37 on sync, 22-27 on boards/move) are high and will be multiplied by production database latency. Moving the app off Django would not remove the font hang, network round trips, full-refresh client pattern, or password hashing cost.

---

## 8. Sync and Network Behavior

### 8.1 Sync design and safeguards

- Frontend polls `/api/boards/<id>/sync/?rev=<revision>` on a timer: 10 s normal, 30 s in low-data mode (`controller.ts` around lines 236-237; set by `5b367c7` from 4 s/15 s). `runSyncTick` is around line 522.
- Safeguards present and working: revision-based no-change response, `pendingLocalRequests` in `api.ts` to avoid applying remote updates over local in-flight writes, editing detection that defers remote apply while inputs are focused, and pin slice isolation (`pin_views.py`: pins are per-user, never bump `Board.revision`, `pin_version_for` reads without creating rows on the sync path, revocation returns 404). Focus preservation is covered in Section 6.
- Local idle behavior is light: 3 requests in 35 s, 6,249 B, 6 presence-only DOM mutations, 0 board/sidebar mutations, 0 long tasks, CDP task 46.8 ms over 35 s (~0.13% of the interval). Baseline was 9 requests, 16,398 B, 18 presence mutations, task 64.7 ms.
- Cost is mostly server-side and network-side: every poll is a full serverless invocation + fresh DB check on hosted deploys (comment in `controller.ts`). With 10 s polling that is ~360 polls/hour per open board (30 s low-data: ~120/hour). Each poll runs 32-33 queries locally and returns 2,081 B decoded / 615 B gzip (head). Polling frequency was already reduced 4 s -> 10 s; further reduction is a product/collaboration tradeoff, not a bug.
- Payload growth: sync response 1,820 B (baseline) -> 1,919 B (phase6) -> 2,081 B (head, +14.3%). Extra bytes come from new board/item/pin fields; gzip keeps it at ~615 B.
- Production idle sync was not measured. Production board switch/return and reload show API round trips of ~266-450 ms each; sync polls in production will incur that cost per invocation, but they do not block the UI locally and only mutate the presence element.

### 8.2 Sync verdict

The sync mechanism is not a cause of perceived jank in the browser (0 long tasks, presence-only mutations). Its remaining cost is backend/query count and hosted invocation volume. Keep the revision/pending-local/editing-deferral/revocation safeguards and the pin-version separation; if sync cost needs reduction later, reduce query count (including the extra pin-version query) before changing polling frequency.

---

## 9. Vercel Deployment

### 9.1 Configuration inspected

- `vercel.json`: `buildCommand` runs `npm ci && npm run build && python manage.py collectstatic --noinput && python manage.py createcachetable && python manage.py migrate --noinput`. Function `config/wsgi.py` has `maxDuration: 60`, `regions: ["iad1"]`, `excludeFiles` for static/assets/docs/prototype/frontend/scripts/workflows/tests, `includeFiles: staticfiles/staticfiles.json`. Daily reminders cron at 08:00. Immutable `Cache-Control: public, max-age=31536000, immutable` headers for `/static/css`, `/static/js`, `/static/icons`, and related static paths.
- `static/js/sw.js`: cache name `todo-shell-v14`; 12-hex hashed assets served cache-first; unhashed static network-first; `/accounts/` never cached. Service worker is registered in `templates/base.html` (line 50, scope `/`) and also inline in `tasks/templates/tasks/dashboard.html` (line 480) - duplicate registration, low cost, worth noting.
- `templates/base.html` line 16 loads the Google Fonts stylesheet parser-blocking in `<head>` with no timeout; line 14 preconnects. This is pre-existing in baseline and unchanged in head.
- `tasks/templates/tasks/dashboard.html` loads board/features CSS and a non-defer `app.js` at the end of body (line 484); the script is at the end of body so it does not block HTML parsing, but it does delay first card paint until bundle execution completes.

### 9.2 Measured production headers, assets, and latency

- Static assets observed: `/static/css/theme.114af5e8b4ff.css`, `board.caf29cc795fa.css`, `features.c7e4e82bd00f.css`, `/static/js/app.db459f59389d.js`, `auth.49fc235b8b0a.css`. Headers: `Cache-Control: public, max-age=31536000, immutable`, `X-Vercel-Cache: HIT`, `Content-Encoding: br`. Compressed sizes via curl: app.js 66,295 B, theme 6,255 B, board 23,929 B, features 6,630 B, auth 6,135 B. Decoded sizes match `head` (app 226,964 B; theme 22,750 B; board 118,595 B; features 34,142 B; auth 21,392 B), confirming production serves the measured `1de4880` asset set.
- HTML/API responses: gzip enabled (`Content-Encoding: gzip`), `Server: Vercel`. Browser-observed response headers for `/accounts/login/`, `/api/boards/`, board detail, and pins showed `Cache-Control: public, max-age=0, must-revalidate` and `X-Vercel-Id: lhr1::iad1::...`; direct curl to `/accounts/login/` without `Accept-Encoding` returned `Cache-Control: max-age=0, no-cache, no-store, must-revalidate, private` and `X-Vercel-Cache: MISS` (gzip body 3,445 B, TTFB 0.63 s). The discrepancy between browser-observed and curl cache headers is noted as an observation; no sensitive caching was observed, but header behavior should be verified before relying on it.
- **Edge-to-function routing:** every `X-Vercel-Id` observed was `lhr1::iad1::...` - edge in London (`lhr1`) routing to function region `iad1` (US East). This is consistent with a transatlantic hop on every serverless request and is a plausible contributor to the ~300-450 ms per API call and ~1.5-1.7 s dashboard TTFB seen from this test location. Whether `iad1` is right depends on primary user geography (unknown); if most users are in Europe, pinning to a closer region or multi-region would cut per-request latency.
- **Latency probes:** `curl /health` TTFB 0.63-1.49 s (multiple samples; DNS 0.017-0.026 s, connect 0.14-0.17 s, TLS 0.32-0.39 s). Earlier production login curl TTFB 4.51 s once. Production dashboard nav TTFB median 1.56-1.68 s; reload nav TTFB 0.32-0.33 s (HTML only, cached? no-store; likely warmer connection/edge). API resource durations during login/reload ~263-554 ms; static assets ~2-7 ms on reload with service worker.
- **Build pipeline:** `vercel.json` runs `npm ci`, build, `collectstatic`, `createcachetable`, and `migrate` on every deploy. That affects deploy time, not runtime performance, but is noted because it is part of the deployment configuration. Cron reminders run once daily.
- **No deployment config was changed.** Region/caching observations are hypotheses to validate with product geography and Vercel metrics.

---

## 10. Ranked Bottlenecks

Ranked by user-perceived impact and strength of evidence. Impact estimates are measured where stated; items marked hypothesis require validation.

| Rank | Bottleneck | Evidence | User impact | Confidence |
|---|---|---|---|---|
| 1 | Parser-blocking Google Fonts stylesheet with no timeout (`templates/base.html` line 16) | Baseline fonts experiment: FCP 208 ms blocked vs 21,376 ms allowed-unreachable; login-to-card 2,583 vs 23,747 ms; reload FCP 164 vs 21,208 ms. Production fonts-allowed probe: goto 21,835 ms, FCP 21,988 ms. Pre-existing, not a Layers 1-6 regression. | Complete blank screen for ~21 s whenever `fonts.googleapis.com` is unreachable/blackholed; adds font-fetch latency for every page load otherwise. Worst perceived failure. | Measured failure mode; real-user font latency not measured |
| 2 | Login cost: synchronous PBKDF2 1.5M iterations + full login flow | `check_password` median 1.00-1.02 s; login POST median 1.78-1.82 s local; login-to-board 2.32-2.46 s local, 3.08-3.59 s production; dashboard TTFB 1.56-1.68 s production vs 10-23 ms local render. | Every session starts with ~2.3-2.5 s local or ~3.1-3.6 s production wait (fonts blocked). Security-sensitive; hashing itself is ~1 s CPU. | Measured |
| 3 | Serial network round trips + cross-region Vercel routing | Production board switch 0.69-0.84 s / return 0.79-0.90 s with 2 serial requests (board then pins); reload 1.10-1.15 s with 12 requests and API calls 266-372 ms; `X-Vercel-Id` `lhr1::iad1`; login-to-board includes dashboard TTFB 1.56-1.68 s. | Makes every board switch, return, reload, and search feel sluggish in production; pins wait for board fetch before starting. | Measured timings; region causality is hypothesis |
| 4 | Full-board refresh after mutations | create/drag make 4 requests (write + boards + workspaces + board) and 212-338 ms local; `refresh()` reloads lists then board serially; `renderBoard()` replaces full `#board` HTML and recreates Sortable. Production write path not measured; at ~300-450 ms/request it is likely >1 s (hypothesis). | Creating, editing, moving, checking, pinning-adjacent actions feel slower than needed; drag/drop also incurs 79-150 ms main-thread task. | Local measured; production extrapolated |
| 5 | Backend query volume / N+1 (`board_detail` 40-45 queries, sync 32-37, boards 22-27, move 22-27) | Query samples show duplicate `_active_items`, duplicate card-label queries, per-list list-share, per-item label/assignee link queries; sync adds `pin_version_for`. SQL time is small on SQLite (2-18 ms) but query count multiplies production DB latency. | Adds server time per API call and per 10 s sync poll; scales badly with items/boards; production DB cost unknown. | Query count measured; production DB impact hypothesis |
| 6 | Frontend CSS/DOM/repaint growth from redesign + Phase 2 layers | CSS 143.6 -> 179.2 KB (+24.7%), board CSS +37.7%, JS +11.5%; DOM nodes 912 -> 1,256 (+38%); theme 36.5 -> 57 ms (1280) / 34.2 -> 65.4 ms (375); drawer 14 -> 27.2 / 20.4 -> 30.5 ms; search task 78.1 -> 115.5 ms desktop; drag style 11.1 -> 41.7 ms mobile. | Makes interactions tens of milliseconds heavier; scales with board size; contributes to theme/drawer/search/drag feel. Not a long-task source locally. | Measured |
| 7 | Search extra avatar request and debounce | Production search 579 ms with `/api/avatars/1/` (260-594 ms) plus `/api/search/` (300-468 ms); local search ~276-301 ms dominated by 220 ms debounce; desktop task 78 -> 115 ms after redesign. | Search takes ~0.6 s in production and ~0.3 s locally; avatar refetch adds avoidable latency. | Production resource trace measured; cause of avatar fetch hypothesis |
| 8 | Sync polling volume | Local idle: 3 requests/35 s, 6,249 B, 6 presence-only mutations, 0 long tasks, task 46.8 ms/35 s. Production idle not measured; each poll is a serverless invocation with 32-33 queries. | No visible jank locally; server/battery/network cost, more noticeable on mobile data. Lower priority than 1-7. | Local measured; production cost hypothesis |

---

## 11. Root Cause

### 11.1 What caused the measurable regressions

1. **Redesign Phases 1-6 added presentation weight without changing the repaint model.** `board.css` grew 24,486 B (+27.8%), `theme.css` +1,956 B, JS +10,906 B. New card identity features (avatars, covers, labels, colors) added markup and payload fields: primary board detail grew from 14,519 to 19,477 B decoded (+34.1%), secondary from 6,642 to 8,658 B (+30.4%), search from 590 to 752 B. Because `renderBoard()` replaces the whole board and recreates Sortable on each render, every extra node and CSS rule raises task/style/layout time. This explains the consistent pattern: theme toggle (+27-38%), search desktop task (+50.6%), drag task/style (+10-138%), drawer task/style (+54-81%), return board task (+34.6%).
2. **The redesign did not regress backend CPU.** Phase 6 endpoint times are flat to slightly worse (board detail 93.64 -> 105.29 ms, +1 query) while payloads grew; the slowdown is mostly payload and browser work.
3. **The perf commits fixed the easy backend/transfer wins but not the client structure.** Gzip, caching, connection reuse, `SESSION_SAVE_EVERY_REQUEST=False`, and presence throttling cut backend times (dashboard -57%, search -43.5%, create -24%) and improved reload/create/drag. They did not change PBKDF2, the full `refresh()` pattern, or the N+1 queries, so login and mutation architecture stayed costly.
4. **Phase 2 Layers 1-5 added a second serial request and more DOM.** `loadPins()` is awaited after `fetchBoard()` in both `bootstrap()` and `selectBoard()`, adding a full round trip to board switch/return and first load. The pin button, identity hierarchy, approval controls, and preset UI also added DOM; head has more idle DOM than baseline (nodes 912 -> 1,256, +38%, measured baseline vs head only, so this includes Phases 1-6 growth as well). That explains head's extra ~20-30 ms on board switch/return/drawer and mobile theme toggle. The pin action itself uses the efficient single-card patch path.
5. **Pre-existing costs dominate perceived slowness.** Google Fonts blocking (no timeout), PBKDF2 login cost, serial request chains, and full-refresh mutations existed in baseline or earlier; the redesign made the client side heavier but did not create the multi-second waits.

### 11.2 Why it feels slower in production than local numbers suggest

- Production adds ~300-450 ms per API round trip (observed) and ~1.5-1.7 s for the dashboard document (observed). Every extra serial request or full-refresh cycle therefore costs roughly 0.3-1.7 s in production, while the same cycle costs 60-300 ms locally.
- The Vercel function is pinned to `iad1` while requests are routed through `lhr1` in this test; that adds a transatlantic hop per serverless call (hypothesis for latency contribution).
- On first login the production dashboard TTFB dominates; on first load in a network that blocks Google Fonts, the 21 s stylesheet hang dominates everything.

---

## 12. Remediation Sequence (Proposed; Phase 0 item 1 implemented)

> Status update (2026-12-21): Phase 0 item 1 (self-hosted brand fonts) has been implemented and verified locally; see [`performance-remediation-p0-fonts.md`](performance-remediation-p0-fonts.md). All other items below remain proposed and unimplemented.

Ordered by user impact per unit of risk. Each item preserves existing focus, sync, and permission safeguards. Do not implement until architect sign-off.

### Phase 0 - Remove the worst failure mode and serial waits

1. **Unblock Google Fonts (`templates/base.html`).** Self-host Bricolage Grotesque and Instrument Sans, or load the stylesheet non-blockingly with a short timeout/fallback stack. Keep preconnect only if self-hosting or non-blocking. Acceptance: fonts blocked/unreachable no longer delays FCP beyond ~500 ms; login-to-card and reload unaffected by font host. **Status: implemented via self-hosting (WOFF2 in `static/fonts/`, local `@font-face` with `font-display: swap`, external preconnects/stylesheet removed); acceptance met in local controlled runs - see the P0 font report.**
2. **Fetch pins concurrently with the board (`controller.ts`).** In `bootstrap()` and `selectBoard()`, start `loadPins(board.id)` in parallel with `fetchBoard(id)` (e.g. `Promise.all`) instead of awaiting board then pins; keep the pin slice separate and keep version handling. Acceptance: board switch/return issue 2 requests in parallel, local p95 back to <= baseline+small margin, production switch ~0.4-0.5 s if region/network permits.
3. **Stop full refresh after mutations (`boardView.ts` / `controller.ts`).** Patch the changed card/list locally from the mutation response, or fetch only the board detail when a full refresh is genuinely needed; skip `/api/boards/` and `/api/workspaces/` for item edits/moves/creates. Preserve `pendingLocalRequests`, revision checks, focus restore, and the editing deferral. Acceptance: create/drag requests <= 2; local median <= 180 ms; production write path measured <= 700-800 ms; no focus or sync regressions.
4. **Move login alert email off the request path (`tasks/notifications.py`).** Ensure an unseen-device login cannot block on Resend/HTTPS up to `EMAIL_TIMEOUT=10`; queue or defer after response, or confirm provider latency. Acceptance: fresh-device login POST p95 within ~100 ms of known-device login with email enabled.
5. **Evaluate Vercel region routing (`vercel.json`).** Compare function region with primary user geography; if users are mostly Europe, move from `iad1` or use multi-region; keep `iad1` if primary users are US. Acceptance: production API round-trip and dashboard TTFB measured from target regions; document the tradeoff.

### Phase 1 - Backend query and payload reduction

6. **Fix `board_detail` and sync N+1/duplicate queries (`tasks/views.py`, `tasks/pin_views.py`).** Remove duplicate `_active_items` query, duplicate card-label query, per-list list-share query, per-item label/assignee link queries; batch `pin_version_for` into the sync payload path or cache it. Do not change permission helpers. Acceptance: primary board detail <= 15 queries (from 40), secondary <= 12 (from 30), sync <= 12 (from 33), boards <= 12 (from 22), move <= 15 (from 22); local median not worse and production DB latency measured.
7. **Audit payload fields added in Phases 1-6 / Layers 1-5.** Keep gzip; consider trimming redundant board/item fields (board detail 19.5 KB decoded, sync 2.08 KB, boards 1.9 KB). Acceptance: no functional loss; payload not larger than head; transfer remains gzip/br.

### Phase 2 - Frontend repaint and CSS cost

8. **Replace full-board repaint for single-card changes (`boardView.ts`).** Extend the `updateCardElement`/pin pattern to create/edit/move/approval where practical, or scope repaint to the affected list and only recreate affected Sortable instances. Keep focus preservation and scroll behavior. Acceptance: drag task <= 80 ms (from 111-150 ms), style <= 20 ms (from 30-42 ms), theme <= 40 ms, drawer <= 20 ms, DOM nodes reduced toward baseline; focus tests pass.
9. **Prune duplicate/legacy CSS (`static/css/board.css`, `theme.css`).** Target dashboard CSS <= 155 KB decoded (from 179 KB; baseline 144 KB), board CSS <= 95 KB (from 121 KB). Acceptance: theme toggle style <= 30 ms, no visual regression in both themes at 1280/375.
10. **Search follow-up.** Avoid refetching `/api/avatars/1/` on each search when cached, and reduce desktop search main-thread task from ~115 ms toward baseline 78 ms. Keep the 220 ms debounce unless product decides otherwise. Acceptance: production search <= 400 ms median, local <= 280 ms (debounce inclusive), task <= 80 ms.

### Phase 3 - Sync and verification

11. **Keep sync safeguards and polling as-is initially.** After Phase 1 query reduction, re-measure idle sync; consider folding pin version into sync response to drop one query. Do not remove polling, revision checks, pending-local guard, editing deferral, or revocation purge.
12. **Add this benchmark to release validation.** Run the local harness and production read-only harness against the acceptance criteria below before/after each change; record p50/p95 with the same seed and viewports.

---

## 13. Acceptance Criteria

Targets are for the same seeded 30-card board, 1280x800 and 375x667, Edge/Chromium, fonts blocked unless stated; production targets use the same read-only demo flow with fonts blocked, and write targets must be measured on a safe staging/demo account. Baseline and current head values are shown for context. p95 from 5/3 runs is coarse; use at least 10 runs for final sign-off.

### 13.1 First load and reload

| Criterion | Current head | Target |
|---|---:|---:|
| Google Fonts unreachable: login page FCP | 21.4 s (baseline experiment) | <= 1.0 s |
| Google Fonts unreachable: login -> card | 23.7 s (baseline experiment) | <= 3.0 s local / <= 4.0 s production |
| Login -> card local 1280 median / p95 | 2,404 / 2,540 ms | <= 2,000 / 2,300 ms |
| Login -> card local 375 median / p95 | 2,365 / 2,443 ms | <= 2,000 / 2,300 ms |
| Login -> card production 1280 median / p95 | 3,588 / 3,911 ms | <= 2,800 / 3,200 ms |
| Login -> card production 375 median / p95 | 3,084 / 3,441 ms | <= 2,500 / 2,900 ms |
| Dashboard TTFB production | 1,564-1,684 ms | <= 900 ms (or documented region tradeoff) |
| Reload first card paint local 1280 median / p95 | 349.1 / 481.7 ms | <= 400 / 550 ms |
| Reload first card paint local 375 median / p95 | 410.8 / 495.8 ms | <= 420 / 560 ms |
| Reload total production median / p95 | 1,103.6-1,145.7 / 1,118.8-1,151.7 ms | <= 900 / 1,050 ms |
| Login / reload requests | 13-14 local, 12 production | no increase; board+pins concurrent |

### 13.2 In-app operations

| Criterion | Current head | Target |
|---|---:|---:|
| Board switch local 1280 median / p95 | 91 / 173.3 ms | <= 70 / 100 ms |
| Board switch local 375 median / p95 | 111.9 / 162.2 ms | <= 100 / 140 ms |
| Board switch production median / p95 | 688.9-840.4 / 698.6-989.6 ms | <= 500 / 650 ms |
| Return board local 1280 median / p95 | 154.6 / 177.1 ms | <= 115 / 140 ms |
| Return board local 375 median / p95 | 167.7 / 214.8 ms | <= 145 / 205 ms |
| Return board production median / p95 | 789.4-800.9 / 898.7-900.9 ms | <= 500 / 650 ms |
| Drawer open local median | 27.2 ms (1280), 30.5 ms (375) | <= 20 ms |
| Theme toggle local median | 57 ms (1280), 65.4 ms (375) | <= 45 ms (1280), <= 55 ms (375) |
| Edit title local median | 115.8 ms (1280), 104.8 ms (375) | <= 100 ms |
| Create card local median / p95 | 234 / 244.8 ms (1280), 225.9 / 245.5 ms (375) | <= 180 / 250 ms; requests <= 2 |
| Drag/drop local median / p95 | 223.9 / 286.3 ms (1280), 253.8 / 308.1 ms (375) | <= 200 / 270 ms; requests <= 2 |
| Create/drag production (to be measured) | not measured | <= 800 ms median / <= 1,000 ms p95 |
| Pin local median / p95 | 54.6 / 64.5 ms (1280), 44.3 / 49.8 ms (375) | <= 60 / 75 ms; 1 request |
| Search local median | 297.9 ms (1280), 277.3 ms (375) | <= 280 ms (debounce inclusive) |
| Search production median / p95 | 578.9 / 616.7 ms (1280), 578.1 / 711.1 ms (375) | <= 400 / 500 ms |
| Search main-thread task | 115.5 ms (1280) | <= 80 ms |

### 13.3 Main-thread, backend, payload, and safeguards

| Criterion | Current head | Target |
|---|---:|---:|
| Long tasks (>50 ms) during in-app ops | 0 local; 1 x 58 ms in production drawer | 0 |
| Drag/drop main-thread Task | 111.2 ms (1280), 149.6 ms (375) | <= 80 ms |
| Theme toggle Style | 39 ms (1280), 45.3 ms (375) | <= 30 ms |
| Minified JS | 226,964 B | <= 210,000 B |
| Dashboard CSS total | 179,191 B | <= 155,000 B |
| Board detail queries (30 items) | 40 | <= 15 |
| Secondary board detail queries | 30 | <= 12 |
| Sync unchanged queries | 33 | <= 12 |
| `/api/boards/` queries | 22 | <= 12 |
| Sync interval | 10 s / 30 s low-data | unchanged; no increase |
| Idle sync DOM mutations | 6 presence-only / 35 s | presence-only, no board/sidebar mutations |
| App console/page errors and failed app requests | 0 | 0 |
| Focus preservation | present/working | must remain passing (keyboard card/check/pin/action) |
| Sync safeguards | present | revision, pendingLocalRequests, editing deferral, revocation purge intact |
| Pin isolation | present | pins outside board revision, self-scoped, versioned |
| Permissions | unchanged | frozen permission helpers unchanged |

---

## 14. Implicated Files and Commits

### 14.1 Files (line numbers as observed in the measured tree; may shift on `e3629cc`)

| File | Relevant lines / symbols | Why implicated |
|---|---|---|
| `templates/base.html` | line 14 preconnect; line 16 parser-blocking Google Fonts stylesheet; line 50 service worker registration | ~21 s blank-screen hang when fonts host is unreachable; pre-existing. |
| `tasks/templates/tasks/dashboard.html` | line 7 `board.css`; line 8 `features.css`; line 480 duplicate SW registration; line 484 non-defer `app.js` | CSS growth and bundle parse/execute before first card paint; duplicate SW registration. |
| `config/settings.py` | `GZipMiddleware` line 61; `CONN_MAX_AGE=600` lines 119-120; `SESSION_SAVE_EVERY_REQUEST=False` line 169; `CACHES` lines 195-205; `EMAIL_TIMEOUT=10` line 249; presence TTL/throttle lines 272-273; `AUTHENTICATION_BACKENDS` lines 150-152; email backend lines 237-258; no custom `PASSWORD_HASHERS` | Gzip/DB/cache/presence perf settings; PBKDF2 1.5M default; potential Resend latency on login alerts. |
| `config/urls.py` | `/accounts/` includes `allauth.urls` | Login flow through allauth. |
| `tasks/views.py` | `_item_label_links` L315, `_item_assignee_links` L336, `_serialize_item` L383, `_active_items` L420, `_serialize_list` L641, `_board_visible_lists` L717, `_serialize_board` L741, `board_detail` L1154, `board_sync` L1490, `item_create` L1951, `item_update_delete` L2070, `item_move` L2336, `search_items` L2657 | N+1/duplicate queries, payload serialization, sync/pin version, per-sibling move updates. |
| `tasks/pin_views.py` | `pin_version_for` L21, `pin_slice` L58, POST `select_for_update().get_or_create` L88-95 | New pin slice; `pin_version_for` adds a query on sync; POST locks/updates version. |
| `tasks/notifications.py` | `record_login_device` L212, `send_login_alert` L355, `user_logged_in` receiver L633-634 | Synchronous unseen-device login alert; potential up-to-10 s provider block in production. |
| `tasks/middleware.py` | `LoginRateLimitMiddleware`, `PresenceMiddleware` | Login throttle cache check; device cookie and presence throttling. |
| `frontend/src/controller.ts` | `selectBoard` L99 (`loadPins` L110), `refresh` L120, `bootstrap` L187 (`loadPins` L217), sync intervals L236-237, `runSyncTick` L522 | Serial board->pins fetch; full refresh after mutations; sync polling. |
| `frontend/src/boardView.ts` | `renderBoard` L949, full `innerHTML` L993, focus restore L1045, `setupSortables` L1052 / new Sortable L1065, drag `onEnd` L1104, `togglePin` L1127, `refresh()` call sites L1112-1467 | Full repaint + Sortable rebuild; good single-card pin path; refresh pattern. |
| `frontend/src/cardView.ts` | `updateCardElement` L19, `outerHTML` replacement L41, focus restore with `preventScroll` L56 | Targeted patch/focus preservation; keep. |
| `frontend/src/drawer.ts` | `NOTES_DEBOUNCE_MS = 650` L38, notes timer L881, blur flush L890, title PATCH on blur | Drawer interaction timing; not a bottleneck. |
| `frontend/src/search.ts` | 220 ms debounce | Search baseline latency; desktop main-thread task grew after redesign. |
| `frontend/src/api.ts` | `pendingLocalRequests` | Sync safeguard; keep. |
| `frontend/src/main.ts` | `renderAll` L32, bootstrap L231 | Scoped render and bootstrap flow. |
| `vercel.json` | `buildCommand`, function `config/wsgi.py` `maxDuration: 60`, `regions: ["iad1"]`, `excludeFiles`, `includeFiles`, cron, immutable headers | Production region/network, caching, deploy steps. |
| `static/js/sw.js` | `CACHE = "todo-shell-v14"`, 12-hex hashed assets cache-first, unhashed network-first, `/accounts/` never cached | Reload/caching behavior; effective for assets. |

### 14.2 Commits

| Commit | Subject | Role |
|---|---|---|
| `d2cffaa` | baseline (`62b3218^`) | Before/after baseline. |
| `62b3218` | style: phase 1 global design foundation and theme refresh | Redesign Phases 1-6 start. |
| `292e4ae` | style: phase 2 application shell redesign | Redesign. |
| `045bdcd` | style: phase 3 corrective board redesign | Redesign. |
| `3e4f9a6` | feat: customizable column and board colors | Interleaved in Phases 1-6 span; payload/CSS growth. |
| `f359e06` | style: restore stacked gold open-count tally | Redesign. |
| `aefb248` | feat: profile pictures, card creator avatars and card covers | Interleaved; board payload/DOM growth. |
| `b8b46cf` | feat: auto-assign card creators on creation | Interleaved; payload growth. |
| `1824881` | chore: bump frontend bundle and service worker cache versions | Cache versioning. |
| `83d4f0b` | feat: polish board interactions and drag-and-drop | Redesign phase 4. |
| `5a53046` | style: phase 5 task drawer redesign | Redesign. |
| `074e3c6` | fix: update service worker cache test expectation | Cache versioning. |
| `282ea42` | style: phase 6 supporting interface redesign | End of Phases 1-6 (`phase6` variant). |
| `43335e8` | feat: responsive mobile kanban with snap columns | Between phase6 and perf. |
| `9566d83` | fix: preserve keyboard focus across card and drawer repaints | Focus safeguard; keep. |
| `2c47fc2` | fix: phase 8 settings title, password toggle and duplicate CSS | Between phase6 and perf. |
| `5b367c7` | perf: parallelise board bootstrap and reduce sync polling | Parallel bootstrap, 4 s -> 10 s, 15 s -> 30 s. |
| `8108826` | perf: gzip responses, pin iad1 and cache versioned static assets immutably | Gzip, iad1, immutable headers. |
| `64a5d67`, `a7bb122` | fix: use regions/glob strings in vercel config | Vercel config fixes. |
| `0d950a1` | perf: cache hashed assets and reduce per-request production work | Hashed SW cache, `CONN_MAX_AGE=600`, session save off, presence throttle. |
| `9a345d3` | fix: polish tablet board layout and keep board menus in viewport | Between perf and Phase 2. |
| `f4cd2ee` | feat: add per-user pin slice with self-scoped sync version | Phase 2 Layer 1. |
| `8514804` | feat: add board preset marker and review toggle | Phase 2 Layer 2. |
| `a061212` | feat: add item approval state gated by team review toggle | Phase 2 Layer 2. |
| `efa6e9a` | feat: add pin affordance and card identity hierarchy | Phase 2 Layer 2; DOM growth. |
| `0ca531e` | feat: add drawer approval controls and specific error copy | Phase 2 Layer 2. |
| `33e6f6f` | feat(layer3): interaction hardening + contract tests | Phase 2 Layer 3; sortable filter, revocation purge. |
| `f54fd18` | feat(layer4): close residual Phase 2 spec items | Phase 2 Layer 4. |
| `d327510` | fix: stop test and demo emails spending Resend quota | Phase 2; email backend change. |
| `a3760c1` | feat(layer5): preset UI | Phase 2 Layer 5. |
| `010379f`, `949f4c3`, `1de4880` | merge commits | Phase 2 merges; `1de4880` is measured HEAD. |
| `e3629cc` | fix: separate preset, workspace and visibility labels in board UI | Current branch, one commit ahead of main; not benchmarked. |

No application files were modified by this investigation. Existing unrelated working-tree changes (`package.json` modified, untracked `.unslop-anything/visits/`, `db.sqlite3-shm`, `db.sqlite3-wal`) were left untouched.

---

## 15. Unknowns, Blockers, and Limitations

1. **No local PostgreSQL and no production database access.** All backend profiling ran on SQLite. Query counts and payload bytes are comparable, but wall times, query plans, connection latency, and cold-start behavior against the production database are unknown. The high query counts (40-45 board detail, 32-37 sync, 22-27 boards/move) could be more costly in production than local SQLite suggests.
2. **Production write operations were not measured.** Create, edit, drag/drop, and pin were measured only locally to avoid mutating demo data. Production mutation latency (likely 4 serial round trips) is an extrapolation and must be measured on a safe staging/demo account.
3. **Google Fonts unreachable from this environment.** The production read-only benchmark blocked Google Fonts, so production numbers understate the font cost for users with slow-but-reachable fonts and exclude the ~21 s hang for users where the host blackholes. The fonts-allowed experiment was run on baseline locally and probed once on production; `fonts-head.json` was not produced, and the incomplete `fonts-head.log` was not used. The blocking `<link>` is present in head's `base.html`, so the mechanism is unchanged.
4. **Production Resend email latency unknown.** Local login profiling used the `locmem` email backend. Production `send_login_alert` on an unseen device uses Resend with `EMAIL_TIMEOUT=10`; the actual provider latency and whether it affects the measured production login flow were not isolated. Risk only, not a measured finding.
5. **Vercel region causality is a hypothesis.** Observed `X-Vercel-Id` values were `lhr1::iad1::...`, indicating a London edge routing to US East (`iad1`). Primary user geography is unknown; if users are in the US, the current pin may be appropriate and the latency observed from this test location is not representative.
6. **Small sample sizes.** Local n=5 per operation/viewport (some n=4 due to one harness timeout in phase6 create_card at 1280 and one in head edit_title at 375); production n=3 per viewport. p95 is coarse (near max). No statistical significance testing or confidence intervals were computed.
7. **Environment differences.** Local uses Django `runserver` + SQLite on a developer machine; production uses Vercel serverless + managed DB + service worker. Local browser is system Edge v146; no Firefox/Safari coverage. Mobile is emulated 375x667 at DPR 2, not a physical device.
8. **Production idle sync not measured.** Idle sync experiment covered baseline and head locally only (35 s desktop). Production serverless invocation cost per poll and mobile battery/data impact are inferred, not measured.
9. **Service worker resource timing.** In production `transferSize` is 0 under the service worker; encoded/decoded body sizes were used. The browser-observed `Cache-Control: public, max-age=0, must-revalidate` on HTML/API differs from direct curl's `private, no-cache, no-store`; this should be verified before making caching decisions.
10. **Current branch HEAD `e3629cc` not benchmarked.** It is one commit ahead of measured `1de4880` and changes board/sidebar/CSS/dashboard labels; production assets match `1de4880`. Re-run after merging if the delta is non-trivial.
11. **No load/concurrency testing.** All measurements are single-user. Multi-user presence, sync contention, DB locking on `select_for_update` pin writes, and serverless concurrency were not tested.
12. **Email/notification and audit/analytics paths.** Production analytics, notification, and avatar storage paths were not profiled beyond observed request timings; the production search avatar refetch cause is inferred from the resource trace.

---

*End of report. Read-only investigation; no application changes made. Awaiting architect sign-off before any remediation.*

