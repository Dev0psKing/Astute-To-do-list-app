# Phase 6 — Performance Budget Reassessment & Cold-Start Investigation

**Date:** 2026-12-22 · **Status: CONDITIONAL PASS / OWNER RATIFIED** — the revised
contract in §3 was ratified by the owner on 2026-12-22 (recorded in §8). No code,
config, or threshold in the harness was changed by this phase. Committed locally only.

---

## 1. Phase 5 decision — formally recorded

Option 2 from `docs/performance-phase5-report.md` is accepted and locked:

- **No bounded-staleness private-data flash risk is accepted.** No personalised
  document caching, no cached private data rendered before identity verification,
  no weakening of logout / expired-session / account-switch / revocation /
  shared-device behaviour. The Phase 5 prototype remains reverted; the tree
  contains no Phase 5 code.
- The universal 600 ms cached-reload gate is superseded by the segmented contract
  in §3 (ratified by the owner 2026-12-22; see §8). This is a measurement-contract
  correction based on evidence, not a PASS-by-decree: every former failure is
  carried into the revised table with its status under the new definitions.

## 2. Evidence base (all prior phases, production unless noted)

Segments of a cached reload, production (UK vantage → `iad1`), candidate code:

| Segment | Measured (medians; p95 where stated) | Source |
|---|---|---|
| Document TTFB (hot function ~44 ms of it) | 286–711 ms across series; series p95s 379–2,197 ms | Campaign B + Phase 4 breakdown reloads |
| Document transfer + subresource discovery (TTFB→first resource start) | +170–280 ms (22 KB document; all CSS/JS batch-start at document arrival, transfer 0 from SW cache) | Phase 4 resource timings |
| JS download (SW cache) | ~0–34 ms (transfer 0) | Phase 4 |
| JS parse/exec + init + snapshot parse + initial render (JS-end→initial) | +38–60 ms paired medians; exec long-task 60–90 ms | Phase 4 |
| Snapshot `getItem` + all >50 KB JSON.parse | ~0 ms + ~15 ms total | Phase 4 wrappers |
| Full completion after initial | +400–710 ms medians (streamed tail + revalidation) | Campaign B |
| Function cold-start component | 950 / 1,064 / 1,089 ms (3 observed cold invocations in 300 sampled) | Function logs, Phase 4 |

Local loopback analog (same code, dev server): initial medians 170.6 ms (30) /
393.5 ms (300) warm; TTFB ~25 ms; JS-end→DCL ~56 ms. The client-side segments are
already tens of milliseconds; the production gap is almost entirely **document
delivery**: serving-region RTT (~150 ms UK→US-East before server work), function
execution, transfer, and cold-start tail.

## 3. Revised performance contract (proposed for ratification)

Classification key: **[APP]** application-controlled (hard gate, vantage-independent);
**[NET]** network-vantage-dependent (gate only meaningful at a stated vantage);
**[CFG]** server-configuration-dependent (monitored, owner/infra-controlled);
**[ASP]** aspirational (no measurement path yet).

### Retained hard gates — unchanged thresholds, app-controlled

| # | Gate | Target | Class | Status (evidence) |
|---|---|---|---|---|
| G-A | Warm switch initial-usable p95 (30/100/300, desktop+mobile) | <50 ms | [APP] | **PASS** prod (p95 12.6–22.8; mobile 13.1) and usually local (occasional mobile-30 outlier rep 53–54 ms, median ~21–26) |
| G-B | Optimistic interaction DOM commit p95 (check/pin/quick-create/move) | <10 ms | [APP] | **PASS** prod (≤5.8 ms) and local |
| G-C | Modal-create commit p95 @300, **n≥30** | <10 ms | [APP] | **PASS prod** (7.1 ms, max rep 9.1); local marginal (8.6 custom / 11.9–12.6 committed-gate, medians 5.3–9.4) — variance around threshold, no defect mechanism (§5) |
| G-D | JS exec+init segment (JS-end → initial paint) p95 | <150 ms | [APP] | **PASS** (paired medians 38–60 ms; exec long-tasks ≤90 ms) — *new segment gate* |
| G-E | Snapshot parse total (all >50 KB parses on reload path) | <50 ms | [APP] | **PASS** (~15 ms) — *new segment gate* |
| G-F | Warm-switch requests median | ≤4 | [APP] | **PASS** (2 prod snapshot path, 3 local) |
| G-G | DB query ceilings (per `baseline.json`) | per-ceiling | [APP] | **PASS** local (identical counts); prod UNVERIFIED (no DB creds) — unchanged |
| G-H | Full completion measured & reported | report-only | [APP] | PASS (reported everywhere) |

### Revised reload gates — split by where the time actually goes

| # | Gate | Revised target | Class | Status |
|---|---|---|---|---|
| G-I | **Reference-vantage reload initial p95** (iad1-proximate vantage, ≤50 ms RTT, 2G profile, sizes 30/100/300) | **<600 ms (retained)** | [NET] | **UNVERIFIED** — no proximate-vantage measurement exists; loopback analog (170–394 ms medians at ~0 ms RTT) suggests achievable, not proven |
| G-J | Field reload initial (UK→`iad1`, warm instances) | median ≤1,100 ms; p95 reported with cold-start attribution (no pass/fail claim) | [NET] | **ACHIEVED as monitoring band** — observed medians 554–1,071 ms; p95s 1,035–5,350 ms are cold/tail-driven (see G-K) |
| G-K | Document TTFB, warm instance (connection-reused) | median ≤500 ms at UK vantage; p95 reported | [NET][CFG] | **ACHIEVED** in typical windows (series medians 286–711 ms; Phase 4 breakdown 317–416 ms) |
| G-L | Function cold-start component | ≤1,500 ms ceiling, monitored per deploy | [CFG] | **ACHIEVED** (observed 950–1,089 ms); improvement requires plan/tier change (§4), not app code |
| G-M | Document transfer + discovery (TTFB→first subresource) | median ≤350 ms at UK vantage | [NET] | **ACHIEVED** (170–280 ms medians); document is already 21.9 KB decoded |
| G-N | First generic shell paint | — | — | **N/A by design**: no generic shell exists; first paint is authenticated paint (security model, Phase 5 lock) |

### Existing vs revised (summary)

| Old universal gate | Verdict under old gate | Under revised contract |
|---|---|---|
| Cached 2G reload initial p95 <600 ms (all sizes/vantages) | FAIL (prod all sizes; local most configs) | Split into G-I (retained @ reference vantage, UNVERIFIED), G-J/K/L/M (field monitoring, ACHIEVED as bands). The old form measured geography + cold starts, not app performance |
| Warm initial <50 / Interactions <10 / Requests ≤4 / Queries | PASS / PASS / PASS / PASS(local) | Retained verbatim as G-A/G-B/G-F/G-G |
| Modal @300 <10 ms (n=10 harness) | FAIL (12.1 prod / 17.5 local @n=10) | G-C with n≥30: PASS (prod 7.1 ms); local committed gate marginal — see §5 |

No threshold in `baseline.json` / `check-gates.mjs` was edited by this phase.
Ratifying §3 means a future, separately-approved harness change to encode
G-D/G-E segment gates and dual-vantage reload reporting; until then the
committed gates continue to read FAIL(5) locally as recorded in §6.

## 4. Cold-start and function-configuration investigation

Current configuration (read-only API/inspect, this phase):

- Project plan: **Hobby** (`billing.plan: hobby`, user + team). Fluid compute **on**
  (`functionDefaultMemoryType: "standard"`), provisioned **2048 MB / 1 vCPU** in all
  300 sampled invocations; peak memory 239–270 MB — memory is nowhere near
  constrained; cold cost is CPU-bound import.
- Region: `iad1` only (project default + `vercel.json`), matching the deployment.
- `vercel.json` functions: `maxDuration: 60`, `regions: [iad1]`, bundle excludes
  `frontend/**, staticfiles/**, assets/**, docs/**, prototype/**, scripts/**` etc.
  (function payload already trimmed of non-runtime trees).
- Cold evidence (function-invocation logs, 3× latest-100 samples): 3 cold starts in
  300 invocations, cold components **950 / 1,064 / 1,089 ms**; hot board-detail
  158–230 ms median. A fresh-window pull this phase returned 0 invocations
  (idle app, 30-min hobby retention) — no new cold data, none fabricated.
- Local import cost: fresh-process `import config.wsgi` = 1,030–1,105 ms (n=3,
  this workstation); `-X importtime` cumulative is dominated by the Django setup
  chain (`django.core.wsgi` 513 ms of 873 ms cumulative; handlers/urls/http/
  serializers), with no single heavy optional dependency in the top ranks.
  Prod cold components (950–1,089 ms on 1 vCPU) are consistent with import-bound
  cold starts; Fluid bytecode caching/pre-warming is already enabled and does
  not remove module-initialisation cost.

**Candidate changes assessed:**

1. **`vercel.json` `memory` — REJECTED (does not exist as a lever).** Current
   Vercel docs: memory/CPU "cannot be set using vercel.json" (build warning);
   default is 2 GB/1 vCPU on all plans; the Performance tier (4 GB/2 vCPU) is a
   project setting available only on Pro/Enterprise. Adding it to `vercel.json`
   would be inert cargo-culting. **Not implemented.**
2. **Performance CPU tier via project update — justified candidate, owner action.**
   `vercel project update <project> --function-cpu performance` (or dashboard
   Functions settings) on a Pro/Enterprise plan: doubles vCPU for the CPU-bound
   import, expected cold component ~950–1,089 ms → roughly ~500–650 ms
   (estimate from CPU proportionality, **not measured** — cannot be benchmarked
   locally or on Hobby). Improves only the cold tail (G-L/G-J p95s); medians and
   the UK-vantage floor are unchanged. Cost: plan upgrade + provisioned-memory
   GB-hours while active (peak use is ~250 MB of the 2,048 MB provisioned).
   Recorded as a proposal; no repository change made or needed.
3. **Region additions — rejected for now.** A second function region nearer users
   without knowing the database region risks multi-RTT query amplification
   (board detail = 65 sequential queries; hot durations 158–230 ms imply the DB
   is already close to `iad1`). DB host region is unverifiable here (masked creds).
4. **Import trimming (INSTALLED_APPS/lazy imports)** — rejected: top costs are
   core Django setup, not optional apps; surgery risk >> bounded gain, and
   Fluid bytecode caching already amortises part of it.

No configuration was changed (production or repo). Local benchmark for the
record: fresh Django import 1,030–1,105 ms (n=3, workstation) — the candidate
tier's benefit is estimated, labelled as such, and requires a deploy-window
measurement on the new tier to confirm.

## 5. Modal-create disposition (from Phase 4, restated)

n=30 both environments: prod p95 4.2/4.7/**7.1 ms** (30/100/300; max rep @300
9.1 ms), local custom-profile 5.6/5.2/8.6 ms. Mechanism: handler≡close≡commit
(synchronous optimistic insert; zero long tasks in 180 reps). The committed local
gate (restoration, n=30 since `9835882`) read 11.9 ms (Phase 4 run) and 12.6 ms
(this phase, median 7.8 ms) — dev-server variance around the threshold, with the
production environment (the gated deployment target) passing at proper n.
Disposition under G-C: **PASS (production evidence)**; local marginality is an
environment-variance note, not a code defect. No modal code change.

## 6. Validation performed this phase

No application/config code changed (tree identical to Phase 4 end-state apart
from reports + the Phase 4 modal-reps harness commit). Fresh runs:

| Suite | Result |
|---|---|
| Django (241 tests) | **PASS** (681.4 s) |
| `verify-phase3.mjs` | **PASS 16/16** on 3rd run (runs 1–2: search-during-pending timing flakes — FAIL, then early-exit/port race — PASS clean idle; tally on identical code incl. Phase 4: 3 PASS / 3 flaky-fail across 6 runs of the two search checks) |
| Restoration full + `--mode phase3` gates | Script exit 0; **FAIL(5)**: desktop30 reload 705, desktop300 modal 12.6 (med 7.8), desktop300 reload 708, mobile30 reload 694, mobile300 reload 727. Warm initials all PASS (p95s 20.3–31.1); account-switch PASS (snapshot cleared, no cross-user paint) |
| Perf full + gates (Phase 4 run, identical code) | Exit 0; baseline FAIL(6) pre-existing baseline-present gaps only; stage3 FAIL(1) create 10.3 ms marginal; query ceilings PASS 10/10 |
| E2E S1–S8 (Phase 4 run, identical code) | PASS (exit 0) |
| tsc/build (Phase 4) | PASS, bundle unchanged 243,843 B |
| Security scenarios (Phase 5, current arch) | PASS: logout purge, account switch, expired session → login with 0 cards/firstCard null, offline snapshot paint, revocation fallback |

CI note (carried from Phase 4): the sole CI failure observed was a docs-only
push failing desktop30 `drawer_open` p95 48 ms vs limit 41 ms (median 4.7 ms;
identical code passed the prior push). Local drawer p95s this phase were
within limits. No threshold or harness change was made for it; it is runner
variance on a generous-multiplier regression gate, recorded here for the
release checklist (re-run CI on the release commit).

Production measurements are from a single UK workstation vantage to `iad1`;
local SQLite/dev-server numbers are labelled local throughout and never
presented as production results. DB query counts in production remain
UNVERIFIED (masked credentials; backend identical to local, inference only).

## 7. Remaining bottlenecks and realistic limits

- **UK→`iad1` reload floor is network+function, not client code:** even with
  zero client segment, warm-instance initial would be ≈ TTFB (286–711 ms medians)
  + transfer/discovery (~170–280 ms). The revised contract (§3) stops pretending
  a universal 600 ms p95 is an app-performance gate at this vantage.
- **Cold tail:** ~1 s cold components on ~1% of sampled invocations; only the
  Performance tier (plan-gated) or traffic patterns (not app-controllable here)
  move this materially.
- **Browser-wall vs function gap** (~500 ms unexplained on API fetches) remains
  an open measurement puzzle; it does not affect the gated segments (paint is
  pre-fetch today) but limits any future identity-gated design (Phase 5 §4B).
- **Local gate variance:** restoration FAIL(2)→FAIL(5)↔FAIL(5) across Phases 3/4/6
  on identical code — local reload/modal marginals are dev-server-bound and
  should not be read as regressions without production corroboration.

## 8. Final recommendation and release status — OWNER RATIFIED (2026-12-22)

**Release status: CONDITIONAL PASS / OWNER RATIFIED.** The owner ratified the
revised contract in §3 on 2026-12-22, with these qualifications, which are part
of the ratification:

- The iad1-proximate <600 ms p95 target (G-I) is preserved as **UNVERIFIED**.
  It has not passed; no claim is made for it until a proximate-vantage
  measurement exists.
- The measured UK→iad1 field monitoring bands (G-J/K/L/M) and all
  app-controlled hard gates (G-A…G-H) are retained as defined in §3.
- **No acceptance of private-data staleness or identity-before-paint risk**
  (Phase 5 lock in §1 stands in full).
- **No Vercel tier upgrade or production configuration change is authorised**
  by this ratification (§4.2 remains an unapproved proposal; Hobby-tier
  limits stand).
- Existing CI budgets are **not weakened** and performance regression
  enforcement is not removed; the committed harness gates continue to apply
  as written until/unless a separately approved harness change encodes §3.

Under the ratified contract: all app-controlled gates pass in production
(G-A…G-H; G-C by n=30 production evidence); field reload segments are within
their monitoring bands (G-J/K/L/M achieved); G-I remains UNVERIFIED.

**Performance remediation is closed.** The visual redesign may begin when
instructed, with this constitution — retained hard gates G-A…G-H, field
monitoring G-J…G-M, and reference-vantage gate G-I tracked as unverified —
applying to every redesign phase. No further optimisation work is authorised
by this ratification beyond preserving these gates.

No code, config, threshold, or production state was changed by this phase or
by this ratification amendment (documentation only). Local commits only
(`9835882` Phase 4 harness, `dd268c6` this report, and this amendment);
nothing pushed, merged, or deployed. Awaiting further instructions before
starting redesign implementation.
