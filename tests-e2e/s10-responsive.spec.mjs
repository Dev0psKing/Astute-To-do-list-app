// S10: responsive redesign acceptance - width matrix (overflow + band modes)
// and phone interactions (column chips, bottom tab bar, card
// drawer, completion). Screenshots land in %TEMP%/astute-s10-shots.
import { launchBrowser, newAppContext, login, findBoard, cardIdByText, makeChecks, api, BASE } from './harness.mjs';
import fs from 'node:fs';
import path from 'node:path';

const { check, finish } = makeChecks();
const outDir = path.join(process.env.TEMP || '/tmp', 'astute-s10-shots');
fs.mkdirSync(outDir, { recursive: true });

const browser = await launchBrowser();

async function openAt(w, h, touch = false) {
  const ctx = await newAppContext(browser, {
    viewport: { width: w, height: h },
    hasTouch: touch,
    isMobile: touch,
  });
  const page = await ctx.newPage();
  await login(page, 'alice@e2e.local');
  const board = await findBoard(page, 'HarnessBoard');
  const item = page.locator(`[data-board-id="${board.id}"]`).first();
  const cur = await item.getAttribute('aria-current').catch(() => null);
  if (cur !== 'true') {
    try { await item.click({ timeout: 5000 }); }
    catch { await item.evaluate((el) => el.click()); }
  }
  await page.waitForSelector('.card', { timeout: 20000 });
  await page.waitForTimeout(500);
  const skipTour = page.locator('#onboarding-tour.is-open [data-tour-action="skip"]');
  if (await skipTour.isVisible().catch(() => false)) await skipTour.click();
  return { ctx, page };
}

const measure = (page) => page.evaluate(() => {
  const vis = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0;
  };
  const sidebar = document.querySelector('#sidebar')?.getBoundingClientRect();
  return {
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    bottomNav: vis('#bottom-nav'),
    chips: vis('#column-chips'),
    chipsCount: document.querySelectorAll('[data-column-chip]').length,
    columnAdd: vis('#column-add-task'),
    fabVisible: vis('#new-card-btn'),
    dotsVisible: vis('#board-dots'),
    sidebarW: sidebar ? Math.round(sidebar.width) : 0,
    sidebarX: sidebar ? Math.round(sidebar.x) : -1,
    sidebarTransform: getComputedStyle(document.querySelector('#sidebar')).transform,
    topbarBg: getComputedStyle(document.querySelector('.content-top')).backgroundColor,
    slogan: vis('.topbar-slogan'),
    tabletPromo: vis('#tablet-promo'),
    tabletFab: vis('#tablet-fab'),
    boardScrollHeight: Math.round(document.querySelector('#board-scroll')?.getBoundingClientRect().height ?? 0),
    laneWidth: Math.round(document.querySelector('.board > .column')?.getBoundingClientRect().width ?? 0),
    cardTitleWidth: Math.round(document.querySelector('.board .card-title')?.getBoundingClientRect().width ?? 0),
    cardsClientHeight: document.querySelector('.board > .column .cards')?.clientHeight ?? 0,
    cardsScrollHeight: document.querySelector('.board > .column .cards')?.scrollHeight ?? 0,
    cardsOverflowY: getComputedStyle(document.querySelector('.board > .column .cards')).overflowY,
    toastBottom: Math.round(document.querySelector('#toast')?.getBoundingClientRect().bottom ?? 0),
    bottomNavTop: Math.round(document.querySelector('#bottom-nav')?.getBoundingClientRect().top ?? 0),
  };
});

try {
  // ── Width matrix: no horizontal overflow anywhere; band modes hold ──
  const widths = [320, 360, 375, 390, 414, 430, 600, 768, 820, 1024, 1280, 1440, 1920];
  for (const w of widths) {
    const h = w <= 430 ? 812 : w <= 820 ? 1024 : 800;
    const { ctx, page } = await openAt(w, h, w <= 820);
    const m = await measure(page);
    check(`w${w}: no horizontal page overflow`, !m.overflow);
    if (w <= 760) {
      check(`w${w}: bottom tab bar visible`, m.bottomNav);
      check(`w${w}: column chips visible with both lists`, m.chips && m.chipsCount === 2, `count=${m.chipsCount}`);
      if (w === 375) {
        check('w375: focused lane fills the usable width', m.laneWidth >= 340 && m.laneWidth <= 355, `lane=${m.laneWidth}`);
        check('w375: card title retains usable width', m.cardTitleWidth >= 100, `title=${m.cardTitleWidth}`);
        check('w375: active lane scrolls long card stacks internally',
          m.cardsOverflowY === 'auto' && m.cardsScrollHeight > m.cardsClientHeight,
          `content=${m.cardsScrollHeight}, viewport=${m.cardsClientHeight}, overflow=${m.cardsOverflowY}`);
      }
      check(`w${w}: duplicate add-task pill hidden`, !m.columnAdd);
      check(`w${w}: floating FAB retired`, !m.fabVisible);
      check(`w${w}: navy top bar`, m.topbarBg === 'rgb(9, 23, 39)', m.topbarBg);
      check(`w${w}: toast clears bottom navigation`, m.toastBottom <= m.bottomNavTop, `toast=${m.toastBottom}, nav=${m.bottomNavTop}`);
    } else {
      check(`w${w}: bottom tab bar hidden`, !m.bottomNav);
      check(`w${w}: chips hidden`, !m.chips);
      check(`w${w}: sidebar static at left edge`, m.sidebarX === 0 && m.sidebarW >= 64, `w=${m.sidebarW} x=${m.sidebarX}`);
      if (w <= 1100) {
        check(`w${w}: tablet promo + FAB visible`, m.tabletPromo && m.tabletFab);
        check(`w${w}: navy top bar`, m.topbarBg === 'rgb(9, 23, 39)', m.topbarBg);
      }
    }
    if (w === 1024) check('w1024: topbar slogan visible', m.slogan);
    if (w === 1280) {
      const secH = await page.evaluate(() => {
        const sec = document.querySelector('.sidebar .side-section');
        const promo = document.querySelector('.sidebar .side-promo');
        return {
          secH: sec ? Math.round(sec.getBoundingClientRect().height) : 0,
          promoDisplay: promo ? getComputedStyle(promo).display : null,
          footerGone: !document.querySelector('.side-user-summary'),
          accountInTopbar: !!document.querySelector('.content-top #top-user-menu'),
        };
      });
      check('w1280 short viewport: promo visible, section tall, account in topbar',
        secH.secH >= 180 && secH.promoDisplay !== 'none' && secH.footerGone && secH.accountInTopbar,
        JSON.stringify(secH));
    }
    if (w === 768) check('w768: icon rail width', m.sidebarW === 72, `w=${m.sidebarW}`);
    if (w === 1024) check('w1024: full sidebar width', m.sidebarW === 232, `w=${m.sidebarW}`);
    if (w === 1920) {
      check('w1920: lanes expand within a readable cap', m.laneWidth >= 460 && m.laneWidth <= 480, `lane=${m.laneWidth}`);
    }
    if (w === 1024) {
      check('w1024: lanes remain readable and horizontally scroll', m.laneWidth >= 260, `lane=${m.laneWidth}`);
      check('w1024: tablet toast clears promo area', m.toastBottom < 800 - 70, `toast=${m.toastBottom}`);
    }
    if (w === 1280) check('w1280: sidebar transform none (static)', m.sidebarTransform === 'none', m.sidebarTransform);
    if ([375, 768, 1024, 1280, 1920].includes(w)) {
      await page.screenshot({ path: path.join(outDir, `s10-${w}.png`) });
    }
    await ctx.close();
  }

  // ── Short landscape: avoid the portrait tablet shell ──
  for (const [w, h] of [[740, 360], [844, 390]]) {
    const { ctx, page } = await openAt(w, h, true);
    const m = await measure(page);
    check(`${w}x${h}: no horizontal page overflow`, !m.overflow);
    check(`${w}x${h}: board keeps a usable viewport`, m.boardScrollHeight >= 100, `height=${m.boardScrollHeight}`);
    check(`${w}x${h}: readable lane width`, m.laneWidth >= 280, `lane=${m.laneWidth}`);
    check(`${w}x${h}: promo and FAB do not crowd board`, !m.tabletPromo && !m.tabletFab);
    if (w <= 760) {
      check(`${w}x${h}: phone navigation remains visible`, m.bottomNav);
      check(`${w}x${h}: duplicate add-task pill hidden`, !m.columnAdd);
    } else {
      check(`${w}x${h}: tablet sidebar stays a drawer`, m.sidebarX < 0 && m.sidebarTransform !== 'none', `x=${m.sidebarX}, transform=${m.sidebarTransform}`);
    }
    await ctx.close();
  }

  // ── Tablet touch: dialogs and card actions stay above the sidebar ──
  {
    const { ctx, page } = await openAt(900, 800, true);
    await page.locator('#tablet-fab').tap();
    await page.waitForTimeout(300);
    const modal = await page.evaluate(() => {
      const rect = document.querySelector('#card-modal')?.getBoundingClientRect();
      const sidebar = document.querySelector('#sidebar')?.getBoundingClientRect();
      return {
        open: document.querySelector('#card-modal')?.classList.contains('open'),
        left: rect ? Math.round(rect.left) : -1,
        sidebarRight: sidebar ? Math.round(sidebar.right) : 0,
        modalZ: getComputedStyle(document.querySelector('#card-modal')).zIndex,
        overlayZ: getComputedStyle(document.querySelector('#modal-overlay')).zIndex,
        sidebarZ: getComputedStyle(document.querySelector('#sidebar')).zIndex,
      };
    });
    check('tablet composer: centered beside sidebar and above scrim',
      modal.open && modal.left >= modal.sidebarRight && Number(modal.modalZ) > Number(modal.overlayZ)
        && Number(modal.overlayZ) > Number(modal.sidebarZ),
      JSON.stringify(modal));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    await page.locator('.column .card').first().tap();
    await page.waitForTimeout(300);
    const drawer = await page.evaluate(() => {
      const rect = document.querySelector('#card-drawer')?.getBoundingClientRect();
      const sidebar = document.querySelector('#sidebar')?.getBoundingClientRect();
      return {
        open: document.querySelector('#card-drawer')?.classList.contains('open'),
        left: rect ? Math.round(rect.left) : -1,
        sidebarRight: sidebar ? Math.round(sidebar.right) : 0,
        drawerZ: getComputedStyle(document.querySelector('#card-drawer')).zIndex,
        overlayZ: getComputedStyle(document.querySelector('#drawer-overlay')).zIndex,
        sidebarZ: getComputedStyle(document.querySelector('#sidebar')).zIndex,
      };
    });
    check('tablet detail drawer: clears sidebar and sits above scrim',
      drawer.open && drawer.left >= drawer.sidebarRight && Number(drawer.drawerZ) > Number(drawer.overlayZ)
        && Number(drawer.overlayZ) > Number(drawer.sidebarZ),
      JSON.stringify(drawer));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    const menuButton = page.locator('.column .card-menu-btn').first();
    check('tablet card: touch action button meets 44px target',
      await menuButton.isVisible()
        && await menuButton.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width >= 44 && rect.height >= 44;
        }));
    check('tablet card: title retains readable width',
      await page.locator('.column .card').first().locator('.card-title')
        .evaluate((el) => el.getBoundingClientRect().width >= 100));
    await menuButton.tap();
    await page.waitForTimeout(200);
    check('tablet card: touch action menu discloses',
      await page.evaluate(() => {
        const card = document.querySelector('.column .card');
        return card.classList.contains('is-actions-open')
          && card.querySelector('[data-card-menu]')?.getAttribute('aria-expanded') === 'true';
      }));

    await page.locator('#board-menu > summary').tap();
    await page.locator('#activity-btn').tap();
    await page.waitForTimeout(300);
    check('modal opened from a menu closes the menu',
      await page.evaluate(() =>
        !document.querySelector('#board-menu')?.open
        && document.querySelector('#activity-modal')?.classList.contains('open')));
    await page.locator('#close-activity-btn').tap();
    await page.waitForTimeout(300);
    check('closing modal restores focus to its menu trigger',
      await page.evaluate(() => document.activeElement === document.querySelector('#board-menu > summary')));
    await ctx.close();
  }

  // ── Phone interactions (375px, touch) ──
  {
    const { ctx, page } = await openAt(375, 812, true);
    const shot = async (name) => page.screenshot({ path: path.join(outDir, name) });

    const moveCardId = await cardIdByText(page, 'Harness card');
    const moveCard = page.locator(`.card[data-card-id="${moveCardId}"]`);
    const sourceListId = await moveCard.evaluate((card) => card.closest('.column')?.dataset.listId);
    const targetListId = await page.locator('.board > .column[data-list-id]').evaluateAll(
      (columns, source) => columns.map((column) => column.dataset.listId).find((id) => id !== source),
      sourceListId,
    );
    await moveCard.locator('[data-card-menu]').tap();
    const moveSelect = moveCard.locator('[data-card-move]');
    await page.waitForFunction(
      (id) => {
        const card = document.querySelector(`.card[data-card-id="${id}"]`);
        return !!card && getComputedStyle(card).transform === 'none';
      },
      moveCardId,
    );
    const moveBox = await moveSelect.boundingBox();
    check('phone card menu exposes a labeled quick move control',
      await moveSelect.isVisible()
        && (await moveSelect.getAttribute('aria-label')) === 'Move Harness card to list');
    check('phone quick move control meets the 44px touch target',
      !!moveBox && moveBox.width >= 44 && moveBox.height >= 44,
      JSON.stringify(moveBox));
    const titleBox = await moveCard.locator('.card-title').boundingBox();
    check('phone quick move keeps the task title readable',
      !!titleBox && titleBox.width >= 100,
      JSON.stringify(titleBox));
    const waitForMove = (listId) => page.waitForFunction(
      ({ id, target }) => {
        const card = document.querySelector(`.card[data-card-id="${id}"]`);
        const select = card?.querySelector('[data-card-move]');
        return card?.closest('.column')?.dataset.listId === target
          && select && !select.disabled && select.value === ''
          && getComputedStyle(select.closest('.card-move-row')).display !== 'none';
      },
      { id: moveCardId, target: listId },
      { timeout: 10000 },
    );
    await moveSelect.selectOption(targetListId);
    await waitForMove(targetListId);
    check('quick move relocates the card without opening its editor',
      !(await page.locator('#card-drawer.open').count()));
    const movedSelect = page.locator(`[data-card-id="${moveCardId}"] [data-card-move]`);
    check('phone move picker stays focused and ready for another move',
      await movedSelect.isVisible()
        && await movedSelect.evaluate((el) => document.activeElement === el));
    await movedSelect.selectOption(sourceListId);
    await waitForMove(sourceListId);

    // Chip tap switches the visible column and syncs the active chip
    await page.locator('[data-column-chip="1"]').tap();
    await page.waitForFunction(
      () => document.querySelector('[data-column-chip="1"]')?.getAttribute('aria-current') === 'true',
      null, { timeout: 8000 },
    ).catch(() => {});
    await page.waitForTimeout(500);
    const afterChip = await page.evaluate(() => {
      const scroller = document.querySelector('#board-scroll').getBoundingClientRect();
      const col = document.querySelectorAll('.board > .column')[1].getBoundingClientRect();
      return {
        active: document.querySelector('[data-column-chip="1"]')?.getAttribute('aria-current'),
        inView: col.left >= scroller.left - 4 && col.left < scroller.right - 80,
      };
    });
    check('chip tap: Doing chip becomes active', afterChip.active === 'true');
    check('chip tap: Doing column scrolled into view', afterChip.inView, JSON.stringify(afterChip));

    // Back-swipe (programmatic scroll to start) resyncs the chip
    await page.evaluate(() => document.querySelector('#board-scroll').scrollTo({ left: 0 }));
    await page.waitForFunction(
      () => document.querySelector('[data-column-chip="0"]')?.getAttribute('aria-current') === 'true',
      null, { timeout: 8000 },
    ).catch(() => {});
    check('scroll back: first chip active again',
      await page.evaluate(() => document.querySelector('[data-column-chip="0"]')?.getAttribute('aria-current') === 'true'));

    check('phone board: duplicate add-task pill is hidden',
      await page.locator('#column-add-task').evaluate((el) => getComputedStyle(el).display === 'none'));

    // Bottom-nav + opens the full composer; Escape closes it
    await page.locator('#bottomnav-add').tap();
    await page.waitForTimeout(500);
    check('bottom-nav +: composer opens',
      await page.evaluate(() => !document.querySelector('#card-modal')?.classList.contains('hidden')));
    await shot('s10-375-composer.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // Bottom-nav Search expands search and focuses the input
    await page.locator('#bottomnav-search').tap();
    await page.waitForTimeout(500);
    const searchState = await page.evaluate(() => ({
      open: document.querySelector('.topbar')?.classList.contains('search-open'),
      focused: document.activeElement?.id === 'search-input',
      font: getComputedStyle(document.querySelector('#search-input')).fontSize,
    }));
    check('bottom-nav Search: expands + focuses input', searchState.open && searchState.focused, JSON.stringify(searchState));
    check('search input is 16px (no iOS zoom)', searchState.font === '16px', searchState.font);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // Bottom-nav Boards opens the drawer; Home closes it
    await page.locator('#bottomnav-boards').tap();
    await page.waitForTimeout(500);
    check('bottom-nav Boards: drawer opens',
      await page.evaluate(() => document.querySelector('#sidebar')?.classList.contains('open')));
    check('Boards opens as a panel, not the active destination',
      await page.evaluate(() =>
        document.querySelector('#bottomnav-home')?.getAttribute('aria-current') === 'page'
        && !document.querySelector('#bottomnav-boards')?.hasAttribute('aria-current')
        && document.querySelector('#bottomnav-boards')?.getAttribute('aria-expanded') === 'true'));
    await shot('s10-375-drawer.png');
    // The open drawer is modal (covers the tab bar); its close button is
    // the user path back, matching the native drawer pattern.
    await page.locator('#sidebar-close-btn').tap();
    await page.waitForTimeout(400);
    check('drawer close button: drawer closes',
      await page.evaluate(() => !document.querySelector('#sidebar')?.classList.contains('open')));
    check('closing Boards restores the board destination',
      await page.evaluate(() => document.querySelector('#bottomnav-home')?.getAttribute('aria-current') === 'page'));
    await page.locator('#bottomnav-home').tap();
    await page.waitForTimeout(300);
    check('bottom-nav Home: becomes active tab',
      await page.evaluate(() => document.querySelector('#bottomnav-home')?.classList.contains('is-active')));

    // Topbar avatar opens the account panel itself on phones (not the drawer)
    await page.locator('#top-account-btn').tap();
    await page.waitForTimeout(500);
    const accountState = await page.evaluate(() => {
      const panel = document.querySelector('#top-user-panel');
      const rect = panel?.getBoundingClientRect();
      return {
        open: document.querySelector('#top-user-menu')?.open === true,
        sidebarOpen: document.querySelector('#sidebar')?.classList.contains('open') === true,
        expanded: document.querySelector('#top-account-btn')?.getAttribute('aria-expanded'),
        panelVisible: rect
          ? rect.width > 0 && rect.height > 0 && rect.left >= -1 && rect.right <= window.innerWidth + 1
          : false,
        rect: rect
          ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height), right: Math.round(rect.right) }
          : null,
      };
    });
    check(
      'topbar account: panel opens without the drawer',
      accountState.open && !accountState.sidebarOpen && accountState.expanded === 'true',
      JSON.stringify(accountState),
    );
    check('topbar account: panel fits phone viewport', accountState.panelVisible, JSON.stringify(accountState));
    await shot('s10-375-account.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const accountClosed = await page.evaluate(() => ({
      open: document.querySelector('#top-user-menu')?.open === true,
      sidebarOpen: document.querySelector('#sidebar')?.classList.contains('open') === true,
    }));
    check(
      'topbar account: Escape closes panel and keeps drawer closed',
      !accountClosed.open && !accountClosed.sidebarOpen,
      JSON.stringify(accountClosed),
    );

    // Bottom-nav Boards owns the sidebar; More opens the account/actions panel
    await page.locator('#bottomnav-more').tap();
    await page.waitForTimeout(500);
    const moreState = await page.evaluate(() => ({
      drawer: document.querySelector('#sidebar')?.classList.contains('open') === true,
      menuOpen: document.querySelector('#top-user-menu')?.open === true,
      expanded: document.querySelector('#bottomnav-more')?.getAttribute('aria-expanded'),
    }));
    check(
      'bottom-nav More: account panel opens, sidebar stays closed',
      moreState.menuOpen && !moreState.drawer && moreState.expanded === 'true',
      JSON.stringify(moreState),
    );
    await shot('s10-375-more.png');
    await page.locator('#bottomnav-more').tap();
    await page.waitForTimeout(400);
    const moreClosed = await page.evaluate(() => ({
      menuOpen: document.querySelector('#top-user-menu')?.open === true,
      expanded: document.querySelector('#bottomnav-more')?.getAttribute('aria-expanded'),
    }));
    check(
      'bottom-nav More: second tap closes account panel',
      !moreClosed.menuOpen && moreClosed.expanded === 'false',
      JSON.stringify(moreClosed),
    );

    // Notifications panel is a full-width sheet below the app bar on phones
    await page.locator('#notifications-btn').tap();
    await page.waitForTimeout(500);
    const notifState = await page.evaluate(() => {
      const panel = document.querySelector('#notifications-panel');
      const rect = panel?.getBoundingClientRect();
      const style = panel ? getComputedStyle(panel) : null;
      return {
        open: panel?.classList.contains('open') === true,
        expanded: document.querySelector('#notifications-btn')?.getAttribute('aria-expanded'),
        position: style?.position,
        fits: rect
          ? rect.left >= 8
            && rect.right <= window.innerWidth - 8
            && rect.top >= 50
            && rect.bottom <= window.innerHeight
          : false,
        fullWidth: rect
          ? rect.left >= 8
            && rect.left <= 12
            && window.innerWidth - rect.right >= 8
            && window.innerWidth - rect.right <= 12
          : false,
        rect: rect
          ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height), right: Math.round(rect.right) }
          : null,
      };
    });
    check(
      'notifications: panel opens below topbar',
      notifState.open && notifState.expanded === 'true' && notifState.position === 'fixed',
      JSON.stringify(notifState),
    );
    check('notifications: panel fits phone viewport', notifState.fits, JSON.stringify(notifState));
    check('notifications: panel spans phone width', notifState.fullWidth, JSON.stringify(notifState));
    await shot('s10-375-notifications.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check(
      'notifications: Escape closes panel',
      await page.evaluate(() => !document.querySelector('#notifications-panel')?.classList.contains('open')),
    );

    // Card tap opens the full-screen detail; Escape returns to the board
    await page.locator('.column[data-stage="todo"] .card').first().tap();
    await page.waitForTimeout(700);
    check('card tap: detail drawer opens',
      await page.evaluate(() => document.querySelector('#card-drawer')?.classList.contains('open')));
    await shot('s10-375-carddrawer.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    check('detail close: back on board',
      await page.evaluate(() => !document.querySelector('#card-drawer')?.classList.contains('open')));

    // Checkbox tap completes the card (coordinate tap, as a finger lands).
    // Completion re-sorts the card to the list end, so track it by id.
    const box = page.locator('.column[data-stage="todo"] .card .card-check').first();
    const cardId = await box.evaluate((el) => el.closest('[data-card-id]')?.dataset.cardId);
    const before = await box.getAttribute('aria-pressed');
    const bb = await box.boundingBox();
    await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await page.waitForTimeout(900);
    const after = await page.locator(`[data-card-id="${cardId}"] .card-check`).getAttribute('aria-pressed');
    const diag = await page.evaluate(() => ({
      drawerOpen: document.querySelector('#card-drawer')?.classList.contains('open'),
      toast: document.querySelector('#toast-message')?.textContent ?? '',
    }));
    check('checkbox tap toggles completion', before !== after, `${before} -> ${after} ${JSON.stringify(diag)}`);

    // Card ⋮ discloses pin/edit actions on phones
    const menuBtn = page.locator('.column[data-stage="todo"] .card .card-menu-btn').first();
    const menuVisible = await menuBtn.isVisible();
    check('phone card: ⋮ menu button visible', menuVisible);
    await menuBtn.tap();
    await page.waitForTimeout(300);
    const actionsOpen = await page.evaluate(() => {
      const card = document.querySelector('.column[data-stage="todo"] .card');
      const actions = card.querySelector('.card-actions');
      return {
        openClass: card.classList.contains('is-actions-open'),
        expanded: card.querySelector('[data-card-menu]')?.getAttribute('aria-expanded'),
        actionsVisible: actions ? getComputedStyle(actions).opacity === '1' : false,
      };
    });
    check('phone card ⋮: actions disclose', actionsOpen.openClass && actionsOpen.expanded === 'true' && actionsOpen.actionsVisible, JSON.stringify(actionsOpen));
    await shot('s10-375-cardmenu.png');

    // List view (via the board menu, where the toggle lives on phones)
    // retires the switcher; Kanban restores it
    await page.locator('.board-actions .board-menu > summary').tap();
    await page.waitForTimeout(400);
    await page.locator('[data-board-view-menu="list"]').tap();
    await page.waitForTimeout(600);
    check('list view: switcher hidden',
      await page.evaluate(() => document.querySelector('#column-switcher')?.classList.contains('hidden')));
    await page.locator('.board-actions .board-menu > summary').tap();
    await page.waitForTimeout(400);
    await page.locator('[data-board-view-menu="kanban"]').tap();
    await page.waitForTimeout(600);
    check('kanban view: switcher back',
      await page.evaluate(() => !document.querySelector('#column-switcher')?.classList.contains('hidden')));

    // Overdue: set a past due date via the API, reload, meta + card line
    const overdueId = await page.evaluate(
      () => document.querySelector('.column[data-stage="todo"] .card')?.dataset.cardId,
    );
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const patched = await api(page, 'PATCH', `/api/items/${overdueId}/`, { due_date: yesterday });
    check('overdue setup: PATCH accepted', patched.status === 200, `status=${patched.status}`);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.card', { timeout: 20000 });
    await page.waitForTimeout(700);
    const overdueState = await page.evaluate(() => ({
      meta: document.querySelector('#board-meta')?.textContent.replace(/\s+/g, ' ').trim(),
      overdueTag: !!document.querySelector('.card-tag.due-over'),
      overdueColor: (() => {
        const el = document.querySelector('.column[data-stage="todo"] .card-tag.due-over');
        return el ? getComputedStyle(el).color : null;
      })(),
    }));
    check('overdue: meta shows "1 overdue"', /1 overdue/.test(overdueState.meta ?? ''), overdueState.meta);
    check('overdue: card tag is the red due-over style', overdueState.overdueTag && overdueState.overdueColor === 'rgb(163, 35, 40)', JSON.stringify(overdueState));
    await shot('s10-375-overdue.png');

    const taskCard = page.locator(`.card[data-card-id="${overdueId}"]`);
    const taskColorBefore = await taskCard.evaluate((el) => getComputedStyle(el).backgroundColor);
    await taskCard.tap();
    const taskColorButton = page.locator('#drawer-content [data-task-color="#4FA886"]');
    await taskColorButton.waitFor({ state: 'visible' });
    await shot('s10-375-task-color.png');
    const colorTarget = await taskColorButton.boundingBox();
    check('task color: palette target meets the 44px touch size',
      !!colorTarget && colorTarget.width >= 44 && colorTarget.height >= 44,
      JSON.stringify(colorTarget));
    await taskColorButton.tap();
    await page.waitForFunction(
      (id) => document.querySelector(`[data-card-id="${id}"]`)?.classList.contains('has-task-color'),
      overdueId,
    );
    const taskColorAfter = await page.locator(`.card[data-card-id="${overdueId}"]`)
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    check('task color: selecting a swatch visibly tints the card',
      taskColorAfter !== taskColorBefore, `${taskColorBefore} -> ${taskColorAfter}`);
    check('task color: selected swatch is announced',
      await taskColorButton.getAttribute('aria-pressed') === 'true');
    const boardId = await page.locator('[data-board-id][aria-current="true"]').getAttribute('data-board-id');
    await page.waitForFunction(async ({ boardId, itemId }) => {
      const response = await fetch(`/api/boards/${boardId}/`);
      const payload = await response.json();
      return payload.board?.lists.some((list) =>
        list.items.some((item) => item.id === itemId && item.color === '#4FA886')
      );
    }, { boardId, itemId: overdueId });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() =>
      !document.querySelector('#card-drawer')?.classList.contains('open')
    );

    const todoColumn = page.locator('.column[data-stage="todo"]');
    const todoListId = await todoColumn.getAttribute('data-list-id');
    const laneColorBefore = await todoColumn.evaluate((el) => getComputedStyle(el).backgroundColor);
    await todoColumn.locator('.column-menu > summary').tap();
    await page.locator(`[data-list-color="#E45858"][data-list-id="${todoListId}"]`).tap();
    const laneColorAfter = await todoColumn.evaluate((el) => getComputedStyle(el).backgroundColor);
    check('column color: selecting a swatch visibly tints the lane',
      laneColorAfter !== laneColorBefore, `${laneColorBefore} -> ${laneColorAfter}`);
    const boardSnapshot = await api(page, 'GET', `/api/boards/${boardId}/`);
    const savedColumn = boardSnapshot.data.board?.lists.find((list) => list.id === todoListId);
    check('column color: selected color persists',
      boardSnapshot.status === 200 && savedColumn?.color === '#E45858',
      JSON.stringify(savedColumn?.color));

    const boardHeaderBefore = await page.locator('.board-header')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    const boardScrollBefore = await page.locator('#board-scroll')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    await page.locator('#board-menu > summary').tap();
    await page.locator('[data-board-color="#5B8DEF"]').tap();
    await page.waitForFunction(() =>
      document.querySelector('.main')?.classList.contains('has-board-color')
    );
    const boardColorAfter = await page.evaluate(() => ({
      header: getComputedStyle(document.querySelector('.board-header')).backgroundColor,
      surface: getComputedStyle(document.querySelector('#board-scroll')).backgroundColor,
    }));
    check('board color: header and board surface both reflect the selection',
      boardColorAfter.header !== boardHeaderBefore && boardColorAfter.surface !== boardScrollBefore,
      JSON.stringify({ before: [boardHeaderBefore, boardScrollBefore], after: boardColorAfter }));
    const savedBoard = await api(page, 'GET', `/api/boards/${boardId}/`);
    check('board color: selected color persists',
      savedBoard.status === 200 && savedBoard.data.board.color === '#5B8DEF',
      JSON.stringify(savedBoard.data.board?.color));
    await ctx.close();
  }

  // ── Tablet rail: create-board form floats beside the rail ──
  {
    const { ctx, page } = await openAt(768, 1024, true);
    await page.locator('#new-board-btn').tap();
    await page.waitForTimeout(500);
    const form = await page.evaluate(() => {
      const el = document.querySelector('#new-board-wrap');
      const r = el?.getBoundingClientRect();
      return { shown: !!el && !el.classList.contains('hidden'), w: r ? Math.round(r.width) : 0, x: r ? Math.round(r.x) : -1 };
    });
    check('tablet rail: create-board form floats usable', form.shown && form.w >= 240 && form.x >= 72, JSON.stringify(form));
    await page.screenshot({ path: path.join(outDir, 's10-768-newboard.png') });
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelectorAll('#new-board-wrap').forEach((el) => el.classList.add('hidden')));

    // Promo banner dismisses (and stays dismissed via localStorage)
    await page.locator('#tablet-promo-close').tap();
    await page.waitForTimeout(300);
    check('tablet promo: dismiss hides banner',
      await page.evaluate(() => {
        const el = document.querySelector('#tablet-promo');
        return el.classList.contains('hidden') || getComputedStyle(el).display === 'none';
      }));
    await ctx.close();
  }
} finally {
  await browser.close();
}
process.exit(finish('S10_RESPONSIVE') ? 0 : 1);
