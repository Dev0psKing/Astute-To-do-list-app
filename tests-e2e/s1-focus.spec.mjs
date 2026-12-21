// S1: focus retention (T-F1/F2/F3) - explicit pin branch in updateCardElement.
import { launchBrowser, newAppContext, login, openBoard, cardIdByText, findBoard, makeChecks } from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();
try {
  const ctx = await newAppContext(browser, );
  const page = await ctx.newPage();
  await login(page, 'alice@e2e.local');
  const board = await findBoard(page, 'HarnessBoard');
  await openBoard(page, board.id);
  const creatorId = await cardIdByText(page, 'Creator only card');

  // T-F1: Enter on focused pin toggles + focus restored to pin
  const pinLoc = page.locator(`.card[data-card-id="${creatorId}"] [data-pin-card]`);
  await pinLoc.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  const afterPin = await page.evaluate(() => {
    const a = document.activeElement;
    return a ? `${a.className}|${a.getAttribute('aria-pressed')}` : 'none';
  });
  check('T-F1 focus restored to pin after toggle', /pin-btn/.test(afterPin) && /\|(true|false)/.test(afterPin), afterPin);

  // T-F2: focus check, programmatic pin click -> focus back on check
  await page.locator(`.card[data-card-id="${creatorId}"] .card-check`).focus();
  await page.evaluate((id) => { document.querySelector(`[data-pin-card="${id}"]`)?.click(); }, creatorId);
  await page.waitForTimeout(900);
  const afterCheck = await page.evaluate(() => document.activeElement?.className || 'none');
  check('T-F2 focus restored to check after pin update', /card-check/.test(afterCheck), afterCheck);

  // T-F3: pin focus never lands on edit button
  const pinLoc2 = page.locator(`.card[data-card-id="${creatorId}"] [data-pin-card]`);
  await pinLoc2.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  const afterPin2 = await page.evaluate(() => document.activeElement?.className || 'none');
  check('T-F3 pin focus restores to pin, not edit', /pin-btn/.test(afterPin2) && !/card-action-btn/.test(afterPin2), afterPin2);
} finally {
  await browser.close();
}
process.exit(finish('S1_FOCUS') ? 0 : 1);
