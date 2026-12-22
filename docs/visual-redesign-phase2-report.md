# Astute Visual Redesign — Phase 2 Report: Application Shell

**Date:** 2026-12-22 · **Status: COMPLETE — shell only, committed locally, not pushed.**
**Base:** `31aecea` on `main` (= `origin/main`; 10 ahead of `origin/feat/preset-labelling-p0`).
Phase 1 commits `1999406` + `0633835` are ancestors. No Kanban column/card, drawer content,
task-editing workflow, business logic, or architecture changes were made.

Evidence classes: **[V]** executed/verified this phase · **[D]** existing documentation ·
**[A]** assumption.

## 1. Mandatory preflight [V]

| Item | Verified value |
|---|---|
| Branch / HEAD | `main` @ `31aecea` — `chore: add local dev script` |
| vs `origin/main` | `0 behind / 0 ahead` (identical) |
| vs `origin/feat/preset-labelling-p0` | `0 behind / 10 ahead` |
| Local commits (top) | `31aecea`, `3505857` (Google sign-in), `0633835` (Phase 1 report), `1999406` (Phase 1 tokens), `2c10d03` (Phase 0) |
| Working tree at start | Clean except untracked `.unslop-anything/visits/` (4 visit files) |
| Discrepancy vs brief | The brief describes social-login files + `package.json` as *uncommitted*. At preflight they are **already committed and pushed** in `3505857` (social login: settings, forms, adapter, tests, templates) and `31aecea` (`package.json` dev script). Nothing of that work was touched; there was nothing left uncommitted to preserve except the untracked visits, which remain untouched and unstaged. |
| Phase 1 report / perf constitution | Read in full: `docs/visual-redesign-phase1-report.md`, `docs/performance-phase6-report.md` §3/§8 (ratified G-A…G-N), Phase 0 §2.4 harness-gap note. |

`db.sqlite3-shm/wal` untracked artefacts appeared during local test runs; they are not staged
or committed (same disposition as Phases 0–1).

## 2. Exact files changed [V]

Modified (7 + this report):

- `static/css/board.css` — topbar edge/search, shell width, sidebar, two-line board items,
  inline-form labels, side-foot, collapsed rail, guest-pill light contrast, ≤1100px drawer
  board-item harmonisation.
- `static/css/features.css` — workspace groups (name/count/manage), inline-select, visibility
  and preset pills (incl. light-theme `--gold-ink` team pill).
- `tasks/templates/tasks/dashboard.html` — sidebar toggle button (`#sidebar-toggle-btn`),
  `aria-expanded`/`aria-controls` on `#mobile-menu-btn`, visible form labels
  (`.side-field-label`), footer button `aria-label`s, pre-paint collapsed-sidebar script,
  `?v=phase2` cache strings.
- `templates/settings_base.html` — `board.css?v=phase2` only (shared topbar stays consistent).
- `frontend/src/sidebar.ts` — board-item markup: name + preset on two lines inside
  `.board-item-main`, `title` tooltip with the same text as the aria-label.
- `frontend/src/main.ts` — `openSidebar`/`closeSidebar(restoreFocus)`/`toggleDesktopSidebar`/
  `syncSidebarToggle`: aria-expanded/label sync, drawer-open focus move (deferred 50 ms,
  skipped if focus already moved), Escape/backdrop/close focus restore to the menu button,
  board-switch-from-drawer focus to `#board-title`, desktop collapse persisted to
  `localStorage["astute-sidebar-collapsed"]`.
- `frontend/src/search.ts` — mobile-search open now also clears the menu button's
  `aria-expanded` (1 line).
- `static/js/app.js` is gitignored and rebuilt in CI (`245,071 B` local build, +~1.2 KB over
  the Phase 1 fresh build; no new dependencies).

Diff: 7 files, +200/−82 lines. CSS bytes: `board.css` 116,336 → 121,570 (+5,234),
`features.css` 34,305 → 35,411 (+1,106). **No new requests**: same stylesheets per page,
cache-string bump only.

## 3. Shell design decisions [V]

Direction executed (owner brief + `.unslop-anything/chart.md` brand wins; UI Skills
`ibelick/baseline-ui` transferable principles, `ibelick/fixing-accessibility` focus/name rules;
Tailwind/React stack rules deliberately not applied — wrong stack, as in Phases 0–1):

1. **Full-width shell.** `.shell` drops `max-width:76rem; margin:0 auto`. The centred frame
   wasted board width on wide screens and misaligned the sidebar against the full-width
   topbar. Sidebar stays `--sidebar:240px`; at 1280px the board gains ~64px, at 1920px the
   full excess. Topbar bottom border moves `--line` → `--edge` so the shell reads as one frame.
2. **Desktop collapsible sidebar (new).** A panel-toggle button in the topbar (≥1101px only,
   mutually exclusive with the mobile hamburger) collapses the sidebar to a 64px glyph rail:
   board initial glyphs centred, footer icon-only (explicit `aria-label`s), heads/stats/forms
   hidden. Persisted before paint via a tiny `localStorage` script in `dashboard.html`
   (no flash, no layout shift on reload — verified). **No width transition**: the switch is
   instant so board layout is never animated. Board buttons keep full
   `aria-label="Name, Team board"` + `title`, so the rail is keyboard/SR operable.
   Trade-off recorded: create-board/workspace affordances are hidden while collapsed
   (expand to create) — accepted to keep the rail a true 64px rail.
3. **Board switcher hierarchy.** Board items are now two lines: name (13px) over preset
   (`TEAM BOARD`/`PERSONAL BOARD`, tracked caps retained per chart Ask-first brand pattern),
   open-count at right. This fixes the verified before-state truncation
   (`PersonalBo…` at 240px with name+tag+count on one line). `min-height:44px` improves the
   desktop target without a coarse-pointer media query. Active state unified on desktop and
   drawer: `--panel-2`/`--well` fill + 3px left bar in board colour (fallback yellow);
   the drawer’s separate inset-shadow treatment and `999px` count pill were removed in favour
   of the same bar + 6px-radius count.
4. **Workspace navigation.** Workspace name `--muted` → `--text` 12.5px/600; count is now plain
   tabular text (chip background removed — less pill chrome); Manage hover gains a
   `--panel-2` fill (was transparent, i.e. no hover affordance). "WORKSPACES" head is separated
   from "BOARDS" by a hairline so the two create actions don’t read as one row.
5. **Create forms are labelled.** The new-board form’s Workspace/Visibility/Board-type selects
   previously had sr-only labels only — the three axes were indistinguishable except by their
   option text. They now have visible 12px labels; input/select surfaces sit on a `--well`
   form card with `--panel` fields (36px, radius 8) so the form reads as one unit.
6. **Topbar.** Search grows 420→480px max, 38px tall, radius 10 (matches menu panels);
   create `+` buttons 24→28px with a yellow hover border. Brand mark, theme swatch toggle,
   notification bell and avatar are intentionally unchanged — established signatures, and
   Unslop’s “never move frequently used controls” rule. `Ctrl K` hint retained (hidden on
   coarse pointers, as before).
7. **Board header identification (shell-level only).** Preset pill: Team gets the yellow tint
   fill; Personal stays a quiet `--panel-2` outline — the two presets are distinguishable by
   fill, not colour alone, and text still carries the meaning. **Contrast fix:** in the light
   theme the Team pill and guest pill used `--yellow` (`#D5A323`) as small text, which fails
   AA on the light workspace; both now use `--gold-ink` (measured 4.63:1 on the tint, §6).
   Board toolbar, filters, cards and drawer CSS are untouched (see §5 diff audit).

## 4. Personal/Team integration [V]

Unchanged model, presentation only:

- Labels derive solely from the persisted `preset_type` field (`sidebar.ts` aria-labels,
  `boardView.ts` preset pill, creation select). Nothing infers type from name, member count,
  workspace, or visibility; no global Personal/Team toggle was added; permissions, ownership
  and sharing paths are untouched (no backend file changed).
- Three axes remain visually distinct everywhere they co-occur: workspace name (plain text),
  visibility pill (outline; filled only for workspace visibility), preset pill (tint for Team,
  outline for Personal) — in the board header, in the sidebar (preset as second line under the
  name, workspace as the group head), and in the now-labelled creation form.
- Collapsed rail: preset is still announced (`aria-label`/`title` include it) though not
  printed; the expanded header pill remains the visual carrier.
- Verified live: switching Team→Personal in the sidebar and via the mobile drawer updates the
  pill (`Personal board`), `aria-current`, and sidebar tag; S7 preset suite passes (§7).

## 5. What was deliberately not touched [V]

- `git diff` hunk audit of `board.css`: every hunk is in the shell band (topbar/search/
  sidebar/guest-pill, lines ~50–310) or the ≤1100px drawer *board-item* rules. No
  `.card`/`.column`/`.drawer`(content)/modal/palette rule changed.
- No JS rendering-path changes: `renderSidebar` still rebuilds `#workspace-nav` with the same
  focus-restore-by-board-id logic; only the item template gained a wrapper span + `title`.
  No polling, request, query, snapshot, or Sortable changes. Feature-flag gating untouched.
- Settings/insights pages inherit only the topbar CSS refresh (same `board.css`); their
  side-navs are Phase 6 scope and were not redesigned. Settings screenshot captured (§8).

## 6. Accessibility findings [V]

Browser-verified (Playwright, isolated fixture — alice@e2e.local):

| Check | Result |
|---|---|
| `:focus-visible` on board item | 2px solid `rgb(245,184,20)` (dark) — retained from theme.css |
| Exactly one `aria-current="true"`; labels carry preset | PASS (`HarnessBoard, Team board` …) |
| Mobile drawer open | `aria-expanded="true"`; focus moves to `#sidebar-close-btn` |
| Board switch from drawer (keyboard Enter) | Drawer closes; focus lands on `#board-title` (was: dropped to `<body>`) |
| Escape with focus inside drawer | Closes; focus restored to `#mobile-menu-btn`; `aria-expanded="false"` |
| Collapse toggle | `aria-expanded`/label flip (`Collapse`↔`Expand sidebar`); persists across reload |

New bug caught and fixed during verification: the trash button passed its click event into
`closeSidebar(event)` once the parameter existed — now wrapped explicitly. Also caught:
`.sidebar-toggle` display rule lost to the later `.icon-btn` rule at equal specificity
(desktop toggle leaked into the mobile topbar) — raised to `.icon-btn.sidebar-toggle`;
and drawer-open focus via `requestAnimationFrame` was unreliable (frame timing) — replaced
with a guarded 50 ms deferred focus.

Measured contrast for changed pairings (computed this phase, WCAG ratios):

| Pairing | Ratio | Verdict |
|---|---|---|
| Team preset pill, dark (yellow on tint/workspace) | 7.17 | ✓ AA |
| Team preset pill, light (`--gold-ink` on tint/workspace) | **4.63** (was ~2.3 with `--yellow`) | ✓ AA |
| Workspace name on nav, dark / light | 16.26 / 17.00 | ✓ |
| Section heads (`--muted`) on nav, dark / light | 6.61 / 6.42 | ✓ |
| Personal preset tag (`--faint`) on nav, dark / light | 6.28 / 6.11 | ✓ |
| Visibility pill (`--muted`) on workspace, dark | 6.26 | ✓ |

Touch targets: board items ≥44px at all widths now; drawer create buttons 44px (pre-existing
coarse rules retained); desktop `+` create buttons 28px fine-pointer (44px coarse, unchanged).

## 7. Validation results [V]

| Suite | Result |
|---|---|
| `tsc --noEmit` + `npm run build` | PASS (bundle 245,071 B, gitignored) |
| `manage.py check` | PASS |
| Django targeted (fonts + perf budgets + layer2/4/5) | **PASS 42/42** (full 241-test suite not re-run; no backend file changed) |
| e2e S1–S8 (`npm run test:e2e`) | **PASS 76/76** (focus, pin, identity, dnd, revocation, copy, preset, fonts) — run twice, identical |
| Perf CI subset: baseline gates | **PASS** (check p95 8.6, pin 1.7, drawer_open 31.4 within limits; no request/longtask regressions) |
| Query ceilings (probe) | **PASS 10/10** — 22/4/40/65/32/6/106/17/13/22, identical to Phase 1 |
| Restoration CI subset: phase3 gates | **PASS** (warm initial p95 **16.1 ms <50**, requests median 3 ≤4, reload-2G CI-subset 341 ms <600, account-switch: snapshot cleared, no cross-user paint) |
| `verify-phase3.mjs` | Run 1 FAIL(1), run 2 **PASS 16/16** — the documented search-during-pending timing flake (Phase 6 §6: 3 PASS/3 flaky-fail on identical code). Not a Phase 2 regression; no threshold changed |
| Width sweep 1280/1024/820/768/460/375/320 | No horizontal overflow at any width (before and after) |
| Screenshots | Before/after sets in `%TEMP%\astute-p2-{before,after}-shots\`: team dark/light 1280, personal 1280, new-board form, account menu, tablet 768, mobile 375 + drawer open, personal 375, collapsed rail 1280, settings 1280. Mobile personal board visually identical before/after (board untouched) |
| Empty navigation state | Code-inspected, **not browser-reached**: signup auto-creates a workspace + default board, and board DELETE is a soft archive, so `state.boards=[]` is unreachable in the fixture. That branch (`No boards yet. Create one with the + button.`, workspace-empty copy) is unchanged by this phase. Loading state (`Loading…` meta, empty nav pre-bootstrap) likewise unchanged |

Performance constitution: thresholds unchanged (G-A `<50 ms`, G-B/G-C `<10 ms`, G-D `<150 ms`,
G-E `<50 ms`, G-F `≤4` requests, G-G ceilings). Phase 2 adds one localStorage read pre-paint
and CSS-only rail states; no JS path lengthened on switch/render (the only new timer is the
50 ms drawer focus move, outside every measured commit). Request medians and query counts are
bit-identical to Phase 1. G-D/G-E segments were not directly re-measured (not encoded in the
committed harness, Phase 0 §2.4) — no-regression is *inferred* from unchanged render paths +
passing G-A/G-B/G-C-adjacent gates, and labelled as inference. **G-I (iad1-proximate <600 ms)
remains UNVERIFIED**, as before. **Production authenticated shell appearance remains
unverified** — no authorised production access exists in this environment; all evidence is
from the isolated local fixture (DEBUG=True, all feature flags on). No production claim is made.

Pre-existing failures carried (not Phase 2 regressions): `verify-phase3` flake (above);
committed-harness local universal reload gate still reads as expected per Phase 0 §2.4;
committed `app.js` is gitignored (CI-built), so the Phase 1 “115 B delta” note no longer applies.

## 8. Unslop results [V]

Chart read first; brand wins (tracked-caps kickers, yellow tally, theme swatch retained as
accepted brand, not re-litigated). Detector on the 7 changed files (`--platform web`):
**before (HEAD copies) 51 findings → after 51 findings, per-rule counts identical**
(`focus-removed` 12 — all pre-existing `outline:0` inputs whose `:focus`/`:focus-within` rings
were verified per-site in Phase 1; `tracked-caps-label` 20 — chart-accepted house kickers;
`glow-shadow`/`hover-scale`/`animate-layout`/`status-dot`/`token-sprawl`/`decorative-pulse`/
`template-punctuation` — all pre-existing, none in shell rules changed this phase).
**Zero new findings introduced.** Wiring check (`record.js --check`): 141/141 ids, all links/
fields/files kept (one id added: `#sidebar-toggle-btn`).

Skills used: `ibelick/baseline-ui` (spacing/hierarchy/one-accent principles; Tailwind/React
rules deviated — wrong stack), `ibelick/fixing-accessibility` (names/keyboard/focus rules),
`ibelick/improve-ui` (proof-gated audit method). Unslop `treat` flow: chart → detector →
source fixes → re-detect + wiring check. This redesign was explicitly instructed, so the
heavy-case direction wait was satisfied by the brief itself.

## 9. Recommendation for Phase 3

Approve and proceed to **Phase 3 (Kanban board, columns, cards)** on this shell: the frame is
full-width, the switcher no longer truncates board names, and collapse gives power users
+176px of board at 1280px. Phase 3 entry conditions: Personal compact card density (the
Phase 0 §3.3.1 gap — avatar-cap only today) is the headline deliverable; keep the
`verify-phase3` flake in mind when reading first-run failures (re-run once before attributing);
production verification remains Blocked until test accounts are provided (recorded, not
blocking local Phase 3 work). No push/merge/deploy; nothing committed beyond the two local
Phase 2 commits (implementation + this report).
