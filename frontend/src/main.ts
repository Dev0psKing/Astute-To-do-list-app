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
import { initPalette, isPaletteOpen, closePalette, togglePalette } from "./palette";
import { initModals } from "./modals";
import { closeSearch, initSearch } from "./search";
import { applyThemeIcon, initStats, initTheme, renderSidebar } from "./sidebar";
import { initTransfer } from "./transfer";

const ALL_RENDER_SCOPES: RenderScope[] = ["sidebar", "board", "drawer", "theme", "presence"];

function renderAll(scopes: RenderScope[] = ALL_RENDER_SCOPES): void {
  const requested = new Set(scopes);
  if (requested.has("sidebar")) renderSidebar();
  if (requested.has("board")) renderBoard();
  if (requested.has("drawer")) renderDrawer();
  if (requested.has("theme")) applyThemeIcon();
  if (requested.has("presence")) renderPresence();
}

function openSidebar(): void {
  closeSearch();
  $("#sidebar")?.classList.add("open");
  $("#sidebar-backdrop")?.classList.add("show");
}

function closeSidebar(): void {
  $("#sidebar")?.classList.remove("open");
  $("#sidebar-backdrop")?.classList.remove("show");
}

function initBoardsSidebar(): void {
  const navigate = (event: Event): void => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-board-id]");
    if (!button?.dataset.boardId) return;
    closeSidebar();
    void selectBoard(button.dataset.boardId);
  };
  $("#board-nav")?.addEventListener("click", navigate);
  $("#shared-nav")?.addEventListener("click", navigate);

  $("#mobile-menu-btn")?.addEventListener("click", () => {
    if ($("#sidebar")?.classList.contains("open")) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });
  $("#sidebar-backdrop")?.addEventListener("click", closeSidebar);
  $("#sidebar-close-btn")?.addEventListener("click", closeSidebar);
  // Trash opens a sheet over the board; tuck the mobile drawer away first so
  // dismissing the sheet lands back on the board, not the menu.
  $("#trash-btn")?.addEventListener("click", closeSidebar);

  const wrap = $("#new-board-wrap");
  const input = $("#new-board-input") as HTMLInputElement | null;
  const form = $("#new-board-form") as HTMLFormElement | null;

  $("#new-board-btn")?.addEventListener("click", () => {
    wrap?.classList.remove("hidden");
    window.requestAnimationFrame(() => input?.focus());
  });
  $("#cancel-board")?.addEventListener("click", () => {
    wrap?.classList.add("hidden");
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
    api
      .createBoard(name)
      .then(async ({ board }) => {
        form.reset();
        wrap?.classList.add("hidden");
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
    closeSidebar();
  });
}

function initOutsideClicks(): void {
  document.addEventListener("click", (event) => {
    const target = event.target as Node;
    if (target instanceof Element && target.closest("details")) return;
    closeMenus();
  });
}

function init(): void {
  onRender(renderAll);

  initTheme();
  initStats();
  initToast();
  initDialogs();
  initModals();
  initDrawer();
  initBoardView();
  initSearch();
  initPalette();
  initTransfer();
  initBoardsSidebar();
  initGlobalKeys();
  initOutsideClicks();

  startSync();
  void bootstrap();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
