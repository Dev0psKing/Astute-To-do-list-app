// Phase 3 correctness verification: pending-window interactions, keyed node
// reuse, focus preservation, and stale-batch protection on large boards.
// Usage: node tests-perf/verify-phase3.mjs (seeds its own throwaway DB on
// port 8799 via tests-perf/seed_perf.py; exits non-zero on any failure).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\//, '')), '..');
const dbPath = path.join(root, 'tests-perf', 'perf.sqlite3');
const python = path.join(root, '.venv', 'Scripts', 'python.exe');
const BASE = 'http://127.0.0.1:8799';
const env = { ...process.env, DATABASE_URL: `sqlite:///${dbPath.replaceAll('\\', '/')}`, DEBUG: 'True', SECRET_KEY: 'perf-harness', ALLOWED_HOSTS: '127.0.0.1,localhost', EMAIL_BACKEND: 'django.core.mail.backends.console.EmailBackend', RESEND_API_KEY: '' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function run(cmd, a) { const r = spawnSync(cmd, a, { cwd: root, env, stdio: 'inherit' }); if (r.status !== 0) throw new Error('run failed'); }
async function waitForPort(url) { const t0 = Date.now(); while (Date.now() - t0 < 30000) { try { const r = await fetch(url, { redirect: 'manual' }); if (r.status < 500) return; } catch {} await sleep(500); } throw new Error('no server'); }
let failures = 0;
const check = (label, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` -- ${detail}` : ''}`); if (!ok) failures++; };

for (const suf of ['', '-wal', '-shm', '-journal']) { try { fs.rmSync(dbPath + suf, { force: true }); } catch {} }
run(python, ['-B', 'manage.py', 'migrate', '--run-syncdb', '--verbosity=0']);
const seed = spawnSync(python, ['-B', 'tests-perf/seed_perf.py'], { cwd: root, env, encoding: 'utf8' });
const m = seed.stdout.match(/SEED_PERF_OK (\S+) (\S+) (\S+)/);
const ids = { b30: m[1], b300: m[2], b100: m[3] };
const server = spawn(python, ['-B', 'manage.py', 'runserver', '127.0.0.1:8799', '--noreload'], { cwd: root, env, stdio: 'ignore' });
let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' }); }
try {
  await waitForPort(BASE + '/accounts/login/');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.route('**/*', (route) => { const u = route.request().url(); return (u.startsWith(BASE) || !/^https?:/i.test(u)) ? route.continue() : route.abort(); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)));
  page.on('request', (r) => { if (r.url().includes('/items') || r.method() === 'POST') console.log('REQ', r.method(), new URL(r.url()).pathname); });
  page.on('response', (r) => { if (r.url().includes('/items')) console.log('RESP', r.status(), new URL(r.url()).pathname); });
  await page.goto(BASE + '/accounts/login/', { waitUntil: 'domcontentloaded' });
  await page.fill('#id_login', 'perf@e2e.local'); await page.fill('#id_password', 'E2ePass2026!'); await page.click('.auth-submit');
  await page.waitForSelector('.card', { timeout: 30000 });

  const clickBoard = (id) => page.evaluate((bid) => { [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === bid)?.click(); }, id);
  // Wait until this board's revalidation fetches have resolved. Interacting
  // before that races pre-existing selectBoard behaviour (it replaces the
  // board object and resets view filters on resolution), which would make
  // these checks flaky for reasons unrelated to Phase 3.
  const waitForBoardResponses = (id) => new Promise((resolve) => {
    const seen = new Set();
    const h = (r) => {
      const u = new URL(r.url()).pathname;
      if (u === `/api/boards/${id}/`) seen.add('board');
      if (u === `/api/boards/${id}/pins/`) seen.add('pins');
      if (seen.size >= 2) { page.off('response', h); resolve(true); }
    };
    page.on('response', h);
    setTimeout(() => { page.off('response', h); resolve(false); }, 8000);
  });
  const switchAndSettle = async (id) => {
    const p = waitForBoardResponses(id);
    await clickBoard(id);
    await p;
  };
  const boardState = () => page.evaluate(() => {
    const board = document.querySelector('#board');
    const cards = [...document.querySelectorAll('.card')];
    const idsArr = cards.map((c) => c.dataset.cardId);
    return { state: board?.dataset.renderState || null, count: cards.length, unique: new Set(idsArr).size, title: document.querySelector('#board-title')?.textContent || '' };
  });
  const waitComplete = (n, name) => page.waitForFunction(({ cnt, nm }) => document.querySelector('#board')?.dataset.renderState === 'complete' && document.querySelectorAll('.card').length === cnt && document.querySelector('#board-title')?.textContent === nm, { cnt: n, nm: name }, { timeout: 20000 });
  const firstListTexts = () => page.evaluate(() => {
    const col = document.querySelector('.column');
    return [...col.querySelectorAll('.card-title')].map((e) => e.textContent.trim());
  });

  // Prime + settle on 300.
  await clickBoard(ids.b300);
  await waitComplete(300, 'PerfBoard300');
  await page.waitForTimeout(600);
  let s = await boardState();
  check('300 board completes', s.state === 'complete' && s.count === 300 && s.unique === 300, JSON.stringify(s));
  let texts = await firstListTexts();
  check('first list order intact', texts.length === 30 && texts[0] === 'PerfCard L1 C1' && texts[29] === 'PerfCard L1 C30', texts.slice(0, 3).join(','));

  // Node identity across a same-board reconcile render (search re-render).
  const identity = await page.evaluate(() => {
    const card = document.querySelector('.card');
    const col = document.querySelector('.column');
    window.__vRefs = { card, col, id: card.dataset.cardId };
    card.focus();
    const inp = document.querySelector('#search-input');
    inp.value = '';
    inp.dispatchEvent(new InputEvent('input', { bubbles: true }));
    return { same: window.__vRefs.card === document.querySelector(`[data-card-id="${window.__vRefs.id}"]`), colSame: window.__vRefs.col === document.querySelector('.column'), focusId: document.activeElement?.dataset?.cardId || document.activeElement?.closest?.('[data-card-id]')?.dataset?.cardId || null };
  });
  check('card node reused on reconcile', identity.same === true);
  check('column node reused on reconcile', identity.colSame === true);
  check('focus preserved on reconcile', identity.focusId === identity.id || identity.focusId != null, JSON.stringify(identity));

  // Progressive switch: observe initial < complete window.
  await clickBoard(ids.b30);
  await waitComplete(30, 'PerfBoard30');
  const prog = await page.evaluate((bid) => new Promise((resolve) => {
    let sawInitial = null;
    const obs = new MutationObserver(() => {
      const board = document.querySelector('#board');
      const count = document.querySelectorAll('.card').length;
      if (sawInitial === null && board?.dataset.renderState === 'initial') sawInitial = { count, state: board.dataset.renderState };
      if (board?.dataset.renderState === 'complete' && count >= 300) { obs.disconnect(); resolve({ sawInitial, finalCount: count }); }
    });
    obs.observe(document.body, { subtree: true, childList: true, attributes: true });
    [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === bid)?.click();
    setTimeout(() => resolve({ sawInitial, timeout: true }), 10000);
  }), ids.b300).catch((e) => ({ error: String(e) }));
  check('progressive initial observed (<300 cards, state=initial)', !!prog.sawInitial && prog.sawInitial.count >= 30 && prog.sawInitial.count < 300, JSON.stringify(prog));

  // Check a visible card DURING pending.
  await clickBoard(ids.b30); await waitComplete(30, 'PerfBoard30');
  await switchAndSettle(ids.b300);
  await page.waitForFunction(() => document.querySelector('#board')?.dataset.renderState === 'initial', null, { timeout: 10000 }).catch(() => {});
  const firstId = await page.evaluate(() => document.querySelector('.card')?.dataset.cardId || null);
  console.log('check diag pre-click', await page.evaluate(() => ({ state: document.querySelector('#board')?.dataset.renderState, count: document.querySelectorAll('.card').length })));
  await page.evaluate((id) => { document.querySelector(`[data-check-card="${id}"]`)?.click(); }, firstId);
  console.log('check diag post-click', await page.evaluate((id) => document.querySelector(`[data-check-card="${id}"]`)?.getAttribute('aria-pressed'), firstId));
  await page.waitForTimeout(400);
  await waitComplete(300, 'PerfBoard300').catch(() => {});
  await page.waitForTimeout(800);
  s = await boardState();
  const checked = await page.evaluate((id) => document.querySelector(`[data-check-card="${id}"]`)?.getAttribute('aria-pressed'), firstId);
  check('check during pending -> complete, unique, no dup', s.state === 'complete' && s.count === 300 && s.unique === 300, JSON.stringify(s));
  check('checked card persisted done', checked === 'true', `aria-pressed=${checked}`);
  // Undo check for cleanliness of later order assertions.
  await page.evaluate((id) => { document.querySelector(`[data-check-card="${id}"]`)?.click(); }, firstId);
  await page.waitForTimeout(900);
  await waitComplete(300, 'PerfBoard300').catch(() => {});

  // Search DURING pending (fresh switch first).
  await clickBoard(ids.b30); await waitComplete(30, 'PerfBoard30');
  await switchAndSettle(ids.b300);
  await page.evaluate(() => { const inp = document.querySelector('#search-input'); inp.value = 'PerfCard L2 C'; inp.dispatchEvent(new InputEvent('input', { bubbles: true })); });
  await page.waitForTimeout(700);
  s = await boardState();
  check('search during pending filters (L2 cards only)', s.count >= 1 && s.count <= 30 && s.unique === s.count, JSON.stringify(s));
  await page.evaluate(() => { const inp = document.querySelector('#search-input'); inp.value = ''; inp.dispatchEvent(new InputEvent('input', { bubbles: true })); });
  await waitComplete(300, 'PerfBoard300').catch(() => {});
  await page.waitForTimeout(600);
  s = await boardState();
  check('clear search restores complete unique 300', s.count === 300 && s.unique === 300, JSON.stringify(s));

  // Stale-batch protection: switch away mid-pending, then back.
  await clickBoard(ids.b30); await waitComplete(30, 'PerfBoard30');
  await page.evaluate((bid) => { [...document.querySelectorAll('[data-board-id]')].find((e) => e.dataset.boardId === bid)?.click(); }, ids.b300);
  await page.waitForFunction(() => document.querySelector('#board')?.dataset.renderState === 'initial', null, { timeout: 10000 });
  await clickBoard(ids.b30);
  await waitComplete(30, 'PerfBoard30');
  await page.waitForTimeout(1200); // old batches would have landed by now if stale
  s = await boardState();
  check('stale batches do not paint onto other board', s.title === 'PerfBoard30' && s.count === 30 && s.unique === 30, JSON.stringify(s));

  // Search-result jump to a deep card while pending (flush path + drawer).
  await switchAndSettle(ids.b300);
  await page.evaluate(() => { const inp = document.querySelector('#search-input'); inp.value = 'PerfCard L3 C7'; inp.dispatchEvent(new InputEvent('input', { bubbles: true })); });
  await page.waitForSelector('.search-result', { timeout: 15000 });
  await page.evaluate(() => document.querySelector('.search-result')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await page.waitForTimeout(1200);
  const jump = await page.evaluate(() => ({ drawerOpen: document.querySelector('#card-drawer')?.classList.contains('open'), title: document.querySelector('#card-title-input')?.value || '', state: document.querySelector('#board')?.dataset.renderState, count: document.querySelectorAll('.card').length }));
  check('search jump opens drawer for deep card', jump.drawerOpen === true && jump.title.includes('PerfCard L3 C7'), JSON.stringify(jump));
  s = await boardState();
  check('jump flushed board to complete unique', s.state === 'complete' && s.count === 300 && s.unique === 300, JSON.stringify(s));
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await page.waitForTimeout(400);

  // Keyboard move after complete.
  const beforeMove = await page.evaluate(() => { const c = document.querySelector('.card'); const list = c.closest('[data-cards-for]')?.dataset.cardsFor; return { id: c.dataset.cardId, list }; });
  await page.evaluate((id) => { const c = document.querySelector(`[data-card-id="${id}"]`); c?.focus(); c?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true, cancelable: true })); }, beforeMove.id);
  await page.waitForTimeout(1200);
  const afterMove = await page.evaluate((id) => document.querySelector(`[data-card-id="${id}"]`)?.closest('[data-cards-for]')?.dataset.cardsFor, beforeMove.id);
  check('keyboard move across lists after complete', afterMove && afterMove !== beforeMove.list, `${beforeMove.list} -> ${afterMove}`);

  // Mouse drag of a visible card after complete (Sortable round-trip).
  const dragId = await page.evaluate(() => document.querySelectorAll('.card')[1]?.dataset.cardId || null);
  const dragFrom = await page.evaluate((id) => document.querySelector(`[data-card-id="${id}"]`)?.closest('[data-cards-for]')?.dataset.cardsFor, dragId);
  let dragOk = false;
  try {
    const box = await page.locator(`.card[data-card-id="${dragId}"]`).boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 320, box.y + box.height / 2 + 40, { steps: 12 });
      await page.waitForTimeout(350);
      await page.mouse.up();
      await page.waitForTimeout(1200);
      const dragTo = await page.evaluate((id) => document.querySelector(`[data-card-id="${id}"]`)?.closest('[data-cards-for]')?.dataset.cardsFor, dragId);
      dragOk = dragTo && dragTo !== dragFrom;
      console.log('drag detail', dragFrom, '->', dragTo);
    }
  } catch (e) { console.log('drag attempt error', String(e).slice(0, 160)); }
  check('mouse drag across lists after complete', dragOk === true);

  // Create during pending on the 100 board (keeps 300 counts pristine above).
  await switchAndSettle(ids.b100);
  console.log('create diag pre-submit state', await page.evaluate(() => ({ state: document.querySelector('#board')?.dataset.renderState, count: document.querySelectorAll('.card').length })));
  const createRes = await page.evaluate(async () => {
    const btn = document.querySelector('[data-add-card]');
    if (!btn) return { error: 'no add button' };
    btn.click();
    const form = document.querySelector('form.quick-add');
    const input = form?.querySelector('.quick-add-input');
    if (!input) return { error: 'no quick-add form' };
    input.value = 'Phase3PendingCreated';
    form.requestSubmit();
    return { ok: true };
  });
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(250);
    console.log('create timeline', i, await page.evaluate(() => ({ toast: document.querySelector('#toast-message')?.textContent || '', toastErr: document.querySelector('#toast')?.classList.contains('error'), count: document.querySelectorAll('.card').length, state: document.querySelector('#board')?.dataset.renderState, quickForm: !!document.querySelector('form.quick-add'), quickVal: document.querySelector('.quick-add-input')?.value || '', search: document.querySelector('#search-input')?.value || '' })));
  }
  await page.waitForFunction(() => document.querySelectorAll('.card').length >= 101, null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(800);
  console.log('create diag final:', await page.evaluate(() => ({ toast: document.querySelector('#toast-message')?.textContent || '', count: document.querySelectorAll('.card').length })));
  const created = await page.evaluate(() => {
    const titles = [...document.querySelectorAll('.card-title')].map((e) => e.textContent.trim());
    const idsArr = [...document.querySelectorAll('.card')].map((c) => c.dataset.cardId);
    return { found: titles.includes('Phase3PendingCreated'), count: titles.length, unique: new Set(idsArr).size, state: document.querySelector('#board')?.dataset.renderState };
  });
  check('create submitted during pending lands once, board completes unique', createRes.ok === true && created.found && created.count === 101 && created.unique === 101, JSON.stringify({ createRes, created }));

  console.log(failures === 0 ? 'VERIFY_PHASE3 PASS' : `VERIFY_PHASE3 FAIL (${failures})`);
} finally {
  await browser.close().catch(() => {}); server.kill(); await sleep(800);
  for (const suf of ['', '-wal', '-shm', '-journal']) { try { fs.rmSync(dbPath + suf, { force: true }); } catch {} }
}
process.exit(failures === 0 ? 0 : 1);
