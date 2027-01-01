// Offline workspace coverage: queue replay, reconnect sync, shared-device
// cleanup, expired-session retention, and storage failures during queue flush.
import {
  BASE,
  launchBrowser,
  newAppContext,
  login,
  openBoard,
  findBoard,
  api,
  makeChecks,
} from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();

async function savedBoardState(page, boardId) {
  return api(page, 'GET', `/api/boards/${boardId}/`);
}

async function waitForOfflineShell(page) {
  await page.waitForFunction(
    () => navigator.serviceWorker.controller
      && caches.keys().then((keys) => keys.includes('todo-shell-v21')),
    null,
    { timeout: 15000 },
  );
}

async function prepareAccountPage() {
  const context = await newAppContext(browser);
  const page = await context.newPage();
  await login(page, 'alice@e2e.local');
  await waitForOfflineShell(page);
  await page.waitForTimeout(500);
  const skipTour = page.locator('#onboarding-tour.is-open [data-tour-action="skip"]');
  if (await skipTour.isVisible().catch(() => false)) await skipTour.click();
  const board = await findBoard(page, 'HarnessBoard');
  await openBoard(page, board.id);
  const response = await savedBoardState(page, board.id);
  const list = response.data.board.lists.find((entry) => entry.can_edit && entry.items.length);
  const item = list.items.find((entry) => !entry.parent_id);
  await page.waitForFunction(
    () => Boolean(localStorage.getItem('astute-offline-cache-v1')),
    null,
    { timeout: 10000 },
  );
  return { context, page, board, list, item };
}

try {
  // Saved board, local edits, offline rendering and successful reconnect.
  {
    const { context, board, list, item } = await prepareAccountPage();
    const page = context.pages()[0];
    const offlineTaskName = `Offline edit ${Date.now()}`;
    const offlineCreatedName = `Offline create ${Date.now()}`;
    const offlineTaskColor = '#4FA886';
    const baselineCache = await page.evaluate(
      () => localStorage.getItem('astute-offline-cache-v1'),
    );

    await context.setOffline(true);
    await page.locator(`.card[data-card-id="${item.id}"]`).click();
    await page.locator(`#drawer-content [data-task-color="${offlineTaskColor}"]`).click();
    await page.waitForFunction(
      ({ itemId, color }) => {
        const queue = JSON.parse(localStorage.getItem('astute-offline-queue-v1') || '{}');
        return queue.entries?.some((entry) =>
          entry.kind === 'update'
          && entry.itemId === itemId
          && entry.payload.color === color
        );
      },
      { itemId: item.id, color: offlineTaskColor },
      { timeout: 10000 },
    );
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: board.name }).waitFor();

    const savedAtBefore = await page.locator('[data-offline-saved-at]').getAttribute('data-offline-saved-at');
    const taskMetaColumn = await page.locator('.task-meta').first().evaluate(
      (element) => getComputedStyle(element).gridColumnStart,
    );
    await page.waitForTimeout(1100);
    const taskName = page.locator(`[data-action="text"][data-item-id="${item.id}"]`);
    await taskName.fill(offlineTaskName);
    await taskName.press('Tab');
    const doneCheckbox = page.locator(`[data-action="done"][data-item-id="${item.id}"]`);
    await doneCheckbox.check();
    await page.locator(`.add-task[data-list-id="${list.id}"] input[name="text"]`).fill(offlineCreatedName);
    await page.locator(`.add-task[data-list-id="${list.id}"] button[type="submit"]`).click();

    const savedAtAfter = await page.locator('[data-offline-saved-at]').getAttribute('data-offline-saved-at');
    const queued = await page.evaluate(
      () => JSON.parse(localStorage.getItem('astute-offline-queue-v1') || '{}'),
    );
    check(
      'offline UI saves edits and refreshes its saved timestamp',
      savedAtBefore !== savedAtAfter && taskMetaColumn === '2',
      `timestampChanged=${savedAtBefore !== savedAtAfter}, taskMetaColumn=${taskMetaColumn}`,
    );
    check('offline edits and new tasks are queued', queued.entries?.length === 2);

    // Recreate a stale base snapshot so a fresh offline document must replay the durable queue.
    await page.evaluate((rawCache) => {
      localStorage.setItem('astute-offline-cache-v1', rawCache);
      localStorage.removeItem('astute-snapshot-v1');
    }, baselineCache);
    await page.goto(`${BASE}/static/offline.html`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: board.name }).waitFor();
    const replayed = await page.evaluate(({ itemId, editedName, createdName }) => ({
      edited: document.querySelector(`[data-action="text"][data-item-id="${itemId}"]`)?.value === editedName,
      done: document.querySelector(`[data-action="done"][data-item-id="${itemId}"]`)?.checked === true,
      created: [...document.querySelectorAll('[data-action="text"]')].some((input) => input.value === createdName),
    }), { itemId: item.id, editedName: offlineTaskName, createdName: offlineCreatedName });
    check(
      'queued edits and creates replay after an offline reload',
      replayed.edited && replayed.done && replayed.created,
      `url=${page.url()}, replay=${JSON.stringify(replayed)}, title=${await page.title()}`,
    );

    await context.setOffline(false);
    const syncRequests = [];
    const failedSyncRequests = [];
    const createResponsePromise = page.waitForResponse(
      (response) => response.request().method() === 'POST'
        && /\/api\/lists\/[^/]+\/items\/$/.test(response.url()),
      { timeout: 15000 },
    );
    page.on('request', (request) => {
      if (/\/api\/(?:items|lists)\//.test(request.url())) {
        syncRequests.push({ method: request.method(), url: request.url() });
      }
    });
    page.on('requestfailed', (request) => {
      if (/\/api\/(?:items|lists)\//.test(request.url())) {
        failedSyncRequests.push({ url: request.url(), failure: request.failure()?.errorText });
      }
    });
    page.on('response', async (response) => {
      if (/\/api\/(?:items|lists)\//.test(response.url())) {
        syncRequests.push({ url: response.url(), status: response.status() });
      }
    });
    await page.waitForSelector('#offline-sync-now', { timeout: 10000 });
    await page.locator('#offline-sync-now').click();
    await page.waitForURL(`${BASE}/`, { timeout: 15000 });
    await page.waitForFunction(
      () => Boolean(document.querySelector('#app')?.dataset.userId),
      null,
      { timeout: 15000 },
    );
    const createResponse = await createResponsePromise;
    await page.waitForFunction(
      async () => {
        const queue = JSON.parse(localStorage.getItem('astute-offline-queue-v1') || '{}');
        return !queue.entries?.length;
      },
      null,
      { timeout: 15000 },
    );
    const synced = await savedBoardState(page, board.id);
    const syncedList = synced.data.board.lists.find((entry) => entry.id === list.id);
    const syncedItem = syncedList.items.find((entry) => entry.id === item.id);
    check(
      'reconnect sync sends queued updates and creates once',
      syncedItem?.text === offlineTaskName
        && syncedItem?.is_done === true
        && syncedItem?.color === offlineTaskColor
        && syncedList.items.some((entry) => entry.text === offlineCreatedName)
        && createResponse.status() === 201,
      `synced=${JSON.stringify({ item: syncedItem, created: syncedList.items.find((entry) => entry.text === offlineCreatedName) })}, createStatus=${createResponse.status()}, queue=${JSON.stringify(await page.evaluate(() => localStorage.getItem('astute-offline-queue-v1')))}, requests=${JSON.stringify(syncRequests)}, failed=${JSON.stringify(failedSyncRequests)}`,
    );

    // Seed local artifacts as well as the real current-user marker, then turn
    // on shared-device mode through the same preferences UI a user sees.
    await page.evaluate((userId) => {
      localStorage.setItem('astute-offline-cache-v1', JSON.stringify({ userId }));
      localStorage.setItem('astute-snapshot-v1', JSON.stringify({ userId }));
      localStorage.setItem('astute-offline-queue-v1', JSON.stringify({ userId, entries: [] }));
    }, Number(await page.locator('#app').getAttribute('data-user-id')));
    await page.locator('#top-account-btn').click();
    await page.locator('#preferences-btn').click();
    await page.locator('#pref-shared-device').check();
    await page.locator('#preferences-save-btn').click();
    await page.waitForFunction(
      () => localStorage.getItem('astute-shared-device') === '1'
        && !localStorage.getItem('astute-offline-cache-v1')
        && !localStorage.getItem('astute-snapshot-v1')
        && !localStorage.getItem('astute-offline-queue-v1'),
      null,
      { timeout: 10000 },
    );
    check('shared-device preference clears offline boards and pending changes', true);
    await api(page, 'PATCH', '/api/me/preferences/', { shared_device: false });
    await context.close();
  }

  // An expired login must not cause pending changes to be treated as synced.
  {
    const { context, page, item } = await prepareAccountPage();
    const pendingName = `Session expired ${Date.now()}`;
    await context.setOffline(true);
    await page.goto(`${page.url().split('/').slice(0, 3).join('/')}/`, {
      waitUntil: 'domcontentloaded',
    });
    const taskName = page.locator(`[data-action="text"][data-item-id="${item.id}"]`);
    await taskName.fill(pendingName);
    await taskName.press('Tab');
    await context.clearCookies();
    await context.setOffline(false);
    await page.locator('#offline-sync-now').click();
    await page.waitForURL(/\/accounts\/login\//, { timeout: 15000 });
    const retained = await page.evaluate(
      () => JSON.parse(localStorage.getItem('astute-offline-queue-v1') || '{}').entries,
    );
    check(
      'expired session retains local changes instead of silently dropping them',
      retained?.length === 1 && retained[0].payload.text === pendingName,
    );
    await context.close();
  }

  // A failed localStorage write while rotating errored queue entries must
  // stop the flush loop instead of freezing the page.
  {
    const { context, page, item } = await prepareAccountPage();
    const userId = Number(await page.locator('#app').getAttribute('data-user-id'));
    await page.evaluate(({ userId, itemId }) => {
      localStorage.setItem('astute-offline-queue-v1', JSON.stringify({
        userId,
        entries: [
          { kind: 'update', itemId, payload: { text: 'blocked' }, queuedAt: new Date().toISOString(), error: 'needs attention' },
          { kind: 'update', itemId: crypto.randomUUID(), payload: { text: 'second' }, queuedAt: new Date().toISOString() },
        ],
      }));
    }, { userId, itemId: item.id });
    await page.addInitScript(() => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'astute-offline-queue-v1') throw new Error('simulated storage quota failure');
        return setItem.call(this, key, value);
      };
    });
    const taskPatchRequests = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && /\/api\/items\/[^/]+\/$/.test(request.url())) {
        taskPatchRequests.push(request.url());
      }
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#app', { timeout: 10000 });
    await page.waitForTimeout(250);
    const responsive = await page.evaluate(() => document.readyState === 'complete');
    check(
      'queue flush stops promptly when local storage cannot save rotation',
      responsive && taskPatchRequests.length === 0,
      `pageResponsive=${responsive}, taskPatchRequests=${taskPatchRequests.length}`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}

process.exit(finish('S11_OFFLINE') ? 0 : 1);
