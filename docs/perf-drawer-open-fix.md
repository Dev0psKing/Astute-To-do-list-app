# Task Detail Drawer open latency - investigation (2026-12-23)

## Symptom
`check-gates --mode baseline` intermittently FAILs desktop `drawer_open`
commit-p95 (limit 41ms, derived from the Phase-1 baseline p95 of 13ms):
observed p95 values at n=7 were 57.8, 34.9, 44.6 and 104.6ms across runs,
while medians stayed 6.4–11.7ms (Phase-3 committed baseline median 7.1ms).

## Profile (before any change, n=25 opens, 1280x800, throwaway DB)
Decomposition per open - sync handler time, next-frame presentation,
MutationObserver delivery:

| Metric | Median | p95 | Max |
|---|---|---|---|
| Sync click→DOM-open (`btn.click()` return, `.open` present) | 11.2ms | 14.8ms | 63.9ms |
| Presentation (next rAF timestamp) | ~0ms* | 15.6ms | 19.9ms |
| MutationObserver delivery | 11.2ms | 16.7ms | 64.3ms |

*Negative/near-zero values are rAF timestamps queued during the handler
task itself; p95 ≈ one frame (16.7ms) is the user-visible bound. Exactly
1 longtask in 25 opens (the 63.9ms outlier, consistent with a first-open
JIT/GC hit). The drawer was already `.open` synchronously after every click.

Control run with `transition:none` injected: sync median identical
(11.2ms, p95 17.4ms) - the 220ms transform transition is not a factor.

## Harness at n=20 (perf.spec `--only=desktop30,mobile30 --ops=drawer_open`)
| Run | Desktop p95 / median | Mobile p95 / median |
|---|---|---|
| Before | 17.4ms / 8.4ms | 16.8ms / 5.0ms |
| After | 22.3ms / 10.2ms | 17.8ms / 5.4ms |

All ≤45ms. `check-gates --mode baseline` PASSes on the n=20 results
(desktop drawer_open p95 22.3 < 41 limit). A second profile session after
the change showed sync median 14.8ms - session-to-session drift of ±30%
on this machine, larger than any code effect measured.

## Root cause
Not layout thrash from recent changes. Two compounding measurement facts:
1. At n=7, p95 ≈ max. With a ~4% outlier rate (1/25 in the profile), most
   n=7 batches contain one 40–105ms sample.
2. The harness measures commit via MutationObserver with a synchronous
   fallback check; its own docstring records MO delivery being deferred
   to a rendering update (68–94ms measured on 300-card moves). Occasional
   deferred delivery lands entirely in the p95 tail.

User-perceived latency is the presentation bound: next frame ≤~16ms p95.

## Hypotheses tested and rejected
- `syncHeadTitle()` on the open path: it runs only on title *input* and
  rollback, never during open. No effect possible on opening.
- CSS `min()` frame sizing / transitions: no-transition control run shows
  identical sync cost; `min()` recomputes only on resize, which is not in
  the measured operation.
- Meta-pill shadows/repaint: the pills have no box-shadow in our CSS
  (border + flat background only); `translateZ(0)`/`will-change` would not
  change synchronous handler time.
- rAF-batching the header-title write: adds up to a frame of visible lag
  on every keystroke and risks writing to a detached node after a
  re-render, for zero layout benefit (single `textContent`, no reads).

## Change actually made
Dataset cache guard in `syncHeadTitle()` (`frontend/src/drawer.ts`):
skip the write when the header already shows the current value
(initialised from the server title via `data-last-value`). Typing-path
only; open path untouched. Verified by interaction smoke (header sync,
rollback paths) and full e2e S9 focus suite.

## Related budgets (restoration harness, CI mode, same session)
- Warm board-switch INITIAL commit p95 26.4ms (< 50ms budget) - PASS
  (`check-gates --mode phase3` PASS).
- Throttled-2G reload initial-usable p95 360ms (< 600ms budget) - PASS.

## Recommendation - implemented (2026-12-23)
Rebaseline the `drawer_open` gate on n≥20 samples (or a median-based
limit). At n=7 the p95 is a max-statistic dominated by single-sample
JIT/GC/MO-deferral outliers and will flake regardless of drawer code.

Implemented in `tests-perf/perf.spec.mjs` + `tests-perf/check-gates.mjs`
(baseline policy string in `tests-perf/baseline.json` updated to match):
- CI configs sample `drawer_open` at n=20 (`nDrawerOpen`); other ops stay
  at n=7.
- Baseline-mode gate for `drawer_open`: commit-median regression
  (limit `baseline_median*2 + 10ms`) at any n; commit-p95 regression
  (`baseline_p95*2 + 15ms`) enforced only when n≥15, otherwise SKIP-logged
  with the p95 value shown. Regression sensitivity verified with
  synthetic results: slow-median inputs fail at both n=7 and n=20.
- Validation: historical flaky results (n=7, p95 up to 104.6ms) now PASS
  via the median gate; two consecutive full `--ci` runs PASS all gates
  (drawer_open p95 17.2/8.5ms and 17.0/11.4ms at n=20).
