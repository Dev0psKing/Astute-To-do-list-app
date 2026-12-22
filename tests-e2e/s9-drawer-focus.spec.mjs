// S9 (Phase 5): drawer open/close focus restoration to the originating board card.
// Phase 0 baseline contract: closeDrawer restores focus to the element focused
// before opening (lastFocused), falling back to the current card node when the
// board repainted the card while the drawer was open.
import { launchBrowser, newAppContext, login, openBoard, cardIdByText, findBoard, makeChecks } from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();
try {
  const ctx = await newAppContext(browser);
  const page = await ctx.newPage();
  await login(page, 'alice@e2e.local');
  const board = await findBoard(page, 'HarnessBoard');
  await openBoard(page, board.id);
  const cardId = await cardIdByText(page, 'Harness card');

  async function openFromFocusedCard() {
    await page.evaluate((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.focus(), cardId);
    const focused = await page.evaluate((id) => document.activeElement?.dataset?.cardId === id, cardId);
    check('originating card takes keyboard focus', focused);
    await page.click(`.card[data-card-id="${cardId}"] [data-card-action="edit"]`);
    await page.waitForSelector('#card-drawer.open', { timeout: 10000 });
    await page.waitForTimeout(400);
    const inside = await page.evaluate(() => document.querySelector('#card-drawer')?.contains(document.activeElement));
    check('drawer receives focus on open', inside === true);
  }
  async function assertRestored(label) {
    await page.waitForTimeout(500);
    const state = await page.evaluate((id) => ({
      cardId: document.activeElement?.dataset?.cardId || null,
      drawerOpen: document.querySelector('#card-drawer')?.classList.contains('open'),
    }), cardId);
    check(label, state.cardId === cardId && state.drawerOpen === false, JSON.stringify(state));
  }

  await openFromFocusedCard();
  await page.keyboard.press('Escape');
  await assertRestored('Escape close restores focus to originating card');

  await openFromFocusedCard();
  await page.click('[data-close-drawer]');
  await assertRestored('Close-button close restores focus to originating card');

  await openFromFocusedCard();
  await page.click('[data-card-priority="1"]');
  await page.waitForTimeout(900);
  await page.keyboard.press('Escape');
  await assertRestored('After priority update, Escape restores focus to originating card');
} finally {
  await browser.close();
}
process.exit(finish('S9_DRAWER_FOCUS') ? 0 : 1);
