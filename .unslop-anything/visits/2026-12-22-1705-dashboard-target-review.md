# Dr. Unslopovich's diagnosis — dashboard vs target shell (live)

Verdict: The dashboard wears the target's navy-and-cream palette but not its composition: one pastel lane stretches about 1,200px across the canvas while three yellow CTAs and brochure copy compete for attention.
Stack: Django server-rendered shell + vanilla TypeScript (esbuild, SortableJS), hand-written CSS; web app.
Reviewed: authenticated dashboard at 1536x1024 (demo account), card drawer, command palette, login; detector scan of static/css, tasks/templates, frontend/src (52 files, 81 findings). Dashboard theme toggle is removed at HEAD; mobile and dark-mode flip not re-reviewed.
Score: 15/24 Admitted  Task path 3 · Truth 2 · Native fit 3 · States 3 · Access 2 · Specificity 2
Performance: Not profiled. Static lead: shell.css 598 lines / 194 hex literals; board.css 2,623 lines / 54 hex; theme.css 82 hex.

## Noticeable

- `static/css/shell.css:421-426` `.board>.column{flex:1 1 0}` makes a single list span the 1,216px content width; cards run ~1,180px and roughly 60% of the lane is empty. Cap lanes at 288-320px and show a ghost "Add list" lane (`shell.css:460` currently hides it) -> preserves the four-column Kanban rhythm on sparse boards.
- `frontend/src/boardView.ts:326,385` header renders `No workspace` (data-model fallback) and the subtitle is the slogan `Stay focused. Get more done.` instead of board facts. Show a truthful workspace selector/label and real open/done counts or board description -> replaces placeholder voice with useful context.
- `frontend/src/sidebar.ts:68,97` the "No workspace" group with 3 boards sits directly under an empty workspace that says "No boards yet."; this reads as a contradiction. Adopt one truthful label and wording for workspace-less boards -> remove the false-empty state.
- `static/css/shell.css:8-15,224-236` the shell forks a second palette (`#FFC400`, `#FFFDF6`, `#0A2740`, cards `#fff`) over brand tokens (`#F5B814`, `#F5F3EA`); 194 hardcoded hex literals in 598 lines violates the chart and leaves three creams, two yellows and warm beige borders on cool blue wells. Map shell tokens to brand variables and define one depth/radius system.
- `tasks/templates/tasks/dashboard.html:54,128-134` + `static/css/shell.css:72,342` Home carries a full yellow active pill (`aria-current="page"`) while the open board is also highlighted; Upgrade to Pro and workspace glyphs add more yellow until New Task stops being the primary action. Keep one yellow focal action per view and make the active state truthful.
- `static/css/shell.css:347-368` active view segment is a 12% yellow tint on a beige container, too faint to read as selected; target used a dark navy pill. Use a high-contrast selected segment.
- `static/css/shell.css:245-254` search is 1,066px wide and placeholder `#98A2B3` on `#F8F5EC` measures 2.36:1. Constrain/rebalance width and raise placeholder contrast to >=4.5:1.
- `static/css/shell.css:498-504,448-451,150-153` small status text misses 4.5:1: priority pills 3.14/4.03/3.01:1, due-today 3.64:1, overdue 4.38:1, column count 2.98:1, sidebar stats 4.22:1 at 10.5px. Darken ink/lighten fills and lift microtype to >=12px.
- `static/css/shell.css:516-524` every unassigned card repeats a 25px dashed `?` circle, which reads as a help button. Omit the placeholder or use a quiet secondary cue.
- `static/css/shell.css:474-476` done cards are forced back to white/normal ink/no strike while keeping the Medium pill; completed work does not recede. Mute title/surface and drop irrelevant priority noise while keeping the check mark.
- `static/css/board.css:1067-1108` drawer stacks 10+ tiny tracked field labels and uses a red error-like border for a valid overdue date; 10.5px labels and error styling blur meaning. Reduce label caps, treat overdue as a status chip/helper, not invalid input.

## Minor

- `static/css/shell.css` mixes radii (3,4,6,8,9,10,11,12,13,14,999px) and 1px beige borders plus 5% shadows across columns/cards/buttons -> feels assembled.
- `tasks/templates/tasks/dashboard.html:130-131` + `static/css/shell.css:150-153` sidebar promo card with "Work Smarter with Astute" / "Organise. Collaborate. Achieve more." and 10.5px community stats is brochure UI in nav; collapse it to a quiet row or move upgrade into account/settings.
- `tasks/templates/tasks/dashboard.html:442` palette footer middle-dots (`template-punctuation`) and tracked uppercase command classes add template flavor.

## Ask first

- Workspace-less board label: "Personal" is overloaded (preset/private/no workspace), "No workspace" is a model leak. Product naming decision needed before copy changes.
- Tracked-caps eyebrow system (43 detector hits): house style, brand decision; if kept, restrict to one level and >=12px.
- Whether the dashboard stays a permanently light cream+navy hybrid (theme toggle removed at HEAD while login remains dark and docs/insights remain theme-aware) or rejoins one theme system.

## Waived

- `focus-removed` (13 hits): triaged; most inputs sit in wrappers with `:focus-within` ring or custom underline, e.g. `board.css:91-100`, `board.css:1041`, `features.css:67`. Kept as-is; not re-verified on every control.
- `tracked-caps-label` (43 hits): accepted as house style pending the Ask-first brand decision.

## Worth keeping

- Brand core: navy frame, cream work surface, signal yellow, Bricolage page titles, Instrument Sans UI; login preview proves the dense three-lane board is on-brand.
- Single clear primary CTA (`+ New Task`), keyboard command palette with visible focus row, complete task drawer coverage, accessible card aria-labels and real checkbox semantics.
- Stage tint concept exists in tokens/CSS (todo/doing/done) and column count logic; it needs composition, not reinvention.
- Real controls, keyboard focus retention, and no console errors on the live dashboard.

## Not checked

- Mobile/tablet widths (375/768/1024), 200% zoom, screen reader pass, light/dark flip on dashboard (toggle removed), performance profile, production hosted auth.
