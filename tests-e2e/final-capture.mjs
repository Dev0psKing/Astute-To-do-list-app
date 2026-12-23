// Visual-match before/after capture (throwaway). Usage: node tests-e2e/final-capture.mjs before|after
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser, newAppContext, login, findBoard, BASE } from './harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const label = process.argv[2] || 'before';
const outDir = path.join(process.env.TEMP || '/tmp', `astute-final-${label}-shots`);
fs.mkdirSync(outDir, { recursive: true });
const dbPath = path.join(root, 'tests-e2e', 'e2e.sqlite3');
const python = path.join(root, '.venv', 'Scripts', 'python.exe');
const env = {
  ...process.env,
  DATABASE_URL: `sqlite:///${dbPath.replaceAll('\\', '/')}`,
  DEBUG: 'True',
  SECRET_KEY: 'e2e-harness',
  ALLOWED_HOSTS: '127.0.0.1,localhost',
  EMAIL_BACKEND: 'django.core.mail.backends.console.EmailBackend',
  RESEND_API_KEY: '',
};
function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited ${r.status}`);
}
async function waitForPort(url, timeoutMs = 30000) {
  const t = Date.now();
  while (Date.now() - t < timeoutMs) {
    try {
      const res = await fetch(url, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('no server');
}

const evidence = { label, outDir, widths: {}, shots: [] };
let server = null;
try {
  fs.rmSync(dbPath, { force: true });
  run(python, ['-B', 'manage.py', 'migrate', '--run-syncdb', '--verbosity=0']);
  run(python, ['-B', 'tests-e2e/seed.py']);
  if (fs.existsSync(path.join(root, 'tests-e2e', 'p6-extra-seed.py'))) {
    run(python, ['-B', 'tests-e2e/p6-extra-seed.py']);
  }
  server = spawn(python, ['-B', 'manage.py', 'runserver', '127.0.0.1:8765', '--noreload'], {
    cwd: root, env, stdio: 'ignore',
  });
  await waitForPort(BASE + '/accounts/login/');
  const browser = await launchBrowser();
  for (const w of [1600, 1280, 768, 375, 320]) {
    const h = w <= 375 ? 812 : 800;
    const ctx = await newAppContext(browser, { viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    await login(page, 'alice@e2e.local');
    const board = await findBoard(page, 'HarnessBoard');
    const item = page.locator(`[data-board-id="${board.id}"]`).first();
    const isCurrent = await item.getAttribute('aria-current').catch(() => null);
    if (isCurrent !== 'true') {
      try { await item.click({ timeout: 5000 }); } catch { await item.evaluate((el) => el.click()); }
    }
    await page.waitForSelector('.card', { timeout: 20000 });
    await page.waitForTimeout(750);

    const measure = () => page.evaluate(() => {
      const cs = (el, props) => {
        if (!el) return null;
        const s = getComputedStyle(el);
        const o = {};
        for (const p of props) o[p] = s.getPropertyValue(p);
        const r = el.getBoundingClientRect();
        o.rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        return o;
      };
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
      };
      const cols = [...document.querySelectorAll('.column[data-stage]')].map((el) => ({
        stage: el.dataset.stage,
        bg: getComputedStyle(el).backgroundColor,
        border: getComputedStyle(el).borderColor,
        rect: rect(el),
      }));
      const card = document.querySelector('.column[data-stage="todo"] .card');
      const pill = document.querySelector('.card-tag.prio-label');
      const actions = [...document.querySelectorAll('.board-actions > *:not(.hidden)')].map((el) => ({
        tag: el.tagName.toLowerCase(),
        id: el.id || null,
        cls: el.className?.baseVal ?? el.className,
        rect: rect(el),
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      }));
      const headMain = document.querySelector('.board-head-main');
      const titleBlock = document.querySelector('.board-title-block');
      const toggle = document.querySelector('#board-view-toggle');
      const toggleBtns = toggle ? [...toggle.querySelectorAll('button')].map((b) => ({
        text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'), rect: rect(b),
        bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color,
      })) : null;
      return {
        innerWidth, scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        boardView: document.querySelector('#board')?.dataset.view || null,
        columns: cols,
        columnDefaultBg: (() => { const el = document.querySelector('.column:not([data-stage])'); return el ? getComputedStyle(el).backgroundColor : null; })(),
        card: cs(card, ['background-color', 'box-shadow', 'padding', 'border-radius', 'border-color']),
        pill: cs(pill, ['background-color', 'color', 'font-weight', 'font-size', 'padding', 'border-radius']),
        pillText: pill ? pill.textContent.trim() : null,
        h1: cs(document.querySelector('#board-title'), ['font-size', 'line-height', 'font-weight', 'font-family']),
        colH2: cs(document.querySelector('.column-head h2'), ['font-size', 'line-height', 'font-weight', 'font-family', 'color']),
        searchBox: cs(document.querySelector('.search-box'), ['max-width', 'flex-grow', 'flex-basis', 'margin-left', 'margin-right']),
        cardTitle: cs(document.querySelector('.card-title'), ['font-size', 'line-height', 'font-weight']),
        cardMeta: cs(document.querySelector('.card-meta'), ['gap', 'margin-top', 'min-height', 'line-height']),
        cardsGap: cs(document.querySelector('.cards'), ['gap']),
        newCardBtn: { ...cs(document.querySelector('#new-card-btn'), ['background-color', 'color', 'height', 'border-radius', 'font-size', 'font-weight']), text: document.querySelector('#new-card-btn')?.textContent.trim() },
        shareBtn: cs(document.querySelector('#share-board-btn'), ['background-color', 'border-color', 'height', 'border-radius']),
        viewToggle: toggle ? { ...cs(toggle, ['background-color', 'border-color', 'border-radius', 'height', 'padding']), hidden: toggle.classList.contains('hidden'), buttons: toggleBtns } : null,
        headMain: { rect: rect(headMain), display: headMain ? getComputedStyle(headMain).display : null, wrap: headMain ? getComputedStyle(headMain).flexWrap : null },
        titleBlock: rect(titleBlock),
        boardActions: { rect: rect(document.querySelector('.board-actions')), items: actions },
        toolbar: rect(document.querySelector('.board-toolbar')),
        boardHeaderH: rect(document.querySelector('.board-header'))?.h,
        topbarH: rect(document.querySelector('.topbar'))?.h,
        board: cs(document.querySelector('#board'), ['display', 'flex-direction', 'gap', 'height']),
      };
    });

    evidence.widths[w] = { kanban: await measure() };
    const shot = `${label}-${w}.png`;
    await page.screenshot({ path: path.join(outDir, shot) });
    evidence.shots.push(shot);

    if (w === 1280) {
      await page.locator('.column[data-stage="todo"] .card').first().hover();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(outDir, `${label}-1280-hover.png`) });
      evidence.shots.push(`${label}-1280-hover.png`);
      evidence.widths[w].hoverShadow = await page.evaluate(() => getComputedStyle(document.querySelector('.column[data-stage="todo"] .card')).boxShadow);
      await page.evaluate(() => document.querySelector('.column[data-stage="todo"] .card')?.focus());
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(outDir, `${label}-1280-focus.png`) });
      evidence.shots.push(`${label}-1280-focus.png`);
      await page.locator('.column[data-stage="todo"] .column-menu>summary').first().click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(outDir, `${label}-1280-colmenu.png`) });
      evidence.shots.push(`${label}-1280-colmenu.png`);
      await page.keyboard.press('Escape');
      await page.locator('#board-menu summary').click();
      await page.waitForTimeout(300);
      await page.locator('[data-filter="open"]').click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(outDir, `${label}-1280-filter.png`) });
      evidence.shots.push(`${label}-1280-filter.png`);
      await page.locator('[data-filter="all"]').click();
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
      await page.evaluate(() => document.querySelectorAll('#board-menu[open], .column-menu[open]').forEach((d) => d.removeAttribute('open')));
      await page.waitForTimeout(200);
    }

    // List view (only when the toggle exists, i.e. after implementation).
    const hasToggle = await page.locator('#board-view-toggle').count();
    if (hasToggle && [1280, 768, 375].includes(w)) {
      const listBtn = page.locator('#board-view-toggle [data-board-view="list"]');
      if (await listBtn.isVisible()) {
        await listBtn.click();
        await page.waitForTimeout(600);
        evidence.widths[w].list = await measure();
        const listShot = `${label}-${w}-list.png`;
        await page.screenshot({ path: path.join(outDir, listShot) });
        evidence.shots.push(listShot);
        const kanbanBtn = page.locator('#board-view-toggle [data-board-view="kanban"]');
        await kanbanBtn.click();
        await page.waitForTimeout(500);
      }
    }
    await ctx.close();
  }
  await browser.close();
} finally {
  if (server) server.kill();
  await new Promise((r) => setTimeout(r, 800));
  fs.writeFileSync(path.join(outDir, 'evidence.json'), JSON.stringify(evidence, null, 2));
  for (let i = 0; i < 6; i++) {
    try { fs.rmSync(dbPath, { force: true }); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
}
console.log('CAPTURE_OK', outDir);
for (const [w, v] of Object.entries(evidence.widths)) {
  console.log(w, 'overflow', v.kanban.overflow, 'headerH', v.kanban.boardHeaderH, 'toggle', !!v.kanban.viewToggle, 'newBtn', v.kanban.newCardBtn?.text, 'listOverflow', v.list?.overflow);
}
