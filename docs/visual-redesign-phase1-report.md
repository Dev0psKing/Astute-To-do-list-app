# Astute Visual Redesign — Phase 1 Report: Design Tokens, Theme & Foundation

**Date:** 2026-12-22 · **Status: COMPLETE — foundation only, committed locally, not pushed.**
**Base:** `2c10d03` (Phase 0 report) on `feat/preset-labelling-p0`. No shell, board-layout, card, drawer,
navigation, or workflow redesign was done in this phase (Phases 2–8).

Evidence classes: **[V]** executed/verified this phase · **[D]** existing documentation · **[A]** assumption.

## 1. Exact files changed [V]

Modified (7 CSS): `static/css/theme.css`, `board.css`, `auth.css`, `docs.css`, `features.css`,
`settings.css`, `analytics.css` · Modified (8 templates, cache-string only):
`templates/base.html`, `templates/settings_base.html`, `templates/settings_gate.html`,
`templates/account/auth_base.html`, `tasks/templates/tasks/dashboard.html`, `docs.html`,
`insights.html`, `guest_link.html` · Deleted (2): `static/css/app.css` (compiled Tailwind, 0 template
references), `frontend/src/input.css` (unused Tailwind entry; esbuild bundles `main.ts` only).
This report: `docs/visual-redesign-phase1-report.md`.

Diff (my paths only): 17 files, +167/−432 lines. LF-normalised CSS bytes: **254,563 → 235,358 (−19,205, −7.5%)**
— `theme.css` −8,745 (legacy removal), `board.css` −2,665 (deduped token blocks/guards), `docs.css` −1,946,
deleted artifacts −6,443, `auth.css` +788 (new exact-value preview tokens). No new requests: same
stylesheets per page, `?v=gate7` → `?v=phase1` only.

**Concurrent-work warning [V]:** during this phase an external process made unrelated edits in the same
working tree (social-login work: `.env.example`, `README.md`, `config/settings.py`, `tasks/forms.py`,
`tasks/tests.py`, `scripts/setup_social_login.py`, `templates/account/_auth_social.html`, new
`tasks/socialaccount_adapter.py` + 4 socialaccount templates; timestamps 05:38–05:41). Those changes are
**preserved untouched and excluded from the Phase 1 commits by pathspec**. The pre-existing `package.json`
`dev`-script edit and untracked `.unslop-anything/visits/`, `db.sqlite3-shm/wal` also remain untouched.
An untracked `.unslop-anything/wiring.json` appeared and later disappeared during the window (tooling
artefact, not committed by Phase 1).

## 2. Canonical palette & typography (unchanged brand, consolidated ownership) [V]

`theme.css` is now the **single owner** of palette/type/spacing/radius/shadow tokens (`:root` +
`html.light`). Values are the pre-existing canonical ones — Deep Navy `#091727`, Cream `#F5F3EA`,
Yellow `#F5B814` — with the sole exceptions in §3 (contrast) and §4 (new semantic tokens reusing
existing literal values). Typography unchanged: self-hosted variable woff2 Bricolage Grotesque
(700–800, display) + Instrument Sans (400–700, body), `font-display:swap`, no external requests
(e2e S8 PASS). Board/docs copies of `--display/--body` deleted; `@font-face` only in `theme.css`.

Token moves into `theme.css`: `--bg-deep`, `--well-2`, `--board-bg`, `--red-deep`, `--dot`,
`--topbar`, `--sidebar`, `--safe-*` (were board-owned), `--link/--focus` (were docs-owned),
shadow scale unified to the **board values** (the live dashboard values; auth/docs cards get the
richer shadow — only intentional shadow change, see §6). `board.css` keeps only component tokens
`--column-surface/border(+hover)`; `docs.css` keeps only `--docs-dot`, `--card-line` override,
`--docs-kbd-bg`, `--docs-topbar/pad/max/safe-top`. Unused `--radius` and `--red-hi` definitions removed
(0 `var()` usages; hover now `--red-deep`).

## 3. Contrast fixes (measured before → after, WCAG ratios computed [V])

| Pairing | Before | After | Token change |
|---|---|---|---|
| `--faint` on `--bg` (dark) | 4.23 ✗ | **6.66** ✓ | `#627D9B` → `#85A0BC` |
| `--faint` on `--panel` / `--panel-3` (dark) | 3.69 / 2.99 ✗ | **5.80 / 4.71** ✓ | (worst-case surface panel-3) |
| `--faint` on column surface (dark) | 3.11 ✗ | **4.89** ✓ | |
| `--faint` on `--bg` / `--workspace` / white (light) | 2.84 / 2.61 / 3.34 ✗ | **5.19 / 4.77 / 6.11** ✓ | `#7A8FA3` → `#4F647A` |
| `--card-muted` on cream (dark card) | 4.28 ✗ | **5.18** ✓ | `#64748B` → `#57677E` |
| `--card-muted` on done-card bg | 3.81 ✗ | **4.62** ✓ | |
| White on danger-solid (btn-danger / badge) | 3.60 ✗ (`#E45858`) | **5.71** ✓ (`#C22B2F`) | new `--red-solid`/`--on-red` |

New semantic tokens (values existed as literals; all pairings verified ≥4.5 AA):
`--danger-text` (7.76 dark / 6.30 light), `--success-text` (8.24 / 5.75), `--gold-ink` light (6.45),
`--gold-tag-text`, `--prio-high/medium/low-ink` on card tints (5.12 / 5.14 / 5.05),
`--card-chip-ink` (4.62 on hover bg; was 4.04 with `#5B6B82`), `--card-done-bg/line`, `--paper`,
`--fixed-navy`, `--scrim`. Priority is never colour-alone (text labels retained everywhere).

Known residuals (pre-existing design choices, documented not hidden): dark `--faint` on the transient
column-**hover** surface ≈3.86 (base surfaces pass; `--muted` has the same hover-surface limitation);
done-card text is additionally de-emphasised by the card's designed `opacity:.78` + strikethrough.

## 4. Consolidation decisions

- **Hex literals → tokens:** executed inventory before/after. After: **zero hex outside token blocks**
  in `board/features/settings/analytics.css` rules; `theme.css` hexes only in `:root`/`html.light`;
  `auth.css` only in the `.auth-shell` token block; `docs.css` only `--docs-kbd-bg`. User-data colours
  (label/board/column inline styles) deliberately untouched.
- **Duplicate shell defs eliminated:** theme `.topbar/.shell/.sidebar/.menu-btn/.search-wrap` legacy
  rules deleted; board-owned rules gained the merged-only declarations (`justify-content` on topbar;
  `width/max-width/margin` on shell). Duplicate base resets removed from `board.css`/`docs.css`
  (theme.css loads first on every page — verified template inheritance).
- **Board-owned duplicates consolidated into `board.css`:** palette (`max-width/margin-top` merged),
  search results (`overflow-x`), activity feed (`max-height/overflow-y`), trash (`.trash-group`,
  merged row props), toast (board superset). Theme toast/palette/activity/trash/search blocks deleted.
- **Dead legacy CSS removed only with 0-usage proof** (exact class-token audit over templates + TS +
  guest.js): list shell/header/toolbar, list-task styles, banner/alert/dialog/share-row, mobile
  legacy sidebar/backdrop. **Retained because live:** `.flash` animation (boardView adds it to cards),
  `.modal` scrim + `.modal-subhead`, auth `.steps/.card/.field/.error`, `.btn-go` (rate-limited page).
- **Shadows:** single board-derived scale in both themes (§2).

## 5. Remaining intentional exceptions

Auth `.auth-shell` always-dark palette incl. exact-value `--auth-preview-*` illustration tokens
(login mock is decorative, `aria-hidden`; shell must not flip in light theme — protection rule kept);
modal scrim `blur(2px)` + `--scrim` (retained this phase; Phase 5 decision); functional gradients
(select chevrons, theme-swatch star field, strike/flash animations); rgb alpha tints for
priority/due/tag backgrounds (alpha over varying surfaces — canonical triplets are the prio/red/gold
tokens in §5 report tables); docs `--card-line` override; `.card` layering (theme generic surface for
auth pages, board task-card overrides on dashboard — intentional cascade, unchanged).

## 6. Screenshot & computed-style evidence [V]

Isolated TEMP fixture (Phase 0 pattern; repo DB untouched). Before/after sets:
`%TEMP%\astute-p1-before-shots\` vs `%TEMP%\astute-p1-after-shots\` (login 1280, team dark/light,
drawer, personal, settings, docs, team 375) + computed-style JSON diff:
**0 layout-property diffs** across all captured surfaces/elements; element colour diffs only
`--faint` (search-box) and light `.card` inherited colour (`#8A6400`→`#172B40` from deleted legacy
`.prio-2` rule — screenshots visually identical, children set own colours). Mobile overflow
375/375 before and after. Shadows: dashboard/drawer computed shadows unchanged (the unified
`--shadow-card` scale is the former board values, already live there); auth cards use `--shadow`
(unchanged in dark) and docs captures are visually unchanged.

## 7. Validation results [V]

| Suite | Result |
|---|---|
| `tsc --noEmit` | PASS (exit 0) |
| esbuild to TEMP outfile | PASS, 243,843 B (committed `app.js` is 243,958 B — **pre-existing 115 B delta, no TS changed this phase**; committed bundle not overwritten) |
| `manage.py check` | PASS |
| Django targeted (fonts+perf-budgets 11, layer2/4/5 31) | PASS — full 241-test suite not re-run (CSS-only diff; Phase 6 recorded PASS on identical app code) |
| e2e S1–S8 (`npm run test:e2e`) | **PASS 76/76** (focus, pin, identity, dnd incl. touch hold, revocation, copy, preset, fonts) |
| Perf CI subset: baseline gates + query ceilings | **PASS** (check p95 3.8/3.4 ms, pin 1.7/1.8, drawer_open 27.8/27.3 within limits; queries 22/4/40/65/32/6/106/17/13/22 vs ceilings) |
| Restoration CI subset: phase3 gates | **PASS** (warm initial p95 18.6 ms <50, requests median 3 ≤4, reload local-subset 481 ms <600, account-switch no cross-user paint) |
| `verify-phase3.mjs` | **PASS** (16 checks: keyed node reuse, focus, progressive paint, pending-window) |
| Keyboard focus / reduced motion (browser) | `:focus-visible` 2px solid yellow ✓; `.flash` animation 2.4s → 0s/`none` under `prefers-reduced-motion` ✓ |
| Contrast | §3 table — all measured pairings ≥4.5 AA after |

Performance constitution: no JS, DOM, request, or query changes; CSS bytes −7.5%; layout computed
styles identical. G-D (<150 ms JS segment) / G-E (<50 ms snapshot parse) are not encoded in the
committed harness (§2.4 of Phase 0 report) and were not directly re-measured — no-regression is
*inferred* from unchanged JS + identical computed layout + passing G-A/G-B/G-C-adjacent gates, and
labelled as inference. **G-I (iad1-proximate <600 ms) remains UNVERIFIED** — the local 481 ms CI-subset
number is a loopback measurement and is not claimed as G-I evidence. No thresholds were changed.

## 8. Unslop findings & disposition [V]

Skills used: `ibelick/improve-ui` (proof-gated audit), `ibelick/baseline-ui` (transferable principles
only — Tailwind/React rules deviated: wrong stack), `ibelick/fixing-accessibility` (contrast/focus
categories). Chart (`/.unslop-anything/chart.md`) read first; brand wins.

Detector (static/css + templates + frontend/src): before 66 findings/65 files → after **72/67**
(+2 files from concurrent foreign templates; −2 deleted artifacts). Deltas triaged in context:
`focus-removed` 3→13 — **not a regression**: 10 are pre-existing `outline:0` input rules in
`board.css` whose replacements (focus rings / persistent yellow borders, verified per-site) were
previously detected file-locally via board's duplicate `:focus-visible` (removed in dedupe; theme's
global rule still applies, same specificity outcomes). `tracked-caps-label` 37→36 (Ask-first brand
kickers retained), `status-dot` 9→8, `icon-tile` 2→0; all other categories unchanged
(`glow-shadow`, `animate-layout`, `hover-no-focus` ×2 — Phase 6/4 items, `welcome-back`,
`buzzword-copy` — Phase 6 copy). **Zero new findings introduced by Phase 1 edits.**

## 9. Known failures & blockers

- No Phase 1 regressions found. Pre-existing/infra items unchanged: committed `app.js` 115 B delta vs
  fresh esbuild (above); local committed-harness reload gate remains the old universal form (Phase 0
  §2.4 — CI subset passes locally; full local runs historically FAIL(5) on identical code [D]);
  production verification still Blocked (no test accounts / flag-state access [D]) — **G-I UNVERIFIED**.
- Concurrent foreign working-tree changes (§1) are present and excluded from Phase 1 commits; the tree
  must be reconciled by their owner before any push/merge of this branch.
- Full Django suite + full (non-CI) perf runs not executed this phase (targeted suites + CI subsets
  above; CSS-only diff). Phase 8 will run the full battery.

## 10. Recommendation for Phase 2

Approve and proceed to **Phase 2 (shell/topbar/sidebar/workspace navigation/board switcher)** on the
consolidated foundation: tokens are single-sourced, contrast debt is cleared, and layout is provably
unchanged, so Phase 2 visual work starts from a measured baseline. Preconditions: owner reconciles the
concurrent tree changes (§1) and confirms the Phase 1 commit range; prod verification remains Blocked
until test accounts are provided (recorded, not blocking local Phase 2 work).
