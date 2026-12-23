# Task Detail Drawer refinement - treat visit (2026-12-22, follow-up)

Scope: refinement only on the modal shipped in 051948b. No behaviour change.

## Corrections
- Body title is now a compact 19px/600 Instrument Sans box (50px min
  height, 13px radius, subtle neutral border; navy ring only on focus).
  Header title syncs on input and on both rollback paths via one helper.
- Frame: width min(1360px, 100vw-48px), max-height min(92dvh, 100dvh-48px).
- Header list pill: stronger navy-mixed background; stage/custom-colour
  pills now always use ink text on the pale tint (was cream-on-wash).
- Properties panel: surface-2 mixed 45% toward canvas (less yellow),
  12px control radii, canvas seg track.
- Meta pills standardized: 46px height, 0/14px padding, 10px row gap.
- Labels: transparent rows, 18px checkbox, saved chip colours kept for
  all labels; selected = checked box + accent-soft fill + accent-line ring.

## Verified
- tsc clean, build ok. Django 251 OK. Playwright S1–S9 PASS.
- Interaction smoke 12/12. Screenshots before2/after at 1536/1911/768/375
  plus completed, long-title+overdue, personal, comments/footer states.
- Perf CI x2: check/pin p95 ≤4.7ms; reload median 352–401ms;
  drawer_open median 6.4–10ms (baseline 7.1ms) but p95 (n=7,
  MutationObserver-quantized) 44.6/104.6ms vs Phase-1-baseline gate
  limit 41ms → check-gates baseline FAIL (1). Reported, not hidden.
- Detector after: 2 pre-existing findings outside modal scope.
  Wiring check passed before restoring wiring.json to HEAD.
