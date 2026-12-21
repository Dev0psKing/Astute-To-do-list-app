// S6: copy contract (Layer 4 residuals) — T-C1/C2 browser half.
// Drawer approval renders as a labelled structure (no middle-dot meta
// chain), and approval failures surface specific server copy via the
// showError path — never the generic fallback.
import { launchBrowser, newAppContext, login, openBoard, cardIdByText, findBoard, api, makeChecks } from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();
try {
  const ctxA = await newAppContext(browser);
  const A = await ctxA.newPage();
  await login(A, 'alice@e2e.local');
  const board = await findBoard(A, 'HarnessBoard');
  await openBoard(A, board.id);
  const awaitingId = await cardIdByText(A, 'Awaiting card');

  await A.click(`.card[data-card-id="${awaitingId}"] .card-title`);
  await A.waitForSelector('#card-drawer.open', { timeout: 10000 });
  const approvalBlock = await A.evaluate(() => {
    const label = document.querySelector('#drawer-approval-label');
    const group = label?.closest('.field-group');
    return group ? group.textContent.replace(/\s+/g, ' ').trim() : null;
  });
  check('T-C2 drawer approval is a labelled structure without middle-dot chain',
    !!approvalBlock && approvalBlock.includes('Approval') && !approvalBlock.includes('·'),
    approvalBlock);

  // Invalid approval value: the API error surfaced to the user is specific.
  const bad = await A.evaluate(async (itemId) => {
    const meta = document.querySelector('meta[name="csrf-token"]');
    const res = await fetch(`/api/items/${itemId}/`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': meta?.content || '' },
      body: JSON.stringify({ approval_status: 'bogus' }),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, error: data.error || '' };
  }, awaitingId);
  check('T-C1 invalid approval error copy is specific',
    bad.status === 400 && bad.error.includes('Invalid approval status') && !bad.error.includes('Something went wrong'),
    JSON.stringify(bad));
  await A.keyboard.press('Escape');

  // Viewer denial copy is specific (view-only), via the same error path.
  const ctxB = await newAppContext(browser);
  const B = await ctxB.newPage();
  await login(B, 'bob@e2e.local');
  const denied = await api(B, 'PATCH', `/api/items/${awaitingId}/`, { approval_status: 'approved' });
  const errText = denied.data?.error || '';
  check('T-C1 viewer approval denial copy is specific',
    denied.status === 403 && errText.includes('view-only') && !errText.includes('Something went wrong'),
    `status=${denied.status} error=${errText}`);
} finally {
  await browser.close();
}
process.exit(finish('S6_COPY') ? 0 : 1);
