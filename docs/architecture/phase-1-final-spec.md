# Astute Modern Kanban - Phase 1 Final Specification (Synthesized)

> **Status:** Signed off at the close of the Phase 1 extension. This document consolidates the Phase 1 Product & Architecture Specification, the Phase 1 execution (spike) report, and the Phase 1 Extension Report into the definitive Phase 1 record. It is the input to [`phase-2-implementation-spec.md`](phase-2-implementation-spec.md). No production code is specified here beyond behaviour-level contracts owned by the Phase 2 document.

## 1. Locked product decisions (non-negotiable)

1. **Board-level experience configuration.** Personal/Team is a per-board experience preset, never a global app mode and never a permission. Users hold personal, team, and shared boards simultaneously. Type must never be inferred from visibility, membership, name, or columns (intent ≠ access).
2. **Pinning is personal focus.** Pins are visible only to the pinning user; they never alter shared `position`, priority, status, or anyone else's visibility; they persist across sessions/devices (server-side, per-user storage); they coexist with filters, search, all sort modes, and drag-and-drop. Shared pinning is out of scope. Unauthenticated guest-link users cannot pin (no persistent identity).
3. **Pin presentation (Q1).** In-place marker: subtle left-border accent in `--yellow`. No float-to-top, no separate collection. Cap unlimited. Subtasks are eligible.
4. **Card identity hierarchy (§2.3, Q4/Q5).** Assignee(s) first → creator (only when no assignee) → explicit **Unassigned** pill (visible text + question-mark icon, neutral styling on `--card`, same prominence on both presets). The board owner is **never** a fallback. Dedup when creator = assignee. Screen-reader text mirrors visual hierarchy.
5. **Assignee overflow (Q5).** Fixed cap **N=3** (team/standard density), side-by-side, informational `+N` badge - never a drag target or open trigger. Full assignee list always present in the card's accessible name, with an accessible inspection path for touch/keyboard users. **N=3 is PROVISIONAL** (census formally unavailable - §6).
6. **Brand tokens.** `static/css/theme.css` variables are canonical: `--bg:#091727`, `--card:#F5F3EA`, `--yellow:#F5B814`, `--workspace:#0E2238`, `--panel:#10243A`, `--nav:#0B1D31`, `--card-ink:#172B40`, `--prio-high/med/low`, `--display`/`--body`. README hexes deprecated. No gradients/glassmorphism/external palettes; light theme via the same variables.
7. **DOM patch preservation.** Card updates must preserve `updateCardElement`'s focus restoration (`frontend/src/cardView.ts:18-50`), extended with an explicit pin branch (proven in D6). Full re-renders that drop focus are prohibited.
8. **Sync contract is load-bearing.** `Board.revision`, dense `position` rewrites, deferred snapshot application while editing, 4s polling. Per-user state must not bump the shared revision (evidence: D6/A1).
9. **Permission semantics frozen.** `resolve_board_role` precedence (owner > member > guest > workspace_viewer), `can_be_assigned`, guest list-scoping, workspace-viewer read-only - unchanged. Frontend derives all visibility from backend-supplied fields.

## 2. Signed preset specification (Extension D1)

| Dimension | Personal | Team |
|---|---|---|
| Starting columns | To do / Doing / Done | To do / Doing / Done |
| Visibility posture | Private default; sharing only on later explicit owner action | Private default with explicit sharing choice presented at creation; never auto-widened |
| Identity density | Compact: 1 identity avatar (first assignee in serialisation order, else creator, else Unassigned) + `+N` badge; aria always full | Standard: ≤3 assignee avatars + informational `+N`; creator only when no assignees; Unassigned pill otherwise |
| Review availability | Unavailable | Available, OFF by default per board |

**Migration rule:** every pre-existing (and imported) board defaults to **Team**, uniformly. Rejected proxies: visibility+member_count, board-name patterns, column-name patterns - each documented as unreliable. Rationale: Team is the no-removal default (full density, review available-but-off, access untouched). **Reclassification:** board owner only; changes density/posture/review-availability only - never columns, members, visibility, roles, pins, or access. Approval states become inert-but-preserved when review is unavailable.

## 3. Signed review semantics (Extension D2)

- **States (user-facing):** Neutral (default, no badge) · Awaiting approval · Approved. **No Rejected state** in initial scope - rejection implies resubmission/notification/history mechanics and a workflow feel the locked decisions forbid; boundary recorded.
- **Transitions:** any user passing `can_edit_list` at action time may set Awaiting / Approved / back to Awaiting (absolute-value semantics). Approver eligibility reuses the frozen helper unchanged; author is not excluded (explicit limitation). Enabling/disabling review requires `can_manage_board`-class permission.
- **Never gates** `is_done`, moves, position, or visibility. Approval is collaboration-visible state (revision-bumping in Phase 2), unlike pins.
- **Lifecycle (ratified):** recurrence clone resets to Neutral; subtasks ineligible (top-level only); moves preserve; soft-delete/restore preserves; export excludes, import creates Neutral; Personal preset makes review unavailable regardless of stored state; account deletion nulls approver references.

## 4. Flag-gated capability disposition (Extension D3 + Phase 1 table)

| Capability | Disposition |
|---|---|
| Templates | **Ignore** for this redesign (preset creation self-contained; engine preserved, flag stays off; adoption only via separate future decision, unrelated to pin-sync) |
| Comments | Out of scope |
| Calendar / Today | Explicitly out of scope (separate product decision) |
| Notifications | Preserve existing behaviour |
| Audit | Preserve capability; no activation |
| Transfer | Preserve capability; no activation |
| Guest Links | Preserve access model; pins unavailable to unauthenticated guests |
| Offline | No new dependency (pin ops, if ever queued, must be absolute-state/idempotent) |
| Low-Data / i18n | Preserve existing behaviour/compatibility |

## 5. Validated evidence (spikes, final verdicts)

- **A1 pin-sync - PASS (implementation-level, real browser contexts, isolated prototype):** separate self-scoped pin slice propagates within one ≤4s poll cycle across same-user contexts with **zero** shared revision bump, no mid-edit snapshot application (deferred while drawer open, applied after close), other users unaffected, revocation → 404 purge, absolute-state replay idempotent. Fallback (shared revision bump) was modelled and evidence-rejected (full snapshots to all viewers; ~225 KB modelled at 501 cards).
- **A2 review isolation - PASS (empirical, in-memory DB):** additive neutral-default approval state survives move/complete/delete/restore, never gates `is_done`, invisible in serializers unless deliberately exposed, recurrence resets to neutral.
- **A3 card interaction - PASS (real browser):** explicit pin focus branch restores focus to pin/check correctly; touch tap on pin toggles without opening drawer; keyboard move and mouse drag work with pin present; identity/overflow/aria verified (5 assignees → 3 avatars + `+2`, full list in aria-label). Residual: touch *hold-drag initiated from the pin button* not separately exercised - carried as a Phase 2 harness verification item.
- **Harness (D5) - ESTABLISHED:** Playwright (driving installed Edge Chromium build; bundled Chromium download was incomplete - recorded) against locally served sandbox app; two independent authenticated contexts; basic interaction 7/7 deterministic; five scenario skeletons (S1–S5) executable.

## 6. Census status

**FORMALLY UNAVAILABLE.** No authorized read-only production-aggregate access was available; demo data was not substituted and nothing was fabricated. Consequences: N=3 cap = **PROVISIONAL**; 500‑card figure = **TEST TARGET** (unverified). Revision triggers (§D4 of extension): revisit N when the assignee histogram arrives if >3‑assignee cards prove material (threshold X to be set by the product owner at data arrival - deliberately undefined here); revisit the 500‑card target against board‑size percentiles.

## 7. Implementation constraints carried into Phase 2

Sync integrity (no unnecessary revision bumps) · focus preservation + tests before merge · permission-boundary enforcement via backend fields · data-lifecycle compliance for every new state · CSS-variable-only colours · untested behaviour = unshipped behaviour · explicit flag dispositions (§4) · review isolation from preset/identity/pinning.

## 8. Phase 2 readiness

All Phase 1 §7 criteria met with evidence (Extension D7). **Verdict: Proceed to Phase 2** per [`phase-2-implementation-spec.md`](phase-2-implementation-spec.md), which is submitted for human review before any implementation begins.

*End of Phase 1 Final Specification.*
