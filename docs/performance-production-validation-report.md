# Astute Production Performance Validation — Full Campaign Report

**Date:** 2026-12-21 · **Target:** `https://www.todo.uwabor.me/` ·
**Verdict: BLOCKED (narrowly)** — the measurement campaign is complete, but Phase 3
confirmation in production requires a release decision that is explicitly out of scope
(deploy). Production baseline results are measured in full below and **fail** the warm/reload/modal
gates as expected for pre-Phase-3 code; the Phase 3 candidate's local results are **not**
production evidence and are kept separate throughout.

This report supersedes the earlier same-day BLOCKED report, which ran only unauthenticated
tests because no test account had been located. Authenticated access **was** available:
the committed Judge demo account (`judge@todoapp.demo`, seeded by
`tasks/management/commands/seed_judge.py`) exists in production, and Vercel
function-invocation logs are readable with the existing CLI authorisation. Both were used,
by normal browser interaction, with pacing. No production DB credentials exist locally
(the pulled `.vercel/.env.production.local` values are `[SENSITIVE]` masks; `.env` points
at local SQLite) — that one item remains unverifiable (§6, §11).

---

## 1. Production reality

- **Deployment:** `dpl_3ExScku7y2dBcwdSJE1gncnuZj4g`, target production, Ready,
  created 2026-12-21 17:56:24 GMT+1, aliases include `www.todo.uwabor.me`.
  Reconfirmed this campaign: function logs for this deployment carry `branch: main`.
- **Code served:** baseline **`305cc39`** (`origin/main` tip, `git ls-remote`).
  `app.d2ad9d571c18.js` = 233,139 B, MD5[:12] = filename hash; Phase 3 bundle
  `app.d85025385894.js` (locally reproduced, 243,843 B) returns **404**. Dashboard HTML is
  `{% static 'js/app.js' %}?v=gate7`. The baseline renderer has no
  `data-render-state="initial"` split and no snapshot paint (Phase 2/3 features):
  `localStorage` in production contains only `astute-active-board` — there is no
  `astute-snapshot-v1`. **Every production number below describes baseline code.**
- **Routes:** `/` → 302 `/accounts/login/?next=/` (unauthenticated); authenticated `/`
  serves the dashboard (“Product launch · Astute” …). APIsJSON: `/api/boards/`,
  `/api/boards/<id>/`, `…/sync/`, `…/pins/`, `/api/workspaces/`, `/api/search/`,
  `/api/stats/`, `/api/lists/<id>/items/`, `/api/items/<id>/…`.
- **Access used:** Playwright Chromium 146.0.3856.109 (normal browser, session via Judge
  demo login, logged out at the end); `vercel logs function-invocations` (aggregated,
  identifiers stripped). Vantage: single UK workstation, edge `lhr1` → function `iad1`.
- **Existing production data on the test account:** Judge demo boards
  “Product launch” (3 lists, 7 cards, open_count 5) and “Personal” (3 lists, 3 cards,
  open_count 2). No 30/100/300 boards existed; none were created on any real account.

## 2. Method and measurement integrity

- Same measurement definitions as the local harness: `__perfMeasure`
  (sync-check in handler task first, MutationObserver fallback, ack = last matching
  Resource Timing `responseEnd`), reload first-card wall from the navigation timeline,
  CDP 2G profile (150 ms, 400 kbps both ways), median + nearest-rank p95 with `n` stated.
- **Discarded and re-run (disclosed, not hidden):**
  1. Earlier curl bursts triggered Vercel bot mitigation (`X-Vercel-Mitigated: challenge`);
     contaminated curl series remain excluded. All browser work this campaign: **0 × 403
     challenge responses** (response listeners armed; function logs show all-200 samples).
  2. First warm-switch series to PerfBoard300 was invalid (0.9 ms no-ops): `PerfBoard30` is
     a string prefix of `PerfBoard300`, so `startsWith` title matching passed on the wrong
     board. Re-run with exact title matching (§4) replaced it.
  3. First quick-add attempt (10/10 timeouts) used the form without opening it via
     `[data-add-card]`; first search-filter series lacked per-rep reset; first drag attempts
     used a card already in the last list / off-viewport targets. All three were re-run
     correctly (§5) and only the corrected series are reported as results.
  4. `presentMs` (rAF timestamp − t0) came out negative in this environment (frame-start
     timestamp precedes the handler); discarded. `commitMs` is the certified metric.

## 3. Load performance

### 3.1 Unauthenticated document (from earlier same-day probes, methodology in git history)

Login document 10,813 B, `no-store`, `X-Vercel-Cache: MISS` always. Curl fresh-connection
n=20: TTFB median 646.1 ms, p95 1,011.5 ms (DNS 18.5 / TCP-cumulative 163.9 / TLS-cumulative
340.7 ms medians). Browser login page (desktop, warm, n=6): TTFB median 451.5 ms, FCP 654 ms;
mobile warm FCP median 810 ms (n=4). Static assets healthy: hashed JS/CSS
`public, max-age=31536000, immutable`, CDN `HIT` (Age ≈7.6 ks); CSS brotli transfers
7,385 B / 6,435 B; fonts 52,096 B / 46,036 B; `/sw.js` (2,923 B, cache `todo-shell-v14`)
registers and controls in every fresh browser context.

### 3.2 Authenticated dashboard/board loads (Judge boards, pre-seed)

7-card default board, desktop warm reloads (n=4 valid of 5; one rep landed on
“Boards · Astute” with 0 cards — failed rep, excluded and disclosed): first-card wall
median 1,675.3 ms, p95 3,288.6 ms. 2G reloads n=5: median 1,129.2 ms, p95 5,455.4 ms
(one cold-function outlier). Document TTFB medians ~300 ms (reused connection);
the wall is dominated by the board-detail fetch + monolithic render, not the document.
Login itself: one observed submit→dashboard-settled pass (includes a fixed 2.5 s settle
in the probe; not certification-grade). No login errors; post-login board paint verified.

### 3.3 Seeded-board reloads (baseline, desktop; first-card wall)

| Board | Warm unthrottled | Cached 2G (SW warm) | n |
|---|---|---|---|
| 30 cards | med 1,296.4 ms, p95 1,752.6 | med 1,190.6 ms, p95 1,214.4 | 5 / 5 |
| 100 cards | med 1,452.2 ms, p95 2,205 | med 1,423.4 ms, p95 2,003.2 | 5 / 5 |
| 300 cards | med 1,912.9 ms, p95 2,202.1 | med 1,713.2 ms, p95 2,321.5 | 7 / 7 |

Mobile warm reloads: 30 cards med 1,303.7 ms (n=3, p95 3,922.2 — one outlier rep);
300 cards med 1,697.4 ms, p95 1,871.5 (n=3). All reps landed on the correct board
(titles/card counts verified per rep). **Baseline has no snapshot**, so “cached reload”
here is SW/HTTP-cache-warm document+JS followed by API fetch + full render — the
Phase 3 snapshot-paint path does not exist in this code. CLS on every dashboard reload
was exactly **0.1449** (all sizes, all reps — deterministic shell→board layout shift;
login page CLS was 0). Long tasks on reload: 30→0/rep, 100→0–1/rep, 300→**3/rep every rep**.

**Cold profile:** fresh cookies-only contexts (no SW, no storage): initial default-board
first card at 6,914.8 / 18,262.1 / 5,491.9 ms (n=3, median 6,914.8 — includes first-ever
SW registration; rep 2 is an extreme unattributed outlier, cf. §6 cold functions).
Cold switch walls §4. First-usable ≡ full completion for baseline (monolithic render);
the two timestamps coincide in every switch series below.

## 4. Board performance (seeded PerfBoard30/100/300 on Judge account)

Seeded via the app's own API (owner-approved, §9): PerfBoard30 = 5 lists × 6,
PerfBoard100 = 5 × 20, PerfBoard300 = 10 × 30, titles `PerfCard L<l> C<c>`
(board creation also auto-created 3 empty default lists per board → 8/8/13 rendered lists).

**Payloads (raw bytes, browser fetch):** board detail 30 → 23,730 B; 100 → 69,389 B;
300 → 202,048 B (sync300 205,935 B). API walls (browser fetch, n=5 each, median/p95):
detail30 502.0/804.6 ms · detail100 528.8/783.9 · detail300 895.4/1,078 · sync300
980.0/1,182.7 · pins300 296.6/356 · search 666.6/995.3 · boardsList 2,486.1/4,560.3
(three of five reps 2.5–4.6 s in that window; unattributed, window expired from logs) ·
workspaces 473.4/1,061.1. Service-worker-blocked detail300: median 1,086.7 ms (n=5) —
**not faster than SW-on (895.4 ms)**; the SW-overhead hypothesis for browser-fetch latency
is not supported at this sample size.

**Warm switching** (click → first card = full completion; exact-title verified):

| Destination | First/full median | p95 | Ack (detail response) median | Requests/rep |
|---|---|---|---|---|
| →30 (from 100), desktop n=10 | 887.2 ms | 2,221.7 ms | 551.3 ms | 3 |
| →100 (from 300), desktop n=10 | 1,041.0 ms | 1,922.8 ms | 679.8 ms | 3 |
| →300 (from 30), desktop n=10 | 1,947.3 ms | 4,025 ms | 1,386.2 ms | 3 |
| →300 (from 30), mobile n=5 | 1,262.0 ms | 1,499.6 ms | — | — |

First-card and full-completion coincide (max |Δ| 0.1 ms medians) — baseline renders
atomically after fetch. Cold switches (fresh context, click→full): →300 walls
3,897 / 2,634 / 2,765 ms (n=3); →100 1,829 ms (n=1); →30 3,351 ms (n=1); 3 requests each.
DOM at full render: 30 cards → 953 nodes / 8 lists; 100 → 2,423 / 8; 300 → 6,813 / 13.
Reconciliation cost is inseparable from fetch here by construction (full re-render);
node-identity preservation is a Phase 3 property and is **not** claimed for baseline.

## 5. Interaction performance (baseline code, seeded boards, desktop)

Commit = input handler → DOM commit (sync/MO certified). Ack = server response completion.

| Op | Board | Commit median / p95 | Ack median | Errors |
|---|---|---|---|---|
| Check/uncheck | 30 (n=10) | 2.1 / 3.9 ms | 325.6 ms | 0 |
| Pin/unpin | 30 (n=10) | 1.9 / 3.6 ms | 308.3 ms | 0 |
| Check/uncheck | 300 (n=10) | 2.5 / 5.8 ms | 362.1 ms | 0 |
| Pin/unpin | 300 (n=10) | 1.5 / 3.8 ms | 319.1 ms | 0 |
| Quick-add create | 30 (n=10) | 3.5 / 4.7 ms | 441.3 ms | 0 |
| **Modal create** | **30 (n=10)** | **1,333.6 / 2,151.9 ms** | 354.5 ms | 0 |
| **Modal create** | **300 (n=10)** | **1,931.7 / 4,138 ms** | 319.6 ms | 0 |
| Move (Ctrl+Arrow) | 30 (n=6) | 1.7 / 2.5 ms | 416.8 ms | 0 |
| Drawer open | 300 (n=10) | 9.3 / 30.3 ms | — (local) | 0 |
| Search filter | 300 (n=5, reset/rep) | 15.8 / 36.1 ms | — | 0 |
| Search results | 300 (n=5) | 10.1 / 957.6 ms | 665.1 ms | 0 |
| Drag (mouse, lists in viewport) | 30 (n=3) | functional 3/3 cross-list moves | — | 0 |

Findings:
- **Check/pin/quick-add/move optimistic commits pass <10 ms p95 in production** at 30 and
  300 cards, with acks 308–441 ms. Repeated toggling alternated state every rep (25+20
  cycles), i.e. optimistic state persisted post-ack; **no rollback, no unexpected refresh,
  no HTTP ≥400** was observed in any interaction series.
- **Modal create is the exception:** the card appears in the DOM only ~1.3 s (30) /
  ~1.9 s (300) after submit — *after* the POST ack (320–355 ms) plus a further
  fetch+render cycle. Baseline modal submit is not optimistic (contrast quick-add,
  3.5 ms). This is a measured baseline behaviour, not a harness artifact: the same
  `__perfMeasure` certifies 2–5 ms commits for the other ops in the same session.
- Search-results commit p95 is one first-rep outlier (957.6 ms; other reps 9.9–22.3 ms).
- Idle sync (32 s, PerfBoard300): card-content hash and count identical before/after,
  3 sync requests, 0 mutations. Judge-board idle: 2 sync requests, stable. Matches local.
- Drag with synthetic mouse succeeds only with source+target lists scrolled into the
  viewport (first two attempt styles, off-viewport targets, moved nothing — harness
  limitation; the third, in-viewport style moved 3/3). No drag latency is claimed;
  keyboard move is the timed path.

## 6. Backend, network, database, browser evidence

**Vercel function invocations (two latest-100 samples, identifiers stripped):**
Sample 1 (20:11:23–20:22:28Z, n=100, all 200): board detail median 158 ms (p95 186,
max 435), sync 93/157, pins 44/59, search 59, boards list 154 (n=1), all-functions
median 92 ms, p95 171 ms. **Cold starts: 2/100** — `GET /` cold: duration 2,198 ms,
cold-start component 1,089 ms, TTFB 2,744 ms; board-detail cold: 435 ms duration,
1,064 ms cold component, 1,872 ms TTFB. Hot detail TTFB ≈175–205 ms.
Sample 2 (20:49:53–20:52:10Z, n=100, cleanup window): item DELETE median 60 ms
(30×200, 1×404 — corroborates the §9 anomaly server-side), board detail 209/499 ms,
board DELETE 43 ms, logout POST 54 ms; **1 cold start** (workspaces, 1,322 ms,
950 ms cold component). Cold-start ≈1.0–1.1 s additional latency is directly observed;
whether it explains specific browser outliers is inferred where timestamps align, and
labelled as such otherwise. Samples are latest-100 windows, not population rates.

**Browser wall vs function duration:** authenticated in-page fetch walls (detail300
median 895 ms) run ~700 ms above hot function duration (158–209 ms). The service-worker
experiment (§4) does not explain it. Remaining candidates (edge→`iad1` round trips on
reused-but-multiplexed connections, browser fetch scheduling ahead of app traffic,
TLS session limits) are **hypotheses, not findings** — the gap is reported unexplained.
Fresh-connection document timings (§3.1) separately show UK→`iad1` setup ≈341 ms
cumulative to TLS-complete; geography is a material term in every cold measurement.

**Database:** no production query counts/durations could be measured — the only local
copies of the production `DATABASE_URL` are `[SENSITIVE]` masks (verified by parse
failure, values never printed). Backend code is byte-identical between `305cc39` and
candidate HEAD (`git diff 305cc39 HEAD -- tasks/ config/` is empty), so the locally
measured ceilings (board_detail_300 = 65 queries ≤ 82, etc.) are *inferred* to apply;
inference is labelled, not measurement. Auth overhead is inside the measured walls/TTFB
and cannot be split without `Server-Timing` (absent) or DB access.

**Browser:** long tasks concentrated in 300-card renders (3/rep on reload, sizes
50–150 ms class in cold marks); dashboard CLS 0.1449 constant (§3.3); zero console
errors in browser runs; zero interaction errors in valid series.

## 7. Phase 3 validation position

Phase 3 (`25ee3dd` + harness `0b4919b`) is **not deployed** and this campaign did not
deploy it. Deploy paths: (a) merge/push to `main` → Vercel production build — a release
decision, explicitly not taken here; (b) CLI preview deploy — **unsafe as configured**:
per the Stage 3 preflight (still accurate in current code: `vercel.json` buildCommand
runs `migrate`, `config/settings.py` uses the configured `DATABASE_URL` in Preview),
a preview would migrate and serve from the **production** database. There is therefore
no safe authorised path to a Phase 3 target-environment run today, and no production
number in this report validates Phase 3 code.

Where local evidence suffices and where it does not: client-render mechanics (warm
initial 10–24 ms, interaction commits 2–10 ms, query ceilings) are code properties
proven locally on identical frontend/backend code. Environment terms (document TTFB
~300 ms warm, function cold starts ~1 s, UK→`iad1` setup ~341 ms, fetch-wall/function
gap ~700 ms) are proven here only for baseline. Whether candidate snapshot-paint
reloads land under 600 ms from this vantage is genuinely undecided by available data.

## 8. Gates — production baseline (measured) vs Phase 3 candidate (local)

Thresholds unchanged. “Prod” = this campaign, baseline `305cc39` code.

| Gate | Target | Production baseline | Phase 3 candidate (local) |
|---|---|---|---|
| Warm initial-usable p95 | <50 ms | **FAIL** — switch first/full med 887 (30) / 1,041 (100) / 1,947 ms (300), p95 1,923–4,025 | **PASS** 13.1–21.6 ms |
| Cached 2G reload initial p95 | <600 ms | **FAIL** — first-card med 1,191–1,713 ms, p95 1,214–2,322 (no snapshot in baseline) | **FAIL** desktop/300 only (708 ms); PASS elsewhere |
| Interaction DOM commit p95 (check/pin/create/move) | <10 ms | **PASS** — check ≤5.8, pin ≤3.8, quick-create ≤4.7, move ≤2.5 ms | **PASS** (stage-3 mode) |
| Modal-create commit p95 | <10 ms | **FAIL** — 30: med 1,334 ms; 300: med 1,932 ms (non-optimistic submit) | **FAIL** as gated @300 n=10 (17.5 ms); PASS at n=30 focus (9.6 ms) |
| Warm-switch requests median | ≤4 | **PASS** (=3) | **PASS** (=3) |
| DB query ceilings | per `baseline.json` | **UNVERIFIED** (no DB creds; inference §6) | **PASS** local |
| Full completion measured | report | **PASS** (first≡full, §4) | **PASS** (streamed 546–662 ms) |
| Correctness/isolation (§10) | battery | **PASS observed** (functional ops, no leaks/errors) | **PASS** local battery |

## 9. Test data inventory and production mutations

All mutations were confined to the **Judge demo account** under explicit owner approval
for this campaign; no real user board, task, permission, or account was touched.

- **Created:** `PerfBoard30` (30 cards), `PerfBoard100` (100), `PerfBoard300` (300) —
  synthetic titles only, via app API; interaction cards `Stage4Modal 30/300 ×10`,
  `Stage4Create2 30 ×10` (20), all on perf boards. Toggle/move interactions acted on
  synthetic `PerfCard` items and on Judge demo cards only in the non-mutating phase
  (drawer/search open-close, unmodified).
- **Cleanup, verified by re-read:** all 30 Stage4-created cards deleted (29×200;
  one DELETE returned 404 after the item had been listed — post-delete board total
  verified back at exactly 30, so end state is correct; the 404 is also in function
  logs); PerfBoard30 totals restored 50→30; PerfBoard300 310→300 before board deletion.
  All three perf boards then deleted via the app API, which **archives** them
  (`{"archived": true}`) — the app has no permanent-purge endpoint (“never hard-deleted”
  by design), so the three synthetic boards remain in the Judge account's archive/trash,
  invisible in the normal board list. Final board list: exactly the original
  “Product launch” (7 cards: 3/2/2, open 5) and “Personal” (3 cards: 1/1/1, open 2) —
  identical to pre-campaign state. Browser session logged out (`POST /accounts/logout/`
  302 in logs); local auth-state artifact deleted.
- **Read-only traffic:** several hundred browser-paced requests total (loads, switches,
  API series, 430 seed POSTs, ~85 interaction cycles). No bot-mitigation challenge was
  triggered by browser traffic.

## 10. Correctness and regression

No code changed this campaign. Local battery stands (S1–S8, Django 241, query ceilings,
`verify-phase3.mjs`, account isolation — all PASS locally; phase3 gate re-run exits 1
with exactly the two known local FAILs). Production functional observations this
campaign: login/logout, board switching (5 boards touched), check/pin persistence over
repeated cycles, quick/modal create, keyboard+mouse move, drawer, search filter/results,
idle sync stability, and cleanup all behaved correctly with **zero application errors**
in valid interaction series and zero HTTP ≥400 outside the single cleanup DELETE 404.
Account isolation in production was not re-tested with a second account (none authorised
for cross-checks); local isolation evidence stands.

## 11. Remaining blockers (exact)

1. **Release decision (only critical item):** owner approval to deploy Phase 3 candidate
   to production via `main`. Until then Phase 3 target-environment confirmation is
   impossible *by safety constraint*, not by missing access — previews share the
   production database (§7). After deployment, re-running §§3–5 of this campaign
   against the candidate (same scripts/thresholds, ~one session) settles B1/B2 in the
   target environment. No further investigation infrastructure is needed.
2. **Production DB query counts:** need a real (unmasked) read-only `DATABASE_URL` or
   owner-run probe; currently inferred from identical backend code (§6).
3. **Geography scope:** all numbers are UK→`iad1`. If the user base is primarily
   elsewhere, B1's disposition should state its vantage scope explicitly.
4. Known candidate-local marginals carried forward unchanged: B1 desktop/300 reload
   p95 (local 708 ms) and B2 modal strict p95 at n=10 (local 17.5 ms; 9.6 ms at n=30) —
   neither weakened, neither yet dispositioned in production.

## 12. Final recommendation: **BLOCKED**

Not PASS: production (baseline) fails warm-initial, cached-reload, and modal gates under
full measurement, and the candidate that fixes the first and third locally is not deployed.
Not PASS WITH DOCUMENTED EXCEPTION: no exception has been owner-granted, and production
candidate evidence does not yet exist to attach one to. Not REMEDIATE as the primary
disposition: the remediation already exists (Phase 3, locally verified for render and
interaction commits); what is missing is its deployment, not another optimisation phase —
the measured production failures are the *baseline's* network-bound profile, which is
precisely what the candidate's snapshot/progressive rendering addresses locally.

**BLOCKED** in its narrow sense only: every safe and authorised test has now been
executed; one owner decision remains — approve deploying `25ee3dd` (via `main`) and
re-run this matrix against the candidate. If that run passes (with B1/B2 dispositioned
on production numbers, exceptions only by written owner approval), the validation stage
closes and the visual redesign may proceed with these gates wired in. Until that
decision, the redesign should not treat target-environment performance as validated.
