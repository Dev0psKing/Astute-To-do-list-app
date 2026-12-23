import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser } from './harness.mjs';

const BASE = 'http://127.0.0.1:8000';
const OUT = 'C:\\Users\\USER\\AppData\\Local\\Temp\\opencode\\astute-shots';
const email = process.env.ASTUTE_EMAIL || 'judge@todoapp.demo';
const password = process.env.ASTUTE_PASSWORD || 'JudgeDemoPassword2026!';

const browser = await launchBrowser();
const errors = [];
const metrics = {};

async function makeCtx(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(BASE) || !/^https?:/i.test(url)) return route.continue();
    return route.abort();
  });
  const page = await ctx.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`${width}: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`${width}: PAGEERROR ${err.message}`));
  await page.goto(BASE + '/accounts/login/', { waitUntil: 'domcontentloaded' });
  await page.fill('#id_login', email);
  await page.fill('#id_password', password);
  await page.click('.auth-submit');
  await page.waitForSelector('#app', { timeout: 20000 });
  await page.waitForTimeout(1200);
  return { ctx, page };
}

const ctx = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
await ctx.route('**/*', (route) => {
  const url = route.request().url();
  if (url.startsWith(BASE) || !/^https?:/i.test(url)) return route.continue();
  return route.abort();
});
const page = await ctx.newPage();
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`1536: ${msg.text()}`); });
page.on('pageerror', (err) => errors.push(`1536: PAGEERROR ${err.message}`));
await page.goto(BASE + '/accounts/login/', { waitUntil: 'domcontentloaded' });
await page.fill('#id_login', email);
await page.fill('#id_password', password);
await page.click('.auth-submit');
await page.waitForSelector('#app', { timeout: 20000 });
await page.waitForTimeout(1500);

const measure = () => page.evaluate(() => {
  const cs = (sel, props) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const s = getComputedStyle(el);
    const out = {};
    for (const p of props) out[p] = s.getPropertyValue(p);
    const r = el.getBoundingClientRect();
    out.rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    return out;
  };
  return {
    innerWidth, scrollWidth: document.documentElement.scrollWidth,
    overflow: document.documentElement.scrollWidth > innerWidth + 1,
    sidebar: cs('.sidebar', ['width', 'background-color', 'padding']),
    main: cs('.main', ['background-color']),
    topbar: cs('.content-top', ['height', 'padding', 'background-color']),
    header: cs('.board-header', ['padding', 'background-color', 'border-bottom-width']),
    title: cs('#board-title', ['font-size', 'font-family', 'color']),
    meta: cs('#board-meta', ['font-size', 'color']),
    share: cs('#share-board-btn', ['height', 'background-color', 'border-color', 'border-radius']),
    newCard: cs('#new-card-btn', ['height', 'background-color', 'color', 'border-radius', 'display']),
    toggle: cs('.view-toggle', ['height', 'background-color', 'border-color', 'border-radius']),
    toggleOn: cs('.view-toggle [aria-pressed="true"]', ['background-color', 'color']),
    columns: [...document.querySelectorAll('.board > .column')].map((el) => {
      const s = getComputedStyle(el);
      const head = el.querySelector('.column-head');
      const r = el.getBoundingClientRect();
      return {
        stage: el.dataset.stage, w: Math.round(r.width), h: Math.round(r.height),
        bg: s.backgroundColor, border: s.borderColor, radius: s.borderRadius,
        headBg: head ? getComputedStyle(head).backgroundColor : null,
        cards: el.querySelectorAll('.card').length,
      };
    }),
    cardi: cs('.card', ['background-color', 'border-radius', 'padding', 'box-shadow']),
    cardTitle: cs('.card-title', ['font-size', 'color', 'font-family']),
    unassigned: cs('.unassigned-tag', ['color', 'font-size', 'background-color', 'padding']),
    done: cs('.card.done', ['background-color', 'border-color']),
    doneTitleDeco: (() => { const el = document.querySelector('.card.done .card-title'); return el ? getComputedStyle(el).textDecorationLine : null; })(),
    sideStats: cs('#side-stats', ['display', 'font-size']),
    accountHidden: (() => { const el = document.querySelector('.side-user-panel'); return el ? getComputedStyle(el).display : null; })(),
  };
});
metrics.w1536 = await measure();
await page.screenshot({ path: path.join(OUT, 'after-dashboard-1536.png'), fullPage: false });

// Drawer
const firstCard = page.locator('.column .card').first();
if (await firstCard.count()) {
  await firstCard.click();
  await page.waitForTimeout(500);
  metrics.drawer = await page.evaluate(() => {
    const due = document.querySelector('#drawer-due-state');
    return {
      open: document.querySelector('.drawer')?.classList.contains('open'),
      dueState: due ? { state: due.dataset.state, text: due.textContent.trim(), display: getComputedStyle(due).display } : null,
      hint: document.querySelector('.move-quick-hint') ? getComputedStyle(document.querySelector('.move-quick-hint')).fontSize : null,
      fieldLabel: document.querySelector('.drawer .field-label') ? { ls: getComputedStyle(document.querySelector('.drawer .field-label')).letterSpacing, tt: getComputedStyle(document.querySelector('.drawer .field-label')).textTransform } : null,
    };
  });
  await page.screenshot({ path: path.join(OUT, 'after-drawer-1536.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
}

// Board menu
await page.locator('#board-menu summary').click();
await page.waitForTimeout(300);
metrics.boardMenu = await page.evaluate(() => {
  const p = document.querySelector('#board-menu .menu-panel');
  const r = p?.getBoundingClientRect();
  return { w: r ? Math.round(r.width) : null, bg: p ? getComputedStyle(p).backgroundColor : null, filterBg: document.querySelector('#board-menu .filter-tabs') ? getComputedStyle(document.querySelector('#board-menu .filter-tabs')).backgroundColor : null, rowH: document.querySelector('#board-menu [data-filter="open"]') ? document.querySelector('#board-menu [data-filter="open"]').getBoundingClientRect().height : null };
});
await page.screenshot({ path: path.join(OUT, 'after-board-menu-1536.png') });
await page.keyboard.press('Escape');
await page.evaluate(() => document.querySelector('#board-menu')?.removeAttribute('open'));

// Account menu (sidebar)
await page.locator('.side-user-menu > summary').click();
await page.waitForTimeout(350);
metrics.accountMenu = await page.evaluate(() => {
  const p = document.querySelector('.side-user-panel');
  const r = p?.getBoundingClientRect();
  const stats = document.querySelector('#side-stats');
  const up = document.querySelector('#upgrade-pro-btn');
  return {
    open: document.querySelector('.side-user-menu')?.open,
    rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
    bg: p ? getComputedStyle(p).backgroundColor : null,
    statsDisplay: stats ? getComputedStyle(stats).display : null,
    upgradeDisplay: up ? getComputedStyle(up).display : null,
    footFirst: document.querySelector('.side-user-panel .side-foot button')?.id,
    scrollH: p?.scrollHeight, clientH: p?.clientHeight,
  };
});
await page.screenshot({ path: path.join(OUT, 'after-account-menu-1536.png') });
await page.keyboard.press('Escape');
await page.evaluate(() => document.querySelector('.side-user-menu')?.removeAttribute('open'));

// Palette
await page.keyboard.press('Control+k');
await page.waitForTimeout(350);
metrics.palette = await page.evaluate(() => {
  const p = document.querySelector('.palette');
  return { open: p?.classList.contains('open'), bg: p ? getComputedStyle(p).backgroundColor : null, hintColor: document.querySelector('.palette-item-hint') ? getComputedStyle(document.querySelector('.palette-item-hint')).color : null, foot: document.querySelector('.palette-foot')?.innerText };
});
await page.screenshot({ path: path.join(OUT, 'after-palette-1536.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
await ctx.close();

// 1280
{
  const { ctx: c, page: p } = await makeCtx(1280, 800);
  metrics.w1280 = await p.evaluate(() => ({
    innerWidth, scrollWidth: document.documentElement.scrollWidth, overflow: document.documentElement.scrollWidth > innerWidth + 1,
    cols: [...document.querySelectorAll('.board > .column')].map((el) => { const r = el.getBoundingClientRect(); return { stage: el.dataset.stage, w: Math.round(r.width), x: Math.round(r.x) }; }),
    title: document.querySelector('#board-title')?.getBoundingClientRect().width,
    head: document.querySelector('.board-header')?.getBoundingClientRect().height,
  }));
  await p.screenshot({ path: path.join(OUT, 'after-dashboard-1280.png') });
  await c.close();
}

// 375 phone
{
  const { ctx: c, page: p } = await makeCtx(375, 812);
  metrics.w375 = await p.evaluate(() => ({
    innerWidth, scrollWidth: document.documentElement.scrollWidth, overflow: document.documentElement.scrollWidth > innerWidth + 1,
    topbar: document.querySelector('.content-top')?.getBoundingClientRect().height,
    header: document.querySelector('.board-header')?.getBoundingClientRect().height,
    toggle: (() => { const el = document.querySelector('.view-toggle'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 0 && r.height > 0 }; })(),
    kicker: (() => { const el = document.querySelector('.board-kicker'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
    newCard: (() => { const el = document.querySelector('#new-card-btn'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), pos: getComputedStyle(el).position }; })(),
    col: (() => { const el = document.querySelector('.board > .column'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width), h: Math.round(r.height), bg: getComputedStyle(el).backgroundColor }; })(),
    meta: document.querySelector('#board-meta')?.innerText,
  }));
  await p.screenshot({ path: path.join(OUT, 'after-dashboard-375.png') });
  // open mobile account menu via top account button
  await p.locator('#top-account-btn').click();
  await p.waitForTimeout(300);
  metrics.m375Account = await p.evaluate(() => {
    const el = document.querySelector('.side-user-panel');
    const r = el?.getBoundingClientRect();
    return { open: document.querySelector('.side-user-menu')?.open, rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null, visible: r ? r.width > 0 && r.height > 0 : false };
  });
  await p.screenshot({ path: path.join(OUT, 'after-phone-account-375.png') });
  await p.keyboard.press('Escape');
  await p.waitForTimeout(350);
  metrics.m375AccountClosed = await p.evaluate(() => ({
    sidebarOpen: document.querySelector('.sidebar')?.classList.contains('open'),
    menuOpen: document.querySelector('.side-user-menu')?.open,
  }));
  // open mobile sidebar
  await p.locator('#mobile-menu-btn').click();
  await p.waitForTimeout(350);
  metrics.m375Sidebar = await p.evaluate(() => {
    const el = document.querySelector('.sidebar');
    const r = el?.getBoundingClientRect();
    return { open: el?.classList.contains('open'), rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null };
  });
  await p.screenshot({ path: path.join(OUT, 'after-phone-sidebar-375.png') });
  await c.close();
}

await browser.close();
metrics.errors = errors;
fs.writeFileSync(path.join(OUT, 'after-metrics.json'), JSON.stringify(metrics, null, 2));
console.log(JSON.stringify(metrics, null, 2));
