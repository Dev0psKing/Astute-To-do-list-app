# Dr. Unslopovich's diagnosis — redesign current-state audit

Verdict: The board genuinely looks like Astute now, in both themes and on phones. What misleads is one word doing three jobs: "Personal" means preset, no-workspace, and private depending where you stand — a Team board wears a PERSONAL kicker in our own seeded screenshot.
Stack: Django 6.1.4 server-rendered shell + vanilla TypeScript (esbuild, SortableJS), hand-written CSS; web app (work surface).
Reviewed: seeded local boards (Team + Personal) at 1280/1024/768/375/320, light + dark, drawer open; detector scan of `static/css`, `tasks/templates`, `frontend/src` (53 files).
Score: 17/24 Outpatient  Task path 3 · Truth 2 · Native fit 3 · States 3 · Access 2 · Specificity 4 (up from 16/24 code-only — screens now seen; ~ on Native fit)
Performance: Not profiled. Static lead only: `board.css` is 118 KB unminified and shipped as-is.

## Own read first (before detector)

- First-time user: board is legible and fast to scan. But the header kicker and sidebar group both say "Personal" about boards that are Team-preset or merely workspace-less — they will build a wrong mental model on day one.
- Returning user in a hurry: keyboard paths strong (focus preservation proven in S1); pin/edit reveal on hover/focus only on desktop, always visible on touch (seen at 375px).
- Screen-reader / largest-text user: card aria-labels carry the full identity hierarchy (verified in code + S3); contrast measured from tokens — faint text fails AA in both themes (4.23 dark, 2.84 light). Not yet SR-software-tested.

## Noticeable

- Truth-in-labelling: `boardView.ts:220` falls back to "Personal"; `sidebar.ts:45-66` groups workspace-less boards as "Personal boards". Same root cause as prior visit template-punctuation class of problems — presentation contradicts the data model. Fix belongs with the redesign plan P0, brand copy decision required (Ask first for exact label).

## Minor (top items)

- `template-punctuation` — palette footer middle-dots (`dashboard.html:394`); board hint line similar. Real but tiny.
- Token sprawl in `board.css` (85 hexes) and dead legacy CSS in `theme.css` — slop by accretion, not by look. Detector exit was masked by PowerShell piping; JSON findings triaged above.
- `focus-removed` ×3 — waived again in context (wrapper `:focus-within`, `.inline-select:focus` ring).
- `tracked-caps-label` ×~40 — house style, **Ask first**, unchanged.

## Ask first

- Exact replacement label for the no-workspace sidebar group and header kicker (product copy decision).
- Tracked-caps eyebrow system — still a brand decision; not touched.

## Worth keeping

- Identity hierarchy on cards (3+N team / 1+N personal / creator / ? Unassigned) reads instantly at every width.
- Mobile is a phone layout, not a shrunk desktop: FAB create, touch-move hint, dots pager.
- Error copy names the failed action (S6 PASS) — prior visit's one Noticeable is closed.

## Not checked

- Production authenticated screens (no credentials) — flagged Blocked in the audit.
- Performance profiling, Lighthouse, axe-core run, screen-reader software pass — none exist yet (Phase 8 plan items).
- Personal board at 375px screenshot (capture timed out; desktop verified, same code path).
