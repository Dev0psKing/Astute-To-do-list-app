// S8: self-hosted typography - no external font requests, local WOFF2 only.
// Runs in the hermetic context from harness.mjs (all non-local requests blocked).
import { launchBrowser, newAppContext, BASE, PASSWORD, findBoard, openBoard, makeChecks } from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();

const FONT_FAMILIES = ['Bricolage Grotesque', 'Instrument Sans'];

async function waitForFonts(page) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForTimeout(250);
}

async function fontState(page) {
  return page.evaluate(() => {
    const faces = [];
    document.fonts.forEach((f) => faces.push({ family: f.family.replace(/^["']|["']$/g, ''), weight: f.weight, status: f.status }));
    const body = getComputedStyle(document.body).fontFamily;
    const h1 = document.querySelector('h1, h2, .auth-headline, #board-title');
    const heading = h1 ? getComputedStyle(h1).fontFamily : '';
    const resources = performance.getEntriesByType('resource')
      .filter((r) => r.name.includes('/static/fonts/'))
      .map((r) => ({ name: r.name.split('/').pop(), encodedBodySize: r.encodedBodySize, decodedBodySize: r.decodedBodySize }));
    return { faces, body, heading, resources };
  });
}

function watch(page) {
  const state = { external: [], failed: [], consoleErrors: [], pageErrors: [], fontResponses: [] };
  page.on('request', (req) => {
    const url = req.url();
    if (/^https?:/i.test(url) && !url.startsWith(BASE)) state.external.push(url);
  });
  page.on('requestfailed', (req) => state.failed.push(`${req.url()} :: ${req.failure()?.errorText || 'failed'}`));
  page.on('console', (msg) => { if (msg.type() === 'error') state.consoleErrors.push(msg.text().slice(0, 200)); });
  page.on('pageerror', (err) => state.pageErrors.push(String(err).slice(0, 200)));
  page.on('response', (res) => {
    if (res.url().includes('/static/fonts/')) {
      state.fontResponses.push({
        name: res.url().split('/').pop(),
        status: res.status(),
        contentType: res.headers()['content-type'] || '',
        bytes: Number(res.headers()['content-length'] || 0),
      });
    }
  });
  return state;
}

function assertLocalFonts(label, state, fontChecks) {
  const loaded = fontChecks.faces.filter((f) => f.status === 'loaded' && FONT_FAMILIES.includes(f.family));
  check(`${label}: Bricolage Grotesque + Instrument Sans fonts loaded`, FONT_FAMILIES.every((fam) => loaded.some((f) => f.family === fam)), JSON.stringify(fontChecks.faces));
  check(`${label}: body uses Instrument Sans`, /Instrument Sans/.test(fontChecks.body), fontChecks.body);
  check(`${label}: display text uses Bricolage Grotesque`, /Bricolage Grotesque/.test(fontChecks.heading), fontChecks.heading);
  check(`${label}: only local /static/fonts/*.woff2 requested`, fontChecks.resources.length === 2 && fontChecks.resources.every((r) => /\.woff2$/.test(r.name)), JSON.stringify(fontChecks.resources));
  check(`${label}: no external font-provider requests attempted`, state.external.length === 0, state.external.join(', '));
  check(`${label}: no failed requests`, state.failed.length === 0, state.failed.join(' | '));
  check(`${label}: no console or page errors`, state.consoleErrors.length === 0 && state.pageErrors.length === 0, [...state.consoleErrors, ...state.pageErrors].join(' | '));
  check(`${label}: font responses 200 with font/woff2 MIME`, state.fontResponses.length >= 2 && state.fontResponses.every((r) => r.status === 200 && /font\/woff2/i.test(r.contentType) && r.bytes > 1000), JSON.stringify(state.fontResponses));
}

try {
  // Desktop login page.
  {
    const ctx = await newAppContext(browser, { viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const state = watch(page);
    await page.goto(BASE + '/accounts/login/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#id_login', { state: 'visible' });
    await waitForFonts(page);
    assertLocalFonts('desktop login', state, await fontState(page));

    // Authenticate and verify dashboard (dark + light themes).
    await page.fill('#id_login', 'alice@e2e.local');
    await page.fill('#id_password', PASSWORD);
    await page.click('.auth-submit');
    await page.waitForSelector('#app', { timeout: 20000 });
    const board = await findBoard(page, 'HarnessBoard');
    await openBoard(page, board.id);
    await waitForFonts(page);
    assertLocalFonts('desktop dashboard', state, await fontState(page));

    await page.click('#theme-toggle');
    await page.waitForTimeout(150);
    const light = await page.evaluate(() => document.documentElement.classList.contains('light'));
    const lightState = await fontState(page);
    check('light theme toggles and keeps self-hosted fonts', light && /Instrument Sans/.test(lightState.body) && /Bricolage Grotesque/.test(lightState.heading), `${lightState.body} / ${lightState.heading}`);
    await page.click('#theme-toggle');
    const backToDark = await page.evaluate(() => !document.documentElement.classList.contains('light'));
    check('dark theme restored without errors', backToDark && state.consoleErrors.length === 0 && state.pageErrors.length === 0, state.consoleErrors.join(' | '));
    await ctx.close();
  }

  // Mobile login + dashboard.
  {
    const ctx = await newAppContext(browser, {
      viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    });
    const page = await ctx.newPage();
    const state = watch(page);
    await page.goto(BASE + '/accounts/login/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#id_login', { state: 'visible' });
    await waitForFonts(page);
    assertLocalFonts('mobile login', state, await fontState(page));
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check('mobile login has no horizontal overflow', mobileOverflow);

    await page.fill('#id_login', 'alice@e2e.local');
    await page.fill('#id_password', PASSWORD);
    await page.click('.auth-submit');
    await page.waitForSelector('#app', { timeout: 20000 });
    await page.waitForSelector('[data-board-id]', { state: 'attached', timeout: 15000 });
    await waitForFonts(page);
    assertLocalFonts('mobile dashboard', state, await fontState(page));
    await ctx.close();
  }
} catch (err) {
  check('S8 harness completed without exception', false, String(err).slice(0, 300));
} finally {
  await browser.close();
}
process.exit(finish('S8_FONTS') ? 0 : 1);
