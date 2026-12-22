import { api } from "./api";
import { initBoardView, renderBoard, renderPresence } from "./boardView";
import { bootstrap, onRender, refresh, selectBoard, startSync, type RenderScope } from "./controller";
import {
  $,
  closeMenus,
  closeModal,
  initDialogs,
  initToast,
  toast,
} from "./dom";
import { closeDrawer, initDrawer, renderDrawer } from "./drawer";
import { initFeatures, openWorkspaceModal } from "./features";
import { initFlags } from "./flags";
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
import { applyThemeIcon, initStats, initTheme, renderSidebar } from "./sidebar";
import { state } from "./state";
import { initTransfer } from "./transfer";
import { BoardVisibility } from "./types";

const ALL_RENDER_SCOPES: RenderScope[] = ["sidebar", "board", "drawer", "theme", "presence"];

function renderAll(scopes: RenderScope[] = ALL_RENDER_SCOPES): void {
  const requested = new Set(scopes);
  if (requested.has("sidebar")) renderSidebar();
  if (requested.has("board")) renderBoard();
  if (requested.has("drawer")) renderDrawer();
  if (requested.has("theme")) applyThemeIcon();
  if (requested.has("presence")) renderPresence();
}

function syncSidebarToggle(): void {
  const menuBtn = $("#mobile-menu-btn");
  const toggleBtn = $("#sidebar-toggle-btn");
  const drawerOpen = $("#sidebar")?.classList.contains("open") ?? false;
  menuBtn?.setAttribute("aria-expanded", String(drawerOpen));
  const collapsed = document.documentElement.classList.contains("sidebar-collapsed");
  toggleBtn?.setAttribute("aria-expanded", String(!collapsed));
  toggleBtn?.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
  if (toggleBtn) toggleBtn.title = collapsed ? "Expand sidebar" : "Collapse sidebar";
}

function openSidebar(): void {
  closeSearch();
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

function initBoardsSidebar(): void {
  syncSidebarToggle();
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
  $("#sidebar-toggle-btn")?.addEventListener("click", toggleDesktopSidebar);
  $("#sidebar-backdrop")?.addEventListener("click", () => closeSidebar(true));
  $("#sidebar-close-btn")?.addEventListener("click", () => closeSidebar(true));
  // Trash opens a sheet over the board; tuck the mobile drawer away first so
  // dismissing the sheet lands back on the board, not the menu.
  $("#trash-btn")?.addEventListener("click", () => closeSidebar());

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
        toast(`Created “${board.name}”`);
      })
      .catch((error: unknown) => {
        toast(error instanceof Error ? error.message : "Could not create the board.", undefined, true);
        if (submit) submit.disabled = false;
      });
  });
}

function initGlobalKeys(): void {
  document.addEventListener("keydown", (event) => {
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
  initTheme();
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
      toast(`${count} ${count === 1 ? "change" : "changes"} synced`);
    }
    void refresh();
  });

  // Preferences (low-data, language, shared-device) apply when they land
  // instead of gating first paint on an extra round-trip. A low-data
  // change reschedules sync via the astute:low-data-change listener.
  void loadPreferencesBeforeBootstrap();
  startSync();
  void bootstrap();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void init(), { once: true });
} else {
  void init();
}
