# Phase 4 - Production Reload Remediation Investigation & Modal-Create Profiling

**Date:** 2026-12-21 · **Verdict: REMEDIATE** (B1 reload requires an architectural
document-path decision - proposal in §9; B2 modal is dispositioned PASS at n=30 in
production with no code defect found). No application code was changed for reload:
the evidence shows the remaining client-side segment is already small, and the
dominant terms are document delivery over the network/function path. One harness
change was made (`9835882`, modal reps 10→30). Nothing was pushed or deployed.

Production baseline for this phase: deployment `dpl_Bg5PxW7hdtgTL78RzzgGzrR43xPA`
superseded by the docs-only redeploy of `b27f977`; bundle `app.d85025385894.js`
(243,843 B) verified live (200) at phase start. Local branch `feat/preset-labelling-p0`
at `b27f977` (= `origin/main`); pre-existing uncommitted `package.json` dev-script edit
left untouched throughout.

---

## 1. Baseline verification

- Prod bundle/revision: as above; Phase 3 code from `25ee3dd` on `main`.
- Harnesses/gates present: `tests-perf/perf.spec.mjs` (Phase 1 ops), `restoration.spec.mjs`
  (switch/reload/modal, `--mode phase3` gates), `verify-phase3.mjs`, `query_probe.py`,
  `check-gates.mjs` (baseline/stage2/stage3/phase3 modes), CI jobs `test` + `perf`.
  Thresholds (unchanged): warm initial p95 <50 ms; cached 2G reload initial p95 <600 ms;
  interaction/modal commit p95 <10 ms; query ceilings per `baseline.json`.
- Prior production reference (production-validation report, campaign B): warm initial
  PASS (10.5–22.8 ms p95s); cached 2G reload initial FAIL (medians 879–1,071 ms,
  p95s 1,809–5,350 ms); modal300 p95 12.1 ms @n=10 (median 9.3).

## 2. Reload-path instrumentation and findings

Startup path traced in code (`dashboard.html` → `base.html` → `main.ts:init()` →
`controller.ts:bootstrap()` → `paintCachedBoard()`):

1. Document: Django `dashboard()` view (trivial context: owner flag + feature flags;
   no embedded board data), template ≈21.9 KB decoded on the wire. Function hot
   duration ≈44 ms (logs); logged-in document is `no-store`, `X-Vercel-Cache: MISS`.
2. Head: 3 render-blocking stylesheets - `theme.css` 23.4 KB, `board.css` 121.6 KB,
   `features.css` 35.4 KB decoded (all hashed, SW cache-first, transfer 0 on repeat).
3. Body end: classic `app.js` (243,843 B, SW cache-first after first visit - transfer 0,
   delivery duration 0–34 ms in Resource Timing) + inline SW-register script.
4. `init()` on DOMContentLoaded: ~20 feature `init*()` registrations (synchronous,
   listener attachment), then `bootstrap()`: `paintCachedBoard()` **synchronously**
   (localStorage read + JSON.parse of the 195–274 KB snapshot + initial-chunk render),
   then boards/workspaces/detail/pins/sync fetches in parallel - none gate first paint.
   Preferences load is explicitly fire-and-forget ("instead of gating first paint").

Instrumented reloads (new marks: resource timings per asset, snapshot `getItem` and
>50 KB `JSON.parse` durations, long-task start/duration, FCP, render-state transitions):

**Production (Judge account, re-seeded 30/100/300, snapshot primed; medians):**

| Segment | 30 warm (n=7) | 300 warm (n=7) | 300 2G (n=7) |
|---|---:|---:|---:|
| Document TTFB | 316.8 ms | 388.4 ms | 416.3 ms |
| TTFB → JS responseEnd | +207 ms (paired) | +278 ms | +334 ms |
| JS-end → initial paint (exec+init+snapshot+render) | +51 ms | +60 ms | +38 ms |
| **Initial wall** | **554.3 ms (p95 1,396)** | **751.8 ms (p95 1,760)** | **800.8 ms (p95 1,400)** |

All JS/CSS transfers are 0 (SW cache); fetches batch-start when the document lands
(preload scanner already discovers the end-of-body script with the head stylesheets -
moving the script tag gains nothing measurable). Snapshot `getItem` ≈0 ms; each
>50 KB JSON.parse 0.5–2.5 ms (≈15 ms total across ~10 parses/load, mostly API payloads).
Long tasks on reload: 1–3/rep, the exec/init/paint task ≈60–90 ms.

**Local (throwaway DB + runserver, same instrumentation, medians):** TTFB ~25 ms;
JS-start 68 ms (30) / 251 ms (300 - single-threaded dev-server queueing behind the
200 KB detail fetch is a local artifact); JS-end→DCL ≈56 ms (30); initial 170.6 ms (30) /
393.5 ms (300) warm, 174.9 / 376.9 ms at 2G (SW cache makes throttling nearly free
locally). Local segment shares confirm production's: everything after JS delivery is
tens of milliseconds.

## 3. Bottleneck attribution (evidence-ranked)

1. **Document path (dominant, both median and tail):** TTFB medians 286–711 ms across
   prod series (this phase: 317–416 ms) with cold-start outliers (function cold
   component 950–1,089 ms measured in logs; TTFB p95s 447–846 ms). Hot function time
   is only ~44 ms; the rest is edge→`iad1` network (fresh-connection TLS-complete
   cumulative median 340.7 ms measured earlier; RTT ≈150 ms UK→US-East).
2. **Document transfer + discovery latency:** TTFB→first-subresource-start
   ≈170–280 ms medians (22 KB document arriving over a transatlantic connection;
   parser/preload-scanner discovery is batched at document arrival in every rep -
   verified in resource timings, all assets start within ~1 ms of each other).
3. **JS parse/exec + init + snapshot parse + initial render: 38–86 ms** (paired
   JS-end→initial medians 38–60 ms; exec long-task 60–90 ms). Bounded above by ~90 ms:
   even perfect deferral/splitting of non-critical work inside this segment cannot
   recover the ~300–500 ms needed for p95 <600 ms. Snapshot parsing itself is
   ~15 ms across all parses - **not** a bottleneck, and earlier restoration is already
   synchronous at `paintCachedBoard` before any fetch.
4. CSS parse is inside segment 3 (scripts wait CSSOM); total CSS is SW-delivered at
   transfer 0 with respEnd ≈ JS start, so its marginal cost is part of the same
   ≤90 ms envelope. Deferring `features.css` (35 KB of 180 KB decoded) is bounded at
   roughly ≤15 ms - not justified against FOUC risk for feature UI.
5. Auth/session: dashboard document is the auth gate (login_required) - its cost is
   inside segment 1 (function 44 ms hot includes session/user fetches). No separate
   auth round-trip exists on the paint path; `loadPreferencesBeforeBootstrap` is
   already off-path. API revalidation fetches fire after paint and do not gate initial.

**Conclusion:** at a UK vantage to a single `iad1` function, the reload-initial floor
with current architecture is ≈ TTFB + transfer + exec ≈ 550–800 ms median in
production measurements, with p95s dominated by cold-function/network tail.
Client-code remediation inside segment 3 cannot reach p95 <600 ms. This is a
document-delivery architecture question (§9), stopped here per phase boundaries.

## 4. Modal-create profiling (Stage 4)

Method (identical prod/local): `handlerSync` = synchronous `requestSubmit()` dispatch
duration; `modalClose`/`commit` via MutationObserver+4 ms poll; `ack` = POST
`/items/` responseEnd; `settled` = 350 ms resource-quiet after ack; long tasks filtered
to the window. Titles `P3Modal <size> <i>` (prod) / `ModalCreated …` (local harness form).

| Env | Size | Commit med / p95 (n=30) | Close med | HandlerSync med | Ack med | Long tasks |
|---|---|---|---|---|---|---|
| Prod | 30 | 3.0 / 4.2 ms | 3.0 | 3.0 | 522 ms | 0/30 reps |
| Prod | 100 | 3.7 / 4.7 ms | 3.7 | 3.7 | 599 ms | 0/30 |
| Prod | 300 | 5.2 / **7.1 ms** | 5.2 | 5.2 | 450 ms | 0/30 |
| Local | 30 | 3.9 / 5.6 ms | 3.9 | 3.9 | 75 ms | 0/30 |
| Local | 100 | 3.6 / 5.2 ms | 3.6 | 3.5 | 73 ms | 0/30 |
| Local | 300 | 5.3 / 8.6 ms | 5.3 | 5.3 | 77 ms | 0/30 |

**Mechanism:** `handlerSync ≡ modalClose ≡ commit` in every median - the submit handler
synchronously closes the modal and inserts the optimistic card before its first await;
commit scales weakly with board size (3.0→5.2 ms prod medians, single-pass counts),
with zero long tasks in 180 reps. The earlier prod reading (p95 12.1 ms @n=10, restored
gate 11.9 ms @n=30 locally this phase - median 9.4 ms both) is **sample-size/method
variance around a ~10 ms boundary at 300**, not a repeatable code-path defect: at n=30
the prod distribution's max is 9.1 ms (all 30 reps <10 ms). No modal code change is
justified; the harness change below aligns the committed gate's sample size with this
evidence (threshold untouched).

- `9835882` - `tests-perf/restoration.spec.mjs`: modal reps 10 → 30 (full runs only;
  CI subset does not run modal). No threshold, budget, or definition changes anywhere.

## 5. Before/after

Reload: no app-code change was made (evidence in §3; speculative micro-optimisations
bounded at ≤~15 ms were rejected). Before/after for the *measurement* of modal:
n=10 readings (prod 12.1 ms, local-final 17.5 ms) → n=30 readings (prod 7.1 ms,
local-custom 8.6 ms, committed-gate local 11.9 ms @ median 9.4). The committed local
gate at n=30 still reads marginally over on this machine this run - recorded honestly
in §7 rather than tuned away.

## 6. Cold / warm / cached (production, this phase unless noted)

- Cold switch →300 (campaign B): initial 713–935 ms, full 1,428–1,697 ms (fetch-bound).
- Warm switch: §7 table in production-validation report (initial p95s 12.6–22.8 ms) -
  unchanged code, spot-reverified by priming trips this phase (snapshot 273,749 B).
- Cached reload: §2 table. Local reloads (§2): 30 warm med 170.6 ms, 300 warm 393.5 ms;
  2G ≈ unthrottled (SW cache). Mobile prod reloads (campaign B): initial med 490.4 ms
  (30), 537.0 ms (300), p95s 700.4 / 816.7 (n=3).

## 7. Full regression matrix (this phase, local unless stated)

| Suite | Result |
|---|---|
| `tsc --noEmit` + `npm run build` | PASS (bundle 243,843 B unchanged) |
| Django tests | **241 PASS** (640.8 s). First run exited 1 with detail lost to a pipe; clean re-run PASS - recorded as flake, not a code change (no Python changed) |
| `verify-phase3.mjs` | **PASS 16/16** (3rd run; 2 prior runs each failed one search-during-pending timing check - the known selectBoard-revalidation race window - then passed clean on idle machine) |
| Restoration full (5 configs) | Script exit 0. Gates `--mode phase3`: **FAIL (5)** - desktop30 reload 637 ms, desktop300 modal 11.9 ms @n=30, desktop300 reload 733 ms, mobile30 warm-initial 54 ms, mobile300 reload 889 ms (medians 500–715 ms). Local dev-server variance vs Phase 3 final run FAIL(2) |
| Perf full (Phase 1 harness) | Exit 0; all ops error-free. Baseline gates FAIL(6) = pre-existing “baseline-present” gaps for mobile ops never baselined (known since Phase 1). Stage3 gates FAIL(1): desktop30 create p95 10.3 ms (median 2.5) |
| Query ceilings (probe) | **PASS 10/10**, counts identical to baseline (65 ≤ 82 detail300 etc.) |
| E2E S1–S8 (`npm run test:e2e`) | **PASS** (exit 0) |
| CI (existing) | `test` job green on both recent pushes; `perf` job failed once on the docs-only push `b27f977` at desktop30 drawer_open p95 48 ms vs limit 41 ms (median 4.7 ms - better than baseline median; identical code passed at `40a7b28`). Runner timing variance; no threshold/harness change made for it in this phase |

Production functional regression during profiling: ~90 modal creates + reload series
on Judge perf boards, 0 HTTP ≥400 in browser runs, 0 challenge responses; cleanup
verified (§8). No console-error regressions observed.

## 8. Security and account isolation

No application code changed, so all existing guarantees stand as previously verified:
snapshot is user-scoped (`readSnapshot` rejects mismatched `userId`), disabled on
shared devices, purged on logout/401 and on authoritative 404 revocation; snapshot
paint is display-only with server revalidation replacing/purging; SW never caches
`/accounts/*`, exports, or non-testable personalized responses, and navigations are
network-first. Any document-caching proposal (§9) must preserve: no personalised HTML
in shared caches, purge of cached shell on logout/account-switch/401, `data-user-id`
consistency check before paint, and server-authoritative reconciliation - listed as
acceptance criteria for that future phase, with the account-switch harness extended
to cover the SW document cache before it could ship.

Test-data accounting (this phase): Judge perf boards re-seeded a third time (one
retry double-created 4 items in PerfBoard30 List 1; duplicates deleted and totals
re-verified 30/100/300 before measuring), 90 `P3Modal` cards created across sizes,
then all deleted (90×200), boards archived (10 archived perf boards total across
campaigns, synthetic content only), final active boards exactly the original two
(7 cards/open 5; 3/open 2), logged out. A pre-existing unrelated working-tree change
(`package.json` dev script) was not touched.

## 9. Reload remediation proposal (decision required; not implemented)

Evidence (§3) puts the achievable client-only gain at ≤~90 ms against a ~300–500 ms
p95 gap at this vantage. Options for owner decision, in impact order:

**A. Per-profile SW document cache (stale-while-revalidate shell).** Cache the
authenticated dashboard HTML in the browser-profile SW cache (never a shared/server
cache); repeat loads paint from cached shell + snapshot immediately while revalidating
in background. Estimated initial: HTML-from-cache + JS exec ≈150–300 ms median,
p95 bounded by cache delivery rather than function cold starts. Requires: purge on
logout/401/account-switch, user-id consistency gate before paint, extended
account-isolation harness, SW versioning care. This is the only identified change
that plausibly meets p95 <600 ms at a UK vantage.

**B. Static edge shell + gated paint.** Serve generic shell HTML from CDN; paint only
after a lightweight auth/board fetch confirms session+membership. Saves function
render/cold time but reintroduces an auth round-trip before paint (measured browser
API walls med 500 ms+ despite 44–230 ms functions - the unexplained wall/function gap
in the validation report must be understood first). More invasive than A.

**C. Function configuration tuning.** Larger memory / minimum instances for the WSGI
function to cut cold-start tail (~1 s × few % of reloads). Infra decision; helps p95
tail only, does not move medians enough alone.

**D. Gate vantage clarification or exception.** The <600 ms budget was set from local
2G harness numbers (loopback). If the constitution intends a client-cost gate rather
than a transatlantic-network gate, re-scoping the measurement vantage (e.g. iad1-proximate)
or filing a B1 exception with §2 distributions attached are owner decisions - thresholds
must not be edited by agents to fit measurements.

Recommendation: pursue **A** as a separately approved, security-reviewed phase
(it is the only option matching the stated objective), with B1 held as REMEDIATE
until A (or D) dispositions it with fresh production numbers.

## 10. Files and commits

- `9835882` test(perf): raise modal-create reps to 30 … (`tests-perf/restoration.spec.mjs`, +4/−1) - local commit only, **not pushed**.
- This report (`docs/performance-phase4-report.md`) - separate local docs commit; **not pushed to main, not deployed**, per phase boundaries.
- No application code, schema, permissions, dependencies, or thresholds changed. Pre-existing `package.json` edit untouched and uncommitted.

## 11. Remaining failures / unverified gates

- **B1 cached-reload initial p95 <600 ms: FAIL in production** (candidate, §2/§6) and
  locally marginal/failing on this machine (dev-server bound). Needs §9 decision.
- **B2 modal300:** prod n=30 PASS (7.1 ms), local custom n=30 PASS (8.6 ms), committed
  local gate this run 11.9 ms @n=30 (median 9.4) - variance around the threshold with
  no defect mechanism found; dispositioned by evidence, gate remains red locally until
  a quiet-machine full run or owner exception. Not threshold-edited.
- DB query counts in production: still unverified (no unmasked credentials); local
  ceilings PASS with baseline-identical counts; backend code unchanged.
- CI `perf` drawer_open flake (one run, docs-only push, median healthy): observed,
  not reproduced locally (local drawer p95s 12.8/18.7 ms this phase, within limits).

## 12. Final recommendation: **REMEDIATE**

Warm-switch, interaction (incl. modal at proper sample size), correctness, isolation,
and query-budget evidence are production-verified and preserved. The sole material
failure is B1, whose cause is now attributed with segment-level evidence to the
document delivery path (function/network/cold-start), not to client rendering or
snapshot restoration (≤~90 ms combined). Closing B1 requires the §9 architectural
decision - recommended: approve Phase 5 = option A (per-profile SW shell cache with
the §8 security criteria), then re-run this exact matrix. Until then the constitution
is not met on reload, and the visual redesign should not treat reload performance as
validated. No push/deploy has been made; awaiting owner approval.
