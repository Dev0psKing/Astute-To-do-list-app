// S7: preset UI (Layer 5) — creation selector + board-menu preset/review
// toggles. Owner reclassifies, review follows preset availability, and a
// viewer has no path to either control. Backend contracts are pinned in
// tasks/tests_layer2.py + tests_layer5.py.
import { launchBrowser, newAppContext, login, openBoard, findBoard, api, makeChecks } from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();

async function createBoardViaUI(page, name, preset) {
  await page.click('#new-board-btn');
  await page.fill('#new-board-input', name);
  await page.selectOption('#new-board-preset', preset);
  await page.click('#new-board-form button[type="submit"]');
  await page.waitForFunction(
    (n) => document.querySelector('#board-title')?.textContent === n,
    name, { timeout: 15000 },
  );
}

async function boardViaAPI(page, name) {
  const res = await api(page, 'GET', '/api/boards/');
  const summary = (res.data.boards || []).find((b) => b.name === name);
  if (!summary) return null;
  const detail = await api(page, 'GET', `/api/boards/${summary.id}/`);
  return detail.data.board;
}

try {
  const ctxA = await newAppContext(browser);
  const A = await ctxA.newPage();
  await login(A, 'alice@e2e.local');

  // Creation selector: Personal.
  await createBoardViaUI(A, 'L5 Personal', 'personal');
  const personal = await boardViaAPI(A, 'L5 Personal');
  check('creation selector creates a Personal board (review off)',
    personal?.preset_type === 'personal' && personal?.review_enabled === false,
    JSON.stringify({ preset: personal?.preset_type, review: personal?.review_enabled }));

  // Creation selector: Team (explicit).
  await createBoardViaUI(A, 'L5 Team', 'team');
  const team = await boardViaAPI(A, 'L5 Team');
  check('creation selector creates a Team board (review off by default)',
    team?.preset_type === 'team' && team?.review_enabled === false,
    JSON.stringify({ preset: team?.preset_type, review: team?.review_enabled }));

  // Board menu as owner: preset + review actions visible with live labels.
  await A.click('#board-menu summary');
  const presetLabel = await A.locator('#board-preset-action').textContent();
  const reviewLabel = await A.locator('#board-review-action').textContent();
  check('owner board menu shows preset + review actions',
    presetLabel.includes('Make personal board') && reviewLabel.includes('Turn review on'),
    `${presetLabel} / ${reviewLabel}`);

  // Turn review on via the menu.
  await A.click('#board-review-action');
  let reviewed = null;
  try {
    await A.waitForFunction(async (id) => {
      const res = await fetch(`/api/boards/${id}/`);
      const data = await res.json().catch(() => ({}));
      return data.board?.review_enabled === true;
    }, team.id, { timeout: 12000 });
    reviewed = await boardViaAPI(A, 'L5 Team');
  } catch { reviewed = null; }
  check('review toggle enables review on a team board', reviewed?.review_enabled === true);

  // Reclassify to Personal via the menu: review forced off, action hidden.
  await A.click('#board-menu summary');
  await A.click('#board-preset-action');
  let flipped = null;
  try {
    await A.waitForFunction(async (id) => {
      const res = await fetch(`/api/boards/${id}/`);
      const data = await res.json().catch(() => ({}));
      return data.board?.preset_type === 'personal';
    }, team.id, { timeout: 12000 });
    flipped = await boardViaAPI(A, 'L5 Team');
  } catch { flipped = null; }
  const reviewHidden = await A.evaluate(() =>
    document.querySelector('#board-review-action')?.classList.contains('hidden') === true);
  check('preset flip to Personal forces review off and hides the review action',
    flipped?.preset_type === 'personal' && flipped?.review_enabled === false && reviewHidden,
    JSON.stringify({ preset: flipped?.preset_type, review: flipped?.review_enabled, reviewHidden }));

  // Flip back to Team: review action returns (still off until enabled).
  await A.click('#board-menu summary');
  const backLabel = await A.locator('#board-preset-action').textContent();
  await A.click('#board-preset-action');
  let back = null;
  try {
    await A.waitForFunction(async (id) => {
      const res = await fetch(`/api/boards/${id}/`);
      const data = await res.json().catch(() => ({}));
      return data.board?.preset_type === 'team';
    }, team.id, { timeout: 12000 });
    back = await boardViaAPI(A, 'L5 Team');
  } catch { back = null; }
  const reviewVisible = await A.evaluate(() =>
    document.querySelector('#board-review-action')?.classList.contains('hidden') === false);
  check('preset flip back to Team restores the review action',
    backLabel.includes('Make team board') && back?.preset_type === 'team' && reviewVisible);

  // Viewer: manage-only board actions hidden in the … menu; API 403.
  const ctxB = await newAppContext(browser);
  const B = await ctxB.newPage();
  await login(B, 'bob@e2e.local');
  const harness = await findBoard(B, 'HarnessBoard');
  await openBoard(B, harness.id);
  const actionsHidden = await B.evaluate(() =>
    ['#board-preset-action', '#board-review-action', '#board-rename-action', '#board-archive-action']
      .every((sel) => document.querySelector(sel)?.classList.contains('hidden') === true));
  const denied = await api(B, 'PATCH', `/api/boards/${harness.id}/`, { preset_type: 'personal' });
  check('viewer has no preset/review path (manage actions hidden, API 403)',
    actionsHidden && denied.status === 403,
    `actionsHidden=${actionsHidden} patch=${denied.status}`);
} finally {
  await browser.close();
}
process.exit(finish('S7_PRESET') ? 0 : 1);
