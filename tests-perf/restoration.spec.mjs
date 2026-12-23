// Phase 2 instant-restoration harness: warm-cache board switch, cold switch
// comparison, throttled-2G reload to first usable cached board, and
// account-switch cache isolation. Commit timing uses the same methodology
// as perf.spec.mjs (synchronous post-trigger check, MO fallback).
//
// Usage: node tests-perf/restoration.spec.mjs [--ci] [--out <path>]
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
const BASE = 'http://127.0.0.1:8798';
const env = {
  ...process.env,
  DATABASE_URL: `sqlite:///${dbPath.replaceAll('\\', '/')}`,
  DEBUG: 'True', SECRET_KEY: 'perf-harness', ALLOWED_HOSTS: '127.0.0.1,localhost',
  EMAIL_BACKEND: 'django.core.mail.backends.console.EmailBackend', RESEND_API_KEY: '',
};
const args = process.argv.slice(2);
const CI_MODE = args.includes('--ci');
const outIdx = args.indexOf('--out');
const OUT = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : path.join(root, 'tests-perf', 'results-phase2-latest.json');
const onlyArg = args.find((a) => a.startsWith('--only='));
const ONLY = onlyArg ? onlyArg.slice('--only='.length).split(',') : null;
const ALL_CONFIGS = CI_MODE
  ? [{ size: 30, viewport: 'desktop', nSwitch: 7, nReload: 3 }]
  : [
      { size: 30, viewport: 'desktop', nSwitch: 20, nReload: 7 },
      { size: 100, viewport: 'desktop', nSwitch: 10, nReload: 3 },
      { size: 300, viewport: 'desktop', nSwitch: 20, nReload: 5 },
      { size: 30, viewport: 'mobile', nSwitch: 20, nReload: 5 },
      { size: 300, viewport: 'mobile', nSwitch: 10, nReload: 3 },
    ];
const CONFIGS = ONLY ? ALL_CONFIGS.filter((c) => ONLY.includes(`${c.viewport}${c.size}`)) : ALL_CONFIGS;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round2 = (v) => Math.round(v * 100) / 100;
function stats(a) {
  const vals = a.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((x, y) => x - y);
  if (!vals.length) return { n: 0, median: null, p95: null, max: null, min: null, all: [] };
  const q = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.ceil(p * vals.length) - 1))];
  return { n: vals.length, median: round2(q(0.5)), p95: round2(q(0.95)), max: round2(vals[vals.length - 1]), min: round2(vals[0]), all: vals.map(round2) };
}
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
    if (!exe) throw new Error('No Chromium: run `npx playwright install chromium`');
    return await chromium.launch({ executablePath: exe });
  }
}

const INIT_SCRIPT = () => {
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
    try { if (check()) { commitT = performance.now(); finish(); return; } } catch { /* MO fallback */ }
    setTimeout(() => { if (!done) { obs.disconnect(); resolve({ commitMs: null, presentMs: null, ackMs: null, error: 'commit-timeout' }); } }, 15000);
  });
  // Phase 3: same methodology, but timestamps the initial usable commit and
  // full board completion separately from a single trigger. Sync check in
  // the handler task first (no rAF polling), MutationObserver fallback.
  window.__perfMeasureSwitch = (trigger, checkInitial, checkFull, ackSubstr) => new Promise((resolve) => {
    const t0 = performance.now();
    let initialT = null; let fullT = null; let done = false;
    const finish = () => {
      if (done) return; done = true; obs.disconnect();
      if (!ackSubstr) return resolve({ initialMs: initialT != null ? initialT - t0 : null, commitMs: fullT != null ? fullT - t0 : null, ackMs: null });
      const a0 = performance.now();
      (function pollAck() {
        const cands = performance.getEntriesByType('resource')
          .filter((r) => r.startTime >= t0 - 1 && r.name.includes(ackSubstr))
          .sort((a, b) => b.responseEnd - a.responseEnd);
        if (cands.length) return resolve({ initialMs: initialT != null ? initialT - t0 : null, commitMs: fullT != null ? fullT - t0 : null, ackMs: cands[0].responseEnd - t0 });
        if (performance.now() - a0 > 8000) return resolve({ initialMs: initialT != null ? initialT - t0 : null, commitMs: fullT != null ? fullT - t0 : null, ackMs: null });
        setTimeout(pollAck, 5);
      })();
    };
    const probe = () => {
      try {
        if (initialT === null && checkInitial()) initialT = performance.now();
        if (fullT === null && checkFull()) fullT = performance.now();
      } catch { /* keep waiting */ }
      if (initialT !== null && fullT !== null) finish();
    };
    const obs = new MutationObserver(probe);
    obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    trigger();
    probe();
    setTimeout(() => { if (!done) { probe(); if (!(initialT !== null && fullT !== null)) { obs.disconnect(); resolve({ initialMs: initialT != null ? initialT - t0 : null, commitMs: fullT != null ? fullT - t0 : null, ackMs: null, error: 'commit-timeout' }); } } }, 15000);
  });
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
  let ids = {};
  {
    const r = spawnSync(python, ['-B', 'tests-perf/seed_perf.py'], { cwd: root, env, encoding: 'utf8' });
    if (r.status !== 0) throw new Error('seed_perf failed: ' + r.stderr);
    const m = r.stdout.match(/SEED_PERF_OK (\S+) (\S+) (\S+)/);
    ids = { b30: m[1], b300: m[2], b100: m[3] };
    console.log(r.stdout.trim().split('\n')[0]);
  }
  const server = spawn(python, ['-B', 'manage.py', 'runserver', '127.0.0.1:8798', '--noreload'], { cwd: root, env, stdio: 'ignore' });
  const browser = await launchBrowser();
  const results = {
    generatedAt: new Date().toISOString(), mode: CI_MODE ? 'ci' : 'full',
    env: { platform: process.platform, node: process.version, browser: await browser.version() },
    notes: [
      'Warm switch = snapshot-primed boards (all visited, debounce-persisted). Cold switch clears astute-snapshot-v1 before every rep.',
      '2G reload: CDP Network.emulateNetworkConditions latency=150ms, throughput=400kbps both ways; SW warm.',
      'commitMs = FULL board completion (Phase 1/2 meaning). initialMs = initial usable commit (renderState set + >=min(30,total) cards). Both sync-first/MO-fallback, no rAF polling.',
      'Reload initialUsableWallMs uses the same initial check after first-card selection; firstCardWallMs preserved for Phase 2 comparability.',
    ],
    configs: [], accountSwitch: null,
  };
  const idOf = (size) => (size === 300 ? ids.b300 : size === 100 ? ids.b100 : ids.b30);
  const nameOf = (size) => (size === 300 ? 'PerfBoard300' : size === 100 ? 'PerfBoard100' : 'PerfBoard30');
  const countOf = (size) => size;
  try {
    await waitForPort(BASE + '/accounts/login/');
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
      await page.waitForTimeout(1500);
      contexts[viewport] = { ctx, page, reqLog };
    }

    // Phase 3 definitions: initialMs = trigger -> initial usable board
    // commit (title matches, #board renderState set by the app, at least
    // min(30,total) cards present - the app commits column shells plus the
    // first card chunk synchronously, the rest streams in afterwards).
    // commitMs keeps its Phase 1/2 meaning: trigger -> FULL board (all
    // cards + renderState=complete). Both are reported; neither is derived
    // from the other.
    const DEST_SIZES = [30, 100, 300];
    async function measureSwitch(page, reqLog, targetSize, n, label) {
      const buckets = {};
      for (const s of DEST_SIZES) buckets[s] = { commit: [], initial: [], ack: [], req: [] };
      const samples = [];
      let errors = 0;
      for (let i = 0; i < n; i++) {
        const otherSize = targetSize === 300 ? 30 : 300;
        // Alternate direction each rep so both boards get exercised.
        const destSize = i % 2 === 0 ? targetSize : otherSize;
        if (label === 'cold') {
          await page.evaluate(() => localStorage.removeItem('astute-snapshot-v1'));
        }
        const before = reqLog.length;
        const res = await page.evaluate(async (arg) => {
          const titleOk = (name) => document.querySelector('#board-title')?.textContent === name;
          return window.__perfMeasureSwitch(
            () => { const el = [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === arg.targetId); el?.click(); },
            () => {
              const board = document.querySelector('#board');
              return titleOk(arg.targetName) && !!board?.dataset.renderState && document.querySelectorAll('.card').length >= arg.minInitialCards;
            },
            () => {
              const board = document.querySelector('#board');
              return titleOk(arg.targetName) && board?.dataset.renderState === 'complete' && document.querySelectorAll('.card').length >= arg.minCards;
            },
            '/api/boards/',
          );
        }, { targetId: idOf(destSize), targetName: nameOf(destSize), minCards: countOf(destSize), minInitialCards: Math.min(30, countOf(destSize)) }).catch((e) => ({ error: String(e) }));
        await settleRequests(page, reqLog);
        const opReqs = reqLog.slice(before);
        buckets[destSize].req.push(opReqs.length);
        if (samples.length < 2) samples.push(opReqs);
        if (!res || res.commitMs == null || res.initialMs == null) { errors++; console.log(`  ${label} switch rep${i} ERROR ${JSON.stringify(res)}`); }
        else {
          buckets[destSize].commit.push(res.commitMs);
          buckets[destSize].initial.push(res.initialMs);
          if (res.ackMs != null) buckets[destSize].ack.push(res.ackMs);
        }
        await sleep(200);
      }
      const pooled = {
        commit: DEST_SIZES.flatMap((s) => buckets[s].commit),
        initial: DEST_SIZES.flatMap((s) => buckets[s].initial),
        ack: DEST_SIZES.flatMap((s) => buckets[s].ack),
        req: DEST_SIZES.flatMap((s) => buckets[s].req),
      };
      return {
        commitMs: stats(pooled.commit), initialMs: stats(pooled.initial), ackMs: stats(pooled.ack), requests: stats(pooled.req), errors, requestSamples: samples,
        byDestSize: {
          to30: { commitMs: stats(buckets[30].commit), initialMs: stats(buckets[30].initial), requests: stats(buckets[30].req) },
          to100: { commitMs: stats(buckets[100].commit), initialMs: stats(buckets[100].initial), requests: stats(buckets[100].req) },
          to300: { commitMs: stats(buckets[300].commit), initialMs: stats(buckets[300].initial), requests: stats(buckets[300].req) },
        },
      };
    }

    async function measureModalCreate(page, reqLog, cfgSize, n) {
      const commit = [], ack = [], reqCounts = [];
      let errors = 0;
      for (let i = 0; i < n; i++) {
        const text = `ModalCreated ${cfgSize} ${i}`;
        await page.evaluate((t) => {
          document.querySelector('#new-card-btn')?.click();
          const inp = document.querySelector('#new-item-input');
          if (inp) inp.value = t;
        }, text);
        await page.waitForSelector('#card-modal.open', { timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(150);
        const before = reqLog.length;
        const res = await page.evaluate(async (t) => {
          return window.__perfMeasure(
            () => document.querySelector('#new-card-form')?.requestSubmit(),
            () => [...document.querySelectorAll('.card-title')].some((e) => e.textContent.trim() === t),
            '/items/',
          );
        }, text).catch((e) => ({ error: String(e) }));
        await settleRequests(page, reqLog);
        reqCounts.push(reqLog.length - before);
        if (!res || res.commitMs == null) { errors++; console.log(`  modal-create rep${i} ERROR`); }
        else { commit.push(res.commitMs); if (res.ackMs != null) ack.push(res.ackMs); }
        await sleep(200);
      }
      return { commitMs: stats(commit), ackMs: stats(ack), requests: stats(reqCounts), errors };
    }

    for (const cfg of CONFIGS) {
      const { page, reqLog, ctx } = contexts[cfg.viewport];
      const cfgResult = { size: cfg.size, viewport: cfg.viewport };
      // Prime all boards into the snapshot (max 3 recent boards kept).
      for (const s of [30, 100, 300]) {
        await page.evaluate((id) => { [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === id)?.click(); }, idOf(s));
        await page.waitForFunction((n) => document.querySelectorAll('.card').length >= n, countOf(s), { timeout: 30000 });
        await page.waitForTimeout(1100);
        await settleRequests(page, reqLog);
      }
      // Start warm measurement from the OTHER board so rep 0 (dest =
      // cfg.size) is a genuine switch, not a same-board re-click.
      {
        const other = cfg.size === 300 ? 30 : 300;
        await page.evaluate((id) => { [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === id)?.click(); }, idOf(other));
        await page.waitForFunction((n) => document.querySelectorAll('.card').length >= n, countOf(other), { timeout: 30000 });
        await page.waitForTimeout(900);
        await settleRequests(page, reqLog);
      }
      cfgResult.warmSwitch = await measureSwitch(page, reqLog, cfg.size, cfg.nSwitch, 'warm');
      console.log(`${cfg.viewport} size=${cfg.size} WARM switch: initial p95=${cfgResult.warmSwitch.initialMs.p95} median=${cfgResult.warmSwitch.initialMs.median} full p95=${cfgResult.warmSwitch.commitMs.p95} median=${cfgResult.warmSwitch.commitMs.median} reqMed=${cfgResult.warmSwitch.requests.median} errors=${cfgResult.warmSwitch.errors}`);
      // Activate this config's own board (alternating switches end on the
      // other board) and let the snapshot persist before modal/reload.
      await page.evaluate((id) => { [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === id)?.click(); }, idOf(cfg.size));
      await page.waitForFunction((n) => document.querySelectorAll('.card').length >= n, countOf(cfg.size), { timeout: 30000 });
      await page.waitForTimeout(1100);
      await settleRequests(page, reqLog);
      if (!CI_MODE && cfg.viewport === 'desktop') {
        // Phase 4: n=30 per Stage 4 profiling. At n=10 the p95 is the
        // 2nd-worst rep (sample-size noise: prod modal300 read 12.1ms @n=10
        // vs 7.1ms @n=30, median ~5-9ms both). Threshold stays <10ms.
        cfgResult.modalCreate = await measureModalCreate(page, reqLog, cfg.size, 30);
        console.log(`${cfg.viewport} size=${cfg.size} MODAL create: commit p95=${cfgResult.modalCreate.commitMs.p95} median=${cfgResult.modalCreate.commitMs.median} reqMed=${cfgResult.modalCreate.requests.median} errors=${cfgResult.modalCreate.errors}`);
      }
      if (!CI_MODE) {
        cfgResult.coldSwitch = await measureSwitch(page, reqLog, cfg.size, Math.min(10, cfg.nSwitch), 'cold');
        console.log(`${cfg.viewport} size=${cfg.size} COLD switch: initial p95=${cfgResult.coldSwitch.initialMs.p95} median=${cfgResult.coldSwitch.initialMs.median} full p95=${cfgResult.coldSwitch.commitMs.p95} median=${cfgResult.coldSwitch.commitMs.median} reqMed=${cfgResult.coldSwitch.requests.median}`);
      }
      // Throttled-2G reload to first usable cached board. Activate own-size
      // board and let the snapshot persist first.
      await page.evaluate((id) => { [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === id)?.click(); }, idOf(cfg.size));
      await page.waitForFunction((n) => document.querySelectorAll('.card').length >= n, countOf(cfg.size), { timeout: 30000 });
      await page.waitForTimeout(1100);
      await settleRequests(page, reqLog);
      {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8 });
        const walls = [], fcps = [], initialWalls = [];
        const initialMin = Math.min(30, countOf(cfg.size));
        for (let i = 0; i < cfg.nReload; i++) {
          const t0 = Date.now();
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.waitForSelector('.card', { timeout: 30000 });
          await page.waitForFunction((min) => {
            const board = document.querySelector('#board');
            return !!board?.dataset.renderState && document.querySelectorAll('.card').length >= min;
          }, initialMin, { timeout: 30000, polling: 20 });
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          walls.push(Date.now() - t0);
          initialWalls.push(Date.now() - t0);
          const fcp = await page.evaluate(() => {
            const e = performance.getEntriesByType('paint').find((p) => p.name === 'first-contentful-paint');
            return e ? e.startTime : null;
          });
          if (fcp != null) fcps.push(fcp);
          await page.waitForTimeout(700);
        }
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
        cfgResult.reload2g = { firstCardWallMs: stats(walls), initialUsableWallMs: stats(initialWalls), fcpMs: stats(fcps) };
        console.log(`${cfg.viewport} size=${cfg.size} RELOAD2G: initial median=${cfgResult.reload2g.initialUsableWallMs.median} p95=${cfgResult.reload2g.initialUsableWallMs.p95} max=${cfgResult.reload2g.initialUsableWallMs.max} (firstCard median=${cfgResult.reload2g.firstCardWallMs.median})`);
      }
      results.configs.push(cfgResult);
    }

    // Account-switch isolation (desktop): prime as perf, logout, login perf2.
    {
      const { page, reqLog } = contexts.desktop;
      await page.evaluate((id) => { [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === id)?.click(); }, idOf(300));
      await page.waitForFunction(() => document.querySelectorAll('.card').length >= 300, null, { timeout: 30000 });
      await page.waitForTimeout(1200); await settleRequests(page, reqLog);
      const snapBefore = await page.evaluate(() => !!localStorage.getItem('astute-snapshot-v1'));
      await page.evaluate(() => {
        const form = document.querySelector('form[action*="logout"]');
        form?.requestSubmit();
      });
      await page.waitForSelector('#id_login', { timeout: 20000 });
      const snapAfterLogout = await page.evaluate(() => localStorage.getItem('astute-snapshot-v1'));
      await page.fill('#id_login', 'perf2@e2e.local');
      await page.fill('#id_password', 'E2ePass2026!');
      const seenTitles = new Set();
      const sampler = (async () => {
        for (let i = 0; i < 30; i++) {
          const t = await page.evaluate(() => document.querySelector('#board-title')?.textContent || '').catch(() => '');
          if (t) seenTitles.add(t);
          await sleep(120);
        }
      })();
      await page.click('.auth-submit');
      await page.waitForSelector('.card', { timeout: 30000 }).catch(() => {});
      await sampler;
      results.accountSwitch = {
        snapshotPresentBeforeLogout: snapBefore,
        snapshotClearedOnLogout: snapAfterLogout === null,
        crossUserPaintObserved: seenTitles.has('PerfBoard300') || seenTitles.has('PerfBoard30'),
        titlesSeen: [...seenTitles],
        finalTitle: await page.evaluate(() => document.querySelector('#board-title')?.textContent || ''),
      };
      console.log('account_switch', JSON.stringify(results.accountSwitch));
      // Restore perf session for cleanliness (context discarded anyway).
    }
  } finally {
    await browser.close().catch(() => {});
    server.kill();
    await sleep(800);
    for (const suf of ['', '-wal', '-shm', '-journal']) { try { fs.rmSync(dbPath + suf, { force: true }); } catch { /* locked */ } }
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
  console.log('RESTORATION_RESULTS', OUT);
}

main().catch((e) => { console.error('RESTORATION_FATAL', String(e).slice(0, 1200)); process.exit(2); });
