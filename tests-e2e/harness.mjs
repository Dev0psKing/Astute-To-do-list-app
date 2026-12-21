// Shared helpers for the Layer 2 Playwright harness (S1-S4).
// Browser resolution: bundled Chromium when installed
// (`npx playwright install chromium` in CI), else system Edge on Windows,
// else PLAYWRIGHT_CHROMIUM_PATH env.
import { chromium } from 'playwright';
import fs from 'node:fs';

export const BASE = 'http://127.0.0.1:8765';
export const PASSWORD = 'E2ePass2026!';

export function makeChecks() {
  const results = [];
  return {
    results,
    check(name, ok, detail) {
      results.push({ name, ok: !!ok });
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
    },
    finish(label) {
      const failed = results.filter((r) => !r.ok);
      console.log(`\n${label} ${failed.length === 0 ? 'PASS' : 'FAIL'} (${results.length - failed.length}/${results.length})`);
      return failed.length === 0;
    },
  };
}

export async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch {
    const candidates = [
      process.env.PLAYWRIGHT_CHROMIUM_PATH,
      process.env['ProgramFiles(x86)'] ? process.env['ProgramFiles(x86)'] + '/Microsoft/Edge/Application/msedge.exe' : null,
      process.env['ProgramFiles'] ? process.env['ProgramFiles'] + '/Microsoft/Edge/Application/msedge.exe' : null,
    ].filter(Boolean);
    const exe = candidates.find((p) => fs.existsSync(p));
    if (!exe) throw new Error('No Chromium: run `npx playwright install chromium` or set PLAYWRIGHT_CHROMIUM_PATH');
    return chromium.launch({ executablePath: exe });
  }
}

// Context with external network blocked: the app's Google Fonts stylesheet
// is parser-blocking, so a slow/unreachable font CDN would stall every page
// (observed: fonts.googleapis.com timeout -> document.body never parsed).
// Hermetic tests: only the local app server may be contacted.
export async function newAppContext(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(BASE) || !/^https?:/i.test(url)) return route.continue();
    return route.abort();
  });
  return ctx;
}

export async function login(page, email) {
  await page.goto(BASE + '/accounts/login/', { waitUntil: 'domcontentloaded' });
  await page.fill('#id_login', email);
  await page.fill('#id_password', PASSWORD);
  await page.click('.auth-submit');
  await page.waitForSelector('#app', { timeout: 20000 });
}

export async function api(page, method, url, body) {
  return page.evaluate(async ({ method, url, body }) => {
    const meta = document.querySelector('meta[name="csrf-token"]');
    const headers = { 'Content-Type': 'application/json' };
    if (meta) headers['X-CSRFToken'] = meta.content;
    const res = await fetch(url, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }, { method, url, body });
}

export async function openBoard(page, boardId) {
  const item = page.locator(`[data-board-id="${boardId}"]`);
  if (await item.count()) await item.first().click();
  await page.waitForSelector('.card', { timeout: 20000 });
  await page.waitForTimeout(600);
}

export async function cardIdByText(page, text) {
  return page.evaluate((t) => {
    const c = [...document.querySelectorAll('.card')].find(
      (el) => el.querySelector('.card-title')?.textContent.trim() === t
    );
    return c ? c.dataset.cardId : null;
  }, text);
}

export async function findBoard(page, name) {
  const res = await api(page, 'GET', '/api/boards/');
  return (res.data.boards || []).find((b) => b.name === name) || null;
}
