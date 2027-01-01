# Astute Redesign - Current-State Audit (2026-12-21)

> Scope: original eight-phase visual redesign + Personal/Team board experiences.
> Method: code inspection, local test execution, Playwright harness (S1–S7),
> seeded-board screenshots at 1280/1024/768/375/320px (dark + light, drawer),
> production asset byte-comparison, token contrast computation, Unslop detector
> (53 files) + UI Skills baselines (`ibelick/improve-ui`,
> `ibelick/fixing-accessibility`, `jakubkrehel/viewport-audit`).
> Screenshots: `%TEMP%\opencode\astute-audit\` (team/personal at the widths above).
> This audit changes no product code. Implementation waits for plan approval.

## Axes (separate verdicts, per brief §6)

| Axis | Verdict |
|---|---|
| Visual implementation | Redesigned shell/board/cards/drawer present and coherent in both themes; legacy dead CSS and duplicate shell definitions remain in `theme.css`; hardcoded hex sprawl remains |
| Functional | Preserved. Preset/pin/review implemented per signed spec ([`architecture/phase-1-final-spec.md`](architecture/phase-1-final-spec.md), [`architecture/phase-2-implementation-spec.md`](architecture/phase-2-implementation-spec.md)); `tasks/permissions.py` untouched since Gates 0–5 |
| Local tests (run this session) | Django full suite **230 tests OK**; layer suites 31 OK; Playwright **S1–S7 PASS** (harness exit 0) |
| Production deployment | `static/js/app.js`, `board.css`, `theme.css` served from production are **byte-identical to local `main` (1de4880)** (CSS compared line-ending-normalised; prod uses manifest-hashed filenames). Migrations 0016–0018 success is inferred from the completed Vercel build only - DB not inspected. **Authenticated production verification: BLOCKED** (no prod credentials). Production `FEATURE_*` env state: **BLOCKED** (no `FEATURE_*` in `.env.example`; flags default OFF when `DEBUG=False`, `config/settings.py:328`) |
| Personal boards | Implemented: compact identity (1 avatar + `+N`), review unavailable/inert, pinning, creation selector, owner-only reclassification. Defects: no density CSS beyond avatar cap; UI labels conflate preset with workspace/visibility (below) |
| Team boards | Implemented: ≤3 avatars + `+N`, creator fallback, `? Unassigned` pill, optional review (OFF by default), approval badges + drawer controls gated Team+review+top-level |

## Load-bearing defect: preset / workspace / visibility conflation

Three independent axes share one word in the UI:

- Sidebar group **"Personal boards"** = boards with **no workspace** (`frontend/src/sidebar.ts:45-66`) - it contains Team-preset boards.
- Board header kicker shows workspace name, or **"Personal"** when the board has no workspace (`frontend/src/boardView.ts:220`) - the seeded **Team** board screenshot is literally labelled `PERSONAL · PRIVATE`.
- The visibility pill (`Private`/`Workspace`, boardView.ts:221-226) is a third axis, correctly separate, which makes the kicker's "Personal" actively misleading.
- No preset indicator exists in the sidebar item or board header; preset is discoverable only via the board menu (owner-only).

This violates the brief's Phase 2 acceptance ("Board type must be visually understandable", "must not imply Personal means private") and `PHASE_2_IMPLEMENTATION_SPEC` PRESET-2 in presentation (data layer is correct - preset is explicit and persisted, migrations 0016–0018).

## Phase matrix

Classifications: Complete+verified / Implemented-unverified / Partial / Missing / Blocked.

### Phase 1 - Foundation & tokens: **Partially implemented**
- Canonical tokens verified in `static/css/theme.css` (bg `#091727`, card `#F5F3EA`, yellow `#F5B814`/`#FFD044`, panel/nav/workspace, card-ink `#172B40`; Bricolage Grotesque + Instrument Sans). Light theme via same variables; persists via localStorage + pre-paint script (`templates/base.html:19-40`). ✔
- Defects: 85 hardcoded hex occurrences / 52 distinct in `board.css` (243 six-digit hex across `static/css`) - violates BRAND-1 ("CSS variables only"); duplicate `.topbar`/`.sidebar`/`.shell` definitions in `theme.css` vs `board.css`; dead pre-Kanban list CSS in `theme.css` (`.sheet`, `.tally`, `.task`, `.task-group`… - referenced nowhere); unused Tailwind entry `frontend/src/input.css` (no template loads it); manual `?v=gate7` cache strings (harmless in prod due to manifest hashing, stale elsewhere).

### Phase 2 - Application shell: **Partially implemented**
- Shell/topbar/sidebar/search/account redesigned and coherent (screenshots 1280, light+dark). ✔
- Preset legibility fails (see load-bearing defect). Sidebar collapse/menus work locally; mobile nav screenshot verified at 375/320.

### Phase 3 - Kanban board: **Implemented (signed-spec scope); Partial vs master brief**
- Columns/cards redesigned; identity hierarchy verified visually: Team 3 avatars + `+2`, creator-only avatar, `? Unassigned`; Personal 1 avatar + `+2` (screenshots). Approval badges on cards. ✔
- Personal distinction is avatar-cap only - `board.css` contains zero preset-scoped selectors (no compact density/padding). Pin/edit actions are `opacity:0` until hover/focus-within on desktop (`board.css:796-823`); visible on touch (`hover:none` rule, verified at 375px).

### Phase 4 - Board interactions: **Complete and verified (local)**
- Playwright S1 (focus preservation incl. pin branch), S2 (pin sync, zero revision bump, deferral), S4 (mouse drag, Ctrl+Arrow keyboard move, drag lock under sort, touch tap-vs-hold pin) all PASS this session. `prefers-reduced-motion` handled in CSS.

### Phase 5 - Task drawer: **Implemented, locally verified; unverified in production**
- Drawer matches board identity (screenshot). Approval section gated `preset_type==="team" && review_enabled && !parent_id` (`drawer.ts:586`); labels/assignees/creator/due/repeat/subtasks/notes/cover present. Personal boards show no approval UI. Error copy specific (S6 PASS). Minor: approval block sits below assignees/creator (scroll needed).

### Phase 6 - Supporting UI: **Partially implemented; production state Blocked**
- Modals, menus, sharing, search, palette, toasts, trash, import/export, settings (reuse `board.css` via `settings_base.html`), auth (`auth.css`, mobile pass) are restyled in code.
- All Gate 2–5 surfaces (comments, templates, calendar, audit, transfer, guest links, offline, low-data, i18n) default **OFF** in production unless env enables them; repo cannot prove prod state. Local == prod appearance for these surfaces is therefore **unverified**.

### Phase 7 - Responsive/mobile: **Implemented; production unverified**
- Breakpoints 1100/980/760/460/400 in `board.css`. Screenshots at 1280/1024/768/375/320: `scrollWidth == innerWidth` at every width (no page overflow); mobile topbar, FAB "+ New card", touch-move hint, board dots intentional. Personal at 375 not captured (capture script timed out on hidden sidebar; same density code path as desktop shot).
- Touch targets: theme toggle 44px ✔; pin button 32px on coarse pointers (`board.css:819`) - below 44px guidance, needs fix or documented exception.

### Phase 8 - QA/a11y/release: **Partially implemented; release verification Blocked**
- ✔ Django 230 OK, Playwright S1–S7 OK (this session). ✔ Prod bundles byte-identical to `main`.
- Missing: axe-core (absent from repo), Lighthouse (absent), recorded screen-reader pass (none). Measured token contrast (WCAG ratio): `--faint` on `--bg` **4.23**, light-theme `--faint` on `--bg` **2.84**, `--card-muted` on `--card` **4.28** - below 4.5 for small text (known AA defects). Prio-high as text on card 3.24 where used textually.
- Blocked: authenticated production verification; prod DB schema/migration inspection; staging PostgreSQL (build-plan.md §"Phase 2/3 production release validation" records the same gaps honestly).

## Unslop pass (detector, 53 files, triaged in context)
- `focus-removed` ×3 (docs/features CSS): **waived** - replaced by `:focus-within`/border+ring in context (same verdict as prior visit 2026-12-21-0819).
- `tracked-caps-label` ×~40: pervasive house style = **Ask-first brand decision**, not a defect to strip.
- `template-punctuation` (palette footer middle-dots, dashboard.html:394): minor, real.
- Rest: minor tells in secondary CSS (analytics/auth/docs), verify-in-context during treatment.
- Prior visit score 16/24 (code-only). This pass saw live screens; verdict recorded in `.unslop-anything/visits/`.

## Prioritized completion plan (awaiting approval)

**P0 - meaning & production truth**
1. Disambiguate the three axes in UI copy: sidebar fallback group label ≠ "Personal boards"; header kicker fallback ≠ "Personal"; add explicit preset pill (Personal/Team) in board header, visually distinct from visibility pill; preset marker in sidebar board item. (Copy choice for the no-workspace group is a product decision - options in plan discussion.)
2. Production verification access: one owner + one member test account (or Vercel env read) → verify authenticated prod (preset UI, pins, review toggle, `data-feature-*` state, migrations applied). Until then Phase 8 prod = Blocked.

**P1 - Phase 1 hygiene + Personal density**
3. Remove dead legacy CSS from `theme.css`; dedupe shell definitions; tokenize `board.css` hexes to variables; resolve unused `frontend/src/input.css`; refresh `?v=` strings.
4. Preset-scoped compact density for Personal cards (padding/meta/avatar size via board container `data-preset`), same design system.

**P2 - QA closure (Phase 8)**
5. axe-core in e2e harness (board/drawer/modals @1280+375); fix measured contrast failures (faint tokens both themes, card-muted); Lighthouse recorded; screen-reader pass; pin target 44px or documented exception; add 320/768 + personal-mobile screenshot asserts.

**P3 - flag & polish decisions**
6. Decide and document production `FEATURE_*` profile (`.env.example`); align local/prod.
7. Unslop minors (palette footer punctuation); tracked-caps remain Ask-first.

Working-tree note: `package.json` has an unrelated uncommitted `dev` script not made by this audit; left untouched. SQLite WAL sidecars in repo root belong to a running dev server; left untouched.

## Addendum - P0 implemented (2026-12-21, plan approved)

- Sidebar workspace-less group renamed "Personal boards" → **"No workspace"** (`sidebar.ts`); header kicker fallback "Personal" → **"No workspace"** (`boardView.ts`).
- New explicit **preset pill** in board header (`#board-preset-pill`, "Personal board"/"Team board", `data-preset` styling in `features.css`), distinct from the visibility pill; rendered on mobile too (kicker row kept, workspace/visibility hidden ≤760px).
- Sidebar board items carry a **preset tag** ("Team"/"Personal", `aria-hidden`) and full `aria-label` ("<name>, Team board").
- Verified: `tsc --noEmit` OK, Playwright S1–S7 PASS (41 checks), Django layer suites OK, screenshots at 1280/375/320 (`%TEMP%\opencode\astute-audit\p0b-*.png`). Production authenticated verification remains **Blocked** pending prod test access; deploy via PR merge to `main` (Vercel build).
