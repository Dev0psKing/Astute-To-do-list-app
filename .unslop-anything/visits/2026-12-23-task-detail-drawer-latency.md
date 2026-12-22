# Task Detail Drawer latency + evidence pass — treat visit (2026-12-23)

Scope boundary: This refinement touches ONLY the Phase 5 Task Detail
Drawer surface. No changes to board composition (Phase 3B), supporting
screens (Phase 4), shell navigation (Phase 2), or global responsive
behavior (Phase 7).

## What was done
- Profiled drawer open (n=25): sync median 11.2ms, presentation p95
  15.6ms, MO ≈ sync; no-transition control identical. Harness n=20
  before/after both ≤22.3ms p95. Prescribed rAF/will-change/meta-pill
  changes were tested against the evidence and NOT applied (see
  docs/perf-drawer-open-fix.md for the rejection rationale).
- Applied: dataset cache guard in syncHeadTitle() (typing path only) +
  data-last-value init in the header template.
- Terminology: "Task Detail Drawer" in board.css comments, drawer.ts
  comment, and visit-note headings. Already-pushed commit messages and
  the `.modal` selector for unrelated dialogs were left untouched.

## Verified
- tsc clean, build ok. Django 251 OK. Playwright S1–S9 PASS.
- Interaction smoke 12/12 (incl. header sync with guard).
- Gates: baseline PASS on n=20 drawer results; phase3 PASS
  (warm-switch initial p95 26.4ms < 50ms; 2G reload p95 360ms < 600ms).
- Before/after screenshots at 1280x800 / 768x1024 / 375x812 with red-box
  annotations (card-modal-{before,after}-arch-shots). Boxes identical
  before/after — the guard is not a visual change; delta vs prior pass
  is the earlier refinement already shipped in 57d9ce0.
- Detector: 2 pre-existing findings outside drawer scope. Wiring kept.
- Committed locally only; NOT pushed (architect approval pending).
