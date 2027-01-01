import "./i18n";
import { api } from "./api";
import { initBoardView, renderBoard, renderPresence } from "./boardView";
import { bootstrap, onRender, refresh, requestRender, selectBoard, startSync, type RenderScope } from "./controller";
import {
  $,
  closeMenus,
  closeModal,
  esc,
  initDialogs,
  initToast,
  openModal,
  toast,
} from "./dom";
import { closeDrawer, initDrawer, renderDrawer } from "./drawer";
import { initFeatures, openWorkspaceModal } from "./features";
import { initFlags } from "./flags";
import { initInstallGuide } from "./installGuide";
import {
  initOnboarding,
  isOnboardingTourOpen,
  maybeStartOnboardingTour,
} from "./onboarding";
import { initCalendar } from "./calendar";
import { initTemplates } from "./templates";
import { initGuestLinks } from "./guestLinks";
import { initOwnership } from "./ownership";
import { closeNotificationsPanel, initNotifications } from "./notifications";
import {
  initOffline,
  persistOfflineState,
  scheduleSnapshotPersist,
  updateOfflineBanner,
} from "./offline";
import { initPalette, isPaletteOpen, closePalette, togglePalette } from "./palette";
import { initPreferences, loadPreferencesBeforeBootstrap } from "./preferences";
import { initModals } from "./modals";
import { closeSearch, initSearch } from "./search";
import { initStats, renderSidebar } from "./sidebar";
import { state } from "./state";
import { initTransfer } from "./transfer";
import { BoardVisibility } from "./types";

const ALL_RENDER_SCOPES: RenderScope[] = ["sidebar", "board", "drawer", "theme", "presence"];

function renderAll(scopes: RenderScope[] = ALL_RENDER_SCOPES): void {
  const requested = new Set(scopes);
  if (requested.has("sidebar")) renderSidebar();
  if (requested.has("board")) renderBoard();
  if (requested.has("drawer")) renderDrawer();
  if (requested.has("presence")) renderPresence();
}

function setBottomNavActive(id: string): void {
  document.querySelectorAll<HTMLElement>("#bottom-nav .bottom-nav-btn").forEach((btn) => {
    const on = btn.id === id;
    btn.classList.toggle("is-active", on);
    if (on) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
}

function getAccountMenu(): HTMLDetailsElement | null {
  return $("#top-user-menu") as HTMLDetailsElement | null;
}

function syncAccountMenuUi(): void {
  const open = getAccountMenu()?.open ?? false;
  $("#top-account-btn")?.setAttribute("aria-expanded", String(open));
  $("#bottomnav-more")?.setAttribute("aria-expanded", String(open));
}

function closeAccountMenu(): void {
  const menu = getAccountMenu();
  if (!menu?.open) return;
  menu.open = false;
  syncAccountMenuUi();
}

function syncSidebarToggle(): void {
  const menuBtn = $("#mobile-menu-btn");
  const toggleBtn = $("#sidebar-toggle-btn");
  const drawerOpen = $("#sidebar")?.classList.contains("open") ?? false;
  menuBtn?.setAttribute("aria-expanded", String(drawerOpen));
  $("#bottomnav-boards")?.setAttribute("aria-expanded", String(drawerOpen));
  const collapsed = document.documentElement.classList.contains("sidebar-collapsed");
  toggleBtn?.setAttribute("aria-expanded", String(!collapsed));
  toggleBtn?.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
  const tooltip = $(".sidebar-collapse-tooltip");
  if (tooltip) tooltip.textContent = collapsed ? "Expand sidebar" : "Collapse sidebar";
}

function openSidebar(): void {
  closeSearch();
  closeAccountMenu();
  $("#sidebar")?.classList.add("open");
  $("#sidebar-backdrop")?.classList.add("show");
  syncSidebarToggle();
  // Move focus into the drawer so keyboard and screen-reader users land
  // on the navigation they just opened, not behind the backdrop. Deferred
  // briefly: the drawer transitions from visibility:hidden, so focusing in
  // the same frame as the class change does not stick. Skipped if the user
  // has already moved focus on in the meantime.
  window.setTimeout(() => {
    if (!$("#sidebar")?.classList.contains("open")) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== $("#mobile-menu-btn")) return;
    $("#sidebar-close-btn")?.focus();
  }, 50);
}

function closeSidebar(restoreFocus = false): void {
  const sidebar = $("#sidebar");
  const wasOpen = sidebar?.classList.contains("open") ?? false;
  sidebar?.classList.remove("open");
  $("#sidebar-backdrop")?.classList.remove("show");
  closeAccountMenu();
  syncSidebarToggle();
  if (restoreFocus && wasOpen) {
    const active = document.activeElement as HTMLElement | null;
    if (active && sidebar?.contains(active)) {
      $("#mobile-menu-btn")?.focus();
    }
  }
}

function toggleDesktopSidebar(): void {
  const collapsed = document.documentElement.classList.toggle("sidebar-collapsed");
  try {
    localStorage.setItem("astute-sidebar-collapsed", collapsed ? "1" : "0");
  } catch {
    // Storage can be unavailable; the class still changes for this session.
  }
  syncSidebarToggle();
}

function openAnalytics(): void {
  const body = $("#analytics-modal-body");
  if (!body) return;
  const board = state.board;
  if (!board) {
    body.innerHTML = tHTML`<p class="modal-lead">Create a board from the sidebar, then your analytics will show up here.</p>`;
    openModal("analytics-modal");
    return;
  }
  const lists = board.lists;
  const cards = lists.reduce<typeof board.lists[number]["items"]>((all, list) => all.concat(list.items), []);
  const open = cards.filter((item) => !item.is_done).length;
  const done = cards.length - open;
  const prioCounts = [1, 2, 3].map((p) => cards.filter((item) => item.priority === p).length);
  const subtasks = cards.reduce((sum, item) => sum + item.subtasks.length, 0);
  const maxList = Math.max(1, ...lists.map((list) => list.items.length));
  const bar = (label: string, value: number, max: number): string =>
    tHTML`<div class="analytics-row"><span class="analytics-label">${esc(label)}</span><span class="analytics-bar"><i style="width:${max ? Math.round((value / max) * 100) : 0}%"></i></span><span class="analytics-value">${value}</span></div>`;
  body.innerHTML = tHTML`
    <div class="analytics-stats">
      <div class="analytics-stat"><strong>${cards.length}</strong><span>Total tasks</span></div>
      <div class="analytics-stat"><strong>${open}</strong><span>Open</span></div>
      <div class="analytics-stat"><strong>${done}</strong><span>Done</span></div>
    </div>
    <p class="analytics-subhead">Tasks by list</p>
    ${lists.map((list) => bar(list.title, list.items.length, maxList)).join("")}
    <p class="analytics-subhead">By priority</p>
    ${bar("High", prioCounts[0], Math.max(1, ...prioCounts))}
    ${bar("Medium", prioCounts[1], Math.max(1, ...prioCounts))}
    ${bar("Low", prioCounts[2], Math.max(1, ...prioCounts))}
    <p class="modal-note">${subtasks} subtasks across this board.</p>`;
  openModal("analytics-modal");
}

function setActiveNav(item: HTMLElement): void {
  document.querySelectorAll<HTMLElement>(".side-nav-item.is-active").forEach((node) => {
    node.classList.remove("is-active");
    node.removeAttribute("aria-current");
  });
  item.classList.add("is-active");
  item.setAttribute("aria-current", "page");
}

function syncMyTasksNav(): void {
  const btn = $("#nav-my-tasks");
  if (!btn) return;
  const on = state.myTasksActive;
  btn.classList.toggle("is-active", on);
  if (on) btn.setAttribute("aria-current", "page");
  else btn.removeAttribute("aria-current");
  btn.setAttribute("aria-pressed", String(on));
  const label = on
    ? "My Tasks: showing tasks assigned to you"
    : "My Tasks: show tasks assigned to you";
  btn.setAttribute("aria-label", label);
  btn.title = label;
  const status = $("#my-tasks-status");
  if (status) status.textContent = on ? "Showing tasks assigned to you" : "";
}

function clearMyTasksNav(): void {
  state.myTasksActive = false;
  syncMyTasksNav();
}

function initBoardsSidebar(): void {
  syncSidebarToggle();
  syncAccountMenuUi();
  syncMyTasksNav();
  $("#workspace-nav")?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const manage = target.closest<HTMLButtonElement>("[data-workspace-manage]");
    if (manage?.dataset.workspaceManage) {
      closeSidebar();
      void openWorkspaceModal(manage.dataset.workspaceManage);
      return;
    }
    const button = target.closest<HTMLButtonElement>("[data-board-id]");
    if (!button?.dataset.boardId) return;
    const wasDrawerOpen = $("#sidebar")?.classList.contains("open") ?? false;
    closeSidebar();
    void selectBoard(button.dataset.boardId).then(() => {
      // The drawer is closed and its items are hidden; land focus on the
      // new board's title instead of dropping it on <body>.
      if (wasDrawerOpen) $("#board-title")?.focus();
    });
  });

  $("#mobile-menu-btn")?.addEventListener("click", () => {
    if ($("#sidebar")?.classList.contains("open")) {
      closeSidebar(true);
    } else {
      openSidebar();
    }
  });
  $("#bottomnav-home")?.addEventListener("click", () => {
    clearMyTasksNav();
    state.filter = "all";
    state.assignedToMe = false;
    state.labelFilter = null;
    const home = $(".side-nav-item[href='/']");
    if (home) setActiveNav(home);
    closeSidebar();
    setBottomNavActive("bottomnav-home");
    requestRender();
    $("#board-scroll")?.scrollTo({ top: 0, left: 0 });
  });
  $("#bottomnav-boards")?.addEventListener("click", () => {
    if ($("#sidebar")?.classList.contains("open")) {
      closeSidebar(true);
    } else {
      openSidebar();
    }
  });
  $("#bottomnav-more")?.addEventListener("click", (event) => {
    // Keep the document outside-click closer from undoing the panel open.
    event.stopPropagation();
    const menu = getAccountMenu();
    if (!menu) {
      openSidebar();
      return;
    }
    const opening = !menu.open;
    closeSearch();
    menu.open = opening;
    syncAccountMenuUi();
    if (opening) {
      setBottomNavActive("bottomnav-more");
    } else {
      setBottomNavActive("bottomnav-home");
      $("#bottomnav-more")?.focus();
    }
  });
  $("#sidebar-toggle-btn")?.addEventListener("click", toggleDesktopSidebar);
  $("#sidebar-backdrop")?.addEventListener("click", () => closeSidebar(true));
  $("#sidebar-close-btn")?.addEventListener("click", () => closeSidebar(true));
  // Trash opens a sheet over the board; tuck the mobile drawer away first so
  // dismissing the sheet lands back on the board, not the menu.
  $("#trash-btn")?.addEventListener("click", () => closeSidebar());

  $("#nav-my-tasks")?.addEventListener("click", () => {
    if (state.myTasksActive) {
      // Second click: back to the full board under Home.
      state.myTasksActive = false;
      const home = $(".side-nav-item[href='/']");
      if (home) setActiveNav(home);
      state.filter = "all";
      state.assignedToMe = false;
    } else {
      state.myTasksActive = true;
      setActiveNav($("#nav-my-tasks") as HTMLElement);
      state.filter = "open";
      state.assignedToMe = true;
    }
    state.labelFilter = null;
    state.query = "";
    syncMyTasksNav();
    const searchInput = $("#search-input") as HTMLInputElement | null;
    if (searchInput) searchInput.value = "";
    closeSidebar();
    requestRender();
    $("#board-scroll")?.scrollTo({ top: 0, left: 0 });
  });

  $("#nav-shared-btn")?.addEventListener("click", (event) => {
    const shared = state.boards.find((board) => !board.is_board_owner);
    if (!shared) {
      toast("Nothing is shared with you yet.");
      return;
    }
    setActiveNav(event.currentTarget as HTMLElement);
    closeSidebar();
    void selectBoard(shared.id).then(() => {
      $("#board-title")?.focus();
    });
  });

  $("#nav-analytics-btn")?.addEventListener("click", () => {
    closeSidebar();
    openAnalytics();
  });

  // Account menu is a native <details> in the topbar. Its panel is anchored
  // under the avatar on phones too, so opening it must not open the sidebar
  // drawer over the top (the drawer would cover the panel).
  const accountMenu = getAccountMenu();
  accountMenu?.addEventListener("toggle", () => {
    syncAccountMenuUi();
    if (!accountMenu.open) {
      if ($("#bottomnav-more")?.classList.contains("is-active")) {
        setBottomNavActive("bottomnav-home");
      }
      return;
    }
    accountMenu
      .querySelector<HTMLElement>(".user-panel a, .user-panel button")
      ?.focus();
  });

  const wrap = $("#new-board-wrap");
  const input = $("#new-board-input") as HTMLInputElement | null;
  const form = $("#new-board-form") as HTMLFormElement | null;
  const newBoardBtn = $("#new-board-btn");
  const workspaceSelect = $("#new-board-workspace") as HTMLSelectElement | null;
  const visibilitySelect = $("#new-board-visibility") as HTMLSelectElement | null;
  const presetSelect = $("#new-board-preset") as HTMLSelectElement | null;

  const setBoardFormOpen = (open: boolean): void => {
    wrap?.classList.toggle("hidden", !open);
    newBoardBtn?.setAttribute("aria-expanded", String(open));
    if (open) window.requestAnimationFrame(() => input?.focus());
  };

  newBoardBtn?.addEventListener("click", () => {
    setBoardFormOpen(wrap?.classList.contains("hidden") ?? true);
  });
  $("#cancel-board")?.addEventListener("click", () => {
    setBoardFormOpen(false);
    form?.reset();
  });

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = input?.value.trim() || "";
    if (!name) {
      input?.focus();
      return;
    }
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    const visibility =
      visibilitySelect?.value === "workspace"
        ? ("workspace" as BoardVisibility)
        : ("private" as BoardVisibility);
    const preset_type =
      presetSelect?.value === "personal" ? ("personal" as const) : ("team" as const);
    api
      .createBoard(name, {
        workspace: workspaceSelect?.value || undefined,
        visibility,
        preset_type,
      })
      .then(async ({ board }) => {
        if (submit) submit.disabled = false;
        form.reset();
        setBoardFormOpen(false);
        closeSidebar();
        await refresh();
        await selectBoard(board.id);
        toast(tHTML`Created “${board.name}”`);
      })
      .catch((error: unknown) => {
        toast(error instanceof Error ? error.message : "Could not create the board.", undefined, true);
        if (submit) submit.disabled = false;
      });
  });

  document.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    if (!target?.closest("#no-board-create-btn")) return;
    if (window.matchMedia("(max-width: 760px)").matches) openSidebar();
    setBoardFormOpen(true);
  });
}

function initGlobalKeys(): void {
  document.addEventListener("keydown", (event) => {
    if (isOnboardingTourOpen()) return;
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && event.key.toLowerCase() === "k") {
      event.preventDefault();
      togglePalette();
      return;
    }

    if (event.key !== "Escape") return;
    if (isPaletteOpen()) {
      closePalette();
      return;
    }
    if ($("#notifications-panel")?.classList.contains("open")) {
      closeNotificationsPanel();
      return;
    }
    if ($("#card-drawer")?.classList.contains("open")) {
      closeDrawer();
      return;
    }
    const modal = document.querySelector<HTMLElement>(".modal.open");
    if (modal) {
      closeModal(modal);
      return;
    }
    if ($(".topbar")?.classList.contains("search-open")) {
      closeSearch();
      return;
    }
    if (getAccountMenu()?.open) {
      const openedFromMore =
        $("#bottomnav-more")?.classList.contains("is-active") ?? false;
      closeAccountMenu();
      (openedFromMore ? $("#bottomnav-more") : $("#top-account-btn"))?.focus();
      return;
    }
    closeMenus();
    closeSidebar(true);
  });
}

function initOutsideClicks(): void {
  document.addEventListener("click", (event) => {
    const target = event.target as Node;
    if (target instanceof Element && target.closest("details")) return;
    closeMenus();
  });
}

async function init(): Promise<void> {
  onRender((scopes) => {
    renderAll(scopes);
    persistOfflineState();
    scheduleSnapshotPersist();
  });

  const app = $("#app");
  const rawUserId = app?.dataset.userId;
  const userId = rawUserId ? Number(rawUserId) : NaN;
  state.selfId = Number.isFinite(userId) ? userId : null;

  initFlags();
  initStats();
  initToast();
  initDialogs();
  initModals();
  initDrawer();
  initBoardView();
  initFeatures();
  initSearch();
  initPalette();
  initTransfer();
  initPreferences();
  initOnboarding();
  initInstallGuide();
  initTemplates();
  initCalendar();
  initGuestLinks();
  initOwnership();
  initNotifications();
  initOffline();
  initBoardsSidebar();
  initGlobalKeys();
  initOutsideClicks();

  window.addEventListener("astute:offline-flushed", (event) => {
    const count = (event as CustomEvent<{ count?: number }>).detail?.count ?? 0;
    updateOfflineBanner();
    if (count > 0) {
      toast(tHTML`${count} ${count === 1 ? "change" : "changes"} synced`);
    }
    void refresh();
  });

  // Preferences (low-data, language, shared-device) apply when they land
  // instead of gating first paint on an extra round-trip. A low-data
  // change reschedules sync via the astute:low-data-change listener.
  void loadPreferencesBeforeBootstrap();
  startSync();
  void bootstrap().then(maybeStartOnboardingTour, maybeStartOnboardingTour);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void init(), { once: true });
} else {
  void init();
}
