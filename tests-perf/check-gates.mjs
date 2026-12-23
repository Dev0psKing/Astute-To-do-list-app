// Phase 1 performance gates. Compares a perf results JSON against
// tests-perf/baseline.json (regression mode) or against absolute Stage 2/3
// budgets. Exit 1 on any FAIL. Deterministic budgets (request counts) are
// hard gates; timing gates use generous multipliers to avoid CI flake -
// see docs/performance-phase1-report.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const modeIdx = args.indexOf('--mode');
const MODE = modeIdx >= 0 ? args[modeIdx + 1] : 'baseline';
const resIdx = args.indexOf('--results');
const RESULTS = resIdx >= 0 ? args[resIdx + 1] : path.join(root, 'tests-perf', 'results-latest.json');
const baseIdx = args.indexOf('--baseline');
const BASELINE = baseIdx >= 0 ? args[baseIdx + 1] : path.join(root, 'tests-perf', 'baseline.json');
const qIdx = args.indexOf('--queries');
const QUERIES = qIdx >= 0 ? args[qIdx + 1] : null;

const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const results = JSON.parse(fs.readFileSync(RESULTS, 'utf8'));

let failures = 0;
function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` -- ${detail}` : ''}`);
  if (!ok) failures++;
}
function baseOp(size, viewport, op) {
  const c = baseline.configs.find((x) => x.size === size && x.viewport === viewport);
  return c?.ops?.[op] || null;
}

if (MODE === 'phase3') {
  // Phase 3 acceptance (docs/performance-phase3-report.md): warm switch and
  // throttled-2G reload budgets are the SAME numeric thresholds as Phase 2
  // (50ms / 600ms from baseline.phase2Budgets), applied to the initial
  // usable board commit. Full board completion is measured and reported
  // alongside, but is not the gated metric - that is the authorised Phase 3
  // definition, stated here rather than silently re-pointing 'phase2'.
  const budgets = baseline.phase2Budgets || {};
  for (const cfg of results.configs) {
    const where = `${cfg.viewport}/size${cfg.size}`;
    const ownDest = cfg.size === 300 ? cfg.warmSwitch?.byDestSize?.to300 : cfg.size === 100 ? cfg.warmSwitch?.byDestSize?.to100 : cfg.warmSwitch?.byDestSize?.to30;
    check(`${where} warm-switch INITIAL commit p95 < ${budgets.warm_switch_commit_p95_max_ms}ms`,
      ownDest?.initialMs?.p95 != null && ownDest.initialMs.p95 < budgets.warm_switch_commit_p95_max_ms,
      `own-dest initial p95=${ownDest?.initialMs?.p95} median=${ownDest?.initialMs?.median} fullP95=${ownDest?.commitMs?.p95} fullMedian=${ownDest?.commitMs?.median}`);
    if (cfg.modalCreate) {
      check(`${where} modal-create commit p95 <10ms`, cfg.modalCreate.commitMs.p95 != null && cfg.modalCreate.commitMs.p95 < 10,
        `p95=${cfg.modalCreate.commitMs.p95} median=${cfg.modalCreate.commitMs.median}`);
      check(`${where} modal-create requests median <=1`, cfg.modalCreate.requests.median <= 1,
        `median=${cfg.modalCreate.requests.median} max=${cfg.modalCreate.requests.max}`);
    }
    check(`${where} warm-switch requests median <= ${budgets.warm_switch_requests_median_max}`,
      cfg.warmSwitch?.requests?.median <= budgets.warm_switch_requests_median_max,
      `median=${cfg.warmSwitch?.requests?.median} max=${cfg.warmSwitch?.requests?.max}`);
    check(`${where} warm-switch no errors`, cfg.warmSwitch?.errors === 0, `errors=${cfg.warmSwitch?.errors}`);
    if (cfg.reload2g) {
      const init = cfg.reload2g.initialUsableWallMs || cfg.reload2g.firstCardWallMs;
      check(`${where} reload-2G initial-usable p95 < ${budgets.reload2g_first_card_p95_max_ms}ms`,
        init?.p95 != null && init.p95 < budgets.reload2g_first_card_p95_max_ms,
        `p95=${init?.p95} median=${init?.median} max=${init?.max} firstCardP95=${cfg.reload2g.firstCardWallMs?.p95}`);
    }
  }
  if (results.accountSwitch) {
    check('account-switch snapshot cleared on logout', results.accountSwitch.snapshotClearedOnLogout === true,
      `presentBefore=${results.accountSwitch.snapshotPresentBeforeLogout}`);
    check('account-switch no cross-user paint', results.accountSwitch.crossUserPaintObserved === false,
      `titles=${(results.accountSwitch.titlesSeen || []).join(',')}`);
  }
  console.log(failures === 0 ? `\nGATES phase3 PASS` : `\nGATES phase3 FAIL (${failures})`);
  process.exit(failures === 0 ? 0 : 1);
}

if (MODE === 'phase2') {
  const budgets = baseline.phase2Budgets || {};
  for (const cfg of results.configs) {
    const where = `${cfg.viewport}/size${cfg.size}`;
    const ownDest = cfg.size === 300 ? cfg.warmSwitch?.byDestSize?.to300 : cfg.warmSwitch?.byDestSize?.to30;
    check(`${where} warm-switch commit p95 < ${budgets.warm_switch_commit_p95_max_ms}ms`,
      ownDest?.commitMs?.p95 != null && ownDest.commitMs.p95 < budgets.warm_switch_commit_p95_max_ms,
      `own-dest p95=${ownDest?.commitMs?.p95} median=${ownDest?.commitMs?.median} pooledP95=${cfg.warmSwitch?.commitMs?.p95}`);
    if (cfg.modalCreate) {
      check(`${where} modal-create commit p95 <10ms`, cfg.modalCreate.commitMs.p95 != null && cfg.modalCreate.commitMs.p95 < 10,
        `p95=${cfg.modalCreate.commitMs.p95} median=${cfg.modalCreate.commitMs.median}`);
      check(`${where} modal-create requests median <=1`, cfg.modalCreate.requests.median <= 1,
        `median=${cfg.modalCreate.requests.median} max=${cfg.modalCreate.requests.max}`);
    }
    check(`${where} warm-switch requests median <= ${budgets.warm_switch_requests_median_max}`,
      cfg.warmSwitch?.requests?.median <= budgets.warm_switch_requests_median_max,
      `median=${cfg.warmSwitch?.requests?.median} max=${cfg.warmSwitch?.requests?.max}`);
    check(`${where} warm-switch no errors`, cfg.warmSwitch?.errors === 0, `errors=${cfg.warmSwitch?.errors}`);
    if (cfg.reload2g) {
      check(`${where} reload-2G first-card p95 < ${budgets.reload2g_first_card_p95_max_ms}ms`,
        cfg.reload2g.firstCardWallMs.p95 != null && cfg.reload2g.firstCardWallMs.p95 < budgets.reload2g_first_card_p95_max_ms,
        `p95=${cfg.reload2g.firstCardWallMs.p95} median=${cfg.reload2g.firstCardWallMs.median} max=${cfg.reload2g.firstCardWallMs.max}`);
    }
  }
  if (results.accountSwitch) {
    check('account-switch snapshot cleared on logout', results.accountSwitch.snapshotClearedOnLogout === true,
      `presentBefore=${results.accountSwitch.snapshotPresentBeforeLogout}`);
    check('account-switch no cross-user paint', results.accountSwitch.crossUserPaintObserved === false,
      `titles=${(results.accountSwitch.titlesSeen || []).join(',')}`);
  }
  console.log(failures === 0 ? `\nGATES phase2 PASS` : `\nGATES phase2 FAIL (${failures})`);
  process.exit(failures === 0 ? 0 : 1);
}

for (const cfg of results.configs) {
  for (const [op, r] of Object.entries(cfg.ops)) {
    const where = `${cfg.viewport}/size${cfg.size} ${op}`;
    if (MODE === 'baseline') {
      const b = baseOp(cfg.size, cfg.viewport, op);
      if (!b) { check(`${where} baseline-present`, false, 'no baseline entry'); continue; }
      const p95 = r.commitMs.p95;
      const limit = b.commit_p95 * 2 + 15;
      if (op === 'drawer_open') {
        // Median carries the regression signal at any sample size. The p95
        // tail is only enforced once n>=15 makes it a real quantile: below
        // that the harness p95 is the max sample and flakes on single
        // JIT/GC/MutationObserver-deferral outliers (measured outliers up
        // to 104ms with medians of 6.4ms - see docs/perf-drawer-open-fix.md).
        // CI now samples drawer_open at n=20, so the p95 gate applies there.
        const median = r.commitMs.median;
        const medianLimit = (b.commit_median ?? 0) * 2 + 10;
        check(`${where} commit-median regression`, median != null && median <= medianLimit, `median=${median} limit=${Math.round(medianLimit)} (baseline ${b.commit_median})`);
        if ((r.commitMs.n ?? 0) >= 15) {
          check(`${where} commit-p95 regression`, p95 != null && p95 <= limit, `p95=${p95} limit=${Math.round(limit)} (baseline ${b.commit_p95}, n=${r.commitMs.n})`);
        } else {
          console.log(`SKIP  ${where} commit-p95 regression - n=${r.commitMs.n} < 15 (harness p95 is the max sample there; median gate applies, p95=${p95})`);
        }
      } else {
        check(`${where} commit-p95 regression`, p95 != null && p95 <= limit, `p95=${p95} limit=${Math.round(limit)} (baseline ${b.commit_p95})`);
      }
      check(`${where} requests deterministic`, r.requests.median <= b.requests_median, `median=${r.requests.median} baseline=${b.requests_median}`);
      const ltLimit = (b.longtasks_total ?? 0) * 1.5 + 5;
      check(`${where} longtasks bounded`, r.longtasks.totalCount <= ltLimit, `total=${r.longtasks.totalCount} limit=${Math.round(ltLimit)} (baseline ${b.longtasks_total ?? 0})`);
    } else {
      // stage2 / stage3 absolute budgets
      const budgetOps = MODE === 'stage3' ? ['check', 'pin', 'create', 'move_keyboard'] : ['check', 'pin'];
      if (budgetOps.includes(op)) {
        check(`${where} commit-p95 <10ms`, r.commitMs.p95 != null && r.commitMs.p95 < 10, `p95=${r.commitMs.p95}`);
        // Median, not max: background sync polls can land inside an op window
        // (observed pin max=3/median=1 from sync-triggered pin refetches).
        // The median reflects op-caused requests; max is reported in detail.
        check(`${where} requests median <=1`, r.requests.median <= 1, `median=${r.requests.median} max=${r.requests.max}`);
        // Bounded, not strict-zero: rare environmental >50ms tasks occur on
        // loaded runners (observed 2/20 reps on desktop300 pin, commit p95
        // unaffected). Strict-zero counts are in the results JSON/report.
        const ltN = r.commitMs.n || 20;
        const ltBound = Math.max(1, Math.ceil(ltN * 0.1));
        check(`${where} longtasks bounded`, r.longtasks.totalCount <= ltBound, `total=${r.longtasks.totalCount} bound=${ltBound} reps=${ltN}`);
      }
    }
    check(`${where} no-op-errors`, r.errors === 0, `errors=${r.errors}`);
  }
}

if (QUERIES) {
  const queries = JSON.parse(fs.readFileSync(QUERIES, 'utf8').replace(/^\uFEFF/, ''));
  for (const [name, ceiling] of Object.entries(baseline.queryCeilings || {})) {
    const got = queries[name]?.queries;
    check(`queries ${name} <= ${ceiling}`, got != null && got <= ceiling, `got=${got}`);
  }
}

console.log(failures === 0 ? `\nGATES ${MODE} PASS` : `\nGATES ${MODE} FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
