# Astute Visual Redesign — Phase 3B Report: Board Visual Recomposition

**Date:** 2026-12-22 · **Status: COMPLETE — ready for OWNER VISUAL REVIEW (acceptance not self-declared).**
**Base:** `b14d22c` (Phase 3 report) on `main`. Implementation commit `b7707a7`.

Evidence classes: **[V]** executed/verified this phase · **[D]** existing documentation.
All browser evidence from the isolated throwaway fixture (`tests-e2e` seed + Phase 3
fixtures, TEMP); no real user data touched. Production appearance **unverified**.
The approved mockup image was provided in-conversation this phase and inspected directly;
it is not committed to the repo, so no literal pixel-overlay claim is made.

## 1. Baseline repository state [V]

- Branch `main` @ `b14d22c` at start; `origin/main` @ `317c158` (Phase 3 commits local-only, 2 ahead).
- Working tree clean except untracked `.unslop-anything/visits/`, `wiring.json`, `db.sqlite3-shm/wal` — preserved, never staged.
- Read: Phase 3 report, Phase 2 report, Phase 0 kickoff (constitution/roadmap sections), Phase 1 tokens (`theme.css`), performance constitution (Phase 6 report §3/§8) via Phase 3 report §1/§9.
- Baseline screenshots captured before editing:
  `%TEMP%\astute-p3-3b-before-shots\` (same seed script as after-set).

## 2. Design plan and intended transformation [V]

Mockup analysis (owner-provided image): navy frame/sidebar, **cream board canvas**,
pale column wells, **white flat cards** (thin border, ~8px radius, near-zero shadow),
regular-weight titles, priority as a soft tinted pill, due date as plain icon+text,
avatar at card right, no card dividers, no tally tile, title dominant with a soft
preset pill inline, single-row header actions (Share outline, New Task yellow).

Phase 3's failure was recomposition, not tuning: navy-everywhere board, cream slab
cards, divider meta rows, tally tile competing with the title. Phase 3B therefore
changes the **canvas and anatomy**, CSS-only (no TS, backend, schema, or API changes):

1. Cream board canvas scoped to `.main` (shell/sidebar/topbar stay navy; drawer untouched).
2. Header recomposition: tally retired, title dominant, preset inline, actions pill-shaped.
3. Columns as pale wells with integrated header/count/progress.
4. Cards recomposed: white, flat, divider-less meta directly under content, pill priority.
5. Tablet (761–1100px band + ≤900px rules) and phone layouts aligned to the same system.

## 3. Files changed [V]

Implementation commit `b7707a7` (3 files, +175/−165):

- `static/css/board.css` — scoped cream tokens on `.main`, header/toolbar recomposition,
  column system, card anatomy, drag/drop states, tablet-band alignment, phone toolbar.
- `static/css/features.css` — preset/visibility pills: sentence-case, inline-sized
  (mockup-style) instead of tracked-caps kickers.
- `tasks/templates/tasks/dashboard.html` — cache strings `?v=phase3b`.

No TypeScript change (the Phase 3 `data-preset` hook is reused), no backend/schema/deps.

## 4. Header redesign [V]

- `.board-tally{display:none}` — the gold tile no longer competes with the title;
  open/done counts remain subordinate in the meta line.
- Title block is now a wrapped row: `h1` (clamp 1.65–2.05rem, order 1) → kicker
  (order 2: workspace as plain muted text, preset pill inline, visibility pill quiet)
  → context/meta (order 3, full width). Workspace vs preset vs visibility are
  visually distinct axes (plain text / tinted pill / outline pill).
- Actions: 40px pills; Share = white outline (hover panel-2), New card = yellow
  primary, Add list = quiet text (no longer a second yellow button), overflow `…` retained.
- Toolbar: hairline-topped flat row; filter tabs are plain pills, active = navy
  (`--card-ink`) pill with yellow-hi count — the mockup's segmented-dark treatment.
  Label/assignee filters and Calendar/Sort/Activity remain real controls, quieter.

## 5. Column redesign [V]

- Pale wells (`--column-surface` white 72% over cream) with token borders and 14px
  radius; separation comes from surface + border, not dark slabs.
- Header: 1rem/700 title, plain tabular count, `…` menu; no bottom border — the
  3px progress hairline (ink-10% track, yellow or `--column-color` fill) integrates
  count/progress under the title.
- User-customisable colours preserved via existing `--column-color` path
  (`.column.has-color` tint/accent/count/progress rules re-pointed at the scoped
  surface; token audit §11). No new backend colour feature invented.
- Empty state: white 45% fill, dashed token border, muted text with icon.
- Add-list column (`52px→312px`) tokenised (was white-on-dark literals, invisible on cream).

## 6. Card redesign [V]

- **Surface:** `--paper` white, 1px `--card-line`, 8px radius, `0 1px 2px` shadow;
  hover = border darken only (no lift/shadow stack).
- **Anatomy:** 20px checkbox, title 500-weight `0.92rem/1.4` (mockup-like regular),
  notes indented under title, meta row **directly below content** — divider removed,
  `margin-top:9px`, so sparse cards no longer have the title-to-meta void.
- **Priority:** carried by a stronger pill (700 weight, deeper tints:
  `p1 .17 / p2 .22 / p3 .22`); the barely-visible 3px rail from Phase 3 is retired.
  Text label retained (never colour-alone).
- **Due/recurrence/subtasks:** plain icon+muted-text (transparent bg/border),
  matching the mockup; overdue/today retain tinted fills; labels keep user colours
  with computed ink. Identity (avatars/`+N`/Unassigned) right-aligned as before.
- **Pinned:** inset 3px yellow bar + yellow-mix border (layout-stable).
- **Done:** `--card-done-bg` + strikethrough/muted title (unchanged semantics).
- **Focus:** card `:focus-visible` outline now `--card-ink` (navy on white/cream;
  yellow failed non-text contrast on the new canvas). Drag ghost: `var(--paper)` +
  dashed `var(--yellow)` (verified mid-drag §10).

## 7. Personal and Team behaviour [V]

Semantics unchanged (preset from persisted `preset_type` → `data-preset`; no inference
from name/members/visibility; no permission/ownership changes).

- **Personal:** lighter surface treatment is global (cream canvas), density preserved:
  padding 8/11/7 (see §10), tighter meta/tags/avatars, 1-avatar cap via existing
  `cardMetaHTML` density. Review UI absent/hidden as before (§10).
- **Team:** 3-avatar cap + `+N`, creator fallback, Unassigned — identity matrix
  re-verified on rendered DOM in both presets (all 6 cases, screenshots in after-set:
  `identity-{team,personal}-{A..F}.png`): A 1 avatar both; B Team 2 / Personal 1+`+1`;
  C Team 3+`+2` / Personal 1+`+4`; D creator-only; E Unassigned, no owner avatar;
  F creator=assignee deduplicated in aria. Identical results to Phase 3.

## 8. Responsive implementation [V]

- **Desktop 1280/1600:** cream canvas, 312px columns, header row with inline preset,
  flat toolbar row. Horizontal scroll only beyond available columns (existing behaviour).
- **Tablet 768 (explicit):** the 761–1100px band now uses the same system — eyebrow
  header (title+pills wrap as designed rows), navy active filter pill (was gold),
  plain column counts (was well-pill), ink-10% progress track (was navy `--well-2` in
  dark), 8px card radius, white quick-add. Columns: 2-across grid (3 at 960–1100px)
  per the pre-existing tablet band, retained deliberately.
- **Mobile 375/320:** white segmented toolbar card, navy active segment, cream canvas,
  white cards, yellow FAB pill retained, snap columns retained. No page overflow at
  320/375/768/1024/1280/1600 (measured `scrollWidth == innerWidth` at every width).

## 9. Visual acceptance checklist (evidence, owner decides) [V]

Same-seed before/after sets: `%TEMP%\astute-p3-3b-before-shots\` →
`%TEMP%\astute-p3-3b-after-shots\` (`team-dark-1280`, `personal-dark-1280`,
`team-light-{320,375,768,1024,1280,1600}`, `drag-mid`, identity crops).

| Question | Evidence |
|---|---|
| Genuinely redesigned vs Phase 3? | Yes visually: canvas navy→cream, cards cream-slab→white-flat, tally gone, header recomposed, toolbar flat. Before/after desktop shots are unmistakably different screens |
| Astute identity preserved? | Navy frame/sidebar, cream canvas, yellow primaries/priority/progress — same palette, mockup application |
| Team transformation meaningful? | Header, columns, cards, toolbar all recomposed (not just padding) |
| Personal lighter/focused? | Compact density kept (−31.8% vertical padding) on the lighter canvas; 1-avatar cap |
| Columns/cards intentionally composed? | Pale wells + integrated progress; white cards, divider-less meta under title, pill priority |
| Tablet explicitly designed? | Gold-pill wrap and navy-track defects fixed; band aligned to system |
| Mobile a real mobile product? | Segmented white toolbar, snap columns, FAB — pre-existing phone shell restyled to the system |
| Polished rather than functional? | Flat cards, tokenised add-list/empty/hover states; sparse-card void removed |
| Still Astute, not generic SaaS? | Navy/cream/yellow + Bricolage/Instrument + tally-yellow accents; no invented Kanban/List view, upgrade prompts, or fake data |

Not replicated from the mockup (deliberately, per brief boundaries): Kanban/List toggle
(no such feature), photo avatars (initials avatars are the product), `+N`-column tints
per stage (only user-set `--column-color`), mockup copy/task names.

## 10. Measurements and validation [V]

**Card padding @1280×800 (computed):** Team 12/12/10/12 (T/R/B/L, vertical 22px);
Personal 8/11/7/11 (vertical 15px) → reduction `(22−15)/22 = 31.8%` (≥15% ✓).

**Drag ghost (real mid-drag):** bg `rgb(255,255,255)` = `var(--paper)`,
border `rgb(213,163,35)` dashed = light `--yellow`; no hardcoded hex.

**Review gating:** Personal — approval badges 0, review action hidden; Team+enabled —
visible, 3 badges; after Team→Personal switch — hidden again, 0 badges. (Team+disabled
state covered by S7 rerun below.)

| Suite | Result |
|---|---|
| `tsc --noEmit` + build | PASS (239.4 KB, gitignored) |
| `manage.py check` | PASS |
| Django targeted (layer2/4/5 + perf budgets) | **PASS 34/34** (no backend change; full suite not re-run) |
| e2e S1–S8 | **PASS 76/76** (focus 3, pin 10, identity 8, dnd 5, revocation 5, copy 3, preset 7, fonts 35) |
| Perf baseline gates + queries | **PASS** (all rows; queries 22/4/40/65/32/6/106/17/13/22 identical to Phase 3) |
| Restoration gates | **PASS** (warm initial p95 11.1ms <50, requests median 3 ≤4, reload-2G subset 319ms <600, account-switch clean) |
| `verify-phase3.mjs` | **PASS** |
| Token audit | `python scripts/audit-tokens.py` → **103 column-related rules, 0 hardcoded hex** |

Performance constitution unchanged; gates prove no regression from the CSS-only +
scoped-token change (Fouc-safe: same requests/stylesheets, cache string only).
**G-I remains UNVERIFIED.** G-D/G-E not directly encoded in harness (Phase 0 §2.4) —
inference as before.

## 11. Accessibility, contrast, unslop [V]

Light-theme sampled pairings (computed styles, blended over real surfaces), all
normal text ≥4.5:1 — title 14.42, notes 5.76, priorities 5.34/5.44/5.34,
column heading 14.03, column count 6.01, overdue tag 6.34, pin/edit ink 5.05/5.07.
Non-text: check border (55% ink on white) 3.51 ≥3; focus ink on cream 12.97 / white 14.42.
Keyboard/focus/aria behaviour untouched (S1 passes); reduced-motion rules untouched.

Unslop (identical 5-file set): **Phase 3-after 49 → Phase 3B 45 findings**
(`tracked-caps-label` 20→17 from sentence-case pills, `glow-shadow` 2→1,
`hover-scale` 2→1). One new-flagged rule `icon-tile` (1) is the pre-existing
`.touch-move-hint-icon` rule — untouched by this diff (verified via `git diff`),
not a new finding introduced; chart-accepted patterns retained. Wiring: 143/143 ids kept.
Skills: UI Skills `ibelick/baseline-ui` + `ibelick/fixing-accessibility`; Unslop treat
flow (chart read first; brand tokens/architectural rules respected).

## 12. Known limitations

- Approved mockup not committed to repo → comparison is directional, not pixel-overlay.
  Recommend owner commits mockups for future phases.
- Light-width screenshots capture the Personal board (capture sequence); Team light
  measurements taken on Team before switching (same caveat as Phase 3). Dark 1280
  Team/Personal sets are exact.
- Coloured-column computed-style spot-check still not re-run with a coloured fixture
  (mechanism unchanged; audit + code path verified).
- Full Django suite / full perf battery not run (CSS-only diff); Phase 8 owns that.
- Production appearance unverified. G-I UNVERIFIED.

## 13. Recommendation

Ready for **owner visual review**. The board is now visibly recomposed along the
approved direction (cream canvas, white flat cards, pale wells, dominant title with
inline preset, navy active filters) with all engineering gates green. No Phase 4 work
started; implementation `b7707a7` + this report are the only local commits.
