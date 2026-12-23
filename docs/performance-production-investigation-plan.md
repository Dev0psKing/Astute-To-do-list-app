# Production Performance Investigation Plan (read-only)

**Date:** 2026-12-21 · **Status:** plan only - no production measurements were taken for this document,
no production code/data was touched, and nothing here authorises a deploy. Companion to
`docs/performance-phase3-report.md` (local results) and
`docs/performance-phase3-release-readiness.md` (blockers B1/B2).

## 1. Purpose and principles

Local Phase 3 results prove the *client rendering* work (warm initial p95 13–24 ms at 300 cards) but
cannot prove the cached-reload number end-to-end, because locally the wall is dominated by the
single-process Django dev server, SQLite, and network-first unhashed assets - none of which resemble
production (Vercel serverless + Postgres + SW-cached hashed assets). This plan separates, with
measurements rather than inference:

- **browser time** (script execution, render, layout/paint, long tasks),
- **network time** (latency rounds, throttled transfer, cache hits/misses),
- **hosting/serverless time** (TTFB, function duration, cold starts),
- **database time** (query counts and duration per endpoint),

for cold load, cached reload, board switching, and (only where authorised) mutating interactions.

Principles: (1) read-only by default - GETs and browser timings only; (2) no fabricated or inferred
causes - every claim tied to a recorded timing/size/count; (3) same thresholds as local
(50 ms warm-initial / 600 ms reload-initial / interaction budgets from `tests-perf/baseline.json`),
same statistics (median/p95/max, n≥20 warm reps per destination, n≥5–7 reload reps per config);
(4) synthetic titles only (`PerfCard …`-style) in any test data, recorded timings/sizes only - never
real card contents in telemetry or reports.

## 2. Authorisation gates (must clear before any run)

| Gate | Needed for |
|---|---|
| G1 Owner approval of this plan + target environment (staging preferred, else production) | Any authenticated run |
| G2 Dedicated test account + test workspace/boards at 30/100/300 cards (created in staging, or explicitly approved sacrificial boards in production) | Exact-size boards; mutating ops (check/pin/create/move) |
| G3 Explicit approval for mutations + cleanup procedure (uncheck/unpin/delete-created, restore order) | Interactive-op measurements in the target environment |
| G4 Read-only access to hosting logs (function duration/cold-start) and permission to run the GET-only query probe | Server/DB attribution |

If G2/G3 are unavailable, run the read-only subset (§5.1) on whatever board sizes exist, record the
*actual* card counts read from API payloads, and label mutation-op criteria "not measured in target
environment" - never substitute local numbers silently.

## 3. Measurement matrix

Environments (in preference order): **(A) staging with Phase 3 deployed** for a true before/after
(current production code vs Phase 3 on identical hosting), then **(B) production read-only**
observation of the currently deployed code for waterfall/TTFB baselines. Local results remain the
Phase 3 reference; A/B staging is the only like-for-like comparison.

| Scenario | Sizes | Viewports | Network | Reps |
|---|---|---|---|---|
| Cold initial load (fresh profile, SW+snapshot cleared) | 30/100/300 | desktop, mobile | unthrottled + 2G | ≥5 each |
| Cached reload (SW warm ∪ snapshot present; variants: snapshot absent, shared-device on) | 30/100/300 | desktop, mobile | 2G (150 ms, 400 kbps) + unthrottled | ≥5 (300: ≥7) |
| Warm board switch (snapshot primed) + cold switch | 30/100/300 destinations | desktop, mobile | unthrottled | ≥20 per destination |
| Check / pin / create (quick-add + modal) / move (keyboard + drag) | 30/300 | desktop (+mobile/30) | unthrottled | ≥20 core ops, ≥10 create/move |
| Search filter + search results; drawer open | 300 (+30) | desktop | unthrottled | ≥10 |
| Idle sync 32 s window | 30 | desktop | unthrottled | 1–2 windows |
| Server/DB probe (GETs only): boards list, workspaces, board detail @30/300, sync-unchanged, pins, search | - | - | - | median of ≥5 each |

## 4. Browser-side protocol (per scenario)

Reuse the local methodology exactly (sync-check in handler task first, MutationObserver fallback,
**no rAF polling** for commit certification) so numbers are comparable:

1. **Navigation/Resource Timing** per load: document `responseEnd`/TTFB, each CSS/JS/font
   `startTime→responseEnd`, `transferSize`/`encodedBodySize`, cache source (SW vs network, via
   `nextHopProtocol`/timing fields where available), plus DOMContentLoaded and FCP/LCP paint entries.
   This splits waterfall latency from transfer from execution.
2. **App marks:** observe `#board[data-render-state]` transitions (`initial`→`complete`) and card
   counts with a MutationObserver injected before app scripts (Playwright `addInitScript`), giving
   initial-usable vs full-completion timestamps on the performance timeline - no app code change.
3. **Commit timings** for switch/check/pin/create/move via the same in-page measure helpers as
   `tests-perf/perf.spec.mjs` (`__perfMeasure`) and `restoration.spec.mjs` (`__perfMeasureSwitch`),
   pointed at the target base URL with an authenticated storage state (cookies from a normal login;
   never script credentials into shared logs).
4. **Long tasks / layout shift / event timing:** `PerformanceObserver` for `longtask`,
   `layout-shift` (session-window CLS), and `event` (INP candidates around interactions), recorded
   per op window exactly as the local harness does.
5. **Network attribution:** CDP `Network.emulateNetworkConditions` profiles (none / 2G / Slow-4G)
   plus the harness request log deltas per op (counts + URLs + encoded sizes). Compare throttled vs
   unthrottled reload walls to separate latency rounds from transfer time.
6. Record per rep: browser name/version, viewport/DPR, SW registered/active, snapshot present,
   board revision equality on revalidation (unchanged vs changed repaint), and any errors.

## 5. Server / hosting / database attribution

1. **Hosting logs (read-only, G4):** per-request function duration, cold-start flag, and wall time for
   document, board-detail, sync, pins, and search endpoints, joined to browser reps by timestamp.
   Report server duration vs TTFB vs transfer separately; flag cold starts instead of averaging them in.
2. **Database (GET-only probe):** adapt `tests-perf/query_probe.py` to the target with an authenticated
   *read-only* session, restricted to GET endpoints (boards list, board detail, sync-unchanged, pins,
   search). Record query count + total DB time per endpoint against the existing ceilings
   (`baseline.json:queryCeilings`). No writes, no `manage.py test`, no shell access assumed.
3. **Payload sizes:** encoded bytes per endpoint from Resource Timing (board detail @300 was ~160 KB
   locally) and asset sizes/cache headers for CSS/JS/fonts, hashed vs `?v=` unhashed, SW hit rates.
4. **Auth cost:** session/CSRF overhead is inside measured TTFB; if logs permit, split middleware vs
   view duration, otherwise report TTFB as a single attributed bucket - do not guess a split.

## 6. Data sources

**Available today (no code change):** Performance/Navigation/Resource Timing APIs;
`#board[data-render-state]`; Playwright/CDP network + console capture; existing harnesses
(`perf.spec.mjs`, `restoration.spec.mjs`) once pointed at the target with storage-state auth;
hosting platform logs; GET-only query probe; Django query ceilings in `baseline.json`.

**Proposed future instrumentation (requires separate approval + code change - not part of this
read-only plan):** `Server-Timing` response headers (app/db/cache breakdown per request), a
privacy-safe RUM beacon for field p75s (timings + sizes only, no content), and Vercel Analytics/
Speed Insights if not already enabled. Until approved, rely on synthetic runs + platform logs only.

## 7. Execution sequence

0. **Preflight:** confirm G1–G4, freeze target commit/environment, record deployed Phase 3 or
   pre-Phase-3 status, prepare test boards (staging/test account only), verify harness BASE/auth plumbing locally.
1. **Staging A/B (preferred):** deploy current production commit and Phase 3 to staging in turn
   (separate deployment approval), run §3 matrix on each, diff initial/full/reload distributions.
2. **Production read-only (if staging unavailable):** run §5.1 subset only - cold/cached reload
   timings, warm switch initial/full on existing boards, idle sync, GET probe. Label results
   "pre-Phase-3 production baseline", not a Phase 3 measurement.
3. **Analysis:** layer attribution table per scenario (browser exec/render vs network vs server vs DB),
   gate application with `--mode phase3` against the produced JSON, explicit PASS/FAIL per criterion.
4. **Disposition:** update the readiness report - B1 closes only on measured p95 <600 ms in the target
   environment or a written exception (rationale, measured impact, approver, expiry/review date,
   link to change). Same for B2 (modal-create), which additionally needs the modal path profiled on a
   quiet machine before any exception is credible.

## 8. Risks and guardrails

- No load/stress testing in production; synthetic reps are human-scale (≤ a few hundred requests total).
- Mutation ops only per G3 on sacrificial boards, with counts verified before/after and cleanup logged.
- Stop immediately on elevated error rates or unexpected data exposure; recordings contain timings,
  sizes, synthetic titles, and board IDs only.
- Results JSON keeps the local schema (`configs[].warmSwitch.initialMs/commitMs`,
  `reload2g.initialUsableWallMs`, ops with commit/requests/longtasks) so `check-gates.mjs` runs unmodified.

## 9. Recommended next phase (justified by evidence)

**Phase 4 = production/staging performance investigation per this plan, then a release decision.**
Justification: every remaining blocker is an *environment* question, not a code question - locally the
client render is 10–50 ms to first card and warm initial passes with 2–4× margin, while reload
variance tracks dev-server asset delivery (45–318 ms swings) that production hosting does not share.
Spending effort on further client optimisation before measuring the real waterfall would be guessing.
Only after staging/production numbers disposition B1/B2 should Phase 3 be released (or excepted in
writing), after which the visual redesign may start with these gates permanently in CI.
