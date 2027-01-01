# Dr. Unslopovich's diagnosis

Verdict: The constraints are unusually well charted for a codebase - the generic error fallback is the only
noticeable tell left standing, and three files simply aren't there to review.
Stack: Django 6.1.4 server-rendered shell + vanilla TypeScript (esbuild, SortableJS), hand-written CSS; web app (work surface).
Reviewed: user-named scope `.github/ai-context.md` + `docs/architecture/phase-1-final-spec.md` (constraint validation before Phase 2 drafting),
plus detector scan of `frontend/src`, `static/css`, `tasks/templates` (53 files). Code only - no screenshots this run.
Score: 16/24 Outpatient  Task path 3 · Truth 2 · Native fit ~3 · States ~2 · Access ~2 · Specificity 4
Performance: Not profiled. Static leads only: full-board payload grows linearly with cards; avatar URL hashing per serialisation.

## Own read first (before detector)

- First-time user: lands on auto-created board fast; generic error copy gives no recovery path when something fails.
- Hurried keyboard user: palette + autosave drawer strong; drag locks documented in hints; hover actions appear on focus-within (mitigated).
- Screen-reader user: card aria-labels are rich (priority, due, assignees, creator); presence/member stacks are aria-hidden with text equivalents.

## Noticeable

- frontend/src/dom.ts:119 and frontend/src/features.ts:45 - fallback `"Something went wrong. Please try again."` carries no cause and no next
  step (detector `oops-error`). Mitigated in part: real `Error.message` (usually the API error) is passed through; the generic
  string fires only when no message exists. -> Chart rule applies: specific, actionable errors naming the failed action and the recovery.

## Minor (top items; 81 findings total, 43 in core board files)

- `tracked-caps-label` ×43 (20 in core board CSS) - small tracked-capital eyebrows throughout. This is a pervasive house style, not an accident; changing it is visual identity (see Ask first).
- `template-punctuation` ×3 - middle-dot-joined meta, e.g. frontend/src/modals.ts:530. -> structured meta (labelled rows/badges), per chart.
- `status-dot` ×8 core, `glow-shadow` ×3, `hover-scale` ×2, `animate-layout` ×3, `decorative-pulse` ×1, `icon-tile` ×1 - mostly small functional
  rings/dots in board.css; verify each in context during treatment, do not blanket-strip.

## Ask first

- `.github/ai-context.md` does not exist (`.github/` contains only `workflows/`). The named scope could not be reviewed. -> Supply/restore the file, or confirm it is intentionally absent.
- Tracked-caps eyebrow system (43 hits) - removing it changes visual identity; brand decision required before any treat pass touches it.

## Waived (verified false positives)

- `focus-removed` ×3 (static/css/docs.css:226, static/css/features.css:60, static/css/features.css:97): outline removed on the control but
  replaced in context - wrapper `:focus-within` outline (docs.css:214) and `.inline-select:focus` border + ring (features.css:69). Kept as-is; chart rule (visible focus) already satisfied here.

## Worth keeping

- Chart codification of brand tokens and browser-proven architectural rules (`.unslop-anything/chart.md`).
- Rich card aria-labels including creator/assignee resolution; focus-within search ring; undo/trash safety nets; capped presence stacks.

## Not checked

- `.github/ai-context.md` - missing, nothing to review.
- Live screens/screenshots this run - code-only review; Native fit, States and Access scores are estimated (`~`).
- Performance - not profiled (no profiler run).
- Contrast ratios and screen-reader software pass - not measured this run.
- Touch hold-drag initiated from a future pin button - feature does not exist yet (Phase 2 test T-D2).
