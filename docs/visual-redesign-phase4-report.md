# Astute Visual Redesign - Phase 4 Report: Supporting Screens and Secondary Interface

**Date:** 2026-12-22 · **Status: COMPLETE - ready for OWNER/ARCHITECT VISUAL REVIEW (acceptance not self-declared).**
**Base:** `6d326bd` (Phase 3B report) on `main`. Implementation commit `5a310e3`.
**Numbering note:** the Phase 0 roadmap called this work "Phase 6 - Supporting UI"; the Phase 4
directive renumbered it. Phase 5 (task drawer) numbering is unchanged. Recorded here so the
two schemes cannot be confused in later reports.

Evidence classes: **[V]** executed/verified this phase · **[D]** existing documentation.
All browser evidence from an isolated throwaway fixture (repo e2e seed + Phase 4 fixture
additions below, TEMP database); no real user data touched. Production appearance
**unverified** (hosted-app authentication remains BLOCKED - no test credentials exist in
this environment; no deployment was made).

## 1. Preflight - verified repository state [V]

- Branch `main` @ `6d326bd` at start; `origin/main` 4 commits behind (local-only Phase 3B
  stack preserved). Working tree clean except pre-existing untracked
  `.unslop-anything/visits/`, `wiring.json`, `db.sqlite3-shm/wal` - preserved, never staged.
- Read: Phase 3B/3/2/1/0 reports, `docs/build-plan.md`, `.unslop-anything/chart.md`,
  `theme.css`, feature-flag code in `config/settings.py`, token audit script, e2e/perf
  harnesses. Repo reality checked directly (the standing `CLAUDE.md` describes a Tauri app;
  this repository is Django + vanilla TS + plain CSS - followed the repository).
- **Unslop baseline re-measured before editing:** locked 5-file set
  (`board.css`, `features.css`, `boardView.ts`, `cardView.ts`, `chips.ts`) = **45 findings**
  exactly as locked at Phase 3B close; broad set (`static/css` + `templates` +
  `frontend/src`) = 67 findings / 67 files. Both re-run after (see §9).

### 1.1 Feature flags [V] - `config/settings.py:348-361`

| Flag | Short key (`data-feature-*`) | Default | Local DEBUG fixture | Production |
|---|---|---|---|---|
| `FEATURE_COMMENTS` | `comments` | ON in DEBUG/test, OFF prod | 1 | **Unknown** |
| `FEATURE_NOTIFICATIONS` | `notifications` | " | 1 | **Unknown** |
| `FEATURE_AUDIT` | `audit` | " | 1 | **Unknown** |
| `FEATURE_TEMPLATES` | `templates` | " | 1 | **Unknown** |
| `FEATURE_CALENDAR` | `calendar` | " | 1 | **Unknown** |
| `FEATURE_TRANSFER` | `transfer` | " | 1 | **Unknown** |
| `FEATURE_GUEST_LINKS` | `guest_links` | " | 1 | **Unknown** |
| `FEATURE_OFFLINE` | `offline` | " | 1 | **Unknown** |
| `FEATURE_LOW_DATA` | `low_data` | " | 1 | **Unknown** |
| `FEATURE_I18N` | `i18n` | " | 1 | **Unknown** |

Mechanism: `_env_bool(name, _flag_default)` with `_flag_default = DEBUG or "test" in sys.argv`;
off ⇒ endpoints 404 and controls absent (verified dormant semantics unchanged by this phase -
no flag code touched). **Verification limit:** every flagged surface below (comments slot is
Phase 5; notifications panel, templates/calendar/audit/transfer/preferences modals, guest
links, offline banner) was verified only in the local DEBUG fixture (all flags 1).
Production flag state and appearance remain **BLOCKED/unverifiable** until env/test-account
access is provided. Nothing was inferred about production.

### 1.2 Baseline capture [V]

Identical seeded fixture before/after (fresh TEMP SQLite per run, `tests-e2e/seed.py` +
documented additions, identical both runs): alice promoted staff/superuser (fixture-only, so
`/insights/` renders); lists **Done** (genuinely empty, created via `POST /api/lists/`) and
**Review queue** (user colour `#5B8DEF`, proves customisation preservation); label
"P4 fixture" (renders the label filter); one viewer guest link (public page);
workspace + board (renders the workspace-manage control). 42 captures per run (board, board/
column/user menus, 13 modals, palette + empty, search + empty, notifications, toast attempts,
profile/notification settings, insights, docs, report-bug, guest page, login, light theme,
768/375/320 widths, mobile search/share/settings). Console errors **0**, network failures
**0** in the final before-run. Overflow asserted programmatically on every capture
(`scrollWidth <= innerWidth`): **0 failures** both runs.

Toolbar chrome (topbar + board header, the Phase 3B ~40%-of-viewport mobile carryover):
375px and 320px = **333.36px before and after (identical)**; 768px = 328.75px both.
No permanent rows added; supporting overlays remain overlays (§5.4 satisfied by measurement).

## 2. Design plan and intended transformation [V]

Phase 3B recomposed the board onto a cream canvas with white cards, but every supporting
surface still used the legacy navy system: navy modal/palette/toast/search/notification
slabs floating over the cream board (`--panel` rgb(16,36,58) measured), heavy
`--shadow` + backdrop blur, radius sprawl (3/4/12/14/16/20px across equivalent panels),
settings/analytics/docs on navy dotted canvases, and a bare unstyled guest page.
Phase 4 moves **all floating/supporting surfaces onto the Phase 3B paper system** -
the same scoped token values Phase 3B already uses inside `.main` - in both themes,
while the navy shell/sidebar/topbar (Phase 2) and drawer (Phase 5, untouched) keep
their identity. CSS-first; two minimal TS presentation fixes (stage attribute;
account-menu close). No backend, schema, API, permission, flag, or dependency changes.

## 3. Token governance [V]

**New tokens (3, owner-approved Option A):** `--column-todo:#E9F0F8`,
`--column-doing:#FBF2DB`, `--column-done:#EAF5ED` - declared in `theme.css` `:root`
(directive §4.2). Justification: no existing token expresses stage defaults; they are
consumed only behind `:not(.has-color)`, so saved user colours (`--column-color` path,
`tests_column_colors.py`) always win - proven live: the coloured "Review queue" fixture
column renders its user gradient unchanged in before/after computed styles, and starter
titles map via `data-stage` emitted by `boardView.columnHTML` (exact starter titles
`To do`/`Doing`/`Done` only; renamed/custom lists keep the Phase 3B well). Contrast on
tints: ink `#172B40` 12.56–12.93:1, muted `#4E637C` 5.38–5.54:1 (≥4.5:1 ✓).

**Paper surface scope (no new theme tokens):** surfaces re-scope existing token *names*
to the Phase 3B `.main` values (`--panel:#FFFFFF`, `--well:#FBF8F0`,
`--line:rgb(23 43 64/.12)`, …) plus cream-verified text tones
(muted 5.13–6.18:1, faint `#556B82` 4.58–5.51:1, danger `#A32328` and success `#1B6A3B`
5.5–7.4:1 across the scoped surfaces; focus ring ink, ≥12:1 on paper). Token audit:
`python scripts/audit-tokens.py` → **106 column-related rules, 0 hardcoded hex**.

## 4. Implementation summary [V] (commit `5a310e3`, 15 files, +138/−62)

- **`board.css`** - scoped paper token block for `.modal,.palette,.menu-panel,
  .search-results,.notifications-panel,.toast` (restrained `--shadow`, ink focus rings,
  light date-picker scheme, link/danger/success tones); modal/palette radius 16→12px
  (all breakpoints); board/column menu panels fixed to a compact **224px** width
  (they previously shrink-to-fit to a ~900px sheet - measured defect at 1280px;
  JS float-positioning now measures the true width); `.overlay` backdrop blur removed
  (drawer overlay rule untouched - Phase 5 decision preserved); palette item icon tile
  background dropped (icon now inline in text colour; selected state keeps its yellow tile);
  stage-tint rules behind `:not(.has-color)`.
- **`features.css`** - notifications panel 12px radius; offline banner cream-context tones.
- **`settings.css`** - cream canvas for `.settings-main`/`.gate` (dot texture removed),
  paper panels at 12px, ink focus, light date scheme, warn-status gold-ink; **guest page
  styled for the first time** (paper item rows, wider gate card via `:has(#guest-app)`).
- **`analytics.css`** - cream canvas/paper panels, panel radii 4/16→12px, hero figure in
  scoped gold-ink (contrast-safe on paper), utility headline reduced
  (clamp max 2.5rem→1.9rem).
- **`docs.css`** - cream canvas with ink text; navy topbar re-declares its shell tokens
  (no contrast regression); hero reduced (3rem→2.1rem max); kicker in gold-tag ink.
- **`theme.css`** - the 3 stage tokens (§3).
- **`boardView.ts`** - `data-stage` from exact starter titles (presentation only).
- **`preferences.ts`** - opening Preferences now closes the account `<details>` menu
  (it previously stayed open behind the modal - visible in the before capture).
- **Templates (7)** - cache strings `?v=phase4` only (theme/board/features/settings/
  analytics/docs/guest + `app.js`). No markup/behaviour changes.
- Untouched by design: drawer + drawer overlay blur (Phase 5), board composition/cards
  (Phase 3/3B, except additive stage tint), shell/sidebar (Phase 2), auth pages,
  filters markup, all behaviour/API/permissions/flags.

## 5. Component inventory and acceptance [V]

Evidence: `%TEMP%\astute-p4-before-shots\` → `%TEMP%\astute-p4-after-shots\`
(42 captures each, numbered 01–40; `24b-toast-genuine.png` is the corrected toast
capture - see limitations). PASS = rendered before/after inspected + behaviour unchanged
(e2e/Django green). All flagged items are local-DEBUG-verified only (§1.1).

| # | Component (location) | Status |
|---|---|---|
| 1 | Board search + results (`board.css` `.search-results`, `search.ts`) | **PASS** (13/14 incl. genuine empty) |
| 2 | Command palette (`palette.ts`) | **PASS** (11/12 incl. genuine empty) |
| 3 | Board menu (`dashboard.html` `#board-menu`) | **PASS** (02; 900px sheet → 224px menu) |
| 4 | Column menu + colour picker (`boardView.ts`) | **PASS** (03; picker dots/selected states on paper) |
| 5 | Account/user menu (`dashboard.html` `.user-menu`) | **PASS** (22) |
| 6 | Filter tabs + label/assignee selects (Phase 3B toolbar) | **PASS** no-change (already cream-coherent; rendered in 01) |
| 7 | Share modal (`modals.ts`) | **PASS** (04 dark, 32 light, 35 mobile sheet) |
| 8 | Labels modal (`features.ts`) | **PASS** (05) |
| 9 | Workspace modal (`features.ts`) | **PASS** (06) |
| 10 | Activity modal | **PASS** (07) |
| 11 | Trash modal | **PASS** (08) |
| 12 | New-card modal | **PASS** (09) |
| 13 | Confirm modal | **PASS** (10, real delete-list trigger, cancelled) |
| 14 | Templates modal *(flagged)* | **PASS** local (16) |
| 15 | Calendar modal *(flagged)* | **PASS** local (17 incl. genuine empty range) |
| 16 | Audit modal *(flagged)* | **PASS** local (18) |
| 17 | Guest-links modal *(flagged)* | **PASS** local (19) |
| 18 | Transfer modal *(flagged)* | **PASS** local (20) |
| 19 | Preferences modal *(flagged)* | **PASS** local (21; menu-close fix verified) |
| 20 | Notifications panel *(flagged)* | **PASS** local (15; genuine empty state) |
| 21 | Toast / feedback | **PASS** after (`24b`, genuine new-list toast; paper/12px computed) - before-toast **NOT CAPTURED** (see §10) |
| 22 | Sidebar board/workspace selection + new-board form (Phase 2) | **PASS** no-change (23 + all board shots) |
| 23 | New-workspace inline form | **NOT VERIFIED** (same inline-form styling as 23; not separately opened) |
| 24 | Settings pages: profile, notification prefs (`settings.css`) | **PASS** (25/26/36/38) |
| 25 | Settings sub-pages: email, password, 2FA/MFA, social connections | **NOT VERIFIED** individually (share the restyled scoped CSS; not captured) |
| 26 | Owner insights/analytics (`analytics.css`) | **PASS** (27) |
| 27 | Docs / Help & FAQ (`docs.css`) | **PASS** (28/37) |
| 28 | Guest-link public page (viewer) | **PASS** (30); editor + password-locked states **NOT VERIFIED** |
| 29 | Login / auth entry | **PASS** no-change (39/40, already coherent); signup/MFA/social/account flows **NOT VERIFIED** |
| 30 | Report-a-bug form | **PASS** (29); send-feedback form **NOT VERIFIED** separately (same shell) |
| 31 | Offline banner *(flagged)* | **NOT VERIFIED** (online fixture; cream tones applied in CSS) |
| 32 | Loading states | **NOT VERIFIED** (no capture on fast local stack; no layout-affecting change introduced) |
| 33 | Stage column tints (Option A) | **PASS** (01/31 computed styles exact; custom colour preserved) |
| 34 | Task drawer | Out of scope (Phase 5) - untouched, verified by diff |
| 35 | Email templates | **NOT VERIFIED** (no visual change made; parity check only per roadmap) |

## 6. Interaction states, keyboard, accessibility [V]

Default/hover/focus/active/selected/disabled/empty/error/success states were exercised
through the capture flows (menus open/close via Escape, palette Ctrl+K + typing, search
typing, modal open/cancel, confirm trigger, mobile sheets). Focus rings on paper surfaces
are now ink (`outline-color:#172B40` scoped rules in board/settings/analytics/docs) instead
of low-contrast yellow-on-white; global `:focus-visible` elsewhere untouched. S1 focus
suite green (3/3). Contrast figures in §3 are computed (WCAG luminance), and Phase 3B's
cream-context pairings are unchanged. A full screen-reader pass remains Phase 8 scope.

## 7. Functional and architectural preservation [V]

No changes to Django views/models/migrations, API contracts, permissions
(`tasks/permissions.py` untouched), sync/revision semantics, Sortable sites, keyed
reconciliation, focus-restore branches, optimistic paths, or feature-flag wiring.
`git diff` for the implementation commit touches only the 15 files in §4.
Existing user customisations preserved: column colours (above), label colours (data),
theme preference, sidebar-collapse preference (cache-string bump only).

## 8. Tests and performance [V]

| Check | Command | Result |
|---|---|---|
| Typecheck + build | `npx tsc --noEmit`; `npm run build` | PASS (bundle 239.5 KB) |
| Django system/migrations | `manage.py check`; `makemigrations --check --dry-run` | PASS / clean |
| Django full suite | `.venv\Scripts\python.exe manage.py test` | **251 tests OK** |
| Django targeted (column colours + perf budgets) | `manage.py test tasks.tests_column_colors tasks.tests_perf_budgets` | **21 tests OK, exit 0** |
| Playwright e2e S1–S8 | `npm run test:e2e` | **PASS 76/76** (focus 3, pin 10, identity 8, dnd 5, revocation 5, copy 3, preset 7, fonts 35), exit 0 |
| Restoration (CI subset, desktop30) | `node tests-perf/restoration.spec.mjs --ci` | warm initial p95 **13.8ms** (<50), requests median 3 (≤4), reload-2G p95 360ms (<600 local subset), account-switch clean |
| Restoration (full reps, desktop30) | `node tests-perf/restoration.spec.mjs --only=desktop30` | warm p95 **15.1ms**, modal-create commit p95 **7.1ms** (<10, G-C), requests medians 3/1, reload-2G p95 389ms |
| Perf-phase3 correctness | `node tests-perf/verify-phase3.mjs` | **PASS**, exit 0 |
| Token audit | `python scripts/audit-tokens.py` | 106 column rules, **0 hex findings** |
| Unslop wiring | `record.js --check <changed files>` | **143/143 ids kept** |

Budgets G-A/G-C/G-F and the local reload subset hold after the change (CSS-only +
one attribute string; no request/render-path change). G-B is encoded in the CI baseline
harness rather than the restoration subset and was not re-run locally (same limitation
recorded at Phase 3B). **G-I (reference-vantage reload) remains UNVERIFIED** - local
simulated-2G numbers are not a production claim. No thresholds were edited.

## 9. Unslop continuity [V]

Same detector command and 5-file set as Phase 3B:
`detect.js board.css features.css boardView.ts cardView.ts chips.ts --platform web`.
**Before 45 → after 44 findings; zero new findings** (per-rule counts identical except
`token-sprawl` 2→1: the mobile notifications rule in `features.css` changed
(radius 14→12px, in-scope unification) and its snippet no longer trips the heuristic.
This is documented here rather than silently absorbed; the palette icon-tile that my
scoped `--well-2` initially re-triggered was fixed by dropping that tile background,
restoring the locked `icon-tile` count (1, pre-existing `.touch-move-hint-icon`).
Broad set (`static/css` + `templates` + `frontend/src`): **67 → 64, zero new**; the two
additional retirements (`hover-no-focus` in `settings.css`/`analytics.css`) follow from
the new scoped `:focus-visible` rules required by §5.3 - recorded, not claimed against
the locked 45. Skills: UI Skills `ibelick/baseline-ui` + `ibelick/fixing-accessibility`
(Tailwind/React stack rules deviated - wrong stack for this codebase, as Phases 0–3);
Unslop `treat` flow, chart read first, wiring check above.

## 10. Known limitations and blocked verification

- **Production: BLOCKED.** No test credentials/env access; hosted-app authentication
  unverified; all production flag states unknown (§1.1). No deployment made. Flagged
  surfaces are locally verified only.
- **Toast before-capture:** capture 24 used quick-add, which intentionally shows no
  toast (card appears inline - verified in `boardView.ts`). The genuine toast
  (new-list flow) was captured after-only (`24b-toast-genuine.png`, same fixture
  procedure, paper/12px computed). Before-toast visual is NOT CAPTURED.
- NOT VERIFIED items are listed per-component in §5 (new-workspace form, settings
  sub-pages, guest editor/password states, auth sub-flows, feedback form, offline
  banner, loading states, email templates). None were changed in behaviour; several
  inherit the scoped CSS but were not individually rendered.
- Board-menu width: explicit 224px replaces shrink-to-fit (which measured ~900px with
  `width:100%` button children). Long localised labels could wrap earlier than before;
  no i18n catalogues ship yet (`LOCALE_PATHS` ready, build-plan), so no live regression.
- Mobile board toolbar height is unchanged at 333.36px (Phase 3B carryover) - improving
  it remains Phase 7 scope, per directive §5.4.
- Full perf baseline battery (CI `perf` job) and G-D/G-E segment gates not re-run
  (Phase 8 owns the full battery); restoration + verify-phase3 + Django budget tests
  above are the local evidence.
- Screenshots remain in `%TEMP%\astute-p4-{before,after}-shots\` (Phase 0–3B precedent);
  `evidence.json` in each records fixture, viewports, overflow assertions, computed
  styles, toolbar heights, console/network results.

## 11. Recommendation

Ready for **owner/architect visual review**. Supporting screens now share the Phase 3B
paper/cream system with the board (navy shell retained), stage tints are additive and
customisation-safe, the board-menu sheet defect is fixed, all engineering gates above
are green, and Unslop introduced zero new findings. Production verification stays
**BLOCKED** as recorded. **Phase 5 (task drawer) is not started and is not authorised
by this report.**
