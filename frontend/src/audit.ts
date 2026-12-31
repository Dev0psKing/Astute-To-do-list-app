// ---------------------------------------------------------------------------
// Board and workspace audit logs.
// ---------------------------------------------------------------------------

import { api } from "./api";
import { $, avatarHTML, esc, initials, openModal, timeAgo } from "./dom";
import { featureOn } from "./flags";
import { state } from "./state";
import { AuditEventEntry } from "./types";

type AuditScope =
  | { kind: "board"; boardId: string; label: string }
  | { kind: "workspace"; workspaceId: string; label: string };

const ACTION_LABELS: Record<string, string> = {
  "workspace.create": "created the workspace",
  "workspace.update": "updated workspace settings",
  "workspace.archive": "archived the workspace",
  "board.create": "created the board",
  "board.update": "updated the board",
  "board.archive": "archived the board",
  "board.restore": "restored the board",
  "board.invite": "invited someone to the board",
  "board.transfer": "transferred board ownership",
  "list.create": "created a list",
  "list.rename": "renamed a list",
  "list.update": "updated a list",
  "list.delete": "moved a list to trash",
  "list.restore": "restored a list",
  "list.share": "shared a list",
  "list.unshare": "removed list access",
  "item.create": "added a card",
  "item.update": "updated a card",
  "item.move": "moved a card",
  "item.delete": "moved a card to trash",
  "item.restore": "restored a card",
  "item.reorder": "reordered cards",
  "item.complete": "completed a card",
  "label.create": "created a label",
  "label.update": "updated a label",
  "label.delete": "deleted a label",
  "comment.create": "commented on a card",
  "comment.update": "edited a comment",
  "comment.delete": "deleted a comment",
  "template.create": "saved a template",
  "template.apply": "applied a template",
  "template.delete": "deleted a template",
  "guest_link.create": "created a guest link",
  "guest_link.revoke": "revoked a guest link",
};

let scope: AuditScope | null = null;
let events: AuditEventEntry[] = [];
let loading = false;
let loadError = "";
let requestToken = 0;

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, " ");
}

function formatDetail(detail: Record<string, unknown>): string {
  if (!detail || typeof detail !== "object") return "";
  const parts: string[] = [];
  if (detail.from && detail.to) {
    parts.push(tHTML`${String(detail.from)} → ${String(detail.to)}`);
  }
  if (typeof detail.name === "string" && detail.name) parts.push(detail.name);
  if (typeof detail.title === "string" && detail.title) parts.push(detail.title);
  if (typeof detail.text === "string" && detail.text) parts.push(detail.text);
  if (typeof detail.role === "string" && detail.role) parts.push(tHTML`role: ${detail.role}`);
  if (typeof detail.email === "string" && detail.email) parts.push(detail.email);
  if (typeof detail.lists_created === "number" || typeof detail.items_created === "number") {
    const lists = Number(detail.lists_created ?? 0);
    const items = Number(detail.items_created ?? 0);
    parts.push(tHTML`${lists} ${lists === 1 ? "list" : "lists"}, ${items} ${items === 1 ? "card" : "cards"} added`);
  }
  if (typeof detail.created_board === "boolean" && detail.created_board) {
    parts.push("created a new board");
  }
  if (typeof detail.list_id === "string" && detail.list_id) {
    parts.push(tHTML`list ${detail.list_id.slice(0, 8)}`);
  }
  if (!parts.length) {
    for (const [key, value] of Object.entries(detail)) {
      if (value === null || value === undefined || value === "") continue;
      if (Array.isArray(value) && !value.length) continue;
      const rendered =
        typeof value === "object" ? JSON.stringify(value) : String(value);
      parts.push(tHTML`${key.replace(/_/g, " ")}: ${rendered}`);
      if (parts.length >= 3) break;
    }
  }
  return parts.join(" · ").slice(0, 220);
}

function auditEventHTML(event: AuditEventEntry): string {
  const actorName = event.actor?.name || event.actor?.email || "System";
  const detail = formatDetail(event.detail);
  const boardPart = event.board ? tHTML` in ${event.board.name}` : "";
  return `
    <li class="audit-row">
      ${avatarHTML(event.actor ?? { name: "System" }, {
        className: "avatar audit-avatar",
        ariaHidden: true,
      })}
      <div class="audit-body">
        <p class="audit-line">
          <strong>${esc(actorName)}</strong>
          <span>${esc(actionLabel(event.action))}${esc(boardPart)}</span>
        </p>
        ${detail ? tHTML`<p class="audit-detail">${esc(detail)}</p>` : ""}
        <p class="audit-meta">
          <span title="${esc(event.created_at)}">${esc(timeAgo(event.created_at))}</span>
          <code class="audit-action-code">${esc(event.action)}</code>
        </p>
      </div>
    </li>`;
}

function renderAudit(): void {
  const body = $("#audit-modal-body");
  const title = $("#audit-modal-title");
  if (!body) return;
  if (title) title.textContent = scope ? tHTML`Audit · ${scope.label}` : "Audit log";
  if (loading && !events.length) {
    body.innerHTML = tHTML`<p class="modal-lead">Loading audit log…</p>`;
    return;
  }
  if (loadError && !events.length) {
    body.innerHTML = tHTML`
      <p class="modal-lead">The audit log records key changes across this ${
        scope?.kind === "workspace" ? "workspace" : "board"
      }.</p>
      <div class="empty-state">
        <strong>Could not load the audit log</strong>
        <p role="alert">${esc(loadError)}</p>
        <button type="button" class="btn btn-line btn-sm" data-audit-retry>Try again</button>
      </div>`;
  } else if (!events.length) {
    body.innerHTML = tHTML`
      <p class="modal-lead">The audit log records key changes across this ${
        scope?.kind === "workspace" ? "workspace" : "board"
      }.</p>
      <div class="empty-state"><strong>No audit events yet</strong>Changes will appear here as your team works.</div>`;
  } else {
    body.innerHTML = tHTML`
      <p class="modal-lead">The latest ${events.length} ${
        events.length === 1 ? "event" : "events"
      }, newest first.</p>
      <ol class="audit-list">${events.map(auditEventHTML).join("")}</ol>`;
  }
  body.querySelector<HTMLButtonElement>("[data-audit-retry]")?.addEventListener("click", () => {
    if (scope) void loadAudit(scope);
  });
}

async function loadAudit(nextScope: AuditScope): Promise<void> {
  scope = nextScope;
  const token = ++requestToken;
  loading = true;
  loadError = "";
  events = [];
  renderAudit();
  try {
    const data =
      nextScope.kind === "board"
        ? await api.getBoardAudit(nextScope.boardId)
        : await api.getWorkspaceAudit(nextScope.workspaceId);
    if (token !== requestToken) return;
    events = Array.isArray(data.events) ? data.events : [];
  } catch (error) {
    if (token !== requestToken) return;
    loadError =
      error instanceof Error && error.message
        ? error.message
        : "Could not load the audit log.";
  } finally {
    if (token === requestToken) {
      loading = false;
      renderAudit();
    }
  }
}

export function openBoardAudit(): void {
  if (!featureOn("audit")) return;
  const board = state.board;
  if (!board) return;
  openModal("audit-modal");
  void loadAudit({ kind: "board", boardId: board.id, label: board.name });
}

export function openWorkspaceAudit(workspaceId: string): void {
  if (!featureOn("audit")) return;
  const workspace = state.workspaces.find((entry) => entry.id === workspaceId);
  openModal("audit-modal");
  void loadAudit({
    kind: "workspace",
    workspaceId,
    label: workspace?.name || state.board?.workspace?.name || "Workspace",
  });
}
