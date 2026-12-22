// S4: drag-and-drop, touch, keyboard (T-D1..D4 incl. hold-from-pin residual).
import { launchBrowser, newAppContext, login, openBoard, cardIdByText, findBoard, api, makeChecks } from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();
try {
  const ctx = await newAppContext(browser, );
  const page = await ctx.newPage();
  await login(page, 'alice@e2e.local');
  const board = await findBoard(page, 'HarnessBoard');
  const BID = board.id;
  await openBoard(page, BID);
  const harnessId = await cardIdByText(page, 'Harness card');
  const creatorId = await cardIdByText(page, 'Creator only card');

  // T-D4 keyboard move (Creator only -> Doing)
  await page.locator(`.card[data-card-id="${creatorId}"]`).focus();
  await page.keyboard.press('Control+ArrowRight');
  await page.waitForTimeout(1800);
  let data = await api(page, 'GET', `/api/boards/${BID}/`);
  let creatorList = (data.data.board.lists || []).find((l) => (l.items || []).some((i) => i.id === creatorId));
  check('T-D4 Ctrl+ArrowRight moves card to next list', creatorList?.title === 'Doing', creatorList?.title);

  // T-D1 mouse drag (Harness -> Doing)
  const dragCard = page.locator(`.card[data-card-id="${harnessId}"]`);
  await dragCard.scrollIntoViewIfNeeded();
  await dragCard.hover();
  const box = await dragCard.boundingBox();
  const target = await page.locator('.cards[data-cards-for]').nth(1).boundingBox();
  if (box && target) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(250);
    await page.mouse.move(target.x + 40, target.y + 30, { steps: 12 });
    await page.waitForTimeout(300);
    await page.mouse.up();
    await page.waitForTimeout(1800);
  }
  data = await api(page, 'GET', `/api/boards/${BID}/`);
  const harnessList = (data.data.board.lists || []).find((l) => (l.items || []).some((i) => i.id === harnessId));
  check('T-D1 mouse drag moves card across lists', harnessList?.title === 'Doing', harnessList?.title);

  // T-D3 drag lock under Priority sort: click sort twice (Manual->Priority), drag attempt must not move
  const beforeLock = await api(page, 'GET', `/api/boards/${BID}/`);
  const itemCountBefore = JSON.stringify((beforeLock.data.board.lists || []).map((l) => (l.items || []).map((i) => i.id)));
  await page.click('#board-menu summary');
  await page.click('#sort-priority-btn');
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape');
  const lockedCard = page.locator(`.card[data-card-id="${harnessId}"]`);
  await lockedCard.hover();
  const lb = await lockedCard.boundingBox();
  const tb = await page.locator('.cards[data-cards-for]').nth(0).boundingBox();
  if (lb && tb) {
    await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(200);
    await page.mouse.move(tb.x + 40, tb.y + 30, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(1200);
  }
  const afterLock = await api(page, 'GET', `/api/boards/${BID}/`);
  const itemCountAfter = JSON.stringify((afterLock.data.board.lists || []).map((l) => (l.items || []).map((i) => i.id)));
  check('T-D3 drag locked under non-Manual sort (order unchanged)', itemCountBefore === itemCountAfter);
  await page.click('#board-menu summary');
  await page.click('#sort-priority-btn'); // cycle back toward Manual (Due -> Manual needs 2 more in some builds; harmless)
  await page.click('#sort-priority-btn');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);

  // T-D2 touch: tap pin toggles without drawer; hold-drag attempt from pin button
  const ctxT = await newAppContext(browser, { hasTouch: true, viewport: { width: 900, height: 700 } });
  const T = await ctxT.newPage();
  await login(T, 'alice@e2e.local');
  await openBoard(T, BID);
  const pinT = T.locator(`.card[data-card-id="${harnessId}"] [data-pin-card]`);
  await pinT.scrollIntoViewIfNeeded();
  const beforePressed = await pinT.getAttribute('aria-pressed');
  await pinT.tap();
  await T.waitForTimeout(900);
  const afterPressed = await pinT.getAttribute('aria-pressed');
  const drawerOpen = await T.evaluate(() => !!document.querySelector('#card-drawer.open'));
  check('T-D2a touch tap pin toggles, no drawer', beforePressed !== afterPressed && drawerOpen === false, `${beforePressed}->${afterPressed} drawer=${drawerOpen}`);

  // Hold-drag starting ON the pin button via pointer events (Sortable delayOnTouchOnly).
  const holdResult = await T.evaluate(async (cardId) => {
    const card = document.querySelector(`.card[data-card-id="${cardId}"]`);
    const pin = card?.querySelector('[data-pin-card]');
    const targetList = document.querySelectorAll('.cards[data-cards-for]')[1];
    if (!card || !pin || !targetList) return 'missing-elements';
    const r = card.getBoundingClientRect();
    const t = targetList.getBoundingClientRect();
    const opts = (x, y) => ({ bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, pointerType: 'touch', isPrimary: true });
    const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
    pin.dispatchEvent(new PointerEvent('pointerdown', opts(x0, y0)));
    await new Promise((res) => setTimeout(res, 350));
    const dragging = document.body.classList.contains('is-dragging') || card.classList.contains('is-dragging');
    pin.dispatchEvent(new PointerEvent('pointerup', opts(x0, y0)));
    return dragging ? 'drag-started' : 'no-drag';
  }, harnessId);
  // Layer 3: drag must never initiate from the pin button (Sortable filter).
  check('T-D2b hold on pin button does not start a drag', holdResult === 'no-drag', holdResult);
  console.log(`INFO  T-D2b hold-from-pin outcome: ${holdResult}`);
} finally {
  await browser.close();
}
process.exit(finish('S4_DND') ? 0 : 1);
