import { $, esc } from "./dom";
import { canManageWorkspace } from "./chips";
import { api } from "./api";
import { lowDataMode } from "./flags";
import { isNetworkOffline } from "./offline";
import { state } from "./state";
import { BoardSummary, normalizeAccentColor, Workspace } from "./types";

function boardItemHTML(board: BoardSummary): string {
  const guest = board.role === "guest";
  const shared = !board.is_board_owner;
  const glyphClass = guest ? "guest" : shared ? "shared" : "";
  const active = board.id === state.activeBoardId;
  const count = board.open_count;
  const color = normalizeAccentColor(board.color ?? "");
  const presetLabel = board.preset_type === "personal" ? "Personal board" : "Team board";
  const presetTag = board.preset_type === "personal" ? "Personal" : "Team";
  return `
    <button class="board-item${color ? " has-board-color" : ""}" type="button" data-board-id="${esc(board.id)}" aria-current="${active}" aria-label="${esc(board.name)}, ${presetLabel}" title="${esc(board.name)}, ${presetLabel}"${color ? ` style="--board-color:${esc(color)}"` : ""}>
      <span class="board-glyph ${glyphClass}" aria-hidden="true">${esc(
        board.name.slice(0, 1).toUpperCase()
      )}</span>
      <span class="board-item-main">
        <span class="board-item-name">${esc(board.name)}</span>
        <span class="board-preset-tag" data-preset="${esc(board.preset_type ?? "team")}" aria-hidden="true">${presetTag} board</span>
      </span>
      <span class="board-item-count" title="${count} open ${count === 1 ? "card" : "cards"}">${count}</span>
    </button>`;
}

interface WorkspaceGroup {
  key: string;
  workspace: Workspace | null;
  name: string;
  boards: BoardSummary[];
}

function buildWorkspaceGroups(): WorkspaceGroup[] {
  const workspaces = state.workspaces;
  const knownIds = new Set(workspaces.map((workspace) => workspace.id));
  const groups: WorkspaceGroup[] = workspaces.map((workspace) => ({
    key: `workspace:${workspace.id}`,
    workspace,
    name: workspace.name,
    boards: state.boards.filter((board) => board.workspace?.id === workspace.id),
  }));

  // Boards with no workspace (legacy / private) stay reachable in their own
  // group, and unknown workspace references get a read-only fallback group.
  const personal: BoardSummary[] = [];
  const unknown = new Map<string, { name: string; boards: BoardSummary[] }>();
  for (const board of state.boards) {
    const workspace = board.workspace;
    if (!workspace?.id) {
      personal.push(board);
      continue;
    }
    if (knownIds.has(workspace.id)) continue;
    const existing = unknown.get(workspace.id);
    if (existing) existing.boards.push(board);
    else unknown.set(workspace.id, { name: workspace.name || "Shared", boards: [board] });
  }

  if (personal.length) {
    groups.push({
      key: "no-workspace",
      workspace: null,
      name: "No workspace",
      boards: personal,
    });
  }
  for (const [id, entry] of unknown) {
    groups.push({
      key: `unknown:${id}`,
      workspace: null,
      name: entry.name,
      boards: entry.boards,
    });
  }
  return groups;
}

function groupHTML(group: WorkspaceGroup): string {
  const workspace = group.workspace;
  const canManage = workspace ? canManageWorkspace(workspace) : false;
  const count = group.boards.length;
  const countLabel = `${count} ${count === 1 ? "board" : "boards"}`;
  const manageButton =
    workspace && canManage
      ? `<button class="btn-text workspace-manage" type="button" data-workspace-manage="${esc(
          workspace.id
        )}" aria-label="Manage ${esc(workspace.name)} workspace">Manage</button>`
      : "";
  const boardList = group.boards.length
    ? group.boards.map(boardItemHTML).join("")
    : `<p class="workspace-empty">${
        workspace ? "No boards yet." : "No boards."
      }</p>`;

  return `
    <div class="workspace-group" data-workspace-group="${esc(group.key)}">
      <div class="workspace-head">
        <div class="workspace-label">
          <span class="workspace-glyph" aria-hidden="true">${esc(group.name.slice(0, 1).toUpperCase() || "?")}</span>
          <h3 class="workspace-name" title="${esc(group.name)}">${esc(group.name)}</h3>
          <span class="workspace-count" title="${countLabel}" aria-label="${countLabel}">${count}</span>
        </div>
        ${manageButton}
      </div>
      <nav class="board-nav" aria-label="${esc(group.name)} boards">${boardList}</nav>
    </div>`;
}

let lastWorkspaceNavHTML: string | null = null;
let lastWorkspaceOptionsSignature: string | null = null;

function renderWorkspaceSelect(): void {
  const select = document.querySelector<HTMLSelectElement>("#new-board-workspace");
  if (!select) return;
  const workspaces = state.workspaces;
  const signature = workspaces.length
    ? workspaces.map((workspace) => `${workspace.id}\u0001${workspace.name}`).join("\u0002")
    : "empty";
  const previous = select.value;
  if (signature !== lastWorkspaceOptionsSignature) {
    select.innerHTML = workspaces.length
      ? workspaces
          .map(
            (workspace) =>
              `<option value="${esc(workspace.id)}">${esc(workspace.name)}</option>`
          )
          .join("")
      : `<option value="">My workspace</option>`;
    lastWorkspaceOptionsSignature = signature;
    if (previous && workspaces.some((workspace) => workspace.id === previous)) {
      select.value = previous;
    }
  }
  const options = Array.from(select.options);
  if (select.value && !options.some((option) => option.value === select.value)) {
    select.value = options[0]?.value ?? "";
  }
}

export function renderSidebar(): void {
  renderWorkspaceSelect();
  const nav = $("#workspace-nav");
  if (!nav) return;

  const groups = buildWorkspaceGroups();
  const html = groups.length
    ? groups.map(groupHTML).join("")
    : `<p class="side-empty">No boards yet. Create one with the + button.</p>`;

  // Primary-nav badges: total open tasks, and boards shared with this user.
  const openTotal = state.boards.reduce((sum, board) => sum + (board.open_count || 0), 0);
  const sharedTotal = state.boards.filter((board) => !board.is_board_owner).length;
  const openBadge = $("#nav-open-count");
  if (openBadge && openBadge.textContent !== String(openTotal)) openBadge.textContent = String(openTotal);
  const sharedBadge = $("#nav-shared-count");
  if (sharedBadge && sharedBadge.textContent !== String(sharedTotal)) {
    sharedBadge.textContent = String(sharedTotal);
  }

  if (html === lastWorkspaceNavHTML) return;

  const active = document.activeElement as HTMLElement | null;
  const focusedInNav = active && nav.contains(active) ? active : null;
  const focusBoardId = focusedInNav?.dataset.boardId;
  const focusManageId = focusedInNav?.dataset.workspaceManage;

  nav.innerHTML = html;
  lastWorkspaceNavHTML = html;

  if (focusBoardId) {
    nav
      .querySelector<HTMLElement>(`[data-board-id="${CSS.escape(focusBoardId)}"]`)
      ?.focus();
  } else if (focusManageId) {
    nav
      .querySelector<HTMLElement>(
        `[data-workspace-manage="${CSS.escape(focusManageId)}"]`
      )
      ?.focus();
  }
}

export function applyThemeIcon(): void {
  const button = $("#theme-toggle");
  if (!button) return;
  const light = document.documentElement.classList.contains("light");
  button.setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode");
  button.title = light ? "Switch to dark mode" : "Switch to light mode";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", light ? "#E8EDF2" : "#091727");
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
  if (lowDataMode() || isNetworkOffline()) {
    statsEl.setAttribute("hidden", "");
    return;
  }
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
  window.addEventListener("astute:low-data-change", () => {
    void refreshStats();
  });
  window.addEventListener("online", () => {
    if (document.visibilityState === "visible") void refreshStats();
  });
  window.addEventListener("offline", () => {
    $("#side-stats")?.setAttribute("hidden", "");
  });
}
