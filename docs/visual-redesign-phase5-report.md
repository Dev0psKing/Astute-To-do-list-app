# Astute Visual Redesign - Phase 5 Report: Task Detail Drawer

**Date:** 2026-12-22 · **Status: COMPLETE - ready for ARCHITECT REVIEW (acceptance not self-declared).**
**Baseline commit:** `99ea97e` (Phase 4 close, verified ancestor of HEAD with `b7707a7`,
`6d326bd`, `5a310e3` all contained). **Implementation commit:** `3b063cf` on local `main`
(ahead 7 of `origin/main`; nothing pushed, nothing deployed).

Evidence classes: **[V]** executed/verified this phase · **[D]** existing documentation.
All browser evidence from an isolated throwaway fixture (repo e2e seed + Phase 5 additions,
TEMP DB). Production behaviour **BLOCKED/unverified** (hosted-app authentication unavailable;
no test credentials in this environment). Skills: UI Skills `ibelick/baseline-ui` +
`ibelick/fixing-accessibility` (Tailwind/React rules deviated - wrong stack, as Phases 0–4).
Unslop: scan-only per directive §19 (no remediation, no baseline edits beyond reporting).

## 1. Preflight and drawer inventory [V]

Read: Phase 4/3B reports, Phase 0 roadmap, [`architecture/phase-1-final-spec.md`](architecture/phase-1-final-spec.md) (Personal/Team + review
contracts), `docs/build-plan.md`. Drawer implementation mapped before any change:

| Feature | Current UI (`frontend/src/drawer.ts`) | Behaviour | Permission | Data/API | Phase 5 treatment |
|---|---|---|---|---|---|
| Header: close + kicker | `.drawer-top`, `Card in <list>` | Close via button/overlay/Escape (verified) | - | local state | Cream restyle; list name becomes stage/user-colour pill (§4) |
| Title | `#card-title-input` textarea, Bricolage | Autosave on blur/change (existing), grows to content | `list.can_edit` else readonly | `PATCH /api/items/<id>/` text | Restyle only; focus-on-open defect fixed (§6) |
| Completion | `#drawer-done` checkbox + `completedLabel` | Toggle chip/status label Painting, optimistic | editable | `is_done` | Restyle; done-checked tint kept |
| Priority | `.seg` buttons High/Medium/Low | Absolute-state coalesced queue (`queuePriority`), optimistic paint + rollback | editable | `priority` | Per-priority pressed tints (was yellow for all) |
| Due date | native date input + Today/Tomorrow/Clear quick buttons | `saveDue` + toast, rollback on error | editable | `due_date` | Overdue/today tint classes (render + on save/rollback) |
| Recurrence | `#drawer-repeat` select | Change → toast/rollback | editable | `recurrence` | Restyle via shared field tokens |
| Move to list | `#drawer-list` select + hint; "Move quickly" hint field | Optimistic local move, kicker repaint, toast, rollback | editable lists only | move endpoint, revision contract unchanged | Kicker pill repaints with target (stage/user colour) |
| Labels | `labelPickerHTML` checkbox pills (`chips.ts`) | Toggle → bindDrawerPickers save | editable | `label_ids`, user label colours | Restyle via cream tokens; colours untouched |
| Assignees | `assigneePickerHTML` avatar rows + roles | Toggle → save; role text from board members | editable; `can_be_assigned` server-side | `assignee_ids` | Restyle; identity rules untouched |
| Created by | avatar + name/date row (only when creator) | Display only | - | `creator`, `created_at` | Restyle; fallback order unchanged (assignees → creator → none/Unassigned label on card) |
| Approval | `.seg` Awaiting/Approve/Clear + current-status hint | Absolute-value set, `paintApproval`, error toast | shown only `team && review_enabled && !parent_id`; buttons disabled when read-only | `approval_status/by` | **Moved to top of field grid** (was offsetTop 907px, below fold); colours unchanged |
| Cover image | preview + upload/remove | Existing upload/resize flow | editable | cover endpoints | Restyle via tokens |
| Notes (description) | collapsible textarea, counter, debounced autosave (`flushNotes`) | Plain text only (preserved - no rich text added) | editable/readonly | `notes` (10k cap) | Restyle; position/behaviour unchanged |
| Subtasks | list + meter + add form | Toggle/create/delete with rollback | editable | child items | Restyle |
| Comments *(flagged)* | section mounted when `FEATURE_COMMENTS` on | Existing comments module | server rules | comments API | Cream via inherited scoped tokens; no behaviour change |
| Footer | "Move to trash" (danger) / autosave note / view-only lock note | Delete → confirm modal (Phase 4 surface) | editable | trash endpoint | Restyle; autosave contract preserved (no Save button added) |

Conditional/hidden inventory verified in code + captures: readonly variant (viewer),
subtask parent variant (approval suppressed, subtask rows), empty notes collapsed on
phones, comments absent when flag off (server-side omission in template is flag-gated
in `drawer.ts featureOn("comments")`), cover section only when editable/has cover,
"Move quickly" hint field (static text, `icon-tile` locked finding at board.css:2383
area unchanged).

## 2. Feature flags [V]

No drawer-specific flags exist. Flags touching the drawer: `FEATURE_COMMENTS` (comments
section; default ON in DEBUG/test, OFF in production unless env-set - `config/settings.py:352`),
`FEATURE_OFFLINE/FEATURE_LOW_DATA/FEATURE_I18N` (preferences only; not drawer UI).
Personal/Team presentation is **not** flag-gated: it is the persisted board `preset_type`
(`team`/`personal`) + `review_enabled`, decided server-side and rendered from board payload -
verified in `renderDrawer` gate (`preset_type === "team" && review_enabled && !item.parent_id`).
Local fixture: all flags on (DEBUG). **Production flag state: BLOCKED/UNVERIFIED** - local
DEBUG state was not assumed equal to production; no flag code was changed.

## 3. Design implementation [V] (commit `3b063cf`: `board.css`, `drawer.ts`, e2e S9 + runner)

- **Frame:** cream surface `#F5F3EA` via drawer-scoped tokens (same values as Phase 4
  surfaces / `.main`): ink text, white fields (`--well:#FFFFFF`), ink-12% lines.
  Radius 18→12px (coarse-pointer 20→12px; phone full-sheet unchanged at 0).
  Heavy shadow `-24px 0 60px` → restrained `-18px 0 44px -24px rgb(23 43 64/.32)`.
  **Scrim decision (deferred from Phase 0 to this phase): backdrop blur removed**;
  flat `rgb(9 23 39/.45)` in both themes.
- **Header:** kicker list name is now a pill - Phase 4 stage tokens for starter titles
  (`--column-todo/doing/done`), user `--column-color` tint (16% wash + 38% border) for
  customised columns; repainted on optimistic move, server ack, and rollback
  (`paintListPill`). Title remains Bricolage 700, wraps (verified 190-char title shot 07).
- **Priority seg:** pressed tints mirror board pills - High rose (ink `#B4232A`),
  Medium amber (`#7A5900`), Low blue-grey (`#44607C`); text labels retained (never
  colour-alone). Approval seg keeps yellow pressed state (distinct control).
- **Due date:** `is-overdue` (rose tint) / `is-today` (amber tint) classes at render and
  repainted after save success and on rollback (`paintDueState`); done tasks stay neutral.
- **Approval placement:** group moved from after Created-by (offsetTop **907px** > 796px
  visible height - below the fold) to the first row of the field grid (offsetTop **191px** -
  visible on open, satisfying the roadmap "discoverable without excessive scroll" acceptance).
  DOM order = tab order (no CSS-order divergence). All other regions kept their order and
  behaviour (notes/subtasks/comments positions unchanged; autosave contracts untouched).
- **Focus-on-open defect (pre-existing, verified in before-code):** `openCard`'s rAF
  `title.focus()` silently failed during the visibility transition - keyboard open left
  focus on the trigger behind the modal (`role=dialog`). Fixed with a guarded retry
  (80ms, only if the same card's drawer is still open; coarse-pointer guard preserved so
  touch keyboards are not summoned). Probe-verified before deciding (§6).
- **No new tokens.** Contrast (computed, WCAG): ink on cream 12.97:1; muted 5.56:1;
  faint 4.96:1; priority inks on tints 5.34–5.62:1; stage pill ink 12.56:1; seg muted
  labels 6.18:1 - all normal text ≥4.5:1. Token audit: 106 column rules, 0 hardcoded hex.

## 4. Personal / Team and review matrices [V]

| | Personal board (`PersonalBoard`) | Team board, review off | Team board, review on (`HarnessBoard`) |
|---|---|---|---|
| Approval section | Absent (count 0 asserted in capture) | Absent (gate in code) | Present at top; states Neutral/Awaiting/Approved (+Clear) |
| Approval on subtask | Absent | Absent | Absent (`!parent_id`) |
| Comments | Present when flag on (unchanged) | Present when flag on | Present when flag on |
| Identity | Assignee picker + creator row; density cap is a board-card concern (untouched) | Standard | Standard |
| Preset source | `preset_type` from board payload - never inferred (code-verified) | | |

Review semantics preserved exactly (Phase 1 D2): states Neutral/Awaiting/Approved only
(**no Rejected state exists or was invented**); approval never gates `is_done`, moves,
position, or ordinary edits (S3 + Django layer suites green; completed-task capture shows
approval "Clear" state coexisting with done). Changes-requested state: **not supported by
the model** - documented gap, nothing invented. Permissions: buttons disabled when
`!editable`; server remains authoritative (unchanged endpoints).

## 5. Screenshots and responsive evidence [V]

Identical fixture before/after (seed + additions: long-title, overdue, due-today,
multi-label, long-notes, completed cards; fresh TEMP DB per run). 20 captures/run in
`%TEMP%\astute-p5-{before,after}-shots\` (01 awaiting top, 02 approval pending scrolled,
03 approved, 04 neutral, 05 many assignees, 06 unassigned, 07 long title, 08 overdue,
09 completed, 10 labels, 11 long notes, 12 recurrence, 13 error attempt, 14–15 personal,
16 1920×868, 17 768×1024, 18 375×812, 19 320×640, 20 light theme). Overflow asserted on
every capture: **0 failures** both runs; console errors 0, network failures 0 (final runs).
Error-state capture (13) shows the optimistic pending paint; the rollback toast itself
was not captured (retry timing) - error contract is covered by S6 copy tests (green).
Drawer computed (after): bg `rgb(245,243,234)`, radius `12px 0 0 12px`, blur `none`,
title font Bricolage Grotesque, width 480px desktop / 100vw phone sheet (unchanged).

**Mobile chrome (§13):** identical method+fixture before/after → 375px **333.36px → 333.36px**,
320px **385.36px → 385.36px** (Δ 0.00 - header untouched). The 320 capture-fixture value
exceeds the Phase 4 333.36 baseline because the label-filter row wraps at 320 in this
fixture; re-measured with the canonical seed (fresh-load and resize probes):
**333.36px at both 375 and 320** - baseline replicated. Board-header wrap is pre-existing
Phase 7 scope; Phase 5 caused no delta.

## 6. Focus restoration [V]

New Playwright spec `tests-e2e/s9-drawer-focus.spec.mjs` (registered in `run.mjs`):
originating card focused by keyboard → drawer opens with focus **inside** drawer
(title textarea) → close via Escape, via close button, and after a priority update →
`document.activeElement.dataset.cardId` equals the originating card in all three.
**S9 PASS 9/9.** Capture probes recorded the same assertion before/after (both
`isOrigin=true`, `ARTICLE` card refocused) - Phase 0 contract intact; the only deviation
found (focus-on-open, §3) was pre-existing in before-code and is fixed.

## 7. Tests [V]

| Suite | Result |
|---|---|
| `npx tsc --noEmit` + `npm run build` | PASS (240.5 KB) |
| Django full suite `.venv\Scripts\python.exe manage.py test` | **251 tests OK, exit 0** (619.6s) |
| Playwright e2e (S1–S9, incl. new S9) `npm run test:e2e` | **PASS 85/85** (focus 3, pin 10, identity 8, dnd 5, revocation 5, copy 3, preset 7, fonts 35, drawer-focus 9), exit 0 |
| `tests-perf/verify-phase3.mjs` | **PASS, exit 0** (re-run this phase) |
| Token audit | 106 rules, 0 hex findings |
| Unslop wiring | 143/143 ids kept |

Backend behaviour (task CRUD, assignment, priority, due, labels, recurrence, approval
gating, preset, guest access, sync) is untouched by this diff (no `tasks/`/`config/`
changes) and covered by the full suite above.

## 8. Performance [V] - local fixture, desktop 30-card unless noted

| Metric (method) | Phase 4 close | Phase 5 before | Phase 5 after | Δ |
|---|---|---|---|---|
| Drawer-open commit p95 (harness `perf.spec --ci --ops=drawer_open`, n=7) | - (not in CI subset) | 38.0ms (med 8.2) | 40.6ms (med 7.4) | p95 +6.8%, median −9.8% (noise-range, n=7) |
| Drawer-open (probe click→open+frame, n=12) | - | p95 35.9 (med 10.8) | p95 74.0 (med 11.6) | median +7.4%; p95 outlier-driven (2nd of 12) - flagged, see below |
| Field-edit priority commit p95 (probe, n=20) | - | 32.8ms | 32.5ms | −0.9% (frame-quantised) |
| Field-edit due-quick / title-key p95 (probe, n=20) | - | 33.3 / 33.3ms | 36.5 / 33.4ms | +9.6% / +0.3% (frame-quantised) |
| Check commit p95 (harness, n=7) | - | 6.5ms | 4.2ms | improved |
| Board switch (harness op, n=7) | - | 360.9ms | 358.4ms | −0.7% |
| Warm switch initial p95 (restoration desktop30 full reps) | 15.1ms | - | 15.4ms | +2.0% (budget <50 ✓) |
| Modal-create commit p95 (restoration) | 7.1ms | - | 5.9ms | improved (budget <10 ✓) |
| Cached reload-2G initial p95 (restoration, local sim) | 389ms | - | 423ms | +8.7% (budget <600 local subset ✓; G-I prod still UNVERIFIED) |

No absolute budget violated; no request-count changes (drawer_open reqMed 0, modal 1,
switch 3). The probe drawer-open p95 outlier (74ms at n=12 while median moved 10.8→11.6ms
and the official harness p95 moved +6.8% at n=7) is recorded for architect awareness -
sample sizes are small and the added work is one guarded `setTimeout` focus retry; no
full-board rerender, Sortable reconstruction, or extra requests were introduced.
Harness gap noted per §15: no committed field-edit op exists; probe method (click →
aria-pressed/value change observed after rAF paint) is documented above, not added to
the harness (extension would need separate approval).

## 9. Unslop (§19 - scan only, no remediation) [V]

5-file locked set: **44 → 43, zero new findings.** The one retirement is the locked
`glow-shadow` on `html.light .drawer{box-shadow:-24px 0 60px -30px …}` - removed because
§5.A requires the heavy drawer shadow replaced (restrained shadow substituted).
Broad set: 64 → 63, zero new. Baseline re-lock is Phase 8 business; nothing else was
touched for Unslop reasons.

## 10. Security and data integrity [V]

Diff contains no backend, permission, API, or sync changes (`git diff` = `drawer.ts`,
`board.css`, e2e runner/spec only). Authorization stays server-side (fields render from
backend-supplied `can_edit`/preset/review flags; disabled controls remain non-interactive).
No cached/stale drawer content paths changed; snapshot identity contract untouched
(Phase 5 security lock); pin behaviour untouched (S2 green); cross-user isolation covered
by full Django suite + S5 revocation (green).

## 11. Known limitations

- **Production BLOCKED/UNVERIFIED:** authenticated production appearance, production
  `FEATURE_*` states, and G-I reference-vantage reload all unverified; flagged surfaces
  (comments) verified locally only. No deployment made.
- Error-toast visual not captured (optimistic pending state captured instead; contract
  covered by S6). Loading-state visual not captured (drawer renders from in-memory
  state; no fabricated-content risk - missing card closes drawer with existing toast).
- Guest-link drawer variant not captured (guest page has no drawer; Phase 4 surface).
- Return-focus after *overlay-click* close and after *delete* were not separately
  asserted (Escape/button/update paths asserted in S9; delete path unchanged).
- Drawer-open probe p95 outlier (§8) unexplained at n=12; medians and harness numbers stable.
- Screenshots in `%TEMP%\astute-p5-{before,after}-shots\` (precedent); `evidence.json`
  records fixture, viewports, overflow, focus probes, computed styles, toolbar heights.

## 12. Acceptance gates

| Gate | Status |
|---|---|
| Scope (no Phase 2/3B/4 redesign) | **PASS** - diff = drawer TS/CSS + S9 only |
| Design system (palette/type/tokens) | **PASS** - cream paper system, fonts unchanged, 0 new tokens |
| Drawer visuals | **PASS** - cream frame/header/fields, flat scrim, restrained shadow |
| Column context (stage tints) | **PASS** - pill uses `--column-*` / user colour, repainted on move |
| Personal preset | **PASS** - no approval UI (asserted count 0), focused task management |
| Team preset | **PASS** - collaboration + approval at top, identity hierarchy preserved |
| Review/approval gating | **PASS** local - team+review+top-level only, never gates done/moves; prod flag state **BLOCKED** |
| Task behaviour preserved | **PASS** - Django 251 OK, e2e 85/85 |
| Assignment rules | **PASS** - untouched, picker/identity captures verified |
| Responsive / overflow | **PASS** - 0 overflow failures at 1920/1280/768/375/320 |
| Mobile chrome ≤333.36px | **PASS** - Δ0.00 identical method; canonical-seed replication 333.36 (see §5 note) |
| Accessibility / focus restoration | **PASS** - S9 9/9 Playwright assertions vs Phase 0 contract |
| Performance budgets | **PASS** - no absolute budget violated; deltas §8 (probe p95 outlier flagged) |
| Security | **PASS** - no auth/permission/API/sync changes; suites green |
| Tests | **PASS** - full + targeted suites above |
| Evidence (before/after states) | **PASS** with noted gaps (error toast, loading) in §11 |
| Production | **BLOCKED** - explicitly unverified; not claimed |

**Recommendation:** ready for architect review. Phase 6 is not started and is not
authorised by this report; nothing was pushed or deployed.
