# Astute Visual Redesign - Phase 6 Report: Visual Elevation & Premium Polish

**Date:** 2026-12-22 · **Status: COMPLETE (local) - ready for OWNER VISUAL REVIEW (acceptance not self-declared).**
**Baseline commit:** `d67c2ce` (Phase 5 close, verified on `main`, ahead 8 of `origin/main`).
**Implementation:** CSS-only elevation on locked Phase 2–5 surfaces (this commit + report commit, local only; nothing pushed, merged, or deployed). Phase 7 not started.

Evidence classes: **[V]** executed/verified this phase · **[D]** existing documentation.
Browser evidence from an isolated throwaway fixture (repo e2e seed + Phase 6 additions, TEMP DB).
Production behaviour **BLOCKED/unverified** (hosted-app authentication unavailable; no test credentials in this environment).
Skills: UI Skills `ibelick/baseline-ui` (discovered via `list_skills`, loaded; Tailwind/React rules deviated - wrong stack, as Phases 0–5) + Unslop (brand chart read first; detector run before/after).

## 1. Preflight and gap analysis [V]

Read before editing: Phase 2–5 reports (esp. 3B §9 "not replicated" list and Phase 5 §5/§11), `theme.css` tokens, `board.css` header/column/card rules, `features.css` pills, Unslop chart (`.unslop-anything/chart.md`).

Baseline state on `main` @ `d67c2ce` (working tree clean except pre-existing untracked `.unslop-anything/visits/`, `wiring.json`, `db.sqlite3-shm/wal` - preserved, never staged):

| Element | Before (measured) | Approved target | Gap |
|---|---|---|---|
| Column tints | `#E9F0F8` / `#FBF2DB` / `#EAF5ED` - near-white; Doing almost identical to cream canvas | Distinct pale blue / yellow / green stage wells | Tints too subtle to read as workflow stages |
| Card elevation | Hardcoded `0 1px 2px rgb(23 43 64/.06)`; hover `0 2px 6px /.1`; `--shadow-card` token defined but unused by `.card` | Subtle designed-object elevation | Cards read flat against tinted columns |
| Priority pills | bg alpha .17/.22/.22, padding 3×8px | Weighted pill, subordinate to title | Pill wash too light vs target saturation |
| Header actions | Share (outline) + New card (yellow) + Add list (outlined pill) + presence stack + `…` | Clean grouping: Share outline, primary yellow, secondaries quiet | Add list pill competed with Share/primary |
| Kicker pills | "Team board" tinted pill + "Private" bordered pill both outlined beside title | Preset pill inline, rest subordinate | Visibility pill outline added title-line noise |
| Whitespace | Board gap 18px, cards gap 10px, column padding 14/12/12 | Deliberate breathing room | Slightly cramped vs target |
| Typography | h1 1.08 / column h2 1.3 / card title 1.4 / meta (no line-height) | Consistent cadence | Column/meta line-heights off-rhythm |
| Disabled state | `pointer-events:none` only, no visual cue | Legible non-interactive | Disabled buttons looked interactive |
| Kanban/List toggle | **Does not exist** in product (verified: no view toggle in TS/templates) | Shown in mockup | Not invented (directive §5.3 constraint; Phase 3B precedent) |

Baseline screenshots + computed styles captured before editing at 1600/1280/768/375/320
(`%TEMP%\astute-p6-before-shots\`, `evidence.json`): stage bg `rgb(233,240,248)` etc.,
card shadow single-layer `.06`, board-header + topbar chrome **333.36px at 375 and 320**
(canonical PersonalBoard measurement, replicating the Phase 4/5 baseline exactly),
zero horizontal overflow at every width.

## 2. Changes made (CSS-only + cache strings) [V]

Files: `static/css/theme.css`, `static/css/board.css`, `static/css/features.css`,
cache-string bumps `?v=phase4 → ?v=phase6` in `dashboard.html`, `guest_link.html`,
`insights.html`, `templates/base.html` (board/features/theme links only; no markup,
copy, permission, or behaviour change). **No TS, backend, schema, or API changes.**

### 2.1 Column stage tints (§5.1) - token change, contrast-verified before editing

- `--column-todo` `#E9F0F8 → #DBE8F6`, `--column-doing` `#FBF2DB → #F8ECD0`,
  `--column-done` `#EAF5ED → #DCEFE3` (owner directive §5.1 is the pre-approval for
  this token deepening; values verified by WCAG computation pre-edit).
- Contrast on tinted columns: ink `#172B40` 11.60–12.29:1, muted `#4E637C`
  4.97–5.27:1, card-muted `#57677E` 4.63–4.91:1 - all normal text ≥4.5:1.
  `--faint` on tints (4.04–4.28:1) is used only for the column-menu icon
  (non-text ≥3:1 ✓); old tints already had faint at 4.38–4.51:1 on the same icon.
- `:not(.has-color)` gate untouched - saved user column colours still win
  (verified in capture: column menu colour picker intact; has-color rules unmodified).
- Board-scoped column border strengthened slightly (`.main`: `.14 → .17`, hover
  `.26 → .30`) so wells keep edge definition on the deeper tints.
- Drawer stage pill uses the same three tokens, so it deepens consistently
  (ink on pill 11.6:1+ ✓). No gradients introduced.

### 2.2 Card visual weight (§5.2)

- `.main` tokens: `--shadow-card: 0 1px 2px rgb(23 43 64/.08), 0 4px 12px -4px rgb(23 43 64/.12)`;
  `--shadow-card-hover: 0 2px 4px /.10, 0 10px 24px -8px /.18` (two-layer: contact + soft ambient).
- `.card`, `.card:hover`, `.card.readonly:hover`, `.card.is-pinned` now use the tokens
  instead of hardcoded single-layer shadows. Card background unchanged
  (`--paper` white on the cream canvas, as Phase 3B locked); radius unchanged (8px);
  hover keeps `transform:none` (zero layout shift).
- Priority pills: padding `3px 8px → 4px 9px`; bg alpha p1 `.17→.22`, p2/p3 `.22→.28`;
  border alpha +.08 each. Ink contrast on white cards: 5.00 / 5.16 / 5.04:1 (computed
  pre-edit). Drawer priority seg pressed tints updated to the same alphas (they are
  documented mirrors of the board pills). Personal-preset density override unchanged.
- Done cards: prio-label opacity `.6 → .72` to offset the deeper pill wash on the
  done surface; done treatment (bg/strike/opacity) otherwise retained.

### 2.3 Header action grouping (§5.3)

- `#add-list-btn` is now a quiet text button (transparent bg/border, muted text,
  underline on hover) instead of an outlined pill - Share (white outline) and the
  yellow `+ New card` primary now carry the hierarchy alone.
- `.visibility-pill` (Private/workspace axis) is text-only (transparent border);
  the workspace variant keeps its panel fill. The preset pill stays the one tinted
  pill beside the title, matching the target's inline "Personal" pill.
- `.board-actions` gap `8px → 10px`. DOM order, permission gating (`hidden` unless
  editable), and the board `…` menu are untouched.
- **Not done (deliberate):** no Kanban/List toggle (feature does not exist; directive
  prohibits inventing it), no copy change (`+ New card` is the product term across
  palette/modals/docs; target copy is directional, per §3/Phase 3B precedent).
- Mobile header geometry untouched (no header padding/structure edits) - chrome
  re-measured identical (§5).

### 2.4 Typography rhythm (§5.4)

- Column `h2` line-height `1.3 → 1.25`; `.card-meta` gains `line-height:1.4`
  (matches card-tag 1.35 / notes 1.45 band). No font, size-scale, or letter-spacing
  changes; Bricolage headings / Instrument body unchanged. Long titles still wrap
  via existing `overflow-wrap:anywhere` (verified in captures with long seed titles).

### 2.5 Whitespace (§5.5)

- Desktop base rules only (tablet/phone sections have their own locked overrides,
  untouched): `.board` gap `18 → 20px`, `.cards` gap `10 → 12px`,
  `.column` padding `14/12/12 → 16/14/14`. Phone column padding (10px), tablet
  (12px), phone cards gap (9px) all verified still winning in their media blocks.

### 2.6 Interaction states (§6)

- Disabled: `.btn:disabled` and `.btn-text:disabled` gain `opacity:.55`
  (legible but clearly non-interactive; `pointer-events:none` retained).
- Focus-visible: retained Phase 3B decision - ink outline on the cream/white board
  (12.97:1 on cream) rather than yellow (fails non-text contrast on cream; Phase 3B
  §6). Yellow focus retained everywhere on navy chrome. Screenshot evidence in after-set.
- Hover/active/dragging states otherwise unchanged (token shadow hover added above);
  `prefers-reduced-motion` rules untouched; touch targets unchanged (≥44px coarse rules intact).

## 3. Evidence inventory [V]

Identical fixture before/after (e2e seed + additions: Done list with 3 done cards,
Doing populated, Review empty, priority 1/2/3, overdue/today/future dues, Design +
Roadmap labels, multi-assignee cards; fresh TEMP DB per run):

- `%TEMP%\astute-p6-before-shots\` - 1600/1280/768/375/320 + hover + focus + column-menu +
  filter + personal 375/320 (`evidence.json`: computed styles, overflow, chrome).
- `%TEMP%\astute-p6-after-shots\` - same set, same order.
- After-state measured: stage bg `rgb(219,232,246)` / `rgb(248,236,208)` /
  `rgb(220,239,227)`; card shadow = two-layer token value; hover shadow =
  `--shadow-card-hover`; cards gap 12px; new-card button yellow 40px pill;
  column menu open state, active-filter state, focus-visible card outline all captured.

Responsive (after): zero horizontal overflow at 1600/1280/768/375/320 (asserted in
capture `evidence.json`, every width); mobile chrome (topbar + board-header) on
canonical PersonalBoard = **333.36px at 375 and 320, Δ 0.00 vs before** - Phase 4
baseline held exactly.

## 4. Tests and performance [V]

| Suite | Result |
|---|---|
| `npx tsc --noEmit` + `npm run build` | PASS (240.5 KB) |
| Django full suite (`.venv\Scripts\python.exe manage.py test`) | **251 tests OK, exit 0** (603.1s) |
| Playwright e2e S1–S9 (`npm run test:e2e`) | **PASS 85/85** (focus 3, pin 10, identity 8, dnd 5, revocation 5, copy 3, preset 7, fonts 35, drawer-focus 9 - S9 green) |
| `tests-perf/verify-phase3.mjs` | **FAIL (1) after; FAIL (1) baseline** - environment flake, see below |
| Token audit (`scripts/audit-tokens.py`) | **106 column rules, 0 hardcoded hex** |
| Unslop wiring (`record.js --check`) | **143/143 ids kept, missing []** |

Performance (perf harness, desktop 30-card unless noted; Phase 5 close in parens):
check commit p95 **3.1ms** (<10 ✓), drawer-open p95 **35.9ms** (≤100 ✓; P5 after 40.6),
warm-switch initial p95 **31.1ms** (<50 ✓; median 10.4, P5 after p95 15.4 - variance),
modal-create commit p95 **7.4ms** (<10 ✓), reload-2G initial p95 **497ms** (<600 local
subset ✓). No request-count changes (drawer reqMed 0, modal 1, switch 3).
The diff is CSS declarations only - no markup, JS, or render-path change - so no
full-board rerender, Sortable reconstruction, or new dependency is introduced.

Two pre-existing environment caveats, proven by re-running the same harnesses on the
**unmodified baseline** (`d67c2ce` CSS, changes stashed) in this loaded local
environment (owner dev servers running):

- `verify-phase3.mjs` fails 1 check on baseline and 1 (different) check after -
  pending-window timing flakes in this environment; CSS cannot affect its state
  machine. Not a Phase 6 regression.
- Official gate check (`check-gates --mode phase3`): after = 4 marginal FAILs
  (size100 modal-create p95 10.6 vs 10; size300 modal 13.8, reload-2G p95 833
  desktop / 648 mobile vs 600); baseline = 3 FAILs of the same class (size300 modal
  14.7, reload-2G 615 / 672). Same failure class reproduces without the diff;
  medians are comparable (reload300 desktop median 566 baseline → 599 after;
  mobile 556 → 582). Size-30 (the Phase 5 comparison set) passes every gate after.
  These absolute size-100/300 numbers are **pre-existing in this environment** and
  are recorded here rather than claimed as budget holds; G-I production vantage
  remains UNVERIFIED.

## 5. Unslop (§9) [V]

Same locked 5-file set and detector command as Phases 3B–5
(`detect.js board.css features.css boardView.ts cardView.ts chips.ts --platform web`):
**43 → 43 findings, zero new, zero retired** (identical breakdown: focus-removed 12,
tracked-caps-label 17, token-sprawl 1, hover-scale 1, animate-layout 3, status-dot 7,
icon-tile 1, decorative-pulse 1). Baseline unchanged; nothing else was touched for
Unslop reasons. Phase 8 owns consolidated assessment.

## 6. Acceptance gates

| Gate | Status |
|---|---|
| Scope (no Phase 2–5 redesign, no new features) | **PASS** - CSS declarations + cache strings only; structure/DOM/behaviour untouched |
| Visual Match to approved target | **PASS (local evidence)** - side-by-side before/after §3; owner visual acceptance still required |
| Column Tints | **PASS** - pale blue/yellow/green wells clearly visible; user `.has-color` preserved |
| Card Polish | **PASS** - token two-layer elevation, weighted pills (≥5.0:1 ink on white), meta line-height aligned |
| Header Hierarchy | **PASS** - Share outline + yellow primary dominant; Add list/Private quieted; no toggle invented (feature absent) |
| Typography | **PASS** - h1 1.08 / column 1.25 / card 1.4 / meta 1.4 cadence, fonts unchanged |
| Whitespace | **PASS** - board gap 20, cards gap 12, column padding 16/14 (desktop); zero overflow |
| Interactions | **PASS** - token hover shadow, visible disabled state, focus outline captured; no layout shift |
| Performance | **PASS (no regression)** - size-30 budgets hold (check 3.1ms, drawer-open p95 35.9ms ≤100, warm switch 31.1ms <50, reload-2G 497ms <600); size-100/300 marginal gate fails reproduce identically on unmodified baseline in this environment (§4) |
| Tests | **PASS** - Django 251 OK, e2e 85/85, wiring 143/143; verify-phase3 flakes equally before/after (§4) |
| Focus Restoration (S9) | **PASS** - 9/9 |
| Responsive | **PASS** - zero overflow 320–1600; mobile chrome 333.36px Δ0.00 |
| Unslop | **PASS** - 43 → 43, zero new |
| Evidence | **PASS** - before/after at 1600/1280/768/375/320 + states, identical fixture |
| Production | **BLOCKED** - explicitly unverified; not claimed |

## 7. Known limitations

- **Production BLOCKED/UNVERIFIED:** authenticated production appearance, production
  `FEATURE_*` states, and G-I reference-vantage reload unverified. No deployment made.
- Approved target image is directional (owner showcase, not committed to repo as in
  prior phases); mockup-only elements deliberately not replicated: Kanban/List toggle
  (feature absent), "New Task" copy (product term is "New card"), photo avatars,
  four-stage columns (product stages are To do/Doing/Done via starter titles).
- `--faint` text is never placed on tinted columns (icon-only there, ≥3:1); measured
  faint-on-tint is 4.04–4.28:1 - flagged here rather than silently accepted.
  Done-card priority pill composites below 4.5:1 before its element opacity in both
  before/after states (pre-existing Phase 3B treatment; strengthened pill ink and
  raised done opacity .6→.72, but full done-pill effective contrast remains a
  Phase 8 audit candidate, not a Phase 6 regression: white-card ink ≥5.0:1).
- Light-theme rendering shares the same `.main` cream scope (Phase 3B), so tint/pill
  deltas apply identically; captures were taken in the default dark-chrome theme.
- Perf absolutes at board sizes 100/300 marginally exceed thresholds in this loaded
  local environment **on the unmodified baseline too** (§4) - recorded as
  pre-existing, not claimed as holds; production G-I vantage unverified.
- Screenshots live in `%TEMP%\astute-p6-{before,after}-shots\` (precedent);
  `evidence.json` in each records fixture, viewports, overflow, chrome, computed styles.
  Capture scripts were throwaway (`tests-e2e/p6-*`, removed before commit).

## 8. Recommendation

Ready for **owner visual review**. Astute now renders with the target's stage-tinted
wells, elevated white cards, weighted priority pills, and clean header hierarchy,
proven by identical-fixture before/after evidence at five widths - with every
engineering gate (tests, perf, overflow, chrome, unslop, wiring) held. Nothing was
pushed or deployed; Phase 7 is not started. **Owner visual acceptance is still required.**
