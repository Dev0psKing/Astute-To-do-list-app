// Phase 1 performance harness (Stage 1: baseline only, no app behaviour change).
//
// Metrics per operation (see docs/performance-phase1-report.md §Methodology):
//  - commitMs    input-handler start -> expected DOM state committed.
//                Measured in-page WITHOUT rAF polling (which quantizes to
//                frame boundaries and cannot certify a <10ms target): first
//                a synchronous check in the handler task itself (true commit
//                time for synchronous/optimistic handlers), falling back to
//                a MutationObserver timestamp for async (network-gated)
//                commits. Chrome can defer MO delivery to a rendering
//                update — measured 68-94ms MO delay vs 2-4ms synchronous
//                commit on 300-card rightward moves (Stage 3 diagnostic) —
//                so MO alone would overstate synchronous commits.
//  - presentMs   input start -> next animation-frame callback timestamp.
//  - ackMs       input start -> mutation responseEnd (Resource Timing).
//  - requests    Playwright request log delta for the op window.
//  - longtasks   PerformanceObserver 'longtask' entries during the op.
//  - payload     Resource Timing encodedBodySize for API resources in window.
//
// Usage:
//   node tests-perf/perf.spec.mjs [--ci] [--out <path>] [--configs <json>]
//   node tests-perf/perf.spec.mjs --full --out tests-perf/results-<label>.json
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = path.join(root, 'tests-perf', 'perf.sqlite3');
const python = process.env.PYTHON
  || (process.platform === 'win32' && fs.existsSync(path.join(root, '.venv', 'Scripts', 'python.exe'))
    ? path.join(root, '.venv', 'Scripts', 'python.exe')
    : process.platform === 'win32' ? 'python' : 'python3');
const BASE = 'http://127.0.0.1:8797';
const env = {
  ...process.env,
  DATABASE_URL: `sqlite:///${dbPath.replaceAll('\\', '/')}`,
  DEBUG: 'True', SECRET_KEY: 'perf-harness', ALLOWED_HOSTS: '127.0.0.1,localhost',
  EMAIL_BACKEND: 'django.core.mail.backends.console.EmailBackend', RESEND_API_KEY: '',
};

const args = process.argv.slice(2);
const CI_MODE = args.includes('--ci');
const onlyArg = args.find((a) => a.startsWith('--only='));
const ONLY = onlyArg ? onlyArg.slice('--only='.length).split(',') : null;
const opsArg = args.find((a) => a.startsWith('--ops='));
const ONLYOPS = opsArg ? opsArg.slice('--ops='.length).split(',') : null;
const outIdx = args.indexOf('--out');
const OUT = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : path.join(root, 'tests-perf', 'results-latest.json');

const CORE = ['check', 'pin', 'drawer_open', 'board_switch'];
const ALL = [...CORE, 'create', 'move_keyboard', 'search_filter', 'search_results'];
const CONFIGS = CI_MODE
  ? [
      { size: 30, viewport: 'desktop', ops: CORE, n: 7, nDrawerOpen: 20 },
      { size: 30, viewport: 'mobile', ops: ['check', 'pin', 'drawer_open'], n: 7, nDrawerOpen: 20 },
    ]
  : [
      { size: 30, viewport: 'desktop', ops: ALL, nCore: 20, nOther: 10 },
      { size: 300, viewport: 'desktop', ops: ALL, nCore: 20, nOther: 10 },
      { size: 30, viewport: 'mobile', ops: ALL, nCore: 20, nOther: 10 },
      { size: 300, viewport: 'mobile', ops: ['check', 'pin', 'create', 'move_keyboard'], nCore: 10, nOther: 10 },
    ];

const ACTIVE_CONFIGS = (ONLY
  ? CONFIGS.filter((c) => ONLY.includes(`${c.viewport}${c.size}`))
  : CONFIGS).map((c) => (ONLYOPS ? { ...c, ops: c.ops.filter((o) => ONLYOPS.includes(o)) } : c));
if (ONLY && !ACTIVE_CONFIGS.length) throw new Error(`--only=${ONLY.join(',')} matched no configs`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function stats(a) {
  const vals = a.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((x, y) => x - y);
  if (!vals.length) return { n: 0, median: null, p95: null, max: null, min: null, all: [] };
  const q = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.ceil(p * vals.length) - 1))];
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length);
  return {
    n: vals.length,
    median: round2(q(0.5)), p95: round2(q(0.95)), max: round2(vals[vals.length - 1]),
    min: round2(vals[0]), mean: round2(mean), sd: round2(sd),
    all: vals.map(round2),
  };
}
const round2 = (v) => Math.round(v * 100) / 100;

function run(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(' ')} exited ${r.status}`);
}
async function waitForPort(url, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const r = await fetch(url, { redirect: 'manual' }); if (r.status < 500) return; } catch { /* retry */ }
    await sleep(500);
  }
  throw new Error('server did not come up');
}
async function launchBrowser() {
  try { return await chromium.launch(); } catch {
    const candidates = [
      process.env.PLAYWRIGHT_CHROMIUM_PATH,
      process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe') : null,
      process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe') : null,
    ].filter(Boolean);
    const exe = candidates.find((p) => fs.existsSync(p));
    if (!exe) throw new Error('No Chromium: run `npx playwright install chromium` or set PLAYWRIGHT_CHROMIUM_PATH');
    return await chromium.launch({ executablePath: exe });
  }
}

// In-page helpers: commit timing via MutationObserver (microtask), presentation
// via the rAF callback timestamp, ack via Resource Timing responseEnd.
const INIT_SCRIPT = () => {
  window.__longtasks = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longtasks.push(Math.round(e.duration)); })
      .observe({ entryTypes: ['longtask'] });
  } catch { /* longtask unsupported */ }
  window.__perfMeasure = (trigger, check, ackSubstr) => new Promise((resolve) => {
    const t0 = performance.now();
    let commitT = null; let done = false;
    const finish = () => {
      if (done) return; done = true; obs.disconnect();
      requestAnimationFrame((ts) => {
        const presentMs = ts - t0;
        if (!ackSubstr) return resolve({ commitMs: commitT - t0, presentMs, ackMs: null });
        const a0 = performance.now();
        (function pollAck() {
          const cands = performance.getEntriesByType('resource')
            .filter((r) => r.startTime >= t0 - 1 && r.name.includes(ackSubstr))
            .sort((a, b) => b.responseEnd - a.responseEnd);
          if (cands.length) return resolve({ commitMs: commitT - t0, presentMs, ackMs: cands[0].responseEnd - t0 });
          if (performance.now() - a0 > 8000) return resolve({ commitMs: commitT - t0, presentMs, ackMs: null });
          setTimeout(pollAck, 5);
        })();
      });
    };
    const obs = new MutationObserver(() => {
      if (commitT !== null) return;
      try { if (check()) { commitT = performance.now(); finish(); } } catch { /* keep waiting */ }
    });
    obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    trigger();
    // Synchronous commit check in the same task as the handler: for
    // optimistic (synchronous) handlers this is the true DOM-commit time.
    // Chrome can defer MutationObserver delivery to a rendering update
    // (measured 68-94ms MO delay vs 2-4ms synchronous commit on 300-card
    // rightward moves), so MO alone overstates synchronous commits.
    try { if (check()) { commitT = performance.now(); finish(); return; } } catch { /* fall through to MO */ }
    setTimeout(() => { if (commitT === null) { try { if (check()) { commitT = performance.now(); finish(); } } catch { /* noop */ } } }, 0);
    setTimeout(() => { if (!done) { obs.disconnect(); resolve({ commitMs: null, presentMs: null, ackMs: null, error: 'commit-timeout' }); } }, 15000);
  });
};

// Operation bodies run in-page. Each returns __perfMeasure(trigger, commit, ack).
const OPS = {
  check: async (arg) => {
    const btn = document.querySelector(`[data-check-card="${arg.id}"]`);
    const before = btn.getAttribute('aria-pressed');
    return window.__perfMeasure(
      () => btn.click(),
      () => document.querySelector(`[data-check-card="${arg.id}"]`)?.getAttribute('aria-pressed') !== before,
      '/api/items/',
    );
  },
  pin: async (arg) => {
    const btn = document.querySelector(`[data-pin-card="${arg.id}"]`);
    const before = btn.getAttribute('aria-pressed');
    return window.__perfMeasure(
      () => btn.click(),
      () => document.querySelector(`[data-pin-card="${arg.id}"]`)?.getAttribute('aria-pressed') !== before,
      '/pins/',
    );
  },
  drawer_open: async (arg) => window.__perfMeasure(
    () => document.querySelector(`[data-card-id="${arg.id}"] [data-card-action="edit"], [data-card-open="${arg.id}"]`)?.click(),
    () => document.querySelector('#card-drawer')?.classList.contains('open') === true,
    null,
  ),
  board_switch: async (arg) => window.__perfMeasure(
    () => { const el = [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === arg.targetId); el?.click(); },
    () => document.querySelector('#board-title')?.textContent === arg.targetName && document.querySelectorAll('.card').length > 0,
    '/api/boards/',
  ),
  create: async (arg) => window.__perfMeasure(
    () => document.querySelector('form.quick-add')?.requestSubmit(),
    () => [...document.querySelectorAll('.card-title')].some((e) => e.textContent.trim() === arg.text),
    '/items/',
  ),
  move_keyboard: async (arg) => {
    const card = document.querySelector(`[data-card-id="${arg.id}"]`);
    return window.__perfMeasure(
      () => card.dispatchEvent(new KeyboardEvent('keydown', { key: arg.key, ctrlKey: true, bubbles: true, cancelable: true })),
      () => { const c = document.querySelector(`[data-card-id="${arg.id}"]`); return !!c && c.closest('[data-cards-for]')?.dataset.cardsFor !== arg.fromListId; },
      '/move/',
    );
  },
  search_filter: async (arg) => window.__perfMeasure(
    () => { const inp = document.querySelector('#search-input'); inp.value = arg.query; inp.dispatchEvent(new InputEvent('input', { bubbles: true })); },
    () => document.querySelectorAll('.card').length < arg.beforeCards && document.querySelectorAll('.card').length > 0,
    null,
  ),
  search_results: async (arg) => window.__perfMeasure(
    () => { const inp = document.querySelector('#search-input'); inp.value = arg.query; inp.dispatchEvent(new InputEvent('input', { bubbles: true })); },
    () => [...document.querySelectorAll('.search-result')].some((e) => e.textContent.includes('PerfCard')),
    '/api/search/',
  ),
};

async function settleRequests(page, log, timeoutMs = 6000) {
  const t0 = Date.now();
  let last = log.length; let stableSince = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await sleep(120);
    if (log.length !== last) { last = log.length; stableSince = Date.now(); }
    else if (Date.now() - stableSince >= 240) return;
  }
}

async function main() {
  for (const suf of ['', '-wal', '-shm', '-journal']) { try { fs.rmSync(dbPath + suf, { force: true }); } catch { /* locked */ } }
  run(python, ['-B', 'manage.py', 'migrate', '--run-syncdb', '--verbosity=0']);
  let boardIds = {};
  {
    const r = spawnSync(python, ['-B', 'tests-perf/seed_perf.py'], { cwd: root, env, encoding: 'utf8' });
    if (r.status !== 0) throw new Error('seed_perf failed: ' + r.stderr);
    const m = r.stdout.match(/SEED_PERF_OK (\S+) (\S+)/);
    const l30 = r.stdout.match(/LISTS30 (\S+)/)?.[1].split(',');
    boardIds = { b30: m[1], b300: m[2], l30 };
    console.log(r.stdout.trim());
  }
  const server = spawn(python, ['-B', 'manage.py', 'runserver', '127.0.0.1:8797', '--noreload'], { cwd: root, env, stdio: 'ignore' });
  const browser = await launchBrowser();
  const results = {
    generatedAt: new Date().toISOString(), mode: CI_MODE ? 'ci' : 'full',
    env: { platform: process.platform, node: process.version, userAgent: '', ci: !!process.env.CI },
    notes: [
      'commitMs = MutationObserver microtask timestamp (not rAF polling). presentMs = next rAF callback timestamp.',
      'Local dev server + SQLite; production Vercel/Postgres timings will differ. See report Limitations.',
      'board_switch alternates direction pooled per config (30->300 in size-30 config, 300->30 in size-300 config).',
    ],
    configs: [],
  };
  try {
    await waitForPort(BASE + '/accounts/login/');
    results.env.userAgent = await browser.version();
    const contexts = {};
    for (const viewport of ['desktop', 'mobile']) {
      const opts = viewport === 'desktop'
        ? { viewport: { width: 1280, height: 800 } }
        : { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
      const ctx = await browser.newContext(opts);
      await ctx.route('**/*', (route) => {
        const u = route.request().url();
        return (u.startsWith(BASE) || !/^https?:/i.test(u)) ? route.continue() : route.abort();
      });
      const page = await ctx.newPage();
      await page.addInitScript(INIT_SCRIPT);
      const reqLog = [];
      page.on('request', (r) => { if (r.url().startsWith(BASE)) reqLog.push(`${r.method()} ${new URL(r.url()).pathname}`); });
      await page.goto(BASE + '/accounts/login/', { waitUntil: 'domcontentloaded' });
      await page.fill('#id_login', 'perf@e2e.local');
      await page.fill('#id_password', 'E2ePass2026!');
      await page.click('.auth-submit');
      await page.waitForSelector('.card', { timeout: 30000 });
      await page.waitForTimeout(1200);
      contexts[viewport] = { ctx, page, reqLog };
    }

    const nameOf = (size) => (size === 300 ? 'PerfBoard300' : 'PerfBoard30');
    const idOf = (size) => (size === 300 ? boardIds.b300 : boardIds.b30);

    for (const cfg of ACTIVE_CONFIGS) {
      const { page, reqLog } = contexts[cfg.viewport];
      // Ensure the target board is active.
      const cardsExpected = cfg.size;
      await page.evaluate((arg) => {
        const el = [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === arg.id);
        el?.click();
      }, { id: idOf(cfg.size) });
      await page.waitForFunction((n) => document.querySelectorAll('.card').length >= n, cardsExpected, { timeout: 30000 });
      await page.waitForTimeout(800);
      await settleRequests(page, reqLog);

      const firstCardId = await page.evaluate(() => {
        const c = document.querySelector('.card');
        return c?.dataset.cardId || null;
      });
      const cfgResult = { size: cfg.size, viewport: cfg.viewport, cards: cardsExpected, ops: {} };

      // drawer_open gets more reps: at n=7 the harness p95 is the max
      // sample, so a single JIT/GC/MutationObserver-deferral outlier
      // flakes the gate (see docs/perf-drawer-open-fix.md). Other ops keep
      // the cheaper CI sample count.
      const repsFor = (op) => {
        if (op === 'drawer_open') return cfg.nDrawerOpen ?? cfg.nCore ?? cfg.n ?? 7;
        return CORE.includes(op) ? (cfg.nCore ?? cfg.n ?? 7) : (cfg.nOther ?? cfg.n ?? 7);
      };

      async function prepare(op, i) {
        await page.evaluate(() => {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          const d = document.querySelector('#card-drawer'); d?.classList.remove('open');
        });
        if (op === 'create') {
          const listId = await page.evaluate(() => document.querySelector('[data-add-card]')?.dataset.addCard);
          await page.evaluate((lid) => document.querySelector(`[data-add-card="${lid}"]`)?.click(), listId);
          await page.waitForSelector('.quick-add-input', { timeout: 10000 });
          await page.evaluate((text) => {
            const inp = document.querySelector('.quick-add-input');
            inp.value = text; inp.dispatchEvent(new InputEvent('input', { bubbles: true }));
          }, `PerfCreated ${cfg.size} ${i}`);
          await settleRequests(page, reqLog);
          return { text: `PerfCreated ${cfg.size} ${i}` };
        }
        if (op === 'search_filter' || op === 'search_results') {
          await page.evaluate(() => {
            const inp = document.querySelector('#search-input');
            inp.value = ''; inp.dispatchEvent(new InputEvent('input', { bubbles: true }));
          });
          await sleep(400);
          await settleRequests(page, reqLog);
          const beforeCards = await page.evaluate(() => document.querySelectorAll('.card').length);
          return { query: 'PerfCard L1 C1', beforeCards };
        }
        if (op === 'move_keyboard') {
          const info = await page.evaluate((cid) => {
            const c = document.querySelector(`[data-card-id="${cid}"]`);
            const container = c?.closest('[data-cards-for]')?.dataset.cardsFor;
            return { container };
          }, firstCardId);
          const lists = await page.evaluate(() => [...document.querySelectorAll('[data-cards-for]')].map((e) => e.dataset.cardsFor));
          const idx = lists.indexOf(info.container);
          const key = idx <= 0 ? 'ArrowRight' : 'ArrowLeft';
          return { id: firstCardId, fromListId: info.container, key };
        }
        if (op === 'check' || op === 'pin' || op === 'drawer_open') return { id: firstCardId };
        if (op === 'board_switch') {
          const targetSize = cfg.size === 300 ? 30 : 300;
          return { targetId: idOf(targetSize), targetName: nameOf(targetSize), backId: idOf(cfg.size) };
        }
        return {};
      }

      for (const op of cfg.ops) {
        const n = repsFor(op);
        const commit = [], present = [], ack = [], reqCounts = [], reqUrlsSample = [], longCounts = [], longMax = [], payloads = [];
        let errors = 0;
        for (let i = 0; i < n; i++) {
          const arg = await prepare(op, i);
          await page.evaluate(() => { window.__longtasks.length = 0; });
          const reqBefore = reqLog.length;
          const resCountBefore = await page.evaluate(() => performance.getEntriesByType('resource').length);
          let res;
          try {
            res = await page.evaluate(OPS[op], arg);
          } catch (e) {
            errors++; console.log(`  ${cfg.viewport}/${cfg.size} ${op} rep${i} ERROR ${String(e).slice(0, 160)}`);
            continue;
          }
          await settleRequests(page, reqLog);
          const opReqs = reqLog.slice(reqBefore);
          reqCounts.push(opReqs.length);
          if (reqUrlsSample.length < 3) reqUrlsSample.push(opReqs);
          const lt = await page.evaluate(() => [...window.__longtasks]);
          longCounts.push(lt.length); longMax.push(lt.length ? Math.max(...lt) : 0);
          const payload = await page.evaluate((mark) => performance.getEntriesByType('resource').slice(mark)
            .filter((r) => r.name.includes('/api/'))
            .reduce((s, r) => s + (r.encodedBodySize || 0), 0), resCountBefore);
          payloads.push(payload);
          if (res?.error || res?.commitMs == null) { errors++; console.log(`  ${cfg.viewport}/${cfg.size} ${op} rep${i} TIMEOUT`); }
          else { commit.push(res.commitMs); present.push(res.presentMs); if (res.ackMs != null) ack.push(res.ackMs); }
          // Return to this config's board after a switch rep.
          if (op === 'board_switch' && arg.backId) {
            await page.evaluate((id) => { [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === id)?.click(); }, arg.backId);
            await page.waitForFunction((cnt) => document.querySelectorAll('.card').length >= cnt, cardsExpected, { timeout: 30000 });
            await settleRequests(page, reqLog);
          }
        }
        cfgResult.ops[op] = {
          commitMs: stats(commit), presentMs: stats(present), ackMs: stats(ack),
          requests: stats(reqCounts), longtasks: { totalCount: longCounts.reduce((a, b) => a + b, 0), maxDurationMs: longMax.length ? Math.max(...longMax) : 0 },
          payloadEncodedMedian: payloads.length ? Math.round(stats(payloads).median) : 0,
          errors, requestSamples: reqUrlsSample,
        };
        console.log(`${cfg.viewport} size=${cfg.size} ${op}: commit p95=${cfgResult.ops[op].commitMs.p95} median=${cfgResult.ops[op].commitMs.median} reqMed=${cfgResult.ops[op].requests.median} errors=${errors}`);
      }

      // Reload: navigation -> first card (wall) + FCP.
      {
        const walls = [], fcps = [];
        for (let i = 0; i < 3; i++) {
          const t0 = Date.now();
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.waitForSelector('.card', { timeout: 30000 });
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          walls.push(Date.now() - t0);
          const fcp = await page.evaluate(() => {
            const e = performance.getEntriesByType('paint').find((p) => p.name === 'first-contentful-paint');
            return e ? e.startTime : null;
          });
          if (fcp != null) fcps.push(fcp);
          await page.waitForTimeout(600);
          await settleRequests(page, reqLog);
        }
        cfgResult.reload = { firstCardWallMs: stats(walls), fcpMs: stats(fcps) };
        console.log(`${cfg.viewport} size=${cfg.size} reload: median=${cfgResult.reload.firstCardWallMs.median}`);
      }
      results.configs.push(cfgResult);
    }

    // Idle sync: 32s window, desktop/30 only.
    {
      const { page, reqLog } = contexts.desktop;
      await page.evaluate((id) => { [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === id)?.click(); }, idOf(30));
      await page.waitForFunction(() => document.querySelectorAll('.card').length >= 30, null, { timeout: 30000 });
      await page.waitForTimeout(1000); await settleRequests(page, reqLog);
      const before = reqLog.length;
      const counters = await page.evaluate(async () => {
        const counts = { board: 0, sidebar: 0, presence: 0, card: 0 };
        const watch = (sel, key) => { const el = document.querySelector(sel); if (el) new MutationObserver(() => { counts[key]++; }).observe(el, { subtree: true, childList: true, attributes: true, characterData: true }); };
        watch('#board', 'board'); watch('#workspace-nav', 'sidebar'); watch('#board-presence', 'presence');
        const t0 = performance.now();
        await new Promise((r) => setTimeout(r, 32000));
        const syncs = performance.getEntriesByType('resource').filter((r) => r.name.includes('/sync/') && r.startTime >= t0);
        return { counts, syncRequests: syncs.length, syncBytes: syncs.reduce((s, r) => s + (r.encodedBodySize || 0), 0) };
      });
      results.idleSync = { windowMs: 32000, ...counters, playwrightRequests: reqLog.slice(before).filter((r) => r.includes('/sync/')).length };
      console.log('idle_sync', JSON.stringify(results.idleSync));
    }
  } finally {
    await browser.close().catch(() => {});
    server.kill();
    await sleep(800);
    for (const suf of ['', '-wal', '-shm', '-journal']) { try { fs.rmSync(dbPath + suf, { force: true }); } catch { /* locked */ } }
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
  console.log('PERF_RESULTS', OUT);
}

main().catch((e) => { console.error('PERF_FATAL', String(e).slice(0, 1200)); process.exit(2); });
