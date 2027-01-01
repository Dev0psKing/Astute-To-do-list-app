# Astute Modern Kanban - Phase 2 Implementation Specification

> **Status:** FOR HUMAN REVIEW - no implementation may begin until approved. **Governing inputs:** [`phase-1-final-spec.md`](phase-1-final-spec.md) (locked decisions, signed D1–D4), [`.unslop-anything/chart.md`](../../.unslop-anything/chart.md), [Unslop review visit](../../.unslop-anything/visits/2026-12-21-0819-constraints-review.md) (16/24 Outpatient, code-only). This specification contains schema/API/component/test specifications only - no production code and no migration files are created by it.

## 0. Constraint ID registry (cited throughout)

| IDs | Constraint (source) |
|---|---|
| BRAND‑1 | Colours/surfaces only via `theme.css` variables (`--bg`, `--card`, `--yellow`, `--prio-*`); never hardcoded hex (Phase 1 §1.6, chart) |
| BRAND‑2 | No gradients, glassmorphism, blur, glows as decoration, or external palettes (chart) |
| BRAND‑3 | Typefaces: `--display` Bricolage Grotesque, `--body` Instrument Sans |
| SYNC‑1 | Pin changes **never** bump `Board.revision` ([A1] browser-proven) |
| SYNC‑2 | Pins live in a separate self-scoped slice; sync payload carries only the caller's `pin_version` ([A1]) |
| SYNC‑3 | Remote application deferred while editing (drawer/draft); never mid-edit snapshot ([A1]) |
| SYNC‑4 | Pin operations are absolute-state and idempotent; duplicates are no-ops ([A1] fix-check) |
| SYNC‑5 | Pins never alter shared `position`, priority, status, or visibility ([Q1]) |
| PERM‑1 | `resolve_board_role` precedence frozen: owner > member > guest > workspace_viewer (Phase 1 §1.9) |
| PERM‑2 | Approval requires `can_edit_list` at action time; workspace_viewer/viewer excluded (D2) |
| PERM‑3 | Review toggle requires `can_manage_board` (owner/board admin/workspace admin) (D2) |
| PERM‑4 | Guest list-scoping preserved everywhere, including pin visibility |
| PERM‑5 | Frontend derives visibility only from backend-supplied fields; never recomputes permissions |
| PRESET‑1 | Preset = experience/defaults, never permission (D1) |
| PRESET‑2 | Never infer type from visibility/member_count/name/columns (D1, chart) |
| PRESET‑3 | Existing + imported boards default **Team** (D1 migration rule) |
| PRESET‑4 | Reclassification owner-only, permission-neutral (D1) |
| PRESET‑5 | Visibility never auto-widened by preset defaults (D1) |
| PIN‑1 | In-place `--yellow` left-border marker; no float-to-top, no collection ([Q1]) |
| PIN‑2 | Unlimited pins; subtasks eligible ([Q1]) |
| PIN‑3 | Unauthenticated guest-link users cannot pin ([Q9]) |
| PIN‑4 | Revocation → per-fetch 404 → client purges markers ([A1]) |
| IDENT‑1 | Hierarchy: assignees → creator → explicit Unassigned pill ([Q4]) |
| IDENT‑2 | Board owner is **never** the identity fallback ([Q4], chart) |
| IDENT‑3 | Density caps: Team ≤3 + badge, Personal 1 + badge; logic identical ([Q5], D1) |
| IDENT‑4 | Overflow badge is informational only - never interactive/draggable ([Q5], [A3]) |
| IDENT‑5 | Accessible name always lists all assignees; visual order = serialisation order = spoken order |
| FOCUS‑1 | Explicit pin branch in `updateCardElement` restore logic, checked before the generic action branch ([A3]) |
| FOCUS‑2 | No focus-losing full re-render on any card update path (§2.5 locked) |
| FOCUS‑3 | Tap-vs-hold discrimination on the pin button must be browser-verified (residual, T‑D2) |
| REVIEW‑1 | Team-only, opt-in, OFF by default ([D2]) |
| REVIEW‑2 | Approval never gates `is_done`, moves, position, or visibility ([D2], chart) |
| REVIEW‑3 | No Rejected state in initial scope - no resubmission/notification/history mechanics (D2) |
| REVIEW‑4 | Recurrence clones reset to Neutral ([A2] observed, ratified D2) |
| REVIEW‑5 | Subtasks ineligible for approval (D2) |
| REVIEW‑6 | Approval fields not serialised when review is unavailable (neutral invisibility, [A2]) |
| LIFE‑1 | Soft-delete hides, restore resurrects pin/approval state (D2 matrix) |
| LIFE‑2 | Clone semantics: pins don't transfer (new item), approval resets ([REVIEW‑4]) |
| LIFE‑3 | Import creates Neutral/no-pins; export excludes pins and approval (D2) |
| LIFE‑4 | Account deletion cascades pins, nulls approver (existing `SET_NULL` pattern) |
| FLAG‑1 | Templates: IGNORE - engine preserved, flag stays off (D3) |
| FLAG‑2 | Comments + Calendar/Today: out of scope |
| FLAG‑3 | Audit/Transfer/Guest Links: preserved capabilities, no activation |
| COPY‑1 | No generic error fallback ("Something went wrong…") - errors name the failed action + recovery (Unslop `oops-error`, chart) |
| COPY‑2 | No middle-dot-joined meta - structured/labelled meta instead (Unslop `template-punctuation`, chart) |
| TEST‑1 | Untested behaviour = unshipped behaviour (Phase 1 §7) |
| TEST‑2 | Focus-retention tests required before merge ([A3]) |
| TEST‑3 | Negative tests required for every permission/visibility surface |
| DATA‑1 | N=3 cap is **PROVISIONAL** (census formally unavailable); revisit trigger: assignee histogram shows >3-assignee cards material (threshold X set by PO on data arrival) |
| DATA‑2 | 500‑card figure is a **TEST TARGET**, not a verified threshold; revisit against board‑size percentiles |

---

## 1. Database schema changes

Three additive-only, independently reversible migrations (next sequential numbers in `tasks/migrations/`), applied in order **0016 pin slice → 0017 preset marker → 0018 approval state**. No existing column is altered. Old code is safe against each step (defaults/new tables inert).

### 1.1 Pin slice - 0016 [SYNC‑1, SYNC‑2, SYNC‑4, PIN‑4, LIFE‑1, LIFE‑4]

| Element | Specification |
|---|---|
| Pin record table | `user` FK cascade, `item` FK cascade, `board` FK cascade (denormalised for per-board fetch), `pinned_at` timestamp; unique together (`user`, `item`) |
| Version counter table | `user` FK, `board` FK, `version` bigint default 0; unique (`user`, `board`); incremented **in the same transaction** as a state-changing pin op only (duplicates don't increment - [SYNC‑4]) |
| Indexes | (`user`, `board`) composite; FK defaults otherwise |
| Keying rationale | By **user**, not membership - owners have no `BoardMember` row (Phase 0 §5; [SYNC‑2]) |
| Soft-delete | Rows retained; queries exclude `deleted_at` items → restore resurrects ([LIFE‑1]) |

**Backfill:** none (empty = no pins = correct). **Rollback:** export pins+versions first, then drop both tables; loss confined to self-scoped view state ([R6] register §5).

### 1.2 Preset marker - 0017 [PRESET‑1..5, REVIEW‑1]

| Element | Specification |
|---|---|
| `Board.preset_type` | choices `personal`/`team`, **default `team`**, indexed |
| `Board.review_enabled` | boolean, **default `False`** |

**Backfill = the defaults**: every existing/imported board becomes Team, review off ([PRESET‑3]) - zero rows rewritten, zero access change ([PRESET‑1]). No JSON config in v1: preset definitions are central constants keyed by type; per-board overrides are a future migration if ever needed.

**Rollback:** export `preset_type`/`review_enabled` assignments first, drop columns; boards revert to pre-preset behaviour (access untouched throughout).

### 1.3 Approval state - 0018 [REVIEW‑1..6, LIFE‑2/3/4]

| Element | Specification |
|---|---|
| `TodoItem.approval_status` | choices `none`/`pending`/`approved`, **default `none`** |
| `TodoItem.approval_by` | FK user, nullable, `SET_NULL` ([LIFE‑4]) |
| `TodoItem.approval_at` | nullable timestamp |
| Index | (`todo_list`, `approval_status`) |

Existing rows → `none` (neutral, [REVIEW‑6]). Recurrence clone explicitly does **not** copy these fields - clone takes defaults ([REVIEW‑4], enforcement point = explicit copy list in `item_update_delete`, regression-pinned by T‑R6). Subtask rows carry the columns but are API-ineligible ([REVIEW‑5]).

**Rollback:** export statuses first, drop columns; core item behaviour (completion, ordering) unaffected ([REVIEW‑2]).

### 1.4 Apply/verify procedure (all migrations)

Apply in order → verify (pins empty; boards all `team`/review-off unless reclassified post-launch; items all `none`) → access spot-checks (private/member/guest/workspace-visible boards unchanged - [PRESET‑1] proof). Rollback in reverse order (0018→0017→0016) per §1.1–1.3 exports.

---

## 2. API contracts

Inherited conventions: session auth, CSRF on mutations, JSON, existing error patterns. **Revision impact is stated per operation** - only SHARED rows may bump `Board.revision`.

### 2.1 Pins - revision impact: NONE [SYNC‑1, SYNC‑2, SYNC‑4, PERM‑4, PIN‑3, PIN‑4]

| Operation | Contract | Permission check |
|---|---|---|
| `GET /api/boards/<board_id>/pins/` | Caller's pinned item ids on that board (soft-deleted excluded, [LIFE‑1]) + caller's `pin_version` | Authenticated + `get_accessible_board`; results filtered to caller-visible lists ([PERM‑4]) |
| `POST /api/boards/<board_id>/pins/` `{item_id, pinned}` | Absolute-state set ([SYNC‑4]); response: updated id list + `pin_version` + `changed` (false = duplicate no-op) | Same as GET; item must be on a board list visible to caller. Unauthenticated → login redirect ([PIN‑3]) |
| Sync payload | `GET …/sync/` gains **`pin_version`** = *caller's* version for that board only ([SYNC‑2]) | Existing endpoint access check; 404 on revocation already purges client state ([PIN‑4]) |

Errors: 400 malformed/missing fields; 404 board/item not accessible or not visible. Any authenticated role with board access may pin (view state, not content edit); this extends no content permission ([PERM‑1]).

### 2.2 Preset + review toggle - revision impact: SHARED

Board serializer gains `preset_type`, `review_enabled` everywhere. Changes via existing board PATCH:

| Field | Who | Rules |
|---|---|---|
| `preset_type` | **Board owner only** (else 403) | Permission-neutral ([PRESET‑4]); columns/members/visibility/pins untouched; approval states inert-preserved if review becomes unavailable |
| `review_enabled` | `can_manage_board` ([PERM‑3]) | `true` on Personal → 400 ([REVIEW‑1]); `false` hides badges, preserves states |

Creation accepts optional `preset_type` (default `team`, backwards compatible); boards always created review-disabled; starter columns unchanged; **no template involvement** ([FLAG‑1]).

### 2.3 Approval actions - revision impact: SHARED

Via existing item PATCH with `approval_status` ∈ `pending`/`approved`/`none`:

- **Gate:** board Team + `review_enabled`, else 400; fields **not serialised at all** when unavailable ([REVIEW‑6]).
- **Permission:** `can_edit_list` at action time ([PERM‑2]); server stamps/clears `approval_by`/`approval_at`; author not excluded (D2 limitation, recorded).
- **Subtask:** 400 ([REVIEW‑5]). **Invalid value:** 400. **No Rejected value exists** ([REVIEW‑3]).
- **Never** branches `is_done`/move/visibility logic ([REVIEW‑2]); no-op sets don't bump revision ([SYNC‑1] principle extended to shared ops).

### 2.4 Copy contract for new/changed errors [COPY‑1, COPY‑2]

Every new error/message from §2 names the failed action and the recovery (e.g. access lost, review unavailable, invalid transition) - no generic fallback strings in new code paths; existing `showError` fallback (`dom.ts:119`, Unslop visit) is tightened only where Phase 2 touches the call site. New meta rendering (drawer approval block, activity entries) uses labelled rows/badges, never middle-dot chains ([COPY‑2], cf. `modals.ts:530`).

---

## 3. Component refactoring plan

### 3.1 `frontend/src/cardView.ts` [FOCUS‑1, FOCUS‑2, IDENT‑1..5, PIN‑1]

- `cardHTML`: pin button **first** in the action cluster (own class + shared action class), `aria-pressed` from pin state, `is-pinned` article class ([PIN‑1]); identity cluster delegated to `chips.ts` with board density.
- `updateCardElement`: insert the **explicit pin branch before** the generic action branch in focus-kind detection; map it to the pin selector on restore. Proven shape (D6/[A3]) - this is the only focus-path change. [FOCUS‑1]
- Pin affordance visible on any card the caller can see (RO state doesn't hide it - pin is self-scoped view state, §2.1); subtask cards included ([PIN‑2]).

### 3.2 `frontend/src/boardView.ts` + `controller.ts` [SYNC‑2, SYNC‑3, FOCUS‑2]

- Pin click delegation **before** the edit handler; absolute toggle → API → on success patch the single card via `updateCardElement(it, editable)` - never `refresh()` ([FOCUS‑2]).
- `runSyncTick`: after boards update, if response `pin_version` ≠ client's **and not editing and no pending local requests**, fetch pin slice + re-render board only ([SYNC‑3] skip-while-editing, version mismatch retries next tick). 404 flows into existing lost-access handler, which additionally clears pin state ([PIN‑4]).
- Initial load/board switch: fetch pin slice for the board; density passed from `state.board.preset_type` into card rendering ([IDENT‑3]).

### 3.3 `frontend/src/chips.ts` + `drawer.ts` [IDENT‑1..5, REVIEW‑1/6, COPY‑2]

- `cardMetaHTML`: one identity function - assignees (density-capped) → creator → Unassigned pill; overflow badge is a non-interactive span ([IDENT‑4]); params carry density explicitly (no board-type inference in the client - [PRESET‑2]/[PERM‑5]: density comes from the backend-supplied `preset_type` field).
- `cardAriaMeta`: full enumeration unchanged + `Unassigned.` in the neither-case ([IDENT‑5]).
- `drawer.ts`: approval section **only** when board is Team + `review_enabled` ([REVIEW‑1/6]) - wording "Awaiting approval"/"Approved", actions gated by backend `can_edit` fields ([PERM‑5]); subtask drawers never show it ([REVIEW‑5]). Meta rows use labelled structure ([COPY‑2]).

### 3.4 `tasks/views.py` + new `tasks/pin_views.py` [PERM‑1..5, SYNC‑1/2, REVIEW‑2/4/6]

- `board_sync`: add caller-scoped `pin_version` (one lookup). `_serialize_board`: +`preset_type`, `review_enabled`. `_serialize_item`: approval fields **only** when review enabled for that board ([REVIEW‑6]).
- `board_detail` PATCH: `preset_type` owner-only; `review_enabled` per [PERM‑3] + Team-only enable ([REVIEW‑1]).
- `item_update_delete`: approval branch per §2.3; recurrence clone list explicitly excludes approval ([REVIEW‑4]).
- Pins in new `tasks/pin_views.py` (gate-module precedent); `permissions.py` **byte-identical** - any perceived need to change it stops work and returns to review ([PERM‑1]).

### 3.5 CSS (`static/css/board.css`) [BRAND‑1..3]

`.card.is-pinned` accent via `var(--yellow)`; Unassigned pill via existing `card-tag` tokens. No new tracked-caps eyebrow styles in new UI (Unslop visit: 43 existing hits are an Ask-first brand decision - Phase 2 adds none). No hex values ([BRAND‑1]).

---

## 4. Test strategy (Playwright, mapped to D5/D6 acceptance)

Harness baseline = D5 (two independent authenticated contexts, seeded sandbox app, deterministic basics). **Every surface ships only when its rows pass** ([TEST‑1]); focus rows gate merge ([TEST‑2]); negatives are mandatory ([TEST‑3]).

| ID | Case (type) | Constraints | Acceptance mapping |
|---|---|---|---|
| T‑F1 | Focus restored to pin after keyboard toggle (pos) | FOCUS‑1/2, TEST‑2 | D6/A3 check 1 |
| T‑F2 | Focus restored to check after pin-triggered update (pos) | FOCUS‑1/2 | D6/A3 check 2 |
| T‑F3 | Pin focus never lands on edit (neg) | FOCUS‑1 | A3 wrong-element regression |
| T‑P1 | Cross-context propagation ≤1 poll, no reload (pos) | SYNC‑2, PIN‑1 | D6/A1 |
| T‑P2 | Zero revision bump from any pin op (neg) | SYNC‑1 | D6/A1 |
| T‑P3 | Other-user isolation (neg) | SYNC‑2, PERM‑1 | D6/A1 |
| T‑P4 | Mid-edit deferral + draft intact (pos) | SYNC‑3 | D6/A1 |
| T‑P5 | Duplicate absolute ops are no-ops (pos) | SYNC‑4 | D6 fix-check |
| T‑P6 | Revocation → 404 + purge (neg) | PIN‑4, PERM‑4 | D6/A1 |
| T‑P7 | Unauthenticated pin attempt (neg) | PIN‑3 | Q9 |
| T‑P8 | Guest pins only shared-list items (neg) | PERM‑4 | Frozen scoping; ship-blocker |
| T‑P9 | Persistence across logout/restart (pos) | SYNC‑2 | §2.2 invariant |
| T‑I1 | Hierarchy rendering a–d seeded cases (pos) | IDENT‑1/2 | Q4/Q5, D6/A3 |
| T‑I2 | Cap 3 + badge; badge click inert; aria complete (pos+neg) | IDENT‑3/4/5, DATA‑1 | D6/A3 |
| T‑I3 | Legacy card: Unassigned, **no owner avatar** (neg) | IDENT‑2 | Chart rule |
| T‑I4 | Personal compact vs Team standard density (pos) | IDENT‑3, PRESET‑1 | D1 |
| T‑D1 | Mouse drag reorder/move; pins travel as view state (pos) | SYNC‑5 | D6/A3 |
| T‑D2 | **Touch tap vs hold on pin button** (pos+neg) | FOCUS‑3 | A3 residual - first verification task |
| T‑D3 | Drag locks under sort/filter/search (neg) | Audit §8.2 | Existing behaviour preserved |
| T‑D4 | Keyboard move/open/close (pos) | FOCUS‑2 | D6/A3 |
| T‑R1 | Approval happy path + approver stamp (pos) | REVIEW‑1, PERM‑2 | D2 |
| T‑R2 | Completion/move/delete unaffected while pending (neg) | REVIEW‑2 | A2/D2 |
| T‑R3 | Approval on Personal board → 400, nothing serialised (neg) | REVIEW‑1/6 | D2 |
| T‑R4 | Approval on subtask → 400 (neg) | REVIEW‑5 | D2 |
| T‑R5 | Viewer/workspace_viewer approval denied; revoked editor loses rights (neg) | PERM‑1/2, TEST‑3 | Frozen semantics |
| T‑R6 | Recurrence clone starts Neutral (neg) | REVIEW‑4, LIFE‑2 | A2/D2 |
| T‑R7 | Invalid approval value → 400 (neg) | §2.3 | Contract |
| T‑S1 | Preset change: non-owner 403; owner OK; access identical before/after (neg+pos) | PRESET‑1/4, PERM‑1 | D1 neutrality proof |
| T‑S2 | Review toggle: Personal enable 400; viewer 403; disable preserves states (neg) | REVIEW‑1, PERM‑3 | D1/D2 |
| T‑S3 | Pre-existing boards default Team, access unchanged (pos) | PRESET‑3 | Migration rule |
| T‑C1 | New error paths carry action+recovery copy (neg) | COPY‑1 | Unslop visit Noticeable |
| T‑C2 | No middle-dot meta in new drawer/activity rendering (neg) | COPY‑2 | Unslop visit Minor |

Detector re-run on touched dirs is part of the suite's exit criteria (Unslop verify step): ≥0 *new* `oops-error`/`focus-removed` (verified-in-context only) findings in Phase 2 files.

---

## 5. Risk mitigation register

| # | Risk (constraints) | Trigger / metric | Mitigation in spec | Contingency |
|---|---|---|---|---|
| R1 | **Provisional cap N=3** [DATA‑1] - real assignee distributions unknown (census formally unavailable) | Census histogram shows >3‑assignee cards material; threshold X set by PO on data arrival (undefined here by design) | Aria/drawer always list everyone ([IDENT‑5]); cap is presentation-only | Revisit cap/density by spec amendment; no schema impact |
| R2 | **500‑card target unverified** [DATA‑2] - evidence is modelled + small-board browser runs | Phase 2 seeded load test (500+ cards): pin fetch + sync latency | Indexed pin slice ([SYNC‑2]); sync growth O(1) | Paginated/cursor slice fetch via amendment before merge |
| R3 | **Touch hold-drag from pin button** [FOCUS‑3] - tap proven, hold unexercised | T‑D2 (first harness verification task) | Whole-card Sortable delay + existing button precedent ([A3]) | Exclude pin from drag initiation (Sortable filter) or enlarge tap zone - interaction refinement, not a workaround forced into production |
| R4 | Pin version counter contention [SYNC‑4] | Concurrent two-device pinning | Same-transaction increment; version is advisory (mismatch ⇒ refetch) | Worst case one extra fetch; never divergence |
| R5 | "Done ≠ approved" confusion [REVIEW‑2] | Support feedback | Distinct wording; approval gates nothing | Copy refinement only |
| R6 | Rollback data loss (pins/preset/approval) | Rollback invoked post-launch | Additive migrations; mandatory export step (§1.4); forward-fix preferred | Loss scoped to Phase 2 features by construction |
| R7 | Revision creep from approval spam [SYNC‑1 analogue] | Sync-rate monitoring | No-op sets never bump (§2.3); pins never bump at all | Rate-limiting is out of scope unless measured |
| R8 | Compact Personal density hides assignees [IDENT‑3] | Owner feedback; census counts | Aria complete; owner reclassifies in one action ([PRESET‑4]) | - |
| R9 | A11y regressions in new controls [TEST‑2] | T‑F*/T‑I* + manual SR pass (Phase 2) | Focus branch + aria contracts specified; detector gate (§4) | Fix before merge; visual design unchanged |
| R10 | Guest pin leakage via visibility filtering [PERM‑4] | T‑P8 | Server-side visible-list filtering; frozen helpers reused | **Ship-blocker** if T‑P8 fails |
| R11 | Missing `.github/ai-context.md` (Unslop Ask-first) | File supplied mid-flight with conflicting constraints | This spec cites Phase 1 Final Spec + chart as governing; any new file is treated as material to review, not silent override | Reconcile via spec amendment before coding the affected surface |

---

## 6. Sequencing constraints for the coding phase (post-approval)

1. Migrations 0016→0018 → serializers → pin module + sync `pin_version` → frontend pin slice + focus branch → identity/overflow → preset/review fields → approval path → CSS → harness tests T‑* graduating with each surface ([TEST‑1]).
2. `tasks/permissions.py` byte-identical ([PERM‑1]); templates/comments/calendar stay flag-off ([FLAG‑1/2/3]).
3. Every colour is a `theme.css` variable ([BRAND‑1]); every new error satisfies [COPY‑1]; no new tracked-caps styles (Unslop Ask-first).
4. Detector re-run clean (no new verified findings) on all touched dirs before merge.

*End of Phase 2 Implementation Specification v2. Submitted for human review - no implementation has begun.*
