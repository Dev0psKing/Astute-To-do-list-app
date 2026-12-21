// S5: revocation UI behaviour (Layer 3) — T-P6 UI half.
// Bob (viewer) is viewing HarnessBoard with a pin marker when alice removes
// him. The next sync poll must confirm denial (404), purge the lost board's
// pin slice, and switch him to an accessible board. Temporary network
// failures are NOT treated as revocation: runSyncTick only calls
// handleLostBoardAccess on ApiError 404 and reschedules on other errors
// (controller.ts), which is code-verified rather than browser-simulated here.
import { launchBrowser, newAppContext, login, openBoard, cardIdByText, findBoard, api, makeChecks } from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();
try {
  const ctxA = await newAppContext(browser);
  const A = await ctxA.newPage();
  await login(A, 'alice@e2e.local');
  const board = await findBoard(A, 'HarnessBoard');
  const BID = board.id;

  // Ensure bob is a viewer member (S2 may have removed him in earlier runs
  // against a shared harness DB); idempotent on the server.
  await api(A, 'POST', `/api/boards/${BID}/members/`, { email: 'bob@e2e.local', role: 'viewer' });

  const ctxB = await newAppContext(browser);
  const B = await ctxB.newPage();
  await login(B, 'bob@e2e.local');
  await openBoard(B, BID);
  const harnessId = await cardIdByText(B, 'Harness card');

  // Bob pins the card: marker must render in his UI after the next sync
  // poll (SYNC_INTERVAL_MS is 10s, so allow two poll cycles).
  const bobPin = await api(B, 'POST', `/api/boards/${BID}/pins/`, { item_id: harnessId, pinned: true });
  let pinnedVisible = false;
  try {
    await B.waitForFunction(
      (id) => document.querySelector(`.card[data-card-id="${id}"]`)?.classList.contains('is-pinned') === true,
      harnessId, { timeout: 18000 },
    );
    pinnedVisible = true;
  } catch { pinnedVisible = false; }
  check('setup: bob pin marker rendered before revocation', pinnedVisible && bobPin.status === 200, `pinPost=${bobPin.status}`);

  // Alice removes bob while bob's page stays open on the board.
  const members = await api(A, 'GET', `/api/boards/${BID}/`);
  const bobMember = (members.data.board.members || []).find((m) => m.email === 'bob@e2e.local');
  const del = await api(A, 'DELETE', `/api/boards/${BID}/members/${bobMember.user_id}/`);
  check('setup: alice removes bob', del.status === 200, `del=${del.status}`);

  // Next poll(s): sync 404 -> lost-access handling switches bob off the board
  // and purges pin markers (no poll-count deadline imposed; generous timeout).
  let switched = false;
  try {
    await B.waitForFunction(
      (id) => !document.querySelector(`.card[data-card-id="${id}"]`),
      harnessId, { timeout: 25000 },
    );
    switched = true;
  } catch { switched = false; }
  const noMarkers = await B.evaluate(() => document.querySelectorAll('.card.is-pinned').length === 0);
  check('revocation: poll removes lost board and leaves no pin markers', switched && noMarkers);

  // Confirmed denial: protected reads and mutations are rejected.
  const getPins = await api(B, 'GET', `/api/boards/${BID}/pins/`);
  const postPin = await api(B, 'POST', `/api/boards/${BID}/pins/`, { item_id: harnessId, pinned: true });
  const sync = await api(B, 'GET', `/api/boards/${BID}/sync/?rev=0`);
  check('revocation: pins GET/POST and sync all 404', getPins.status === 404 && postPin.status === 404 && sync.status === 404,
    `get=${getPins.status} post=${postPin.status} sync=${sync.status}`);

  // Reload in a fresh context: the lost board is not offered again.
  const ctxB2 = await newAppContext(browser);
  const B2 = await ctxB2.newPage();
  await login(B2, 'bob@e2e.local');
  const again = await findBoard(B2, 'HarnessBoard');
  check('revocation: fresh login does not resurrect lost board', again === null);

  // Restore baseline membership for any later spec sharing this harness DB.
  await api(A, 'POST', `/api/boards/${BID}/members/`, { email: 'bob@e2e.local', role: 'viewer' });
} finally {
  await browser.close();
}
process.exit(finish('S5_REVOCATION') ? 0 : 1);
