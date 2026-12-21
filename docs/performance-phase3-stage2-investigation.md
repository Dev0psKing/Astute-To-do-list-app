# Phase 3 Stage 2 — Controlled Performance Investigation

**Date:** 2026-12-21 · **Status: BLOCKED** on target-environment access (exact prerequisites in §6).
No deployment was triggered, nothing was pushed, no production data was touched, no credentials were
used or read beyond variable *names*, and no thresholds were changed. Public unauthenticated GETs only.

## 1. Executive disposition

| Question | Answer |
|---|---|
| Baseline vs Phase 3 revisions identified? | **Yes** — baseline `305cc39` (origin/main, proven deployed, §2); Phase 3 app code `25ee3dd` |
| Staging A/B executed? | **No — BLOCKED.** No staging environment is configured, reachable, or credentialed from this environment (§3) |
| B1 (desktop/300 reload <600 ms) | **Remains FAIL/BLOCKED.** Local median passes (480 ms); target-environment disposition impossible without access. One new prod datapoint raises a region-latency question (§5) |
| B2 (modal-create strict p95 <10 ms @300) | **Locally PASS at proper sample size** (n=30: p95 9.6 ms). Target-environment confirmation still required (§5) |
| Release recommendation | **Remain blocked.** Do not release until §6 prerequisites clear and the matrix is run in the target environment |

## 2. Exact revisions compared

- **Baseline (production): `305cc39`** — `origin/main` tip (`docs: add Phase 1 performance report` on
  `e9e8683`/`062ab6f`). Deployed-revision proof (read-only): production serves
  `/static/js/app.d2ad9d571c18.js?v=gate7` with `Content-Length: 233139`, byte-size identical to a
  local esbuild bundle of `305cc39` (MD5 prefix `d2ad9d571c18` matches Django's manifest hash);
  the Phase 3 bundle hash (`d85025385894`, 243,843 bytes, built from `25ee3dd`) returns 404.
  Deployment path per `vercel.json`: merge/push to `main` triggers the Vercel production build.
- **Phase 3: `25ee3dd`** (app code; `be9b919`/`a8ba548` are docs-only).
- Local reference results (already committed): baseline subset `results-phase3-baseline.json`
  (pre-change code, desktop/300: warm full 98.5/120.9 ms, reload 850/935 ms) vs Phase 3 full matrix
  `results-phase3-final.json`. Same-machine local A/B therefore exists for desktop/300; the missing
  evidence is the *target environment* (Vercel iad1 + Postgres + real asset serving), which is the
  entire point of B1.

## 3. Environment & access audit (why staging A/B could not run)

| Requirement | Finding (evidence) |
|---|---|
| Configured staging environment | **None found.** No staging URL/config in repo (grep across md/json/yml/py); prior phases record the same gap (`docs/build-plan.md`: "staging access remains unavailable", "staging PostgreSQL validation still pending"; `docs/redesign-audit-2026-12-21.md`: staging listed under Blocked) |
| Isolation of staging from prod data | **Cannot be confirmed.** `config/settings.py` notes preview runtimes still use the configured `DATABASE_URL`; `vercel.json` `buildCommand` runs `collectstatic && createcachetable && migrate` on every build — a preview deploy pointed at the production database would migrate it. Env-var scoping per Vercel environment is dashboard-side and unverifiable from here |
| Deployment mechanism | Vercel Git integration (push/PR → preview/production builds) or CLI upload (`vercel deploy`). Pushing is forbidden this turn; CLI needs auth (below). **No deploy was triggered** |
| CLI / credentials in this environment | `vercel` CLI present only in npx cache; **no credentials anywhere** (no `VERCEL_TOKEN`/org/project env vars, no `~/.vercel`/AppData credentials file, no `gh` CLI, no `GH_TOKEN`). `vercel whoami`/deploy would fail auth |
| Production DB file in tree | `.vercel/.env.production.local` (dated 2026-12-17, gitignored — verified via `git check-ignore`) contains production variable *names* incl. `DATABASE_URL`, `SECRET_KEY`, `VERCEL_OIDC_TOKEN`. **Values were not read or used.** Hygiene: owner should confirm this local secrets copy is expected and consider removing/rotating it; it is not a Phase 3 artifact |
| Test accounts/boards in target env | **None available.** Prior record: "no production test credentials available" (`docs/build-plan.md`). Local perf accounts exist only in throwaway test DBs. No authenticated target-env run was possible, and none was attempted against production |

## 4. What was run (read-only, target environment)

Unauthenticated public probes only, from this machine (London-edge → `iad1` function region):

- `GET /` → 302 to login; login document (10,768 bytes) `X-Vercel-Cache: MISS`, **no `Server-Timing`
  header** (instrumentation gap confirmed).
- Login document TTFB (curl, fresh connection per rep, n=5): **589–716 ms** (total 606–729 ms).
  Caveats: unauthenticated login render ≠ dashboard/board-API path; single vantage point; curl
  connection/TLS overhead included. Not a B1 measurement — a signal that document delivery from this
  vantage is already close to the whole 600 ms reload budget before JS/API/render, which must be
  resolved with browser-based target-env runs (and possibly region placement), not speculation.
- Static asset: hashed `app.js` served `Cache-Control: public, max-age=31536000, immutable`,
  `X-Vercel-Cache: HIT` — asset delivery itself is CDN-cached; the uncached part is the document/API functions.

## 5. B1 / B2 dispositions

**B1 — desktop/300 cached reload (target <600 ms p95): FAIL remains, disposition BLOCKED.**
Local full-matrix evidence stands (median 480 ms PASS, p95 708 ms = max of 5, reps
434/468/480/538/708; profiling attributes variance to local dev-server delivery, app-side paint ~10–15 ms).
New prod datapoint (login TTFB ~0.6 s from this vantage) means the end-to-end budget may be
unreachable from some geographies to the single `iad1` region regardless of client rendering — but
that is a hypothesis requiring the §3-matrix browser runs against authenticated board data.
No pass is claimed; no exception is enacted (proposal template in §7 only).

**B2 — modal-create strict p95 @300 (target <10 ms): local evidence now PASS at n=30.**
Focused re-profile (same sync-first/MO methodology, desktop/300, local server):
median **6.1 ms**, p95 **9.6 ms**, max 12.5 ms (1/30), ack median 52.9 ms, requests 1/rep, 0 long tasks, 0 errors.
The committed n=10 gate's 17.5 ms p95 was two-rep outlier sensitivity (p95 of 10 ≈ 2nd-worst).
Disposition: the *mechanism* is within budget locally; formal closure still needs a target-environment
run with n≥30 modal reps (harness rep-count increase is proposed in §7 as separate approved work —
not implemented here). Slower user devices remain a residual risk no local run can exclude.

**Full release-gate status** (unchanged thresholds, full local matrix): warm-initial PASS all configs;
reload PASS except desktop/300 p95 (B1); modal PASS at 30/100, B2 as above; stage-3 interactions PASS;
CI subsets PASS; S1–S8/Django/queries PASS. Release remains **BLOCKED** per readiness review.

## 6. Exact prerequisites to unblock Stage 2 execution

1. **Owner provides Vercel access path:** either a scoped `VERCEL_TOKEN` for this project, or runs
   `vercel login` interactively on this machine — plus confirmation of project/org linkage (`.vercel/` already linked).
2. **Isolation confirmed in Vercel dashboard:** a Preview/Staging environment whose `DATABASE_URL`
   points to a *separate* PostgreSQL database (not production), verified by env-scope inspection —
   mandatory because `buildCommand` runs `migrate` against whatever DB the environment uses.
3. **Approval to trigger two staging/preview deployments** (baseline `305cc39`, then Phase 3 `25ee3dd`)
   via CLI upload or Git preview — requested here explicitly; not triggered without it.
4. **Test account + seeded boards** in staging: one account, boards at 30/100/300 cards with synthetic
   titles (seed shape as `tests-perf/seed_perf.py`), plus a second account for isolation checks.
5. **Read-only hosting logs access** (function duration/cold-start) or acceptance that server time
   will be derived from browser timings only (TTFB minus network RTT bounds).
6. **Optional but recommended:** approval for the future-instrumentation items (`Server-Timing` header)
   as a separate code change after the investigation, not before.

Deployment mechanism, for the approval above: `vercel deploy` from this tree uploads local files
(no git push required) and runs the `vercel.json` build (`npm ci && npm run build && collectstatic &&
createcachetable && migrate`) in the target environment; each revision gets a unique preview URL on
the same network path as production. That is the only route to a like-for-like A/B without touching
production or pushing branches.

## 7. Exception proposal (separated from implementation — not enacted)

If, after §6 runs, desktop/300 reload p95 lands in ~600–750 ms with median <600 ms, the constitution
exception to file would be: *rationale* (region latency to `iad1` dominates; client initial paint
measured at ~10–15 ms locally and X ms in target env), *measured impact* (full distribution table),
*scope* (desktop/300 reload p95 only; all other budgets unchanged), *expiry* (next production release
or 90 days, whichever first), *review point* (region-placement or asset-delivery change), *linked
evidence* (Stage 2 results JSON + this report). No exception is requested today — there is not yet
target-environment evidence to attach to one. Likewise B2 needs no exception if the n≥30 target run passes
at <10 ms p95; if it fails there, file the same template with the modal-path profile.

## 8. Recommendation

**Remain blocked.** Next action is the owner's, in order: (1) grant/verify items 1–2 in §6,
(2) approve item 3's two staging deploys, (3) provide item 4's test account/boards (or approve seeding
them in staging). On completion of those, the full §3 matrix from
`docs/performance-production-investigation-plan.md` runs unchanged against both revisions and B1/B2
are dispositioned on evidence. Until then: no release, no threshold changes, no further optimisation
work guessed from local numbers.
