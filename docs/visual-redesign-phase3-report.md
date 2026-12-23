# Astute Visual Redesign - Phase 3 Report: Kanban Board & Task Cards

**Date:** 2026-12-22 · **Status: COMPLETE - board/cards only, committed locally, not pushed.**
**Base:** `317c158` (Phase 2 report) on `main`. Implementation commit `50919fb`.

Evidence classes: **[V]** executed/verified this phase · **[D]** existing documentation ·
**[A]** assumption. All browser evidence is from an isolated throwaway SQLite fixture
(`tests-e2e` seed + Phase 3 fixtures in TEMP, deleted after); no real user data was touched.
Production-authenticated appearance remains **unverified** (no authorised access).

## 1. Preflight [V]

| Item | Verified value |
|---|---|
| Branch / HEAD at start | `main` @ `317c158` (Phase 2 report) |
| vs `origin/main` (`31aecea`) | `2 ahead / 0 behind` (Phase 2 commits `f672427` + `317c158`) |
| vs `origin/feat/preset-labelling-p0` (`b27f977`) | `12 ahead / 0 behind`; preset branch is an ancestor of HEAD |
| Working tree at start | Clean except untracked `.unslop-anything/visits/` and `db.sqlite3-shm/wal` - preserved, never staged |
| Phase 1/2 reports | `docs/visual-redesign-phase1-report.md` (tokens canonical in `theme.css`), `docs/visual-redesign-phase2-report.md` (shell, full-width) - read in full |
| Performance constitution | `docs/performance-phase6-report.md` §3/§8 (G-A…G-N); thresholds unchanged this phase |
| CI gates | `.github/workflows/ci.yml`: `test` job (tsc, build, Django check + full suite on Postgres) and `perf` job (baseline gates, query ceilings, phase3 restoration gates) |

No reset/clean/stash/rebase/push/merge/deploy was performed. `scripts/audit-tokens.py`
referenced by the brief **did not exist** in the repo at preflight; it was created this
phase (see §7) rather than reporting a run that never happened.

## 2. Exact files changed [V]

Implementation commit `50919fb` (4 files):

- `static/css/board.css` - board header, toolbar, columns, cards, drag ghost (below).
- `frontend/src/boardView.ts` - `renderBoard` sets `root.dataset.preset` from the
  backend-supplied `preset_type` only (3 lines). No rendering-path, Sortable, or
  reconciliation changes.
- `tasks/templates/tasks/dashboard.html` - `?v=phase2` → `?v=phase3` cache strings.
- `scripts/audit-tokens.py` - new: reports hardcoded hex in column-related selectors.

`static/js/app.js` is gitignored and rebuilt in CI/locally (239.4 KB); no dependencies added.
Drawer CSS/content, shell/sidebar, settings, backend, schema and migrations untouched.

## 3. Design decisions [V]

Direction: approved Astute concept (deep navy, cream cards, yellow primary) via Phase 1
tokens only - no gradients/glass/glow/indigo, no mockup copy, avatars or fake features.

1. **Board header.** More air (`18px 28px 14px`, `--edge` hairline), title up to
   `1.9rem`, meta `0.84rem` tabular, actions `38px`/radius-token. Preset pill, visibility
   pill and tally tile (§2 signatures) retained; Share stays quiet outline, New card yellow.
2. **Toolbar.** The boxed strip became flat: filter tabs are a quiet `--panel-2` segmented
   control (`--line` border, token radii); no fake controls added.
3. **Columns.** `312px` wells, `12px` padding, token radius/borders, `18px` gaps, roomier
   board padding (`20px 28px`). Column count is now plain tabular muted text (pill chrome
   removed; coloured columns keep their tinted count via existing `--column-color` rules).
   Progress bar and empty state use token mixes; empty text `--faint` → `--muted`.
   `.column.drop-target` hardcoded `rgba(245,184,20,…)` → `color-mix(var(--yellow)…)`.
4. **Cards (Team).** Padding `14/14/12`, radius token `10px`, title `0.94rem/1.45`,
   check `22px` with a 62% ink border, notes aligned under the title, meta row
   `11px`/`10px` with `var(--card-line)` divider. **Priority rail:** 3px inset bar in
   `--prio-high/medium/low` makes priority scannable; the text tag remains, so priority
   is never colour-alone. Pinned now uses a 4px **inset** yellow bar instead of widening
   the border-left (no 3px inner-width shift).
5. **Cards (Personal).** Compact density on the same tokens via
   `.board[data-preset="personal"]`: padding `8/11/7`, radius `9px`, title `0.875rem`,
   tighter meta/notes/tags/avatars, `7px` card gaps. Density comes only from persisted
   `preset_type` → `data-preset` set in `renderBoard`; identity cap logic unchanged
   (`chips.ts` compact = 1 avatar + `+N`).
6. **Drag ghost.** `.sortable-ghost.card` now `background:var(--card)` +
   `1.5px dashed var(--yellow)` (both themes; was translucent rgba with no yellow).

## 4. Card density measurement (1280×800, computed styles) [V]

| Preset | padding-top | padding-bottom | padding-left | padding-right | Vertical total |
|---|---|---|---|---|---|
| Team (before) | 11px | 10px | 12px | 12px | 21px |
| Personal (before) | 11px | 10px | 12px | 12px | 21px |
| **Team (after)** | **14px** | **12px** | **14px** | **14px** | **26px** |
| **Personal (after)** | **8px** | **7px** | **11px** | **11px** | **15px** |

Reduction: `(26 − 15) / 26 × 100 = 42.3%` (required ≥15%). No text was shrunk below
readable sizes and no metadata hidden to achieve it; touch targets unchanged (coarse
rules retain 22px check with expanded hit area; personal rules outrank them by specificity).

## 5. Identity hierarchy matrix [V]

Fixtures (isolated seed, TEMP): on each board, `P3T/P3P A` single assignee (carol, creator
bob) · `B` two assignees · `C` five assignees · `D` creator-only (grace) · `E` unassigned
legacy (creator NULL) · `F` creator = assignee (frank, done). Assertions read the rendered
DOM (`.card-assignees .card-assignee`, `.avatar-more`, card `aria-label`) in both presets;
element screenshots `identity-{team,personal}-{A..F}.png` in
`%TEMP%\astute-p3-after-shots\`.

| Case | Team rendered | Personal rendered | Verdict |
|---|---|---|---|
| (a) Single assignee | 1 avatar, “Assigned to carol” | 1 avatar, same | ✓ |
| (b) 2 assignees | 2 avatars | 1 avatar + `+1` | ✓ (density cap) |
| (c) 5 assignees | 3 avatars + `+2` | 1 avatar + `+4` | ✓ (aria lists all five) |
| (d) Creator-only | 1 avatar, “Created by grace” | same | ✓ |
| (e) Unassigned | `? Unassigned`, no owner avatar | same | ✓ |
| (f) Creator = assignee | 1 avatar, “Assigned to frank”, aria omits duplicate creator | same | ✓ |

Hierarchy (assignees → creator → Unassigned) and creator de-duplication are pre-existing
`chips.ts` behaviour, unchanged; Phase 3 only restyled its presentation. No board-owner
substitution occurs in any case.

## 6. Review/approval gating [V]

Playwright DOM assertions on rendered boards (HarnessBoard: team + `review_enabled=true`;
PersonalBoard: personal + `review_enabled=false`):

- **Personal:** card approval badges `0`; board-menu review action present in the static
  DOM but `hidden` (`display:none`) - the pre-existing contract (`boardView.ts` toggles
  `hidden` unless `can_manage && preset_type==="team"`); drawer approval section is gated
  in `drawer.ts` (`team && review_enabled && !parent_id`, untouched).
- **Team, review on:** review action visible (`Turn review off`), 3 approval badges present.
- **Team, review off:** not re-fixtured this phase; covered by e2e S7 (toggle on/off
  assertions pass, §9) and Django layer2/4/5 tests.
- **Board switching:** after Team → Personal, review action returns to hidden and approval
  badges drop to `0` (no stale controls); back on Team they reappear.

No backend approval logic, flags or stored review data were altered.

## 7. Column token audit [V]

`python scripts/audit-tokens.py` (new script; scans `static/css/*.css` for hex literals in
rules whose selector matches column/`data-column` patterns, token-definition blocks excluded):

```
audit-tokens: 101 column-related rules checked in …\static\css, 0 hardcoded hex finding(s)
```

Exit 0. User-customisable column colours already exist and are unchanged: `boardView.ts`
sets the `--column-color` custom property from stored list colour, and
`.column.has-color` rules consume it (tint, top accent, count, progress, drop target) with
`color-mix` toward `--text` for contrast. DOM/computed verification of a coloured column
was **not** re-run with a coloured fixture this phase (limitation, §11); no user colour
data was migrated or overwritten.

## 8. Drag ghost computed styles (during a real mouse drag) [V]

| State | background | border | style | opacity |
|---|---|---|---|---|
| Before | `rgba(23,43,64,0.06)` | `rgba(23,43,64,0.28)` | dashed | 0.5 |
| **After** | `rgb(255,253,247)` = `var(--card)` (light) | `rgb(213,163,35)` = `var(--yellow)` (light) | dashed | 0.55 |

Captured mid-drag via Playwright mouse events on `.sortable-ghost.card` (screenshot
`drag-mid.png`), not from stylesheet inspection. Ghost contents stay `visibility:hidden`;
the dashed yellow outline on cream is distinguishable from cards and the column surface.
No hardcoded hex in the ghost rules (audit script + source).

## 9. Validation results [V]

| Suite | Result |
|---|---|
| `tsc --noEmit` + `npm run build` | PASS (239.4 KB bundle, gitignored) |
| `manage.py check` | PASS |
| Django targeted (layer2 + layer4 + layer5 + perf budgets) | **PASS 34/34** (full suite not re-run; no backend file changed) |
| e2e S1–S8 (`npm run test:e2e`) | **PASS 76/76** (focus 3, pin 10, identity 8, dnd 5, revocation 5, copy 3, preset 7, fonts 35) |
| Perf CI subset: baseline gates | **PASS** on run 2 (run 1: mobile `drawer_open` p95 110.2ms vs 44ms limit - **flake**, see §11; desktop check 2.9 / pin 1.6 / drawer 22.2, mobile drawer 24.2 on run 2) |
| Query ceilings (probe) | **PASS 10/10** - 22/4/40/65/32/6/106/17/13/22, identical to Phases 1–2 |
| Restoration CI subset: phase3 gates | **PASS** (warm initial p95 18.6ms <50, requests median 3 ≤4, reload-2G CI subset 361ms <600, account-switch: snapshot cleared, no cross-user paint) |
| `verify-phase3.mjs` | **PASS** (keyed reuse, focus, progressive paint, pending-window create) |
| Token audit | PASS (above) |
| Width sweep 320/375/768/1024/1280/1600 | No page-level horizontal overflow at any width (after; measured on Personal board, screenshots per width) |
| Screenshots | Before/after: `%TEMP%\astute-p3-{before,after}-shots\` (team/personal dark+light 1280, widths 320–1600, drag-mid, 12 identity crops). Note: light/width shots captured on the Personal board after the theme toggle sequence; Team light *measurements* were taken on Team before switching |

Performance constitution: thresholds and measurement definitions unchanged (G-A `<50ms`,
G-B/G-C `<10ms`, G-F `≤4` requests, G-G ceilings). Phase 3 adds one `dataset` assignment
per `renderBoard` and CSS-only changes; no requests, queries, Sortable recreation, or
full-board repaints introduced. G-D/G-E segments remain not directly encoded in the
harness (Phase 0 §2.4) - no-regression inferred from unchanged render paths + passing
gates. **G-I (iad1-proximate <600ms) remains UNVERIFIED**; the local 361ms CI-subset
number is not claimed as G-I evidence.

## 10. Accessibility & contrast [V]

Light-theme sampled pairings (computed styles, alpha backgrounds blended over their real
surface; WCAG ratio formula). All normal-text pairings ≥ 4.5:1:

| Pairing | Ratio |
|---|---|
| Card title (`--card-ink` on `--card`) | 14.18 |
| Card notes (`--card-muted` on `--card`) | 5.66 |
| Priority High / Medium / Low tags | 5.57 / 5.58 / 5.49 |
| Column heading (`--text` on blended column surface) | 15.70 |
| Column count (`--muted` on blended column surface) | 5.93 |
| Overdue due tag | 6.27 |
| Pin button ink / Edit button ink (on chip bg over card) | 4.96 / 5.07 |

Non-text (≥3:1): completion-check border, `color-mix(--card-ink 62%)` on `--card`,
blended ratio **4.25** (corrected manual calc; the auto-capture script mis-parsed the
`color(srgb …)` computed value - first capture at 48% measured 2.88 and was fixed to 62%
before re-verify). Focus: light `--text` #0F1D2E on card = 16.71; dark `--yellow` on
`--bg` = 10.10. Keyboard/focus behaviour, aria labels, reduced-motion and touch rules are
pre-existing and untouched (S1 focus suite passes); priority/due state is never
colour-alone (text tags + aria-labels retained).

## 11. Unslop, limitations, pre-existing failures [V]

Skills used: UI Skills `ibelick/baseline-ui` (spacing/hierarchy/one-accent; Tailwind/React
rules deviated - wrong stack, as Phases 0–2), `ibelick/fixing-accessibility`
(names/keyboard/focus/contrast); Unslop `treat` flow with chart-first (brand tokens and
architectural rules in `.unslop-anything/chart.md` respected - no pin/identity/overflow
rule changed).

Detector (`--platform web`, board/features/boardView/cardView/chips):
**before 50 findings → after 49** on the identical file set
(`glow-shadow` 3→2 - the tokenised drop-target shadow; all other counts identical:
`tracked-caps-label` 20 chart-accepted kickers, `focus-removed` 12 pre-existing inputs
with verified focus rings, `status-dot`/`animate-layout`/`hover-scale`/`token-sprawl`/
`decorative-pulse` pre-existing). **Zero new findings.** Wiring check: 143/143 ids kept.

Known limitations / pre-existing items (not Phase 3 regressions):

- Run-1 mobile `drawer_open` p95 flake (110.2ms vs 44ms) - passed run 2 (24.2ms);
  Phase 3 touches no drawer code. Same class of timing flake as the documented
  `verify-phase3` search-during-pending flake.
- Coloured-column (`--column-color`) computed-style spot-check not re-run with a coloured
  fixture; existing mechanism inspected in code only.
- Team board with `review_enabled=false` DOM state covered by S7/Django tests, not by a
  dedicated Phase 3 fixture.
- Light/width screenshots are Personal-board captures (see §9 note); Team light contrast
  ratios were measured on Team.
- Committed `app.js` is gitignored (CI-built). Production appearance unverified. G-I
  UNVERIFIED. Full Django suite and full (non-CI-subset) perf runs not executed
  (no backend/JS-render-path changes; Phase 8 runs the full battery).

## 12. Recommendation for Phase 4

Approve and proceed to **Phase 4 (supporting screens)** on this board: the header is
quieter, columns are token-clean wells with plain counts, Team cards are spacious with a
scannable priority rail, and Personal finally has real compact density (42.3% vertical
padding reduction) driven solely by persisted `preset_type`. Entry conditions: keep the
drawer untouched until Phase 5; re-run the perf baseline once on a quiet machine before
attributing any single-run drawer_open failure; production verification remains blocked
until test accounts are provided (recorded, not blocking local Phase 4 work).
No push/merge/deploy; implementation `50919fb` + this report are the only local commits.
