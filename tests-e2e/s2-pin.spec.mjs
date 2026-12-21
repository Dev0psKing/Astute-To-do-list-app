// S2: pin isolation/persistence/revocation (T-P1..P9 subset; T-P7/P8 in s2b notes).
import { BASE, launchBrowser, newAppContext, login, openBoard, cardIdByText, findBoard, api, makeChecks } from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();
try {
  const ctxA1 = await newAppContext(browser, );
  const A1 = await ctxA1.newPage();
  await login(A1, 'alice@e2e.local');
  const board = await findBoard(A1, 'HarnessBoard');
  const BID = board.id;
  await openBoard(A1, BID);
  const harnessId = await cardIdByText(A1, 'Harness card');
  const creatorId = await cardIdByText(A1, 'Creator only card');
  const sync0 = await api(A1, 'GET', `/api/boards/${BID}/sync/?rev=0`);
  const rev0 = sync0.data.revision;
  check('setup sync readable', typeof rev0 === 'number', 'rev=' + rev0);
  await A1.waitForSelector(`[data-pin-card="${harnessId}"]`, { timeout: 15000 });

  // Deterministic baseline: earlier specs (S1) may have pinned these cards.
  await api(A1, 'POST', `/api/boards/${BID}/pins/`, { item_id: harnessId, pinned: false });
  await api(A1, 'POST', `/api/boards/${BID}/pins/`, { item_id: creatorId, pinned: false });
  await A1.waitForTimeout(500);
  // Let A1's next sync tick converge its DOM with the server baseline
  // (a stale is-pinned class from a previous spec would linger until then).
  try {
    await A1.waitForFunction((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.classList.contains('is-pinned') !== true, creatorId, { timeout: 9000 });
  } catch { /* T-P1 click below still disambiguates via aria-pressed */ }

  // T-P1 + T-P9 (persistence across contexts)
  await A1.locator(`.card[data-card-id="${harnessId}"]`).hover();
  await A1.click(`[data-pin-card="${harnessId}"]`);
  await A1.waitForFunction((id) => document.querySelector(`[data-pin-card="${id}"]`)?.getAttribute('aria-pressed') === 'true', harnessId, { timeout: 10000 });
  const ctxA2 = await newAppContext(browser, );
  const A2 = await ctxA2.newPage();
  await login(A2, 'alice@e2e.local');
  await openBoard(A2, BID);
  let propagated = false;
  try {
    await A2.waitForFunction((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.classList.contains('is-pinned') === true, harnessId, { timeout: 9000 });
    propagated = true;
  } catch { propagated = false; }
  check('T-P1 propagation to second context within one poll (no reload)', propagated);

  // T-P2 zero revision bump
  const sA = await api(A1, 'GET', `/api/boards/${BID}/sync/?rev=${rev0}`);
  check('T-P2 zero revision bump from pin', sA.data.changed === false && sA.data.revision === rev0, `now=${sA.data.revision} pinv=${sA.data.pin_version}`);

  // T-P3 other-user isolation
  const ctxB = await newAppContext(browser, );
  const B = await ctxB.newPage();
  await login(B, 'bob@e2e.local');
  await openBoard(B, BID);
  const bobSees = await B.evaluate((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.classList.contains('is-pinned') === true, harnessId);
  check('T-P3 bob does not see alice pin', bobSees === false);

  // T-P4 mid-edit deferral
  const manyId = await cardIdByText(A1, 'Many owners');
  await A1.click(`.card[data-card-id="${manyId}"] .card-title`);
  await A1.waitForSelector('#card-drawer.open', { timeout: 10000 });
  // Establish a real editing state (drawerIsEditing: focus inside drawer).
  await A1.evaluate(() => {
    const t = document.querySelector('#card-title-input') || document.querySelector('#card-drawer textarea');
    t?.focus();
  });
  await A1.waitForTimeout(300);
  const titleBefore = await A1.evaluate(() => document.querySelector('#drawer-title, #card-drawer textarea')?.value ?? null);
  await A2.locator(`.card[data-card-id="${creatorId}"]`).hover();
  await A2.click(`[data-pin-card="${creatorId}"]`);
  await A2.waitForFunction((id) => document.querySelector(`[data-pin-card="${id}"]`)?.getAttribute('aria-pressed') === 'true', creatorId, { timeout: 10000 });
  await A1.waitForTimeout(5200);
  const stillOpen = (await A1.locator('#card-drawer.open').count()) === 1;
  const titleAfter = await A1.evaluate(() => document.querySelector('#drawer-title, #card-drawer textarea')?.value ?? null);
  const appliedEarly = await A1.evaluate((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.classList.contains('is-pinned') === true, creatorId);
  const focusInfo = await A1.evaluate(() => {
    const a = document.activeElement;
    return a ? `${a.tagName}#${a.id || ''}.${(a.className || '').toString().split(' ')[0]}` : 'none';
  });
  check('T-P4 drawer and draft untouched, pin deferred while editing', stillOpen && titleBefore === titleAfter && appliedEarly === false,
    JSON.stringify({ stillOpen, titleBefore, titleAfter, appliedEarly, focusInfo }).slice(0, 220));
  await A1.keyboard.press('Escape');
  let appliedAfter = false;
  try {
    await A1.waitForFunction((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.classList.contains('is-pinned') === true, creatorId, { timeout: 9000 });
    appliedAfter = true;
  } catch { appliedAfter = false; }
  check('T-P4 deferred pin applies after drawer closes', appliedAfter);

  // T-P5 idempotent replay (absolute-state sequence)
  const post = (pinned) => api(A1, 'POST', `/api/boards/${BID}/pins/`, { item_id: harnessId, pinned });
  const seq = [];
  for (const pinned of [false, true, true, false, false]) {
    const r = await post(pinned);
    seq.push({ pinned, changed: r.data.changed, v: r.data.pin_version });
  }
  const idem = seq[1].changed === true && seq[2].changed === false && seq[2].v === seq[1].v && seq[3].changed === true && seq[4].changed === false && seq[4].v === seq[3].v;
  check('T-P5 absolute replay idempotent', idem, JSON.stringify(seq));

  // T-P7 unauthenticated
  const ctxAnon = await newAppContext(browser, );
  const AN = await ctxAnon.newPage();
  await AN.goto(BASE + '/accounts/login/', { waitUntil: 'domcontentloaded' });
  const anon = await AN.evaluate(async (bid) => {
    const res = await fetch(`/api/boards/${bid}/pins/`, { credentials: 'same-origin' });
    const text = await res.text();
    return { status: res.status, url: res.url, hasPins: text.includes('"pins"') };
  }, BID);
  check('T-P7 unauthenticated pin fetch rejected (redirect to login, no pin data)',
    !anon.hasPins && (anon.url.includes('/accounts/login/') || anon.status >= 400),
    JSON.stringify(anon).slice(0, 160));

  // T-P6 revocation (bob pins, alice removes, bob 404s)
  const bobPin = await api(B, 'POST', `/api/boards/${BID}/pins/`, { item_id: creatorId, pinned: true });
  const members = await api(A1, 'GET', `/api/boards/${BID}/`);
  const bobMember = (members.data.board.members || []).find((m) => m.email === 'bob@e2e.local');
  const del = await api(A1, 'DELETE', `/api/boards/${BID}/members/${bobMember.user_id}/`);
  const bobAfter = await api(B, 'GET', `/api/boards/${BID}/pins/`);
  check('T-P6 revocation purges (pins 404 after removal)', bobPin.status === 200 && del.status === 200 && bobAfter.status === 404, `del=${del.status} after=${bobAfter.status}`);

  // T-P9 persistence: fresh context, same user still sees alice pins (Harness unpinned by replay seq; Creator still pinned from A2)
  const ctxA3 = await newAppContext(browser, );
  const A3 = await ctxA3.newPage();
  await login(A3, 'alice@e2e.local');
  await openBoard(A3, BID);
  const persisted = await A3.evaluate((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.classList.contains('is-pinned') === true, creatorId);
  const persistedDetail = await api(A3, 'GET', `/api/boards/${BID}/pins/`);
  check('T-P9 pins persist across fresh login/context', persisted === true,
    `apiPins=${JSON.stringify(persistedDetail.data).slice(0, 160)}`);
} finally {
  await browser.close();
}
process.exit(finish('S2_PIN') ? 0 : 1);
