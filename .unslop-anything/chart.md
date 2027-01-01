# ASTUTE UNSLOP BRAND & ARCHITECTURE CHART

## BRAND TOKENS (NON-NEGOTIABLE)
- Page bg: var(--bg) / #091727 (Deep Navy)
- Card surface: var(--card) / #F5F3EA (Cream)
- Accent/Focus: var(--yellow) / #F5B814
- Priority high: var(--prio-high) / #E45858
- Font display: "Bricolage Grotesque"
- Font body: "Instrument Sans"
- ❌ NO gradients, glassmorphism, blur effects, external palettes
- ❌ NO hardcoded hex values (always use CSS variables)

## ACCEPTED
- User-selected lane colors use a restrained surface tint with a narrow header rail and progress fill; task colors tint their card surfaces without replacing priority or completion signals.
- The gold lane-header rule is part of Astute's navy-and-gold hierarchy; a user-selected lane color replaces it.

## ARCHITECTURAL SLOP (BROWSER-PROVEN VIOLATIONS)
- ❌ NEVER bump Board.revision for per-user pin changes ([A1])
- ❌ NEVER embed pin state in board payload/snapshot ([A1])
- ❌ NEVER share edit-button class for pin affordance ([A3])
- ❌ NEVER make overflow badge (+N) interactive/draggable ([A3])
- ❌ NEVER use visibility + member_count for board type ([D1])
- ❌ NEVER gate is_done/moves on approval state ([D2])
- ❌ NEVER use board owner avatar as identity fallback ([Q4])
- ✅ Pin button MUST have explicit focus-restore branch ([A3])
- ✅ Pins MUST use separate self-scoped slice with version check ([A1])
- ✅ Assignee cap = 3 avatars + non-interactive +N badge ([Q5])

## GENERIC UI SLOP (DETECTED IN SMOKE TEST)
- ❌ "Something went wrong. Please try again." → Use specific, actionable errors
- ❌ Middle-dot-joined meta text → Use structured lists/badges
- ❌ Placeholder comments ("TODO", "FIXME") without ticket refs
- ❌ Magic numbers without named constants
