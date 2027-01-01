# Astute Visual Redesign - Phase 0 Kickoff, Baseline Verification & Execution Plan

**Date:** 2026-12-22 · **Status: COMPLETE - read-only kickoff. No visual implementation started.**
**Branch:** `feat/preset-labelling-p0` · **HEAD at verification:** `95bb9bf9f34d408b0b032c06bc5fcd90074f50f4`

This report distinguishes three evidence classes throughout:

- **[V] Verified this phase** - independently executed/read in this Phase 0 session (commands, code reads, fresh browser captures on an isolated local fixture).
- **[D] Existing documentation** - recorded in repo reports/specs; not re-run this phase.
- **[A] Assumption / open decision** - not established by evidence; requires an owner decision before dependent work.

`/baseline-ui` stack rules (Tailwind, React primitives) were deliberately not applied: Astute is Django server-rendered + vanilla TypeScript + plain CSS (brief §7). Only transferable principles were used (one accent per view, no decorative gradients/glow, errors beside the action, skeletons/empty-state clarity, reduced-motion, tabular numbers, safe areas). See §10 for the full skills/Unslop record.

---

## 1. Verified repository baseline

### 1.1 Exact state [V]

| Item | Verified value |
|---|---|
| Current branch | `feat/preset-labelling-p0` |
| HEAD | `95bb9bf` - `docs: record owner ratification of Phase 6 revised performance contract` (2026-12-22 00:34 +0100) |
| Upstream tracking | `origin/feat/preset-labelling-p0` at `b27f977`; local branch is **5 commits ahead of its upstream** |
| The 5 commits | `9835882` test(perf) modal reps 30 · `6c45c21` Phase 4 report · `98efd8e` Phase 5 report · `dd268c6` Phase 6 report · `95bb9bf` Phase 6 ratification amendment |
| Working tree | ` M package.json` (one unstaged line); untracked `.unslop-anything/visits/`, `db.sqlite3-shm`, `db.sqlite3-wal` - all preserved untouched |
| `package.json` diff [V] | Adds `"dev": "npm run build && .venv\\Scripts\\python.exe manage.py runserver"` - pre-existing, unrelated, not modified by this phase |

### 1.2 Material discrepancy vs the reported state [V]

The brief reported *"five local commits ahead of `origin/main`, whose HEAD is `b27f977`; nothing pushed."* Independent verification (`git rev-parse`, `git ls-remote origin`) shows:

- `b27f977` is the HEAD of **`origin/feat/preset-labelling-p0`**, not of `origin/main`.
- Live **`origin/main` is already `95bb9bf`** - identical to local HEAD. The five commits are therefore **contained in `origin/main`** and are not ahead of it.
- Nothing was pushed by this phase; the divergence is between the two remote branches (`main` = `95bb9bf`, `feat/preset-labelling-p0` = `b27f977`), which pre-dates Phase 0.

**Implication:** Phase 1 should be branched from current HEAD (`95bb9bf`, + this report's commit) by explicit owner decision, not assumed to sit on an unmerged feature branch. See §9.2.

### 1.3 "No application code changed during Phase 6 ratification" [V]

`git diff --stat b27f977..HEAD` = 4 files: `docs/performance-phase4-report.md`, `docs/performance-phase5-report.md`, `docs/performance-phase6-report.md`, `tests-perf/restoration.spec.mjs` (modal reps 10→30 harness change in `9835882`). No `frontend/`, `static/`, `templates/`, or `tasks/` (app) code changed across the five commits. Phase 6 §6/§8's "documentation only" claim is accurate for the ratification commit itself.

### 1.4 Baseline typecheck [V]

`npx tsc --noEmit` on HEAD: **exit 0**. (`npm run build` was deliberately not run: it would rewrite `static/js/app.js`.)

---

## 2. Ratified performance constitution (inherited, unchanged)

Source: `docs/performance-phase6-report.md` §3/§8 (owner-ratified 2026-12-22), `docs/performance-phase5-report.md` §1 (identity-before-paint lock), `tests-perf/baseline.json`, `tests-perf/check-gates.mjs`, `tests-perf/restoration.spec.mjs`, `.github/workflows/ci.yml`. [V] for harness/threshold reads this phase; pass/fail statuses are [D] from Phase 6.

### 2.1 Hard gates - app-controlled, thresholds retained verbatim

| Gate | Definition (precise, as implemented) | Target | Status [D] |
|---|---|---|---|
| **G-A** Warm-switch initial | `initialMs` = trigger → initial usable commit (`renderState` set + ≥min(30,total) cards), own-destination-size bucket, sizes 30/100/300, desktop+mobile (`restoration.spec.mjs:168`, `check-gates.mjs` phase3 mode) | p95 **<50 ms** | PASS prod (12.6–22.8 ms) |
| **G-B** Optimistic DOM commit | check / pin / quick-create / move commit timing (`check-gates.mjs` stage3 ops) | p95 **<10 ms** | PASS prod (≤5.8 ms) |
| **G-C** Modal-create commit | `measureModalCreate(...,30)` reps (`restoration.spec.mjs:325`); requests median ≤1 | p95 **<10 ms @300, n≥30** | PASS prod (7.1 ms); local marginal (11.9–12.6 ms, medians 7.8) - variance note, Phase 6 §5 |
| **G-D** JS exec segment | JS-end → initial paint | p95 **<150 ms** | PASS (medians 38–60 ms) - *new segment gate, not yet encoded in committed harness* |
| **G-E** Snapshot parse segment | all >50 KB `JSON.parse` on reload path | total **<50 ms** | PASS (~15 ms) - *new segment gate, not yet encoded* |
| **G-F** Warm-switch requests | median per switch | **≤4** | PASS |
| **G-G** DB query ceilings | `baseline.json:queryCeilings`: boards_list 22, workspaces 5, board_detail_30 50, board_detail_300 82, sync_unchanged_30 34, pins_30 8, search 133, item_create 22, item_update 17, item_move 28 | per-ceiling | PASS local; prod UNVERIFIED (masked DB creds) |
| **G-H** Full completion | `commitMs` (full board completion) | report-only | PASS (reported everywhere) |

### 2.2 Reload gates - split by where time goes (Phase 6 revised contract)

| Gate | Target | Class | Status |
|---|---|---|---|
| **G-I Reference-vantage (iad1-proximate, ≤50 ms RTT, 2G) reload initial** | p95 **<600 ms (retained)** | [NET] | **UNVERIFIED - has not passed; no claim may be made for it** |
| G-J Field reload (UK→`iad1`, warm) | median ≤1,100 ms; p95 reported with cold-start attribution, no pass/fail claim | [NET] | Monitoring band achieved (medians 554–1,071 ms) |
| G-K Document TTFB (warm, connection-reused) | median ≤500 ms at UK vantage; p95 reported | [NET][CFG] | Achieved in typical windows |
| G-L Function cold-start component | ≤1,500 ms ceiling, monitored per deploy (observed 950–1,089 ms; Hobby plan, `iad1`, Fluid compute) | [CFG] | Achieved; tier upgrade is an unapproved owner proposal (Phase 6 §4.2) |
| G-M Document transfer + discovery | median ≤350 ms at UK vantage (observed 170–280 ms; document 21.9 KB decoded) | [NET] | Achieved |
| G-N Generic shell paint | - | - | **N/A by design** - no generic shell; first paint is authenticated paint |

### 2.3 Security lock (Phase 5, ratified in Phase 6 §1)

- **No private cached data renders before identity verification.** `GET /` is `login_required`; the authenticated document carries `data-user-id` + CSRF meta - identity is server-verified in the document that enables first paint [D Phase 5 §1.1].
- `readSnapshot()` rejects snapshots whose `userId` ≠ the document's `data-user-id`; shared-device mode disables snapshots; logout / any API 401 / bootstrap error purges (`clearSnapshot()`).
- Service-worker session partitioning was **measured impossible** (no `Cookie` header visible to SW fetch events in Chromium); the document-cache prototype was reverted in full. Phase 5 code: **none in tree** [D].
- SW today: navigations network-first, hashed statics cache-first, APIs network-first with per-profile fallback; `/accounts/*`, exports, `/sw.js` never cached [D].

### 2.4 Committed CI gates vs ratified contract - read carefully [V]

`.github/workflows/ci.yml` has two jobs, both retained unchanged:

- **`test`** (Postgres 16): `npm ci` → `tsc --noEmit` → `npm run build` → Django `check` + full suite (includes perf query budgets).
- **`perf`** (30 min): Phase 1 harness in `--mode baseline` (generous regression multipliers: commit p95 ≤ baseline×2+15 ms, request median must not increase, longtasks bounded - request/query counts are deterministic hard gates), query-ceiling probe, then the Phase 3 restoration subset with `--mode phase3` gates.

**Load-bearing nuance:** the committed `check-gates.mjs` phase3 mode still encodes the **old universal reload gate** (`reload-2G initial-usable p95 <600 ms` at every vantage) and does **not** yet encode G-D/G-E segment gates or the G-I reference-vantage split. Phase 6 §3 explicitly records that encoding them requires a *future, separately-approved harness change*. Consequences Phase 1–8 must respect:

- Local restoration **FAIL(5)** (reloads 694–727 ms + modal 12.6 ms, Phase 6 §6) is the expected reading of the committed harness on identical code - it is **not** a redesign regression signal without segment attribution (G-D/G-E/G-J…G-M).
- No phase may weaken, remove, or re-average any committed gate, sample size, or measurement definition to pass. Encoding the ratified contract in the harness is a separate approved change, never smuggled into a visual phase.

---

## 3. Visual baseline - what the application looks like today

### 3.1 Method and evidence [V]

No production credentials exist in this environment (see §3.4). Fresh browser evidence was captured this phase against an **isolated fixture**: throwaway SQLite DB under `%TEMP%` (`astute-p0-phase0.sqlite3`, repo DB untouched), the repo's own e2e seed (`tests-e2e/seed.py`: alice owner; Team `HarnessBoard` with review on; Personal `PersonalBoard`; identity/approval/subtask/recurrence cases), local dev server on `127.0.0.1:8766`, headless Edge via Playwright, external network blocked. Repo working tree verified unchanged after capture. Screenshots: `%TEMP%\astute-phase0-shots\` (`01-login-1280`, `02-login-375`, `03-team-1280-dark`, `04-team-1280-drawer`, `05-team-1280-light`, `06-personal-1280-dark`, `07-team-375`, `08-team-320`, `09-personal-375`, `10-personal-320`, plus `evidence.json`).

One capture artefact was found and corrected during Phase 0: the first "personal mobile" shot actually showed the Team board (off-canvas sidebar item). Re-captured via `#mobile-menu-btn` → board item, with title/pill assertions; `09-personal-375` is now verified (`PersonalBoard`, "Personal board" pill). This matches the prior audit's recorded mobile-capture limitation [D].

### 3.2 Per-surface state

| Surface | State today | Evidence |
|---|---|---|
| **Login / auth** | Navy page, Bricolage headline ("Pick up where you left off."), login card right ("Welcome back"), left product-preview mock (illustrative mini-board), Help & FAQ footer. Mobile: single column, steps checklist hidden. Auth pages share `auth.css`. | [V] shots 01/02 |
| **App shell** | Sticky topbar: wordmark (✓ on yellow), board search with `Ctrl K` hint, notifications bell, theme-swatch toggle (flipping day/night card), account avatar. Sidebar ≤760 px becomes off-canvas with backdrop; mobile topbar collapses to menu/search/bell/theme/avatar. | [V] shots 03/07; [D] template inventory |
| **Sidebar / board switcher** | "BOARDS +" / "WORKSPACES +" tools, workspace groups, board items with glyph, name, **preset tag** (`TEAM`/`PERSONAL`), open-count. Workspace-less group is labelled **"No workspace"** (P0 fix, `e3629cc`, verified in `sidebar.ts:62-69`). Footer: members/presence stats, Trash, Export, Import. | [V] shots 03/06 |
| **Board header** | Yellow open-count tally, kicker (`NO WORKSPACE`), **preset pill** ("Team board"/"Personal board", `#board-preset-pill`) visually distinct from the **visibility pill** (`PRIVATE`), title, meta (`8 open · 2 lists · 0 done`), presence avatars, Share / + New card / + Add list / board menu (visibility, preset, review, labels, board colour, templates/guest-links/audit/transfer when flagged). | [V] shots 03/06; DOM pill texts recorded |
| **Team board** | Cream cards on navy columns (To do / Doing / Done starters), priority pills, approval badges (`Approved`, `Awaiting approval`), identity: ≤3 avatars + non-interactive `+N`. Filters (All/Open/Done), Assigned-to-me, label/assignee filters, Calendar, Sort, Activity. | [V] shots 03/05/07 |
| **Personal board** | Same shell/design system. Preset pill + sidebar tag say Personal. Card identity capped at **1 avatar + `+N`**. **No other density difference**: card padding/box/meta are identical to Team (see §3.3). Review unavailable. | [V] shots 06/09/10 |
| **Cards / metadata** | Title (Bricolage), checkbox, pin + edit actions (opacity 0 until hover/focus-within on desktop; visible on coarse pointers), priority pill, due/recurrence tags, labels (data-coloured), identity cluster, subtask meter, cover support (code). Identity hierarchy verified in DOM: 5 assignees → 3 avatars + "+2" with full aria list; legacy → "? Unassigned"; creator-only → creator avatar. | [V] DOM checks + shots; [D] hierarchy spec |
| **Task creation** | Inline "+ Add a card" per column; modal (`#card-modal`: title, list, due, priority, recurrence) + topbar "+ New card"; mobile FAB "+ New card". Modal-create is perf gate G-C (<10 ms optimistic commit). | [V] template/shot; modal not re-screenshotted this phase |
| **Task drawer** | Right drawer: title, Mark complete ("Changes save automatically"), priority segmented control, due date + Today/Tomorrow/Clear, repeat select, Move to list + keyboard hint, Labels picker, Assignees checkbox list with roles, Created by, Notes, subtasks/comments (flagged), **Approval section at the bottom (below the fold - scroll needed)**. Scrim uses backdrop blur (see §3.3). | [V] shot 04 + DOM |
| **Search / palette / notifications** | Topbar board search with results listbox; Ctrl-K command palette; notifications bell + panel (flagged). | [V] template; [D] behaviour |
| **Settings / menus / modals / sharing / trash / import-export** | Server-rendered settings pages reuse `board.css`+`settings.css` (`settings_base.html`); share modal, workspace modal, activity modal, labels modal, trash, export/import in sidebar footer; account/MFA/social templates under `templates/account|mfa|socialaccount`. | [V] template inventory; not re-screenshotted this phase |
| **Empty / loading / error / populated** | Empty column: "+ No cards yet. Add the first one below." [V shot 03]. Loading: "Loading…" meta + skeleton-free initial render from snapshot (Phase 3 progressive paint) [D]. Errors: action-specific copy contract (COPY-1, S6) [D]; no generic fallback in new paths. Populated: as captured. | Mixed [V]/[D] |
| **Responsive** | Breakpoints 1100/980/820/760/460/400 + coarse-pointer rules in `board.css`; 760 in `theme.css`/`features.css`. Measured this phase: `scrollWidth == innerWidth` (no page overflow) at **1280/1024/768/375/320** on Team, and 375/320 on Personal. Mobile keeps preset pill, hides workspace/visibility kicker; touch hint copy is context-aware; board dots + FAB present. | [V] width sweep + shots 07–10 |

### 3.3 Inconsistencies and gaps (verified)

1. **Personal "compact" density is avatar-cap only.** `chips.ts:116` caps identity at 1 vs 3; there are no preset-scoped card padding/spacing rules (`board.css` contains one `data-preset` selector - the sidebar tag colour; `features.css` styles only the preset pill). Screenshots 03 vs 06 confirm identical card boxes. The brief's Personal requirements (cleaner/more compact, individual focus, reduced clutter) are therefore **partially met in data, not yet in visual density**. [V]
2. **Hardcoded hex sprawl bypasses tokens** (executed count, hex occurrences / distinct per file): `board.css` 85/52 · `theme.css` 66/43 · `docs.css` 52/37 · `auth.css` 38/29 · `features.css` 10/5 · `settings.css` 4/4 · `analytics.css` 3/2 · `app.css` 2/1. This violates BRAND-1 / chart ("always use CSS variables") for *theme* colours. User-data colours (label/board/column colours rendered as inline styles via `normalizeHexColor`) are data, not theme bypass, and must stay data-driven. [V]
3. **Gradients present** (6 in `board.css`, 5 `auth.css`, 4 `features.css`, 2 `theme.css`, 2 `settings.css`, 1 `analytics.css`, 1 `docs.css`) [V]. Most are functional (select chevrons via `linear-gradient` stops, theme-swatch star field, strike-through animation), not decorative washes - chart says "NO gradients"; Phase 1 must classify each, not blanket-strip.
4. **Backdrop blur scrims**: `backdrop-filter: blur(2px)` on modal/drawer overlays (`theme.css` `.modal`; 4 uses in `board.css`, 2 in `theme.css`) [V count]; visible in shot 04. Chart bans blur/glassmorphism as decoration - existing scrim is a Phase 1/5 decision item.
5. **Duplicate shell definitions**: `.topbar`/`.sidebar`/`.shell` defined in both `theme.css` and `board.css` (executed selector counts) [V]; cascade order decides winners - a refactor hazard.
6. **Legacy list-era CSS in `theme.css`**: `.task-group`, `.task-meta`, `.list-tab` have **zero** template/TS usages [V]; `.sheet`/`.tally`/`.new-list`/`.filter-btn` show substring usages that need Phase 1 audit before any removal (do not delete on substring evidence).
7. **Dead/unreferenced artifacts**: `frontend/src/input.css` (Tailwind entry; 0 template references; esbuild bundles `main.ts` only) and `static/css/app.css` (compiled Tailwind; 0 template references found) [V]. Confirm-then-remove is a Phase 1 hygiene item.
8. **Manual cache strings**: every stylesheet/script link carries `?v=gate7` [V]. Harmless under Vercel manifest hashing; stale semantics elsewhere.
9. **Contrast (AA) failures, computed this phase [V]**: `--faint` on `--bg` **4.23** (dark) / **2.84** (light); `--card-muted` on `--card` **4.28** dark (4.68 light passes); `--prio-high` as text on card **3.24**. `--muted` passes both themes (7.01 / 5.45); yellow on navy 10.10. Small-text token fixes belong to Phase 1 (token-level) with re-measurement.
10. **Touch target below guidance**: pin button 32 px on coarse pointers [D prior audit; `board.css` unchanged since, verified by `git diff e3629cc..HEAD -- static` excluding theme/fonts]. Needs 44 px or a documented exception (Phase 4/7).
11. **Drawer approval below the fold** [V shot 04] - discoverability issue for the Team review workflow (Phase 5).
12. **Copy tells**: "Welcome back" (`login.html:9`, detector hit), signup support line buzzword flag, board meta middle-dot joining (`8 open · 2 lists · 0 done` - pre-existing; chart COPY-2 bans middle-dot meta in *new* drawer/activity rendering) [V].
13. **No automated a11y tooling in repo**: no axe-core, Lighthouse, or recorded screen-reader pass [D prior audit; consistent with `tests-e2e/` inventory this phase]. Phase 8 must add, not assume.

### 3.4 What could not be verified, and why

- **Authenticated production**: BLOCKED - no production/test-account credentials, no `FEATURE_*` env visibility [D prior audit; unchanged]. Production URL is `https://www.todo.uwabor.me/` [D]. No production access was attempted; no real user data was touched.
- **Production feature-flag state**: flags default **ON when `DEBUG=True` or under test, OFF in production unless env-set** (`config/settings.py:328-338` [V]). The local fixture therefore shows all ten `data-feature-*="1"` [V DOM] - Gate 2–5 surfaces (comments, templates, calendar, audit, transfer, guest links, offline, low-data, i18n) may look different in production. Local == prod appearance for flagged surfaces is **unverified**.
- **SQLite/PostgreSQL parity, prod DB schema/region**: not inspected [D]. CI runs Postgres 16; local fixture is SQLite.
- **Tablet portrait beyond 768 px width sweep, landscape phones, 200% text zoom, real-device touch**: not captured [A - Phase 7 scope].

### 3.5 What "already implemented" does and does not mean

Prior layers are real and load-bearing - theme tokens + self-hosted fonts (`c393756`), shell/board/drawer redesigns from the community-suite and Layer 2–5 work, preset/pin/review implementation ([`architecture/phase-1-final-spec.md`](architecture/phase-1-final-spec.md), [`architecture/phase-2-implementation-spec.md`](architecture/phase-2-implementation-spec.md), migrations 0016–0018), P0 preset/workspace/visibility labelling fix (`e3629cc`), and performance Phases 1–3 rendering work (optimistic ops, snapshot paint, incremental/keyed reconciliation, progressive rendering).

Per the owner's framing and the evidence: **the eight-phase visual redesign roadmap in §5 has not started and no phase in it is signed off.** Prior work is the *baseline* the redesign must preserve and build on - it must not be reclassified as completed redesign phases. Where prior audits graded those layers phase-by-phase (`docs/redesign-audit-2026-12-21.md`), those grades describe the old layers, not the new roadmap.

---

## 4. Design direction lock + existing tokens/typography

### 4.1 Canonical direction (brief §4 + chart, no change)

Deep Navy · Cream · Yellow · **Bricolage Grotesque** display · **Instrument Sans** body. Avoid: generic purple/indigo SaaS styling, unnecessary gradients, glassmorphism, decorative blur/glow, excessive rounded cards/pill controls, unnecessary visual density, arbitrary hardcoded colours. Novelty must not cost task clarity, accessibility, responsiveness, or performance.

### 4.2 Existing canonical tokens [V - `static/css/theme.css:22-58`, `.unslop-anything/chart.md`]

| Token | Dark (default) | Light (`html.light`) |
|---|---|---|
| `--bg` | `#091727` | `#E8EDF2` |
| `--panel` / `--workspace` / `--nav` | `#10243A` / `#0E2238` / `#0B1D31` | `#FFFFFF` / `#DDE4EC` / `#FFFFFF` |
| `--card` / `--card-ink` / `--card-muted` / `--card-line` | `#F5F3EA` / `#172B40` / `#64748B` / `#E4E0D5` | `#FFFDF7` / `#172B40` / `#64748B` / `#E7E1D3` |
| `--yellow` / `--yellow-hi` / `--on-yellow` | `#F5B814` / `#FFD044` / `#091727` | `#D5A323` / `#F5B814` / `#172B40` |
| `--prio-high/med/low` | `#E45858` / `#D5A323` / `#7C9CB8` | `#C22B2F` / `#B8860B` / `#5A7A9E` |
| `--text` / `--muted` / `--faint` | `#F8FAFC` / `#8BA3C7` / `#627D9B` | `#0F1D2E` / `#4A6178` / `#7A8FA3` |
| Type | `--display:"Bricolage Grotesque"` · `--body:"Instrument Sans"` · spacing `--sp-1..10` · radii `--r-sm..2xl` · durations `--t-fast/normal/slow` · shadows `--shadow*` ||

Typography is self-hosted variable woff2 (Bricolage 700–800, Instrument 400–700; `static/fonts/`, OFL) [V files + browser `document.fonts.check` true for both]. No external font CDN dependency in templates [V]. Light theme applies pre-paint from `localStorage` (`templates/base.html:16-37`), navy default, `theme-color` meta synced [V]. **Phase 1 reuses these tokens; it does not casually replace them.** Any token value change (e.g. `--faint` contrast) requires measured justification + re-verification (§5 Phase 1).

---

## 5. Personal / Team implementation status

Board-level experience presets - persisted, never inferred, never permissions. Verified in code [V] and browser [V]; behavioural contracts in [`architecture/phase-1-final-spec.md`](architecture/phase-1-final-spec.md) / [`architecture/phase-2-implementation-spec.md`](architecture/phase-2-implementation-spec.md) [D].

| Requirement | Status |
|---|---|
| `preset_type` explicitly persisted (`personal`/`team`, default `team`, indexed, migration 0017); `review_enabled` default OFF (0017); approval state columns (0018) | ✅ [V models.py:140-143, migrations present] |
| Never inferred from name/members/sharing/columns; frontend density derives only from backend-supplied `preset_type` | ✅ [V chips.ts density param; sidebar/boardView use field only] |
| Personal can be shared; Team can be single-user | ✅ by construction - preset never touches visibility/membership [V views preset branch flips only preset/review fields] |
| Reclassification owner-only, permission-neutral; preserves ownership/members/sharing/roles/tenant isolation + stored review data (inert on Personal) | ✅ [D tests_layer2 T-S1/T-S2 + server 403/400 paths; V code read views.py:1234-1266] |
| Personal: compact identity (1 avatar + `+N`), review unavailable/inert, creation selector | ✅ identity/review/selector [V DOM + shot 06]; ❌ compact *visual* density beyond avatar cap (§3.3.1) |
| Team: ≤3 avatars + overflow, creator fallback, "? Unassigned", sharing affordances, review opt-in (never auto-enabled by preset) | ✅ [V DOM: 3+`+2`, aria lists all five; boards created review-off, tests_layer5] |
| Identity hierarchy: assignees → creator (deduped) → Unassigned; owner never fallback; overflow non-interactive | ✅ [V chips.ts:115-160 + browser DOM incl. aria] |
| Personal pinning user-specific, never mutates shared state / bumps revision | ✅ [V pin_views.py docstring + separate slice; D S2 zero-revision proof] |
| Preset legibility (pill + sidebar tag + "No workspace" kicker ≠ preset) | ✅ fixed `e3629cc`, verified fresh [V shots 03/06/09] |
| Review gate: Team + `review_enabled` + top-level only; never gates done/moves; recurrence clone resets; subtask ineligible; fields unserialised when unavailable | ✅ [V drawer.ts:587 gate, views.py:380 helper; D tests T-R1..R7] |

**Remaining preset work is visual, not semantic:** Personal compact density (Phase 3), preset-aware drawer emphasis (Phase 5), and confirming no surface re-conflates preset/workspace/visibility during redesign (Phases 2/6 copy audits).

---

## 6. Functional & security invariants the redesign must preserve

Do-not-rewrite list (brief §7) anchored to current code:

1. **Auth document gate**: `login_required` `GET /`; `data-user-id` + CSRF meta on `#app` (`dashboard.html:12`, `base.html:8`); mutations revalidate server-side. Snapshot paint only after identity match; purge on logout/401/404-revocation; shared-device disables snapshots (§2.3).
2. **Central permissions**: `tasks/permissions.py` is the only role authority (`resolve_board_role` precedence, `can_edit_list`, `can_manage_board`, guest list-scoping) - frontend never recomputes permissions,-owner/board-admin reclassification rules server-enforced. Byte-identical preservation was the Phase 2 constraint [D]; any perceived need to change it stops work for review.
3. **Sync contract**: `Board.revision` bumps only on shared mutations; pins never bump (separate self-scoped slice + caller `pin_version`); remote application deferred while editing; 4 s polling (15 s low-data) [D A1/SYNC-1..5].
4. **Review isolation**: approval never gates `is_done`/move/position/visibility; no Rejected state; clone resets; export excludes pins/approval, import creates neutral [D D2/T-R*].
5. **Focus preservation**: `updateCardElement` (`cardView.ts:46-80`) restores focus with explicit branches check → **pin** → action → card [V read]. Full re-renders that drop focus are prohibited (FOCUS-1/2).
6. **Keyed reconciliation**: `cardSignature` (`cardView.ts:24-44`) skips unchanged nodes [V]; progressive/initial rendering (Phase 3) - initial vs full completion measured separately (G-A/G-H). No return to full-board DOM rebuilds.
7. **Drag-and-drop**: single Sortable construction site (`boardView.ts:1551` [V grep]); instances not recreated unnecessarily; drag locks under sort/filter/search; keyboard move (Ctrl+Arrow) preserved.
8. **Optimistic updates + rollback** (performance Phase 1): check/pin/create/move commit optimistically (<10 ms gates G-B/G-C) with rollback on failure - visual work must not add network waits to these paths.
9. **Task APIs & lifecycle**: creation/mutation, recurrence, multi-assignee, subtasks, notes, comments, covers, import/export v2, trash/restore, guest links - all preserved as-is; redesign touches presentation/interaction only.
10. **Feature flags**: ten `FEATURE_*` flags (§3.4); flagged surfaces keep flag-gated absence (404 + no controls) when off. Redesign must not activate flags or bake flagged UI into unflagged paths.
11. **Architecture**: Django server-rendered templates + vanilla TS (esbuild bundle, `static/js/app.js` 243,958 B committed [V]) + plain CSS files per surface. No framework migration without a separate evidence-backed, approved proposal.
12. **Copy contracts**: errors name the failed action + recovery (COPY-1); no middle-dot meta in new drawer/activity rendering (COPY-2); tracked-caps kickers are an existing Ask-first brand pattern (§10) - new tracked-caps styles need explicit approval, existing ones are not stripped by default.

---

## 7. Eight-phase execution plan

Conventions for every phase: **Perf** cites constitution gates (§2) - run the relevant existing gates, desktop+mobile, sizes 30/100/300 where the surface renders boards; never weaken thresholds/definitions/sample sizes. **Tests** name existing harnesses: Django suites (`tests.py`, `tests_community/gates/layer2/layer4/layer5`, `tests_perf_budgets`, …), e2e **S1–S8** (`s1-focus`, `s2-pin`, `s3-identity`, `s4-dnd`, `s5-revocation`, `s6-copy`, `s7-preset`, `s8-fonts`), perf (`perf.spec.mjs` baseline/stage gates, `restoration.spec.mjs` phase3 gates, `verify-phase3.mjs`, query ceilings), CI both jobs. **Prod** = production verification state honestly recorded (Blocked until test accounts exist, §3.4). **Rollback** for visual phases = revert the phase commit/PR (no schema/data change is in scope for any redesign phase; flag-off remains the rollback for flagged features per `docs/build-plan.md`).

### Phase 1 - Design tokens, theme & foundation
- **Scope:** Tokenise theme hexes in `static/css/*` to `theme.css` variables (data colours excluded); fix measured contrast tokens (`--faint` both themes, `--card-muted` dark) with re-measurement; classify gradients/blur (functional vs decorative) per chart; dedupe `.topbar/.sidebar/.shell`; audit-then-remove dead legacy CSS; resolve `input.css`/`app.css`; `?v=` strategy; confirm type scale/tabular-nums/safe-area foundations.
- **Deps:** Phase 0 approval (§9). **Exclusions:** no layout/component redesign (Phases 2–6), no threshold changes, no new tokens without measurement.
- **Preserve:** all surfaces byte-behaviour except colour-value provenance; light/dark parity; pre-paint theme script.
- **Personal/Team:** tokens preset-neutral; introduce density tokens (spacing/meta) that Phase 3 consumes - no appearance change yet beyond contrast fixes.
- **Desktop/mobile:** both themes at 1280/375 screenshots diffed; no overflow regression.
- **A11y:** contrast ≥4.5 for small-text tokens (computed + recorded); focus-visible ring retained everywhere (`:focus-visible` yellow / light-theme ink).
- **Perf:** G-A…G-G spot gates (restoration phase3 + baseline modes); CSS byte/request budget: no new requests, net CSS bytes recorded before/after; G-D/G-E segments reported if measured.
- **Tests:** CI `test`+`perf`; e2e S8 fonts; screenshot diffs (login/board/drawer/auth/settings) dark+light; contrast computation script output committed to phase report.
- **Acceptance:** zero theme hexes outside `:root` token blocks + documented functional exceptions; duplicate shell defs eliminated; dead CSS removed only with 0-usage proof; contrast table passes; no gate weakened.
- **Prod:** bundle/CSS byte-compare vs production assets [D method]; authenticated prod still Blocked unless §9.5 resolved.
- **Rollback:** single revert commit; tokens are values-only (no markup dependency).

### Phase 2 - Shell, topbar, sidebar, workspace navigation, board switcher
- **Scope:** Topbar (search, palette hint, notifications, theme toggle, account), sidebar (workspace groups, board items, new-board form, stats, trash/export/import footer), board header (preset pill vs visibility pill vs kicker, presence, Share/primary actions, board menu).
- **Deps:** Phase 1. **Exclusions:** board canvas/cards (Phase 3), drawer (Phase 5), settings pages (Phase 6).
- **Preserve:** workspace-group derivation (never preset-derived), board-item aria-labels incl. preset, new-board presets/workspace/visibility selects, switch behaviour + snapshot paint (G-A), feature-filter placement.
- **Personal/Team:** preset pill + sidebar tags remain visually distinct from visibility; kicker fallback stays "No workspace"; mobile keeps preset pill legible (≤760 px rule preserved).
- **Desktop/mobile:** off-canvas sidebar + backdrop; 44 px coarse targets; mobile menu button semantics; no header overflow at 320 px.
- **A11y:** accessible names on icon buttons (`aria-label` exists today - retain), aria-current on active board, focus restore on sidebar close, Escape handling.
- **Perf:** G-A (<50 ms initial), G-F (≤4 requests), G-G boards/workspaces ceilings; no extra polling/requests from shell chrome.
- **Tests:** S7 preset, S5 revocation, restoration account-switch; width sweep 1280/1024/768/375/320 DOM-overflow asserts.
- **Acceptance:** three axes (workspace/visibility/preset) unambiguous in every label; switch + create-board flows unchanged behaviourally; screenshots dark/light/mobile signed off.
- **Prod:** authenticated shell check if accounts provided; otherwise Blocked recorded.
- **Rollback:** revert phase commits; sidebar markup is template+TS, no data impact.

### Phase 3 - Kanban board, columns, cards, metadata, creation controls
- **Scope:** Board canvas, columns (incl. colour accents), cards (title, check, pin/edit actions, priority/due/recurrence/labels/subtask meter/cover), identity clusters, approval badges, filter tabs/feature filters, inline add-card, "+ New card" modal entry, empty-column states.
- **Deps:** Phases 1–2. **Exclusions:** drag mechanics deep-work (Phase 4 owns interaction behaviour; Phase 3 owns card/column presentation), drawer internals (Phase 5).
- **Preserve:** identity hierarchy + aria enumeration (IDENT-1..5), keyed reconciliation + `cardSignature`, progressive initial paint, subtask rendering, approval badge gating (Team+review+top-level), creation APIs.
- **Personal/Team:** **Personal compact card density** (padding/meta/avatar size via board container preset context, same design system) - closes §3.3.1; Team standard density unchanged; both presets share tokens/layout system.
- **Desktop/mobile:** horizontal board scroll + dots/FAB on mobile retained; card actions visible on touch; 30/100/300-card layout stability (CLS recorded, no un-justified increase).
- **A11y:** card accessible names unchanged-or-better; pin `aria-pressed`; overflow badge non-interactive + `aria-hidden` with full list in accessible name; priority not colour-alone (text label retained).
- **Perf:** G-A, G-B (check/pin/create/move), G-C modal-create n≥30, G-H full-completion reported; 30/100/300 × desktop/mobile; no full-board rebuilds, no extra Sortable instances, no forced synchronous layout in render paths.
- **Tests:** S3 identity, S1 focus (pin branch), S2 pin, S4 dnd basics, S7; Django layer suites; density DOM asserts (Personal 1 avatar + compact class metrics vs Team 3).
- **Acceptance:** identity/approval DOM identical semantics; Personal density measurable in screenshots + computed styles; perf gates pass (or segment-attributed with documented variance per §2.4, never threshold-edited).
- **Prod:** as Phase 2.
- **Rollback:** presentation-only commits; revert restores prior card CSS/markup, data untouched.

### Phase 4 - Interaction design: drag-and-drop, keyboard, focus, hover, touch, feedback
- **Scope:** Sortable drag (mouse/touch/keyboard), tap-vs-hold discrimination (incl. pin-button hold residual T-D2), focus preservation across all update paths, hover/focus-within affordances, optimistic feedback + rollback affordance, reduced-motion, touch-move hints, toast/feedback surfaces.
- **Deps:** Phase 3. **Exclusions:** new gestures/features; drawer editing flows (Phase 5).
- **Preserve:** single Sortable site; absolute-state pin ops; deferred remote application while editing; Ctrl+Arrow move; drag lock under sort/filter/search.
- **Personal/Team:** pin affordance identical both presets (pin is user view-state); Team drag unchanged by review state (approval never gates moves).
- **Desktop/mobile:** touch targets toward 44 px (pin button §3.3.10 fix-or-exception decision recorded); hint copy context-aware; no hover-only essential actions on coarse pointers.
- **A11y:** focus never lost to `<body>` on card update (FOCUS-1/2 tests S1); focus-visible always paired with hover reveals; `prefers-reduced-motion` disables non-essential animation (existing global rule retained); animate-layout width transitions (§10 detector) reviewed - compositor-only where feasible.
- **Perf:** G-B/G-C p95 <10 ms; longtasks bounded in stage3 gates; local interaction at 300 cards desktop+mobile.
- **Tests:** S1/S2/S4 full; T-D2 touch hold-drag from pin executed and recorded; keyboard-only pass (no mouse) scripted.
- **Acceptance:** S1–S4 green; zero focus-loss regressions; drag/pin/keyboard parity desktop+mobile.
- **Prod:** as above.
- **Rollback:** interaction commits revertible independently of Phase 3 presentation.

### Phase 5 - Task details drawer & task editing workflows
- **Scope:** Drawer layout/hierarchy (complete, priority, due/repeat, move, labels, assignees, creator, notes, subtasks, cover, comments slot, approval), editing feedback ("Changes save automatically"), drawer focus trap/restore, mobile full-screen behaviour, scrim treatment (blur decision from Phase 1).
- **Deps:** Phases 3–4. **Exclusions:** comments feature activation (flag stays as-is), approval semantics changes (none - presentation only).
- **Preserve:** approval gate (`team && review_enabled && !parent_id`), assignee picker rules (guest/workspace_viewer excluded), draft preservation, deferred pin-sync while open, error copy specificity.
- **Personal/Team:** approval section absent/inert on Personal (archived approval data preserved server-side, never rendered); Team approval discoverable without excessive scroll (fix §3.3.11 placement while keeping assignees/creator hierarchy).
- **Desktop/mobile:** drawer ≥352 px right panel desktop; full-height sheet mobile; 44 px controls; safe-area padding.
- **A11y:** `role=dialog aria-modal`, labelledby, initial focus inside, restore to card trigger, Escape closes; form errors linked (`aria-describedby` pattern per fixing-accessibility baseline).
- **Perf:** drawer-open is a baseline op (drawer_open regression gate in CI baseline mode); G-B adjacent ops unaffected; no drawer-triggered board rebuilds (pin-deferral preserved).
- **Tests:** S3 drawer approval, S6 copy, S1 focus-return; Django layer2/4 approval suites; mobile drawer screenshot + overflow assert.
- **Acceptance:** approval reachable ≤1 scroll action on Team-review boards; absent on Personal/subtasks; focus trap/restore verified keyboard-only.
- **Prod:** as above. **Rollback:** drawer presentation revert; approval data/API untouched.

### Phase 6 - Supporting UI: settings, menus, modals, search, notifications, sharing, secondary screens
- **Scope:** All remaining surfaces: settings pages, account/MFA/social, share/workspace/activity/labels/templates/calendar/audit/transfer/guest-link/preferences modals, search results + palette, notifications panel, insights/analytics, docs/help, guest-link page, offline/low-data/i18n surfaces, email templates (visual parity check only).
- **Deps:** Phases 1–5 (shared components stable). **Exclusions:** enabling any `FEATURE_*` flag; new settings capabilities.
- **Preserve:** flag-gated absence semantics (404 + hidden controls when off); permission-gated menu items; settings reuse of board CSS seams; guest-link scoping visuals.
- **Personal/Team:** sharing surfaces never imply preset = privacy (visibility copy audited); board menu preset/review actions consistent with Phase 2.
- **Desktop/mobile:** bottom-sheet modals on mobile (existing pattern), overflow sweep per surface at 375/320.
- **A11y:** icon-button names, dialog labelling/trap, listbox search semantics, toast not sole carrier of critical info, hover→focus twins (detector `hover-no-focus` ×2 in analytics/settings CSS).
- **Perf:** G-G search ceiling (133) + item ops; no new requests from restyled chrome; CI baseline request medians must not increase.
- **Tests:** S6 copy; Django gates/community suites; per-surface screenshot set (dark/light, 1280/375) with DOM-overflow asserts; flag-off pass (DEBUG=False locally) proving gated absence still renders correctly.
- **Acceptance:** every inventoried template/route has a current screenshot or an explicit exclusion rationale; flag-off and flag-on both coherent.
- **Prod:** flag-state verification remains Blocked until env access (§3.4) - recorded as the phase's prod axis result.
- **Rollback:** per-surface commits; flags remain the instant rollback for gated features.

### Phase 7 - Responsive & mobile experience (dedicated pass)
- **Scope:** Cross-phase audit/punch-list closure: breakpoints (1100/980/820/760/460/400), tablet (768/820) layouts, phone landscape, 200% zoom/reflow, safe areas, coarse-pointer targets, board horizontal scroll/dots/FAB, auth mobile card, drawer/modal sheets.
- **Deps:** Phases 2–6 (checks run incrementally during them; this phase closes residuals). **Exclusions:** new mobile features/navigation models.
- **Preserve:** no page-level horizontal overflow at 320–1280 (this phase's baseline [V]); touch hint/FAB patterns; preset pill retention on mobile.
- **Personal/Team:** Personal density must hold at mobile widths too (compact meta, 1 avatar); Team overflow badge legible at 320 px.
- **A11y:** reflow at 320 px CSS width / 200% zoom without 2-D scrolling (WCAG reflow target); targets ≥44 px or documented PT exceptions (WCAG 2.5.8 AA minimum 24 px considered - decision recorded, not silent).
- **Perf:** mobile harness rows (30/300) for G-A/G-B/G-C; CLS + longtasks reported mobile; no desktop-only performance claims.
- **Tests:** width matrix screenshots (1280/1024/820/768/460/400/375/320) × {Team, Personal} × {board, drawer}; overflow + tap-target asserts scripted.
- **Acceptance:** matrix green or exceptions documented per cell; no overflow; Personal mobile captured correctly (menu-button flow, §3.1 lesson encoded in the capture script).
- **Prod:** device-lab/real-device pass recorded as absent unless provided [A].
- **Rollback:** CSS-only fixes, revertible per breakpoint block.

### Phase 8 - Accessibility, regression QA, performance verification, production release validation
- **Scope:** Full regression battery; axe-core (new) across board/drawer/modals/auth/settings at 1280+375; Lighthouse recorded runs; screen-reader pass (NVDA/JAWS + VoiceOver matrix as available); contrast re-computation; complete perf verification (all gates §2, sizes 30/100/300, desktop+mobile, segment attribution incl. G-D/G-E measurement, G-I status honestly carried as UNVERIFIED unless a proximate-vantage measurement is separately commissioned); production verification with test accounts when provided; release via the manual `release.yml` workflow only, with owner-written notes (repo `CLAUDE.md` release rules).
- **Deps:** Phases 1–7. **Exclusions:** threshold edits inside this phase (any harness encoding of G-D/G-E/G-I…G-M is a separately approved change, §2.4); Vercel tier/region changes (unapproved proposals, Phase 6 §4).
- **Preserve:** everything in §6 - verified, not assumed.
- **Personal/Team:** full preset matrix re-run (create/reclassify/review/pin/identity on both presets, owner + editor + viewer + guest negative paths).
- **A11y acceptance:** zero critical axe violations on gated surfaces (names/keyboard/focus per fixing-accessibility priorities); contrast table ≥ AA for text tokens; SR pass notes filed.
- **Perf acceptance:** G-A/G-B/G-C/G-F/G-G pass; G-D/G-E measured <150/<50 ms (reported, encoded or not); G-J…G-M field bands reported; **G-I carried as UNVERIFIED**; CI both jobs green on the release commit (re-run if the known drawer_open runner variance fires, Phase 6 §6 - re-run, don't edit thresholds).
- **Tests:** Django full suite; e2e S1–S8; verify-phase3; perf baseline + phase3 gates; query ceilings. Fresh numbers recorded in a Phase 8 report in the style of `docs/performance-phase*-report.md`.
- **Prod acceptance:** authenticated production verification (preset UI, pins, review toggle, flag states, migrations) OR explicit owner-recorded Blocked carry-over - never a silent pass.
- **Rollback:** release rollback = redeploy prior bundle/CSS (additive schema untouched by redesign); flag-off for gated features; documented in release notes.

---

## 8. Dependencies & risks

| # | Risk / dependency | Impact | Handling |
|---|---|---|---|
| R1 | **Branch reality drift** (§1.2): `origin/main` already = HEAD; feat branch = `b27f977` | Phase 1 could base on the wrong tree | Owner decides base branch before Phase 1 (§9.2); this report commits locally only |
| R2 | **Production verification blocked** (no test accounts, `FEATURE_*` state unknown, DB region/creds masked) [D] | Phases 2–8 prod axis incomplete; flagged surfaces may differ in prod | §9.5 decision; byte-compare + CI + local fixture meanwhile; never claim prod pass |
| R3 | **Harness/contract gap** (§2.4): ratified G-D/G-E/G-I not encoded; committed reload gate universal | Misreading expected local FAILs as regressions (or "fixing" by weakening) | Segment attribution per phase; harness encoding = separate approved change |
| R4 | **Local/CI timing variance** [D Phase 6 §6]: restoration FAIL(2)↔FAIL(5) same code; CI `drawer_open` flake | False alarms, threshold pressure | Re-runs + prod corroboration; thresholds untouchable in visual phases |
| R5 | **Census unavailable** [D]: N=3 cap provisional; 500-card target unverified | Density/overflow decisions rest on provisional data | Keep aria-complete identity; revisit only on census arrival (Phase 1 Final §6) |
| R6 | **CSS cascade refactor risk**: duplicate shell defs, dead-code removal, tokenisation touch every surface | Silent visual regressions | Screenshot diffs per phase (Phases 1–3, 6–7 matrices); removal only with 0-usage proof (§3.3.6) |
| R7 | **Data-colour confusion**: label/board/column colours are user data | Tokenising them would break user theming | Phase 1 scope explicitly excludes inline data colours (§3.3.2) |
| R8 | **Functional gradients/blur**: chevrons, meters, scrims | Blanket removal breaks affordances/legibility | Classify-then-decide in Phase 1; drawer scrim decided Phase 5 |
| R9 | **Preset scope creep**: density work must never become permission/visibility inference | Security/copy regressions | §5 invariants tested each phase (S7 + Django negatives) |
| R10 | **Evidence persistence**: screenshots live in `%TEMP%`, not the repo (precedent: prior audit) | Future phases may lose visual baseline | §9.6 decision (commit images vs TEMP reference) |
| R11 | **SW session-partition impossibility** (measured) | Any future shell-cache idea reintroduces identity-before-paint risk | Phase 5 lock (§2.3) is a standing constraint on all phases; no caching changes in redesign scope |

## 9. Criteria for beginning Phase 1 (explicit gate)

Phase 1 implementation may begin only when **all** of the following are satisfied:

1. **This report approved** by the owner, including the §3.3 gap list as Phase 1 scope inputs.
2. **Base branch decided** given §1.2: recommended - new branch from `95bb9bf` + this report's commit (tree = `origin/main` code + Phase 0 record); fate of `feat/preset-labelling-p0` recorded. No push/merge/deploy implied.
3. **Working-tree hygiene decided**: the unstaged `package.json` `dev` script and untracked `.unslop-anything/visits/`, `db.sqlite3-shm/wal` remain untouched and are excluded by pathspec from every Phase 1 commit (standing instruction, re-confirmed).
4. **Pre-change perf baseline recorded**: fresh restoration + perf + verify-phase3 + e2e runs on the Phase 1 base (sizes 30/100/300, desktop+mobile), with §2.4 segment attribution - Phase 6 [D] numbers may be cited but a fresh run on the exact base is the Phase 1 comparator. Expected committed-harness local FAILs documented *before* changes.
5. **Production-verification decision recorded**: either (a) owner/member test accounts + `FEATURE_*` env read provided, or (b) explicit acceptance that the prod axis stays Blocked through Phase 1 (local + CI + byte-compare only).
6. **Evidence retention decided**: commit Phase 0 screenshots into the repo vs TEMP-path reference (this report uses TEMP paths, §3.1).
7. **Ask-first brand items dispositioned**: tracked-caps kickers retained as house style (default recommendation, §10); blur-scrim and gradient classification approach approved; "Welcome back"/buzzword copy refresh approved or deferred to Phase 6.
8. **No-gate-change confirmation**: thresholds, definitions, and sample sizes frozen for all visual phases; any G-D/G-E harness encoding is a separate proposal.

## 10. UI Skills & Unslop record

**UI Skills used** (discovered via `ui-skills` registry, 906 skills): `ibelick/ui-skills-root` (routing), `ibelick/improve-ui` (read-only audit: contract+runtime+correction proof gate - the method behind §3.3 severities), `ibelick/baseline-ui` (transferable principles only; Tailwind/React stack rules **deliberately deviated** - wrong stack for this codebase, brief §7), `ibelick/fixing-accessibility` (categories used to structure Phase 4/5/8 acceptance; no fixes applied in Phase 0). `improve-ui`'s `design-plans/` output convention was superseded by the owner-specified kickoff-report deliverable. Deviation reason: owner brief + stack reality outrank skill conventions.

**Unslop pass:** `.unslop-anything/chart.md` read first - brand tokens/architectural rules treated as governing (no re-flagging of chart-accepted patterns). Detector run this phase (read-only, repo tree verified unchanged): `node detect.js static/css templates frontend/src --platform web` → **exit 2, 65 files scanned, 66 findings**, triaged in context:

| Rule | Count | Triage |
|---|---|---|
| `tracked-caps-label` | 37 | Pervasive house kicker style (NO WORKSPACE, TEAM BOARD…) - **Ask-first brand decision**, not a defect strip (§9.7) |
| `status-dot` | 9 | Functional dots (activity, security bullets, calendar/label markers, presence); auth preview window-chrome dots are illustrative mock. Waived with note |
| `focus-removed` | 3 | **Waived - replacements verified in context**: `docs.css:226` → container `:focus-within` outline (`--focus` defined `docs.css:45/87`); `features.css:60/:108` → `:focus` border + 3 px ring on next rule |
| `glow-shadow` | 3 | Subtle elevation shadows (pressed filter tab, drawer edge) - Phase 1 token review, minor |
| `animate-layout` | 3 | `width` transitions on meters/bars (`board.css:600/1100/2064`) - Phase 4 compositor review, minor |
| `hover-no-focus` | 2 | `analytics.css:263`, `settings.css:29` - mitigated by global `:focus-visible` outline; Phase 6 twin-rule polish |
| `hover-scale` / `icon-tile` / `token-sprawl` | 2 / 2 / 2 | Colour-dot hover scale, card action tiles, token-count heuristic - verify-in-context during Phases 1–3 treatment |
| `decorative-pulse` | 1 | Offline-pending dot pulse - functional status; global reduced-motion rule covers it. Waived |
| `welcome-back` / `buzzword-copy` | 1 / 1 | Copy tells (`login.html:9`, `signup.html:6`) - Phase 6 copy decisions (§3.3.12) |

No `record.js` visit was written; prior untracked visits preserved. Detector re-run after edits: **N/A this phase** (no UI files edited - baseline scan only).

---

## Appendix A - Evidence index

- Fresh browser captures + DOM evidence: `%TEMP%\astute-phase0-shots\` (10 PNGs, `evidence.json`, `personal-mobile-evidence.json`) - TEMP DB fixture, repo DB/data untouched. [V]
- Prior audit + screenshots (2026-12-21, pre-Phase-3-rendering code; CSS/templates materially unchanged since, verified by diff): `docs/redesign-audit-2026-12-21.md`, `%TEMP%\opencode\astute-audit\`. [D]
- Performance constitution: `docs/performance-phase6-report.md` (§3/§8 ratified), `docs/performance-phase5-report.md` (identity lock), `docs/performance-production-validation-report.md`, `tests-perf/baseline.json`, `tests-perf/check-gates.mjs`, `tests-perf/restoration.spec.mjs`, `.github/workflows/ci.yml`. [V reads; statuses D]
- Preset contracts: [`architecture/phase-1-final-spec.md`](architecture/phase-1-final-spec.md), [`architecture/phase-2-implementation-spec.md`](architecture/phase-2-implementation-spec.md), `tasks/models.py`, `tasks/pin_views.py`, `tasks/views.py`, `frontend/src/chips.ts|cardView.ts|sidebar.ts|boardView.ts|drawer.ts|features.ts`. [V reads]
- Brand: `static/css/theme.css`, `.unslop-anything/chart.md`, `templates/base.html`. [V]
- Test inventory [V]: Django suites (12 files under `tasks/tests*.py`), e2e S1–S8, perf harnesses (baseline/stage2/stage3/phase3 modes, query ceilings).

## Appendix B - Recommendation

**Stop here.** Phase 0 is complete: baseline verified (with one material correction to the reported branch state, §1.2), constitution locked, visual baseline captured, roadmap planned. **Next approved step: owner approval of this report against the §9 gate, then Phase 1 (tokens/theme/foundation).** No visual implementation, push, merge, deploy, or release is authorised by this report.
