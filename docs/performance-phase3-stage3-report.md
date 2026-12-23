# Phase 3 Stage 3 - Controlled Staging A/B Validation

**Date:** 2026-12-21 · **Verdict: REMAIN BLOCKED - mandatory preflight STOP.**
No deployment was triggered, no production data was touched, no thresholds were changed.
Evidence below is from read-only CLI/API listing calls and public probes only; no secret
values were displayed, pulled files containing masked placeholders were deleted immediately.

## 1. Preflight checklist (Stage 3 §2) - evidence

| # | Prerequisite | Verdict | Evidence |
|---|---|---|---|
| 1 | Vercel access via authorised account | **PASS (access exists)** | `vercel whoami` → `beinglegendary`; project `beinglegendarys-projects/astute-to-do-list-app` linked locally (`.vercel/project.json`, gitignored); `vercel ls` / `env ls` succeed read-only. Most recent deployment: Production `dpl_3ExScku7y2dBcwdSJE1gncnuZj4g`, created 2026-12-21 17:56 +0100, aliased to `www.todo.uwabor.me` |
| 2 | Dedicated preview/staging database exists, separate from production | **FAIL - not verified; evidence indicates none** | `vercel env ls` (and per-environment `env ls preview` / `env ls production`) shows a **single** `DATABASE_URL` entry scoped to `Production, Preview` (created 6d ago). Vercel stores differing per-environment values as separate records; one combined row = one shared value. No staging database is configured anywhere in repo or env listing |
| 3 | Exact preview `DATABASE_URL` points to isolated staging DB | **FAIL - cannot be true as configured** | `vercel env pull --environment=preview` and `--environment=production` both return `[SENSITIVE]` masks for Secret-type vars (values are write-only by design), so plaintext comparison is impossible - but the single shared entry (above) plus `config/settings.py:110-111` ("Production and Preview runtimes still use the real DATABASE_URL when it is configured") establish that Preview uses the production database |
| 4 | Build/deploy cannot run migrations against production | **FAIL** | `vercel.json` `buildCommand` unconditionally runs `collectstatic && createcachetable && migrate --noinput`. With the shared Preview `DATABASE_URL` present, preview builds migrate the **production** PostgreSQL (the SQLite fallback in settings only applies when the var is *unset*) |
| 5 | Inspect env precedence without exposing secrets | **PASS (inspected)** | `env ls` by environment (names/scopes only, values `Hidden`); pulled files contained only `[SENSITIVE]` masks and were deleted. Shared-scope findings: `DATABASE_URL`, `SECRET_KEY`, `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `RESEND_API_KEY`, `CRON_SECRET`, `DEBUG`, `DEFAULT_FROM_EMAIL` - **all** scoped `Production, Preview` |
| 6 | Previews cannot modify prod data/sessions/accounts | **FAIL** | Same shared `DATABASE_URL` + shared `SECRET_KEY` (session signing identical across environments) means a preview runtime reads/writes production tables and accepts production sessions. Existing Preview deployments (several in `vercel ls`, last ~5h ago) are therefore **not isolated staging** |
| 7 | Authorised staging test account | **FAIL - none exists** | No staging DB (item 2) and no target-env test credentials (consistent with `docs/build-plan.md`: "no production test credentials available"). Local perf accounts exist only in throwaway DBs |
| 8 | Test boards 30/100/300, reproducible | **FAIL - blocked by 2/7** | Seed shape exists (`tests-perf/seed_perf.py`) but there is nowhere safe to apply it |
| 9 | Test-account isolation & reset procedures | **FAIL - blocked by 2/7** | No staging account/DB to isolate or reset |
| 10 | Approved deployment mechanism & rollback | **PARTIAL** | Mechanism: Git-integration or CLI `vercel deploy` running the `vercel.json` build (documented §3). Rollback for previews = delete the preview deployment; production untouched if previews were isolated - which they currently are not. Approval to deploy was **not** exercised because items 2–4/6 fail |

**Preflight outcome: STOP invoked.** Three of ten items fail outright (2, 3, 4, 6, 7, 8, 9 by dependency),
so per Stage 3 §2 no deployment was attempted from this environment.

## 2. Environment & isolation verification (detail)

- Project: `beinglegendarys-projects/astute-to-do-list-app`; function `config/wsgi.py` in `iad1`, `maxDuration: 60`.
- Latest Production deployment `dpl_3ExScku7y2dBcwdSJE1gncnuZj4g` (2026-12-21 17:56 +0100, Ready, 23 s build)
  carries aliases `www.todo.uwabor.me`, `www.astute-todo.me`, and the `git-main` branch alias.
- Production currently serves baseline `305cc39` - proven in Stage 2 by bundle content-length/hash
  (233,139 bytes, `app.d2ad9d571c18.js`) probed *after* that deployment's creation time; Phase 3 bundle (`d85025385894`) 404s.
- Secret handling during this preflight: env values were never printed; `env pull` outputs (masked
  `[SENSITIVE]` placeholders) were parsed for identity only and deleted in the same session.
- Hygiene observation (not a Phase 3 artifact): `.vercel/.env.production.local` (2026-12-17, gitignored)
  holds a pulled copy of production variables on this machine. Owner should confirm this is expected
  and consider deleting/rotating it. It was not used for any query.

## 3. Deployed revisions

| Side | Revision | Bundle | Status |
|---|---|---|---|
| Baseline (production) | `305cc39` on `main` | `app.d2ad9d571c18.js` (233,139 B) | Live, verified by hash probe |
| Phase 3 candidate | app code `25ee3dd` on `feat/preset-labelling-p0` | `app.d85025385894.js` (243,843 B) | **Not deployed anywhere** (404 in prod; no preview carries it) |

No baseline-vs-Phase-3 target-environment runs exist yet; the matrix in §4 was therefore **not executed**.

## 4. Baseline vs Phase 3 results

Target-environment A/B: **not run (blocked at preflight)**. The only comparative evidence remains local,
same-machine, identical methodology (full detail in `docs/performance-phase3-report.md`):

| Metric (local) | Baseline code | Phase 3 |
|---|---:|---:|
| Warm switch→300 (desktop) | 98.5 med / 120.9 p95 ms (full; initial ≡ full pre-Phase-3) | initial 10.3/13.1 ms; full 546/662 ms (streamed) |
| Reload 2G→300 (desktop) | 850 med / 935 p95 ms | initial 480 med / 708 p95 ms (n=5) |
| Modal-create @300 | 11 med / 16.4 p95 ms (Phase 2) | 6.1 med / 9.6 p95 ms at n=30 (Stage 2 focused run) |

These local numbers are **not** a release disposition for the target environment.

## 5. B1 / B2 dispositions

- **B1 (desktop/300 reload p95 <600 ms): remains FAIL/BLOCKED.** No target-env evidence exists; the
  Stage 2 unauthenticated datapoint (login-document TTFB 589–716 ms, n=5, single vantage) warns that
  document delivery to `iad1` may consume much of the budget before app code runs, but that is not a
  board-reload measurement and must not be treated as one. Disposition requires the §6 sequence below.
- **B2 (modal-create strict p95 <10 ms @300): locally PASS at n=30, target-env confirmation pending.**
  Focused local profile: median 6.1 ms, p95 9.6 ms, max 12.5 ms (1/30), 1 request/rep, 0 long tasks.
  The gate as committed (n=10) remains red in the full matrix; raising modal reps to ≥30 in the harness
  is proposed as separate approved work (not done here - no instrumentation/threshold changes in this phase).

## 6. Server / network / database / browser evidence collected

- **Browser:** none against target data (no auth path) - local harness evidence only (§4).
- **Network/hosting (public, read-only):** login document `X-Vercel-Cache: MISS`, no `Server-Timing`
  header; hashed JS asset `Cache-Control: public, max-age=31536000, immutable`, `X-Vercel-Cache: HIT`
  (Age ~5,876 s at probe time). Function region `iad1` only.
- **Database:** no queries run against any target database (isolation unverified - deliberately).
  Query ceilings remain locally verified (board_detail_300 = 65 ≤ 82 etc., Stage 2/Phase 3 reports).
- **Serverless:** deployment durations from `vercel ls/inspect` (18–26 s builds); runtime function
  duration/cold-start split unavailable without log access scoped for this investigation.

## 7. Correctness / security / regression

No code changed since the Phase 3 verification battery, so its results stand unchanged:
S1–S8 PASS, Django 241 PASS, query ceilings PASS, stage-3 interaction gate PASS, `verify-phase3.mjs`
PASS, account-isolation PASS, tsc/build PASS. No new target-env correctness evidence exists (blocked).
Security note for the record: shared `SECRET_KEY` across Production/Preview (item 6) means preview
deployments must be treated as production-equivalent until §8 item 2 is done.

## 8. Exact prerequisites & approvals requested (unblock sequence)

1. **Owner (Vercel dashboard):** create a separate staging PostgreSQL database (distinct server/database).
2. **Owner (Vercel dashboard):** add Preview-scoped env vars for staging - at minimum a distinct
   `DATABASE_URL`; strongly recommended also distinct `SECRET_KEY` and `DEBUG` - and confirm no
   Preview variable falls back to the production values. (Dashboard attestation suffices; values must
   not be pasted into chat/reports.)
3. **Owner approval:** trigger two preview deployments - baseline `305cc39`, then Phase 3 `25ee3dd` -
   via CLI upload from this tree (no git push / no `main`merge required), after items 1–2 verify.
4. **Owner approval:** create the staging test account and seed 30/100/300 boards in the *staging* DB only,
   with the reset procedure (re-seed) agreed.
5. **Access:** read-only Vercel function-log/deep-inspect access for duration/cold-start attribution (G4),
   or explicit acceptance of TTFB-only server attribution.
6. **Optional, separately approved:** `Server-Timing` header instrumentation (code change - not in this phase).

On completion of 1–5, re-run this Stage 3 preflight (items 1–10), then the full §4 matrix from
`docs/performance-production-investigation-plan.md` unchanged against both revisions.

## 9. Complete release-gate status

Warm-initial PASS (local) · Reload B1 FAIL/BLOCKED · Modal B2 local-PASS@30/target-pending ·
Interactions stage-3 PASS · Full-completion measured PASS · Correctness/security PASS (local battery) ·
Thresholds unchanged · **Release: REMAIN BLOCKED.**

## 10. Final recommendation: **REMAIN BLOCKED**

The code is unchanged since its local verification battery passed; what is missing is solely a safe,
isolated target environment. Deploying previews today would run migrations against - and serve data
from - the production database (shared `DATABASE_URL`/`SECRET_KEY`), which Stage 3 §8 forbids.
Complete §8 items 1–5 first; the investigation itself is ready to execute unchanged once they clear.
