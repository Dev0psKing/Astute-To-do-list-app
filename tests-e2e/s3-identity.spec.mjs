// S3: identity hierarchy, overflow, densities, approval badge+drawer (T-I1..I4, T-R1 partial).
import { launchBrowser, newAppContext, login, openBoard, cardIdByText, findBoard, api, makeChecks } from './harness.mjs';

const { check, finish } = makeChecks();
const browser = await launchBrowser();
try {
  const ctx = await newAppContext(browser, );
  const page = await ctx.newPage();
  await login(page, 'alice@e2e.local');
  const board = await findBoard(page, 'HarnessBoard');
  await openBoard(page, board.id);

  const manyId = await cardIdByText(page, 'Many owners');
  const many = await page.evaluate((id) => {
    const c = document.querySelector(`.card[data-card-id="${id}"]`);
    return {
      avatars: c.querySelectorAll('.card-assignees .card-assignee:not(.avatar-more)').length,
      badge: c.querySelector('.avatar-more')?.textContent.trim() || null,
      aria: c.getAttribute('aria-label') || '',
    };
  }, manyId);
  check('T-I2 cap 3 + "+2" badge on 5 assignees', many.avatars === 3 && many.badge === '+2', JSON.stringify(many).slice(0, 160));
  check('T-I2/IDENT-5 aria lists all five assignees', ['alice', 'bob', 'carol', 'dave', 'erin'].every((n) => many.aria.includes(n)), many.aria.slice(0, 180));

  const legacyId = await cardIdByText(page, 'Legacy no identity');
  const legacy = await page.evaluate((id) => {
    const c = document.querySelector(`.card[data-card-id="${id}"]`);
    return {
      text: c.querySelector('.card-meta')?.textContent || '',
      aria: c.getAttribute('aria-label') || '',
      avatars: c.querySelectorAll('.card-assignees .card-assignee').length,
    };
  }, legacyId);
  // Target design: absence is not rendered on the card face, but the
  // accessible name still reports "Unassigned." and no avatar is faked.
  check('T-I1/T-I3 legacy hides Unassigned on face, keeps aria, no avatar', !/Unassigned/.test(legacy.text) && /Unassigned/.test(legacy.aria) && legacy.avatars === 0, legacy.text.trim().slice(0, 80));

  const creatorId = await cardIdByText(page, 'Creator only card');
  const creatorOnly = await page.evaluate((id) => {
    const c = document.querySelector(`.card[data-card-id="${id}"]`);
    return { avatars: c.querySelectorAll('.card-assignees .card-assignee').length, aria: c.getAttribute('aria-label') || '' };
  }, creatorId);
  check('T-I1 creator-only shows creator + Created by aria', creatorOnly.avatars >= 1 && /Created by:/.test(creatorOnly.aria), creatorOnly.aria.slice(0, 150));

  // Approval badges on cards
  const approvedId = await cardIdByText(page, 'Approved card');
  const awaitingId = await cardIdByText(page, 'Awaiting card');
  const approvedBadge = await page.evaluate((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.textContent.includes('Approved') === true, approvedId);
  const awaitingBadge = await page.evaluate((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.textContent.includes('Awaiting approval') === true, awaitingId);
  check('approval badges render (Approved / Awaiting approval)', approvedBadge && awaitingBadge);

  // Drawer approval section + action
  await page.click(`.card[data-card-id="${awaitingId}"] .card-title`);
  await page.waitForSelector('#card-drawer.open', { timeout: 10000 });
  const hasApprovalSection = (await page.locator('[data-approval-status="approved"]').count()) === 1;
  check('drawer approval controls present on review board', hasApprovalSection);
  await page.click('[data-approval-status="approved"]');
  await page.waitForTimeout(1200);
  const badgeAfter = await page.evaluate((id) => document.querySelector(`.card[data-card-id="${id}"]`)?.textContent.includes('Approved') === true, awaitingId);
  check('drawer Approve updates card badge', badgeAfter);
  await page.keyboard.press('Escape');

  // Personal compact density: 3 assignees -> 1 avatar + "+2"
  const personal = await findBoard(page, 'PersonalBoard');
  await openBoard(page, personal.id);
  await page.waitForTimeout(1500);
  const pid = await cardIdByText(page, 'Personal multi');
  const compact = await page.evaluate((id) => {
    const c = document.querySelector(`.card[data-card-id="${id}"]`);
    return {
      avatars: c.querySelectorAll('.card-assignees .card-assignee:not(.avatar-more)').length,
      badge: c.querySelector('.avatar-more')?.textContent.trim() || null,
    };
  }, pid);
  check('T-I4 personal compact density (1 avatar + badge)', compact.avatars === 1 && compact.badge === '+2', JSON.stringify(compact));
} finally {
  await browser.close();
}
process.exit(finish('S3_IDENTITY') ? 0 : 1);
