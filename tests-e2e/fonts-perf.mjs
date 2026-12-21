// Controlled font-loading benchmark for Performance Remediation P0.
//
// Measures login page + authenticated dashboard (cold and warm) under:
//   normal        - no request interception (normal local-font path)
//   blocked       - all external requests aborted immediately
//   slow_1500     - external requests delayed 1500 ms then aborted
//   blackhole_6000- external requests held 6000 ms then aborted
//   unreachable_real - no interception (Google Fonts hosts blackhole here)
//
// Self-contained: migrates/seeds a throwaway SQLite DB and serves the current
// working tree on 127.0.0.1:8781 unless PERF_BASE_URL points at an existing server.
// Usage: node tests-e2e/fonts-perf.mjs
// Output: JSON written to PERF_OUT (default: temp dir), summary printed to stdout.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PERF_PORT || 8781);
const BASE = process.env.PERF_BASE_URL || `http://127.0.0.1:${port}`;
const PASSWORD = 'E2ePass2026!';
const EMAIL = 'alice@e2e.local';
const OUT = process.env.PERF_OUT || path.join(os.tmpdir(), `astute-fonts-perf-${process.env.PERF_LABEL || 'run'}.json`);

const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

// Runs per condition/viewport. Controlled conditions are cheap after the fix;
// they cost 1.5 s / 6 s per page load on the pre-fix tree.
const MATRIX = (process.env.PERF_MATRIX && JSON.parse(process.env.PERF_MATRIX)) || [
  { condition: 'normal', runs: 3 },
  { condition: 'blocked', runs: 3 },
  { condition: 'slow_1500', runs: 3 },
  { condition: 'blackhole_6000', runs: 2 },
];

const python = process.env.PYTHON || (
  process.platform === 'win32' && fs.existsSync(path.join(root, '.venv', 'Scripts', 'python.exe'))
    ? path.join(root, '.venv', 'Scripts', 'python.exe')
    : process.platform === 'win32' ? 'python' : 'python3'
);

const INIT_SCRIPT = () => {
  window.__perf = { fcp: null, lcp: null, cls: 0, shifts: [] };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.name === 'first-contentful-paint' && window.__perf.fcp === null) window.__perf.fcp = e.startTime;
      }
    }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__perf.lcp = e.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!e.hadRecentInput) {
          window.__perf.cls += e.value;
          window.__perf.shifts.push({
            t: e.startTime,
            v: e.value,
            sources: (e.sources || []).map((s) => ({
              tag: s.node?.tagName || null,
              id: s.node?.id || null,
              cls: typeof s.node?.className === "string" ? s.node.className.slice(0, 80) : null,
            })),
          });
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (_) { /* observer unsupported */ }
};

function median(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function r1(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}

function isLocal(url) {
  return url.startsWith(BASE) || !/^https?:/i.test(url);
}

function makeRouter(condition) {
  if (condition === 'normal' || condition === 'unreachable_real') return null;
  return async (route) => {
    const req = route.request();
    const url = req.url();
    if (isLocal(url)) return route.continue();
    if (condition === 'blocked') return route.abort('blockedbyclient');
    const delay = condition === 'slow_1500' ? 1500 : 6000;
    await new Promise((resolve) => setTimeout(resolve, delay));
    return route.abort('timedout').catch(() => {});
  };
}

async function attachPageTelemetry(page) {
  const t = {
    externalRequests: [],
    fontResponses: [],
    failedRequests: [],
    consoleErrors: [],
    pageErrors: [],
  };
  page.on('request', (req) => {
    const url = req.url();
    if (/^https?:/i.test(url) && !url.startsWith(BASE)) t.externalRequests.push(url);
  });
  page.on('response', (res) => {
    const url = res.url();
    if (/\.woff2?(\?|$)/i.test(url) || /fonts\.(googleapis|gstatic)\.com/i.test(url)) {
      t.fontResponses.push({
        url,
        status: res.status(),
        contentType: res.headers()['content-type'] || null,
        contentLength: Number(res.headers()['content-length'] || 0),
        cacheControl: res.headers()['cache-control'] || null,
      });
    }
  });
  page.on('requestfailed', (req) => {
    t.failedRequests.push({ url: req.url(), error: req.failure()?.errorText || 'failed' });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') t.consoleErrors.push(msg.text().slice(0, 300));
  });
  page.on('pageerror', (err) => t.pageErrors.push(String(err).slice(0, 300)));
  return t;
}

async function setCacheAndSw(page, { cacheDisabled, bypassSw }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled });
  if (bypassSw !== undefined) await cdp.send('Network.setBypassServiceWorker', { bypass: !!bypassSw });
}

async function collect(page, usableAt, telemetry) {
  const data = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const res = performance.getEntriesByType('resource').map((r) => ({
      name: r.name,
      initiatorType: r.initiatorType,
      startTime: r.startTime,
      responseEnd: r.responseEnd,
      duration: r.duration,
      transferSize: r.transferSize,
      encodedBodySize: r.encodedBodySize,
      decodedBodySize: r.decodedBodySize,
    }));
    const fontResources = res.filter(
      (r) => /\.woff2?(\?|$)/i.test(r.name) || /fonts\.(googleapis|gstatic)\.com/i.test(r.name)
        || r.name.includes('/static/fonts/')
    );
    const external = res.filter((r) => /^https?:/i.test(r.name) && !r.name.startsWith(location.origin + '/'));
    const faces = [];
    try {
      document.fonts.forEach((f) => faces.push({ family: f.family, weight: f.weight, style: f.style, status: f.status }));
    } catch (_) { /* ignore */ }
    const body = getComputedStyle(document.body);
    const h1 = document.querySelector('h1, h2');
    return {
      nav: {
        startTime: nav.startTime,
        responseStart: nav.responseStart,
        domInteractive: nav.domInteractive,
        domContentLoadedEventEnd: nav.domContentLoadedEventEnd,
        loadEventEnd: nav.loadEventEnd,
      },
      perf: window.__perf,
      fontResources,
      externalResources: external,
      faces,
      bodyFontFamily: body.fontFamily,
      headingFontFamily: h1 ? getComputedStyle(h1).fontFamily : null,
      fontFaceSetStatus: document.fonts ? document.fonts.status : null,
      htmlClass: document.documentElement.className,
    };
  });
  const fontBytes = data.fontResources.reduce((sum, r) => sum + (r.encodedBodySize || r.transferSize || 0), 0);
  const localFonts = data.fontResources.filter((r) => r.name.startsWith(BASE + '/static/fonts/') || r.name.startsWith('/static/fonts/'));
  return {
    usableAt: r1(usableAt),
    ttfb: r1(data.nav.responseStart),
    domInteractive: r1(data.nav.domInteractive),
    domContentLoaded: r1(data.nav.domContentLoadedEventEnd),
    load: r1(data.nav.loadEventEnd),
    fcp: r1(data.perf?.fcp),
    lcp: r1(data.perf?.lcp),
    cls: typeof data.perf?.cls === 'number' ? Math.round(data.perf.cls * 10000) / 10000 : null,
    layoutShifts: data.perf?.shifts || [],
    fontRequestCount: data.fontResources.length,
    fontBytes,
    localFontRequests: localFonts.map((r) => ({
      name: r.name.replace(BASE, ''),
      start: r1(r.startTime),
      end: r1(r.responseEnd),
      duration: r1(r.duration),
      transferSize: r.transferSize,
      encodedBodySize: r.encodedBodySize,
      decodedBodySize: r.decodedBodySize,
    })),
    externalResources: data.externalResources.map((r) => r.name),
    faces: data.faces,
    bodyFontFamily: data.bodyFontFamily,
    headingFontFamily: data.headingFontFamily,
    fontFaceSetStatus: data.fontFaceSetStatus,
    htmlClass: data.htmlClass,
    externalRequests: [...new Set(telemetry.externalRequests)],
    fontResponses: telemetry.fontResponses.slice(),
    failedRequests: telemetry.failedRequests.slice(),
    consoleErrors: telemetry.consoleErrors.slice(),
    pageErrors: telemetry.pageErrors.slice(),
  };
}

async function measurePage(page, telemetry, url, usableSelector, { reload = false } = {}) {
  const action = reload ? page.reload({ waitUntil: 'load', timeout: 45000 }) : page.goto(url, { waitUntil: 'load', timeout: 45000 });
  await action;
  const usableAt = await (async () => {
    await page.waitForSelector(usableSelector, { state: usableSelector.includes('data-board-id') ? 'attached' : 'visible', timeout: 20000 });
    return page.evaluate(() => performance.now());
  })();
  await page.waitForTimeout(500); // let paint/LCP/font-swap observers settle
  return collect(page, usableAt, telemetry);
}

async function runOne(browser, condition, vpName, idx) {
  const vp = VIEWPORTS[vpName];
  const context = await browser.newContext({ ...vp });
  const router = makeRouter(condition);
  if (router) await context.route('**/*', router);
  await context.addInitScript(INIT_SCRIPT);
  const out = { condition, viewport: vpName, run: idx + 1 };

  // 1) Login page, cold: fresh context, HTTP cache disabled, SW bypassed.
  const loginPage = await context.newPage();
  const loginTel = await attachPageTelemetry(loginPage);
  await setCacheAndSw(loginPage, { cacheDisabled: true, bypassSw: true });
  out.login = await measurePage(loginPage, loginTel, BASE + '/accounts/login/', '#id_login');

  // Authenticate (setup for dashboard measurements; not timed).
  await loginPage.fill('#id_login', EMAIL);
  await loginPage.fill('#id_password', PASSWORD);
  await loginPage.click('.auth-submit');
  await loginPage.waitForSelector('#app', { timeout: 30000 });
  await loginPage.waitForTimeout(300);
  if (process.env.PERF_DEBUG) console.error(`[${condition} ${vpName}#${idx + 1}] login done`);
  await loginPage.close().catch(() => {});

  // 2) Dashboard, cold: new page, cache disabled + SW bypassed.
  const dashCold = await context.newPage();
  const dashColdTel = await attachPageTelemetry(dashCold);
  await setCacheAndSw(dashCold, { cacheDisabled: true, bypassSw: true });
  out.dashboardCold = await measurePage(dashCold, dashColdTel, BASE + '/', '[data-board-id]');
  if (process.env.PERF_DEBUG) console.error(`[${condition} ${vpName}#${idx + 1}] dashCold done`);
  await dashCold.close().catch(() => {});

  // 3) Dashboard, warm: allow SW + HTTP cache; one warm-up then timed reload.
  const dashWarm = await context.newPage();
  const dashWarmTel = await attachPageTelemetry(dashWarm);
  await setCacheAndSw(dashWarm, { cacheDisabled: false, bypassSw: false });
  await dashWarm.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 });
  await dashWarm.waitForSelector('#app', { timeout: 20000 });
  await dashWarm.waitForSelector('[data-board-id]', { state: 'attached', timeout: 20000 });
  await dashWarm.waitForTimeout(600);
  out.dashboardWarm = await measurePage(dashWarm, dashWarmTel, BASE + '/', '[data-board-id]', { reload: true });
  if (process.env.PERF_DEBUG) console.error(`[${condition} ${vpName}#${idx + 1}] dashWarm done`);
  try {
    await context.close();
  } catch (err) {
    if (process.env.PERF_DEBUG) console.error(`[${condition} ${vpName}#${idx + 1}] context.close failed: ${err.message}; connected=${browser.isConnected()}`);
  }
  return out;
}

async function runUnreachableReal(browser) {
  // Single desktop login-page probe with real network (no routing). The
  // environment blackholes fonts.googleapis.com/gstatic.com (~21 s timeout).
  const context = await browser.newContext({ ...VIEWPORTS.desktop });
  await context.addInitScript(INIT_SCRIPT);
  const page = await context.newPage();
  const tel = await attachPageTelemetry(page);
  await setCacheAndSw(page, { cacheDisabled: true, bypassSw: true });
  const started = Date.now();
  let result;
  try {
    result = await measurePage(page, tel, BASE + '/accounts/login/', '#id_login');
  } catch (err) {
    result = { error: String(err).slice(0, 300) };
  }
  result.wallMs = Date.now() - started;
  await context.close();
  return { condition: 'unreachable_real', viewport: 'desktop', run: 1, login: result };
}

function summarize(rows) {
  const byKey = new Map();
  for (const row of rows) {
    const add = (key, value) => {
      if (!value) return;
      if (!byKey.has(key)) byKey.set(key, {});
      const bucket = byKey.get(key);
      for (const [metric, val] of Object.entries(value)) {
        if (typeof val !== 'number') continue;
        if (!bucket[metric]) bucket[metric] = [];
        bucket[metric].push(val);
      }
      const nonNumeric = {};
      for (const [metric, val] of Object.entries(value)) {
        if (typeof val === 'number') continue;
        if (metric === 'externalRequests' || metric === 'failedRequests' || metric === 'consoleErrors' || metric === 'localFontRequests' || metric === 'faces' || metric === 'fontResponses' || metric === 'externalResources' || metric === 'layoutShifts') continue;
        nonNumeric[metric] = val;
      }
      bucket._meta = { ...(bucket._meta || {}), ...nonNumeric };
    };
    add(`${row.condition}|${row.viewport}|login`, row.login);
    add(`${row.condition}|${row.viewport}|dashboardCold`, row.dashboardCold);
    add(`${row.condition}|${row.viewport}|dashboardWarm`, row.dashboardWarm);
  }
  const summary = {};
  for (const [key, bucket] of byKey.entries()) {
    const row = {};
    for (const [metric, vals] of Object.entries(bucket)) {
      if (metric === '_meta') continue;
      row[metric] = { median: r1(median(vals)), values: vals.map(r1) };
    }
    row.meta = bucket._meta;
    summary[key] = row;
  }
  return summary;
}

let server = null;
let exitCode = 0;
try {
  if (!process.env.PERF_BASE_URL) {
    const dbPath = path.join(os.tmpdir(), 'astute-fonts-perf.sqlite3');
    const env = {
      ...process.env,
      DATABASE_URL: `sqlite:///${dbPath.replaceAll('\\', '/')}`,
      DEBUG: 'True',
      SECRET_KEY: 'fonts-perf-harness',
      ALLOWED_HOSTS: '127.0.0.1,localhost',
      EMAIL_BACKEND: 'django.core.mail.backends.console.EmailBackend',
      RESEND_API_KEY: '',
    };
    fs.rmSync(dbPath, { force: true });
    const run = (cmd, args) => {
      const r = spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit' });
      if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited ${r.status}`);
    };
    run(python, ['-B', 'manage.py', 'migrate', '--run-syncdb', '--verbosity=0']);
    run(python, ['-B', 'tests-e2e/seed.py']);
    server = spawn(python, ['-B', 'manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
      cwd: root, env, stdio: 'ignore',
    });
    const start = Date.now();
    for (;;) {
      try {
        const res = await fetch(BASE + '/accounts/login/', { redirect: 'manual' });
        if (res.status < 500) break;
      } catch (_) { /* not up */ }
      if (Date.now() - start > 30000) throw new Error('server did not come up');
      await new Promise((r) => setTimeout(r, 300));
    }
    process.on('exit', () => { try { fs.rmSync(dbPath, { force: true }); } catch (_) { /* ignore */ } });
  }

  const browser = await launchBrowser();
  const rows = [];
  for (const { condition, runs } of MATRIX) {
    for (const vpName of Object.keys(VIEWPORTS)) {
      for (let i = 0; i < runs; i++) {
        const row = await runOne(browser, condition, vpName, i);
        rows.push(row);
        console.error(`done ${condition} ${vpName} #${i + 1} fcp=${row.login.fcp} usable=${row.login.usableAt} ext=${row.login.externalRequests.length}`);
      }
    }
  }
  const real = await runUnreachableReal(browser);
  rows.push(real);
  console.error(`done unreachable_real login fcp=${real.login.fcp} usable=${real.login.usableAt}`);
  await browser.close();

  const report = {
    label: process.env.PERF_LABEL || 'unlabeled',
    base: BASE,
    startedAt: new Date().toISOString(),
    userAgent: 'Playwright',
    rows,
    summary: summarize(rows),
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(`WROTE ${OUT}`);
} catch (err) {
  console.error('FONTS_PERF_ERROR', err);
  exitCode = 1;
} finally {
  if (server) server.kill();
  await new Promise((r) => setTimeout(r, 700));
  for (const p of [path.join(os.tmpdir(), 'astute-fonts-perf.sqlite3'), path.join(os.tmpdir(), 'astute-fonts-perf.sqlite3-shm'), path.join(os.tmpdir(), 'astute-fonts-perf.sqlite3-wal')]) {
    try { fs.rmSync(p, { force: true }); } catch (_) { /* ignore */ }
  }
}
process.exit(exitCode);
