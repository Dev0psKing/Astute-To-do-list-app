# Phase 5 — Application Shell Caching: Architecture Decision

**Date:** 2026-12-21 · **Verdict: BLOCKED** — no shell-cache implementation is shipped.
Investigation (including a locally prototyped SW document cache, since reverted)
proved that the proposed architecture cannot simultaneously (a) beat the measured
document-path bottleneck and (b) preserve the existing identity-before-private-paint
security model. Per §1/§3 of the brief ("do not implement if the architecture cannot
preserve the existing security model"), the prototype was removed and the working
tree is identical to the Phase 4 end state except this report. The decision the
owner must make is stated exactly in §6.

Baseline: prod `b27f977` / bundle `app.d85025385894.js` (verified live at Phase 4);
local HEAD `6c45c21` (Phase 4 local commits, unpushed). No thresholds changed.

---

## 1. Architecture investigation

### 1.1 Existing model (traced in code)

- **Document as auth gate:** `GET /` is Django `login_required`; unauthenticated
  requests 302 to login before any HTML/JS runs. The authenticated document carries
  `data-user-id`, feature flags, and the CSRF meta token — i.e. identity is
  server-verified *in the document that enables the first paint*.
- **Snapshot paint:** `paintCachedBoard()` runs synchronously in `bootstrap()` before
  any fetch; `readSnapshot()` rejects snapshots whose `userId` ≠ the document's
  `data-user-id`, disabled on shared-device mode. Display-only: every mutation/API
  revalidates server-side; 404/revocation purges the board slice, 401 purges all.
- **Purge hooks:** logout form submit (capture) → `clearSnapshot()` +
  `clearOfflineData()`; `astute:unauthorized` (any API 401) → `clearSnapshot()`;
  bootstrap `ApiError` → `clearSnapshot()`. Sessions last 14 days
  (`SESSION_COOKIE_AGE=1209600`, saved every request).
- **SW today:** navigations network-first (offline page fallback); hashed statics
  cache-first; API reads network-first with per-profile fallback; `/accounts/*`,
  exports, and `/sw.js` itself never cached. Cache versioned by name (`todo-shell-v14`),
  old versions deleted on activate, `skipWaiting` + `clients.claim`.
- **CSRF:** token read from `<meta name="csrf-token">` (not the cookie) by `api.ts`.

### 1.2 Measured constraint: the SW cannot partition by session

A prototype SW document cache (per-session key = SHA-256 of the `sessionid` cookie,
120 s freshness, SWR background revalidation, purge on logout/401/login-redirect)
was implemented locally and instrumented. **It never primed a single entry.**
Diagnosis (temporary SW debug entry, since removed): in Chromium, the SW fetch
event's `request.headers` for a navigation contains **no `Cookie` header at all**
(keys observed: accept, sec-ch-ua*, upgrade-insecure-requests, user-agent).
Cookie is a forbidden header for SW-visible `Headers`; there is no standard
`document.cookie`/Cookies API in a service worker. Session-hash partitioning —
the load-bearing safeguard of the design — is therefore **impossible** in this
browser/platform combination. Any SW document cache can only be a single-entry
per-profile cache, served without knowing whose session is current.

### 1.3 Candidate architectures vs the measured bottleneck

Phase 4 attribution (production): reload initial ≈ document TTFB (med 317–416 ms,
cold tail ~1 s) + document transfer/discovery (~170–280 ms) + JS exec/init/snapshot/
render (~55–85 ms). Gates are on first *usable* (authenticated, snapshot-painted)
state, not shell paint.

**A. Personalised document SWR cache (single-entry).** Eliminates segment 1+2
(→ initial ≈150–250 ms median). But with no session partitioning possible (§1.2),
on an expired-session or account-switch reload the previous user's document +
snapshot paint *before* any identity verification, until the first API 401 purges
(~0.5 s flash in production timings; reproduced locally in sequence analysis §3).
This directly violates §2.3 ("snapshot may render only after safe identity
verification"), §3 ("if identity cannot be verified, do not render cached private
data"), and would fail the §6 expired-session/account-switch tests as written.
**Rejected under the stated security requirements.**

**B. Generic (non-personalised) shell + identity-gated paint.** Satisfies §2/§3
(a generic shell exposes nothing; snapshot paints only after verification).
But verification must come from a Django-backed round trip, and measured
production browser walls for the cheapest such calls are: boards list median
502–2,486 ms across series (function only 115–154 ms — the unexplained
browser-wall gap), stats fetch 454 ms in a sampled reload resource entry,
vs document TTFB medians 286–711 ms. Gated initial ≈ shell (~50 ms) + identity
wall (≥450 ms typical, cold tail ≥1.3 s) + exec (~60 ms) — **not materially
better than today's 554–752 ms medians, and p95 remains cold-tail-bound >600 ms.**
It does not genuinely address the bottleneck (§1 criterion). **Rejected on
effectiveness.**

**C. Generic shell + ungated snapshot paint** (identity from localStorage-stored
user id). Reintroduces exactly the shared-device/expired-session paint of
another user's boards with *no* server verification at all. **Rejected on security.**

**D. Function-configuration tuning** (memory/min-instances for the WSGI function):
addresses only the cold-start tail (~1.0–1.1 s on a few % of loads), not medians.
Infra/plan decision, cannot be validated locally. Parked as owner option (§6).

**E. Gate vantage clarification / exception** (Phase 4 §9D): the <600 ms budget
originates from loopback harness numbers; no architecture within the security
requirements meets it from a UK vantage against `iad1`. Owner decision.

### 1.4 Decision

**Do not implement shell document caching in any form available here.**
The only variant that beats the bottleneck (A) cannot partition by session in
the service worker (measured, §1.2) and necessarily paints private data before
identity verification in the expired-session/account-switch sequences (§3) —
i.e. it does not preserve the existing security model. The variant that
preserves the model (B) does not beat the bottleneck. Shipping either would
either weaken isolation or spend architectural complexity for no gate movement.

## 2. What was implemented and removed

Prototype (local only, **reverted in full**, `git checkout` verified clean):
`static/js/sw.js` document-cache handler (session-hash key, 120 s SWR, purges) and
`frontend/src/offline.ts` purge hooks mirroring `clearSnapshot`/`clearOfflineData`.
Final tree contains **zero** Phase 5 code changes; the only new file is this report.
No dependencies, schema, permission, auth-rule, threshold, or visual changes were made
at any point (prototype touched only the two files above, locally).

## 3. Verification performed (prototype + current architecture)

Local Playwright scenarios (throwaway DB/server, real login flows) against the
prototype, then re-verified against the reverted current architecture:

| Scenario | Result |
|---|---|
| Returning-user reload, prototype | Doc cache **never primed** (0 entries; transfers full 26,576 B) — root-caused to invisible Cookie header (§1.2, debug entry captured header keys) |
| Logout purge (current arch) | PASS — snapshot cleared; (prototype JS/SW purge hooks were in place but doc cache was empty per above) |
| Account switch perf → perf2 (current arch) | PASS — `Perf2Board` only, zero `PerfCard` titles painted |
| Expired session (cookies cleared, caches kept) | PASS on current arch — lands on login, 0 cards, `firstCard` never recorded, doc cache absent |
| Offline reload (current arch) | PASS — cached shell/assets + snapshot paint 300 cards, `initial` at 147 ms local |
| Revocation (board deleted via API, then reload) | PASS — falls back to another board; deleted board not painted as current |

Sequence analysis for rejected option A (why it fails §6): expired session or
other-user login on a shared profile → SW serves previous user's fresh (<120 s)
document → `data-user-id` and snapshot `userId` agree (both previous user's) →
snapshot paints → first API 401 (median ~0.5 s prod) purges. Private cards are
therefore rendered *before* identity verification in that sequence, which §6
explicitly tests for. No purge hook can fire earlier: logout/401 hooks only run
after the paint they are meant to precede, and the SW cannot read the session
cookie to partition (§1.2).

## 4. Performance evidence for the decision

- Identity-gate cost (option B): production browser walls — boards list medians
  502 ms / 1,470 ms / 2,486 ms in three series (n=5 each, campaigns A/B + Phase 4
  breakdown), stats resource 454 ms (sampled rep), vs document TTFB medians
  286–711 ms. The gate would replace the document round trip with an equal-or-slower
  API round trip before paint.
- Cold tail: function cold starts add 950–1,089 ms (logs, Phase 4) to whichever
  Django-backed call gates paint — document (today) or identity ping (option B).
  p95 <600 ms is unreachable from this vantage under either, barring the
  security-rejected option A.
- Local reload segments (Phase 4): JS exec/init/snapshot/render ≈55–85 ms —
  there is no remaining client-side segment of consequence to reclaim.

## 5. Regression status

No application code changed in the final tree (prototype reverted; `git status`
shows only the pre-existing `package.json` dev-script edit, untouched). The
Phase 4 regression battery therefore stands unchanged for the shipped code:
Django 241 PASS, verify-phase3 PASS, e2e S1–S8 PASS, query ceilings PASS,
restoration/perf gates FAIL(5)/FAIL(6 pre-existing gaps) locally as recorded in
the Phase 4 report. Browser-phase timing suites were not re-run against a
byte-identical tree; that would measure machine variance, not Phase 5 changes
(there are none in the tree).

## 6. Exact decision needed (owner)

Exactly one of these unblocks B1; all are owner decisions, none is agent-executable
within the current security requirements:

1. **Accept a bounded-staleness document cache** (option A): explicitly accept the
   ≤120 s previous-session paint window on expired-session/account-switch sequences
   (§3), with purge-on-logout/401/login and the extended isolation tests as ship
   gates. This is a security-posture change and should be recorded as such.
2. **Re-scope or except the gate** (option E): clarify the 600 ms budget's vantage
   (e.g. iad1-proximate measurement) or grant a written exception citing Phase 4/5
   distributions (median initial 554–1,071 ms UK→iad1, cold tail documented).
3. **Function configuration** (option D): approve investigating memory/min-instance
   settings for the WSGI function; helps tail only, medians remain >600 ms — combine
   with (2).

## 7. Recommendation: **BLOCKED**

The proposed shell-caching architecture cannot be implemented here without either
weakening identity-before-paint isolation (measured impossible to partition by
session in the SW) or failing to move the gated metric (identity round trip ≥
document round trip in production walls). No code was shipped, no push/deploy was
made, and the tree is clean. Awaiting the owner's §6 decision — on acceptance of
option 1, the prototype design in §2/§3 (with its purge hooks and n=30-style
isolation tests, including the flash-window tests) is ready to be implemented as
specified; on option 2/3, B1 closes administratively/infrastructurally with the
evidence already gathered.
