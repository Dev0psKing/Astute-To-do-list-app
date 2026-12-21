# ASTUTE PHASE 1 CONSTRAINTS (MANDATORY FOR ALL AGENTS)

## LOCKED DECISIONS (NEVER VIOLATE)
- [D1] Board presets = experience-only; NEVER alter permissions. Migration = conservative Team default.
- [D2] Review states: Neutral/Awaiting/Approved ONLY. NO rejection workflow. NEVER gate is_done/moves.
- [Q9] Guest-link users CANNOT pin (no persistent identity).

## PROVEN ARCHITECTURAL BOUNDARIES (BROWSER-VERIFIED D6)
- [A1] Pins MUST use separate self-scoped slice. NEVER bump shared Board.revision. NEVER embed in board payload.
- [A3] Pin button MUST have explicit focus-restore branch. NEVER share edit-button class.
- [A3] Overflow badge (+N) MUST be non-interactive. NEVER drag target or task-open trigger.

## GENERIC UI SLOP (UNSLIP DETECTED - MUST FIX IN PHASE 2)
- ❌ dom.ts:119, features.ts:45: "Something went wrong" → Replace with specific, actionable errors
- ❌ modals.ts:530: Middle-dot-joined meta → Use structured lists/badges
- ❌ tracked-caps ×43: Brand decision pending → Apply .unslop-anything/chart.md tokens
