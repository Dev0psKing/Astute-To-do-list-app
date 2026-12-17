import { ICONS, $, esc } from "./dom";
import { api } from "./api";
import { state } from "./state";
import { BoardSummary } from "./types";

function boardItemHTML(board: BoardSummary): string {
  const guest = board.role === "guest";
  const shared = !board.is_board_owner;
  const glyphClass = guest ? "guest" : shared ? "shared" : "";
  const active = board.id === state.activeBoardId;
  const count = board.open_count;
  return `
    <button class="board-item" type="button" data-board-id="${esc(board.id)}" aria-current="${active}">
      <span class="board-glyph ${glyphClass}" aria-hidden="true">${esc(
        board.name.slice(0, 1).toUpperCase()
      )}</span>
      <span class="board-item-name">${esc(board.name)}</span>
      <span class="board-item-count" title="${count} open ${count === 1 ? "card" : "cards"}">${count}</span>
    </button>`;
}

let lastOwnedHTML: string | null = null;
let lastSharedHTML: string | null = null;

export function renderSidebar(): void {
  const ownedNav = $("#board-nav");
  const sharedNav = $("#shared-nav");
  const sharedSection = $("#shared-section");
  if (!ownedNav || !sharedNav || !sharedSection) return;

  const owned = state.boards.filter((board) => board.is_board_owner);
  const shared = state.boards.filter((board) => !board.is_board_owner);

  const ownedHTML = owned.length
    ? owned.map(boardItemHTML).join("")
    : `<p class="side-empty">No boards yet. Create one with the + button.</p>`;
  const sharedHTML = shared.map(boardItemHTML).join("");
  if (ownedHTML !== lastOwnedHTML) {
    ownedNav.innerHTML = ownedHTML;
    lastOwnedHTML = ownedHTML;
  }
  if (sharedHTML !== lastSharedHTML) {
    sharedNav.innerHTML = sharedHTML;
    lastSharedHTML = sharedHTML;
  }
  sharedSection.classList.toggle("hidden", shared.length === 0);
}

export function applyThemeIcon(): void {
  const button = $("#theme-toggle");
  if (!button) return;
  const light = document.documentElement.classList.contains("light");
  button.innerHTML = light ? ICONS.moon : ICONS.sun;
  button.setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode");
  button.title = light ? "Switch to dark mode" : "Switch to light mode";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", light ? "#e8eff2" : "#012a40");
}

export function initTheme(): void {
  applyThemeIcon();
  $("#theme-toggle")?.addEventListener("click", () => {
    const root = document.documentElement;
    const light = !root.classList.contains("light");
    root.classList.toggle("light", light);
    root.classList.toggle("dark", !light);
    try {
      localStorage.setItem("theme", light ? "light" : "dark");
    } catch {
      // Storage can be unavailable; the class still changes for this session.
    }
    applyThemeIcon();
  });
}

async function refreshStats(): Promise<void> {
  const statsEl = $("#side-stats");
  if (!statsEl) return;
  try {
    const stats = await api.getStats();
    const members = `${stats.members} ${stats.members === 1 ? "member" : "members"}`;
    statsEl.textContent = `${members} \u00b7 ${stats.active_now} active now`;
    statsEl.title = `${stats.members} registered members. ${stats.active_now} active in the last few minutes. Names are never shown.`;
    statsEl.removeAttribute("hidden");
  } catch {
    // Keep the footer quiet if the counter cannot load.
    statsEl.setAttribute("hidden", "");
  }
}

export function initStats(): void {
  if (!$("#side-stats")) return;
  void refreshStats();
  window.setInterval(() => {
    if (document.visibilityState === "visible") void refreshStats();
  }, 60_000);
}
