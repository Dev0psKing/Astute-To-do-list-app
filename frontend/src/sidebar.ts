import { $, esc, toast } from "./dom";
import { canManageWorkspace } from "./chips";
import { api } from "./api";
import { lowDataMode } from "./flags";
import { isNetworkOffline } from "./offline";
import { state } from "./state";
import { BoardSummary, normalizeAccentColor, Workspace } from "./types";

const GLYPH_PALETTES = [
  "background:var(--accent);--glyph-bg:var(--accent);--glyph-ink:var(--accent-ink)",
  "background:#2E72B8;--glyph-bg:#2E72B8;--glyph-ink:#FFFFFF",
  "background:#23865A;--glyph-bg:#23865A;--glyph-ink:#FFFFFF",
  "background:#D9534A;--glyph-bg:#D9534A;--glyph-ink:#FFFFFF",
];

function glyphStyle(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return GLYPH_PALETTES[hash % GLYPH_PALETTES.length];
}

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
    <button class="board-item${color ? " has-board-color" : ""}" type="button" data-board-id="${esc(board.id)}" aria-current="${active}" aria-label="${esc(board.name)}, ${presetLabel}" title="${esc(board.name)}, ${presetLabel}"${color ? tHTML` style="--board-color:${esc(color)}"` : ""}>
      <span class="board-glyph ${glyphClass}" aria-hidden="true">${esc(
        board.name.slice(0, 1).toUpperCase()
      )}</span>
      <span class="board-item-main">
        <span class="board-item-name">${esc(board.name)}</span>
        <span class="board-preset-tag" data-preset="${esc(board.preset_type ?? "team")}" aria-hidden="true">${presetTag} board</span>
      </span>
      <span class="board-item-count${count === 0 ? " is-zero" : ""}" title="${count} open ${count === 1 ? "card" : "cards"}">${count}</span>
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
    key: tHTML`workspace:${workspace.id}`,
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
      name: "Unfiled",
      boards: personal,
    });
  }
  for (const [id, entry] of unknown) {
    groups.push({
      key: tHTML`unknown:${id}`,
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
  const countLabel = tHTML`${count} ${count === 1 ? "board" : "boards"}`;
  const manageButton =
    workspace && canManage
      ? tHTML`<button class="btn-text workspace-manage" type="button" data-workspace-manage="${esc(
          workspace.id
        )}" aria-label="Manage ${esc(workspace.name)} workspace">Manage</button>`
      : "";
  const boardList = group.boards.length
    ? group.boards.map(boardItemHTML).join("")
    : tHTML`<p class="workspace-empty">${
        workspace ? "No boards in this workspace." : "No boards yet."
      }</p>`;

  const hasActive = group.boards.some((board) => board.id === state.activeBoardId);
  return `
    <div class="workspace-group${hasActive ? " is-current" : ""}" data-workspace-group="${esc(group.key)}">
      <div class="workspace-head">
        <div class="workspace-label">
          <span class="workspace-glyph" style="${glyphStyle(group.name)}" aria-hidden="true">${esc(group.name.slice(0, 1).toUpperCase() || "?")}</span>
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
    ? workspaces.map((workspace) => tHTML`${workspace.id}\u0001${workspace.name}`).join("\u0002")
    : "empty";
  const previous = select.value;
  if (signature !== lastWorkspaceOptionsSignature) {
    select.innerHTML = workspaces.length
      ? workspaces
          .map(
            (workspace) =>
              tHTML`<option value="${esc(workspace.id)}">${esc(workspace.name)}</option>`
          )
          .join("")
      : tHTML`<option value="">My workspace</option>`;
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

function prettifyAccountName(): void {
  // Server falls back to the email when no display name is set; show the
  // local-part words instead of a truncated address in the footer.
  const nameEl = $(".top-user-panel .user-id strong");
  const current = nameEl?.textContent?.trim() ?? "";
  if (!nameEl || !current.includes("@") || nameEl.dataset.prettified) return;
  const words = current
    .split("@")[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  if (words.length) {
    nameEl.textContent = words.join(" ");
    nameEl.dataset.prettified = "1";
  }
}

export function renderSidebar(): void {
  prettifyAccountName();
  renderWorkspaceSelect();
  const nav = $("#workspace-nav");
  if (!nav) return;

  const groups = buildWorkspaceGroups();
  const html = groups.length
    ? groups.map(groupHTML).join("")
    : tHTML`<p class="side-empty">No boards yet. Use New board to add one.</p>`;

  // Primary-nav badges: total open tasks, and boards shared with this user.
  const openTotal = state.boards.reduce((sum, board) => sum + (board.open_count || 0), 0);
  const sharedTotal = state.boards.filter((board) => !board.is_board_owner).length;
  const openBadge = $("#nav-open-count");
  if (openBadge && openBadge.textContent !== String(openTotal)) openBadge.textContent = String(openTotal);
  openBadge?.classList.toggle("is-zero", openTotal === 0);
  const sharedBadge = $("#nav-shared-count");
  if (sharedBadge && sharedBadge.textContent !== String(sharedTotal)) {
    sharedBadge.textContent = String(sharedTotal);
  }
  sharedBadge?.classList.toggle("is-zero", sharedTotal === 0);

  if (html === lastWorkspaceNavHTML) return;

  const active = document.activeElement as HTMLElement | null;
  const focusedInNav = active && nav.contains(active) ? active : null;
  const focusBoardId = focusedInNav?.dataset.boardId;
  const focusManageId = focusedInNav?.dataset.workspaceManage;

  nav.innerHTML = html;
  lastWorkspaceNavHTML = html;

  if (focusBoardId) {
    nav
      .querySelector<HTMLElement>(tHTML`[data-board-id="${CSS.escape(focusBoardId)}"]`)
      ?.focus();
  } else if (focusManageId) {
    nav
      .querySelector<HTMLElement>(
        tHTML`[data-workspace-manage="${CSS.escape(focusManageId)}"]`
      )
      ?.focus();
  }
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
    const statItem = (count: number, label: string) =>
      `<span class="side-stats-item"><strong>${esc(String(count))}</strong> ${esc(t(label))}</span>`;
    statsEl.innerHTML =
      statItem(stats.members, stats.members === 1 ? "Member" : "Members") +
      statItem(stats.active_now, "Online now");
    statsEl.title = tHTML`${stats.members} registered members. ${stats.active_now} active in the last few minutes. Names are never shown.`;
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

export function announceLoginCommunityStats(): void {
  const app = $("#app");
  if (!app) return;
  const rawMembers = app.dataset.loginMembers;
  const rawActive = app.dataset.loginActive;
  if (rawMembers === undefined || rawActive === undefined) return;
  if (lowDataMode() || isNetworkOffline()) return;
  const members = Number(rawMembers);
  const active = Number(rawActive);
  if (!Number.isFinite(members) || !Number.isFinite(active)) return;
  const membersLabel =
    members === 1
      ? t("1 member on Astute")
      : t("{members} members on Astute", { members });
  toast(`${membersLabel}. ${t("{active} online now", { active })}.`, undefined, false, 6500);
}
