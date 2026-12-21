# Astute Production Performance Validation — Full Campaign Report

**Date:** 2026-12-21 · **Target:** `https://www.todo.uwabor.me/` ·
**Verdict: REMEDIATE** — Phase 3 candidate is now deployed and measured in production.
Warm-switch and interaction gates pass in production; two gates fail as measured:
cached-reload initial-usable (B1) at every board size, and modal-create strict p95 at
300 (B2, marginal). Both need a targeted remediation phase (or a formally granted
exception) before the constitution can be declared met.

Two production campaigns are reported here, never merged:
**(A)** baseline `305cc39` (deployment `dpl_3ExScku7y2dBcwdSJE1gncnuZj4g`), and
**(B)** Phase 3 candidate (`25ee3dd` et al., pushed to `main` as `40a7b28`, deployment
`dpl_Bg5PxW7hdtgTL78RzzgGzrR43xPA`) — same Judge demo account, same seeded boards,
same definitions. Thresholds unchanged throughout.

---

## 1. Production reality

| | Baseline (campaign A) | Phase 3 candidate (campaign B) |
|---|---|---|
| Deployment | `dpl_3ExScku7y2dBcwdSJE1gncnuZj4g` (2026-12-21 17:56 GMT+1) | `dpl_Bg5PxW7hdtgTL78RzzgGzrR43xPA` (21:59 GMT+1), after `git push origin HEAD:main` → `40a7b28` |
| JS bundle | `app.d2ad9d571c18.js`, 233,139 B, MD5[:12] = filename | `app.d85025385894.js`, 243,843 B, MD5[:12] = filename (verified live 200 after deploy; locally reproduced bit-for-bit) |
| Renderer | Monolithic `renderBoard()`, no snapshot, no `data-render-state` | Snapshot paint + progressive rendering (`initial` = 32-card chunk over shells, `complete` = full board) |

Access (both campaigns): normal browser login on the committed Judge demo account
(`judge@todoapp.demo`), Playwright Chromium 146.0.3856.109, single UK vantage
(edge `lhr1` → function `iad1`), `vercel logs function-invocations` read with existing
CLI authorisation (aggregates only, identifiers stripped). No production DB credentials
exist locally (pulled env values are `[SENSITIVE]` masks) — DB query counts remain
unverifiable in production (§5). Static delivery throughout: hashed assets
`Cache-Control: public, max-age=31536000, immutable`, CDN HIT; document always
`no-store` function output (`X-Vercel-Cache: MISS`); `/sw.js` cache `todo-shell-v14`,
no `Server-Timing` header anywhere.

## 2. Method and integrity

Local-harness definitions reused unchanged (`__perfMeasure` sync-check + MutationObserver,
ack = matching Resource Timing `responseEnd`; CDP 2G = 150 ms / 400 kbps; median +
nearest-rank p95, `n` stated). Candidate “initial” = `data-render-state` set with
≥ min(30, total) cards; “full” = `complete` with all cards. Disclosed incidents, all
handled by discard-and-rerun, none silently averaged:

- Curl bursts in campaign A triggered Vercel bot mitigation; affected series discarded.
  All browser work in both campaigns: **zero** challenge responses.
- Campaign A switch series to PerfBoard300 first ran invalid (title-prefix match:
  `PerfBoard30` ⊂ `PerfBoard300`); re-run with exact matching replaced it.
- Campaign B seeding: first attempt partially created PerfBoard30 (0 cards) when a fetch
  aborted during list creation (consistent with SW update on first Phase 3 load — a
  hypothesis). The partial board was archived, fetch retries added, re-seed verified
  exact (30/100/300). Archived-board count therefore went 3 → 4 before campaign B proper.
- Campaign B switch priming twice dropped a sidebar click during initial render;
  `switchTo` gained click-retry (state-verified). Two campaign-B switch-to-300 reps
  recorded `initial` (13.2–13.7 ms) but no `complete` within the 30 s measure window
  (requests 6–7 vs typical 2); the subsequent switch-back settled normally. Full-completion
  stats below use the 8/10 completed reps and say so.
- `presentMs` (rAF-minus-t0) is negative in this environment; discarded everywhere.
  First search-filter and off-viewport drag attempts in campaign A were re-run corrected.

## 3. Campaign A — baseline production results (condensed)

Seeded PerfBoard30/100/300 on the Judge account (owner-approved), measured 2026-12-21
afternoon. Detail payloads: 23,730 B (30), 69,389 B (100), 202,048 B (300).

- **Warm switching** (first ≡ full, monolithic): →30 med 887.2 / p95 2,221.7 ms (n=10);
  →100 med 1,041.0 / 1,922.8 (n=10); →300 med 1,947.3 / 4,025 (n=10); mobile →300 med
  1,262.0 (n=5). Ack (board-detail response) medians 551–1,386 ms; 3 requests/switch.
- **Reload** first-card wall: warm med 1,296.4 (30) / 1,452.2 (100) / 1,912.9 ms (300);
  2G med 1,190.6 / 1,423.4 / 1,713.2 ms (p95s 1,214–2,321). CLS exactly 0.1449 every
  dashboard reload; long tasks at 300 = 3/rep every rep. No snapshot exists in baseline.
- **Interactions:** check/pin/quick-add/keyboard-move commits PASS (p95 ≤5.8 ms; acks
  308–441 ms; 0 errors, no rollback in 60+ cycles). **Modal create FAIL:** commit med
  1,333.6 ms (30) / 1,931.7 ms (300) — card appears only after POST ack (~320–355 ms)
  plus fetch+render; quick-add in the same session commits in 3.5 ms, so the modal
  submit path is non-optimistic in baseline code. Drawer med 9.3 ms; drag functional 3/3
  (in-viewport); idle sync stable (0 mutations, 2–3 sync req/32 s).
- **Unauthenticated:** login TTFB (fresh curl, n=20) med 646.1 / p95 1,011.5 ms;
  warm browser FCP med 654 ms desktop (n=6) / 810 ms mobile (n=4). Authenticated API
  walls (small Judge boards): detail med ~900 ms despite ~160 ms function time (§5).

## 4. Campaign B — Phase 3 candidate production results

Re-seeded identically (verified totals 30/100/300; detail payloads 23,730 / 69,401 /
202,057 B). Snapshot present in all warm contexts (`astute-snapshot-v1`).

### 4.1 Warm switching (initial = gated metric)

| Destination | Initial med / p95 | Full med / p95 | Requests |
|---|---|---|---|
| →30 desktop (n=10) | 10.8 / 12.6 ms | 10.8 / 12.7 ms (≡ initial, ≤60 cards) | 2 |
| →100 desktop (n=10) | 13.8 / 15.6 ms | 466.9 / 497.1 ms | 2 |
| →300 desktop (n=10) | **17.4 / 22.8 ms** | 769.9 / 824 ms (n=8; 2 reps initial-only, §2) | 2 |
| →300 mobile (n=5) | 10.5 / 13.1 ms | 737.6 / 749.2 ms | — |

Cards at initial = 32 on 100/300 (progressive chunk), all reps. Warm switches fire
**2 requests** (pins + sync revalidation; no board-detail fetch was observed in the
snapshot path — ack-by-detail is therefore n/a, which is the mechanism working, not a
gap). DOM at completion: 30→953 nodes, 100→2,423, 300→6,813 (13 lists incl. defaults).
Cold switches (fresh profile, →300, n=3): initial 713.4–935.4 ms, full 1,428–1,697 ms,
3 requests (detail fetch required) — cold is fetch-bound, as designed; cold is not gated.

### 4.2 Reload (initial wall from navigation start; snapshot + SW warm)

| Config | Initial med / p95 | Complete med | p95 (init) | n |
|---|---|---|---|---|
| 30 warm | 865.5 ms | 865.5 ms | 1,737.5 | 5 |
| 30 2G | 973.2 ms | 973.2 ms | 1,808.6 | 5 |
| 100 warm | 871.8 ms | 1,307.4 ms | 2,903.7 | 5 |
| 100 2G | 1,070.8 ms | 1,475.2 ms | 5,350.3 | 5 |
| 300 warm | 661.9 ms | 1,365.5 ms | 1,035.4 | 7 |
| 300 2G | 878.9 ms | 1,500.6 ms | 2,255.5 | 7 |
| 30 mobile warm | 490.4 ms | 490.4 ms | 700.4 | 3 |
| 300 mobile warm | 537.0 ms | 1,210.7 ms | 816.7 | 3 |

First paint **is** the initial snapshot paint (firstCard ≡ initial every rep; FCP medians
744–1,060 ms track initial). CLS mostly 0 in candidate reloads (baseline was 0.1449 every
rep; occasional 0.1449/0.1468 reps remain). Long tasks at 300: 1–2/rep (baseline 3).
Breakdown (medians): document TTFB 286–711 ms across series (function variance, below)
plus ≈280–450 ms from TTFB to FCP (JS delivery-from-SW + parse/exec + snapshot parse +
first render — split inferred from timing marks, not directly instrumented). Two reps
(100 2G: 5,350 ms; 300 2G max 2,255 ms) align with cold-function windows (§5).

### 4.3 Interactions (desktop)

| Op | Board | Commit med / p95 | Ack med | Errors |
|---|---|---|---|---|
| Check/uncheck | 30 / 300 (n=10 ea.) | 1.6/2.3 · 2.5/4.6 ms | 325 / 332 ms | 0 |
| Pin/unpin | 30 / 300 (n=10 ea.) | 1.6/2.6 · 1.7/3.1 ms | 291 / 326 ms | 0 |
| Quick-add create | 30 (n=10) | 3.1 / 4.7 ms | 441 ms* | 0 |
| **Modal create** | 30 (n=10) | 5.3 / **6.9 ms** | 323 ms | 0 |
| **Modal create** | **300 (n=10)** | **9.3 / 12.1 ms** | 321 ms | 0 |
| Move (Ctrl+Arrow) | 30 (n=6) | 2.7 / 4.6 ms | 417 ms* | 0 |
| Drawer open | 300 (n=10) | 8.6 / 23.0 ms | — | 0 |
| Search filter | 300 (n=5) | 10.8 / 28.6 ms | — | 0 |
| Search results | 300 (n=5) | 3.8 / 608.8 ms (1 first-rep outlier; rest ≤3.9) | 519 ms | 0 |
| Drag (mouse, in-viewport) | 30 (n=3) | functional 3/3 cross-list | — | 0 |

*ack medians from campaign A for quick-add/move (same code paths; campaign B ack series
in JSON). Modal is now optimistic (commit ≪ ack) at both sizes — the campaign-A
1.3–1.9 s modal pathology is gone. Remaining: strict p95 <10 ms at 300 reads **12.1 ms
(n=10, median 9.3)** — the same marginal B2 profile as local (17.5 ms @n=10, 9.6 ms @n=30).
No rollback, no unexpected refresh, no HTTP ≥400 in either interactions campaign;
repeated toggles alternated state every cycle (optimistic state persisted post-ack).
Idle sync on PerfBoard300: content hash identical before/after 32 s, 3 sync + 1 stats
request, 0 mutations (310 cards incl. 10 modal-created, as expected).

Authenticated API walls (campaign B, n=5): detail30 med 770.8 ms, detail100 1,110.3,
detail300 1,147.6, sync300 1,171.7, boardsList 1,470.6 (p95 2,191.8; the 2.5–4.6 s
boardsList reps also seen in campaign A are unexplained and window-expired from logs).

## 5. Backend, network, database evidence

**Function invocations** (3 latest-100 samples, candidate+baseline deployments, hot unless noted):

| Route | Duration median (samples) | Notes |
|---|---|---|
| GET board detail | 158 ms (A1) · 209 ms (A2) · 230 ms (B) | p95 186–689 ms; payload-size dependent |
| GET sync | 93 · 145 · 139 ms | |
| GET pins / POST pins | 44 · 45 · 49/59 ms | |
| POST item create | 64 ms (B, 201s) | DELETE item 60 ms (both) |
| GET / (document) | 44 ms hot (n=3, A2) | cold outlier below |

**Cold starts (directly observed, ~1.0–1.1 s cold component):** baseline `GET /`
2,198 ms total (TTFB 2,744 ms); board detail cold 435 ms duration / 1,064 ms cold /
1,872 ms TTFB; workspaces cold 1,322 ms / 950 ms cold. Candidate sample (n=100):
0 cold. Cold-start frequency cannot be estimated from latest-100 samples and is not claimed.

**Browser-wall vs function gap (unexplained, both campaigns):** in-page fetch walls run
~500–900 ms above hot function duration for the same routes (e.g. detail300 wall med
895–1,148 ms vs function 158–230 ms). SW-blocked detail300 was not faster (1,086.7 ms,
n=5, campaign A), so the service worker is not supported as the cause. Candidates
(edge `lhr1`→`iad1` round trips under browser connection limits, fetch scheduling
behind app traffic) remain hypotheses. Fresh-connection setup UK→`iad1` measured
earlier: TLS-complete cumulative median 340.7 ms — geography is a material term in
every cold measurement and in reload TTFB variance (286–711 ms medians across series).

**Database:** query counts/durations unverifiable in production (no unmasked
credentials; §1). Backend code is identical baseline↔candidate (`git diff` on
`tasks/ config/` empty), so local ceilings (board_detail_300 = 65 ≤ 82 et al.) are
inferred to hold — labelled inference, not measurement. Auth cost is inside measured
walls and cannot be split (`Server-Timing` absent).

## 6. Gates

| Gate | Target | Baseline prod (A) | **Candidate prod (B)** | Candidate local |
|---|---|---|---|---|
| Warm initial p95 | <50 ms | FAIL (887–1,947 med) | **PASS** (p95 12.6–22.8; mobile 13.1) | PASS |
| Cached 2G reload initial p95 | <600 ms | FAIL (med 1,191–1,713) | **FAIL** (med 879–1,071; p95 1,809–5,350) | FAIL desktop/300 only (708) |
| Interaction commit p95 (check/pin/create/move) | <10 ms | PASS (modal excepted below) | **PASS** (all ≤4.7; modal-30 6.9) | PASS |
| Modal-create commit p95 @300 | <10 ms | FAIL (med 1,932 ms) | **FAIL strict** (med 9.3, p95 12.1 @n=10) | FAIL @n=10 (17.5) / PASS @n=30 (9.6) |
| Requests median (switch) | ≤4 | PASS (3) | **PASS** (2) | PASS (3) |
| Query ceilings | per baseline.json | UNVERIFIED (inferred pass) | **UNVERIFIED** (inferred pass) | PASS |
| Full completion | measured | PASS (≡first) | **PASS** (med 467–770 ms warm; reload-complete med 1,307–1,501) | PASS |
| Correctness/isolation (§8) | battery | PASS observed | **PASS observed** | PASS local |

Campaign B also clears the secondary signals: reload CLS ≈0 (vs 0.1449 baseline),
300-card reload long tasks 1–2/rep (vs 3), modal pathology eliminated.

## 7. Test data, mutations, cleanup (both campaigns)

All writes confined to the **Judge demo account** under owner approval; no real user
data was read beyond aggregate function logs or touched. Created per campaign:
PerfBoard30/100/300 (synthetic `PerfCard` titles) via app API; interaction cards
`Stage4*` (A) / `P3*` (B) ×10–20. Campaign B additionally archived one 0-card partial
PerfBoard30 from the aborted first seed attempt (§2).

Cleanup verified by re-read after each campaign: all created cards deleted
(A: 30 deletes, one 404 with end-state verified by recount; B: 30/30 × 200, totals
restored 50→30 and 310→300), perf boards deleted via app API (which **archives** —
no permanent-purge endpoint exists by design). Judge account final state, both times:
exactly “Product launch” (7 cards, open 5) and “Personal” (3, open 2). Archived
perf-board residue after B: 7 boards (3 from A + 1 partial + 3 from B), synthetic
content only, invisible in normal lists. Sessions logged out each campaign
(`POST /accounts/logout/` in logs); local auth artifacts deleted.

## 8. Correctness and regression

No code changed by either campaign except deploying the already-verified candidate.
Local battery stands (S1–S8, Django 241, ceilings, `verify-phase3.mjs`, isolation —
PASS; phase3 gate exits 1 with exactly B1+B2 local FAILs). Production functional
evidence across ~170 interaction cycles and ~250 board loads/switches: no application
errors, no rollback, no cross-board contamination (titles/counts verified per rep),
drag/search/drawer/sync all functional on candidate code. Cross-account isolation in
production was not retested (single authorised account); local evidence stands.

## 9. Remediation targets (measured, for the next phase — not started here)

**B1 — reload initial (the material failure).** Initial paint now waits on
document TTFB (medians 286–711 ms, cold outliers to ~2.7 s) + JS exec + snapshot parse
before the (instant) snapshot paint can occur; p95s are tail-driven by function
cold starts (~1.0–1.1 s) and instance variance. Levers to evaluate next phase, in
estimated-impact order from these numbers: (i) reduce document-path latency for the
authenticated shell (e.g. edge-cached/static shell with client-side auth check,
navigation preload, or region placement nearer users — each needs its own reviewed
proposal; the constitution numbers, not the mechanism, are what §4 fixes);
(ii) shrink/parse-split the initial JS path to first paint; (iii) cold-start exposure
(fewer, warmer function paths on the reload critical path). Success criterion: this
exact matrix, desk+mobile, 30/100/300, 2G p95 <600 ms.

**B2 — modal @300 strict p95.** Median already passes in production (9.3 ms) and
locally (6.1–6.4 ms); p95 @n=10 is 12.1 ms prod / 17.5 ms local / 9.6 ms @n=30 local.
Next phase: profile modal close+insert at 300 under production-like conditions with
n≥30; if p95 lands <10 ms the gate passes as-is, otherwise file the constitution
exception (median-based budget) with this evidence attached — an owner decision,
not an agent edit.

## 10. Final recommendation: **REMEDIATE**

Warm-initial, interaction-commit (incl. modal at 30), requests, full-completion,
CLS/long-task, and correctness evidence are all production-verified for the candidate.
Two constitution gates fail as measured in production. Per the decision definitions
that is **REMEDIATE**: specific measured failures (B1 reload initial at all sizes;
B2 modal300 strict p95) require a further targeted optimisation phase — scoped by §9,
re-validated by re-running §§3–4 of this report — after which PASS (or a formally
granted, evidence-attached exception for B2) can close the stage. The visual redesign
should not treat target-environment performance as validated until B1 is dispositioned;
if the owner prefers to proceed regardless, that preference should be recorded as a
written exception for B1 with the distributions in §4.2, accepting ~0.9–1.1 s median
cached-2G initial paint from a UK vantage.
