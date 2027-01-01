import {
  ActivityEntry,
  ApplyTemplatePayload,
  AuditListResponse,
  Board,
  BoardMember,
  BoardSummary,
  BoardPreset,
  BoardTemplate,
  BoardVisibility,
  CalendarResponse,
  CommentEntry,
  CommentListResponse,
  CreateGuestLinkPayload,
  CreateItemPayload,
  CreateTemplatePayload,
  GuestLinkEntry,
  GuestLinkListResponse,
  Label,
  LanguageOption,
  MemberRole,
  NotificationEntry,
  NotificationListResponse,
  OnboardingResponse,
  Recurrence,
  SearchResult,
  StatsSummary,
  SyncResponse,
  TemplateApplyResult,
  TodoItem,
  TodoList,
  TrashContents,
  TransferResponse,
  UpdateOnboardingPayload,
  UpdatePreferencesPayload,
  UserPreferences,
  Workspace,
  WorkspaceMember,
} from "./types";
import { enqueueOfflineItemUpdate } from "./offline";

let pendingLocalRequests = 0;

export function hasPendingLocalRequests(): boolean {
  return pendingLocalRequests > 0;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function getCsrfToken(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]');
  return meta ? meta.content : "";
}

export async function request<T>(
  url: string,
  options: RequestInit = {},
  trackLocal = true
): Promise<T> {
  if (trackLocal) pendingLocalRequests += 1;
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-CSRFToken": getCsrfToken(),
      ...(options.headers as Record<string, string> | undefined),
    };

    const response = await fetch(url, {
      ...options,
      headers,
      credentials: "same-origin",
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        window.dispatchEvent(new CustomEvent("astute:unauthorized"));
      }
      throw new ApiError(data.error || `Request failed (${response.status})`, response.status);
    }
    return data as T;
  } finally {
    if (trackLocal) pendingLocalRequests = Math.max(0, pendingLocalRequests - 1);
  }
}

export interface UpdateItemPayload {
  approval_status?: "none" | "pending" | "approved";
  text?: string;
  notes?: string;
  is_done?: boolean;
  due_date?: string | null;
  color?: string;
  priority?: number;
  recurrence?: Recurrence;
  label_ids?: string[];
  assignee_ids?: number[];
}

export interface CreateBoardOptions {
  workspace?: string;
  visibility?: BoardVisibility;
  color?: string;
  preset_type?: BoardPreset;
}

export interface UpdateBoardPayload {
  name?: string;
  visibility?: BoardVisibility;
  color?: string;
  preset_type?: BoardPreset;
  review_enabled?: boolean;
}

export interface UpdateLabelPayload {
  name?: string;
  color?: string;
  position?: number;
}

export interface MoveItemResponse {
  moved: boolean;
  item: TodoItem;
  from_list_id: string;
  to_list_id: string;
  open_count: number;
}

export const api = {
  getBoards(archived = false): Promise<{ boards: BoardSummary[] }> {
    return request(`/api/boards/${archived ? "?archived=1" : ""}`);
  },

  createBoard(name: string, options: CreateBoardOptions = {}): Promise<{ board: Board }> {
    const payload: {
      name: string;
      workspace?: string;
      visibility?: BoardVisibility;
      color?: string;
      preset_type?: BoardPreset;
    } = { name };
    if (options.workspace) payload.workspace = options.workspace;
    if (options.visibility) payload.visibility = options.visibility;
    if (options.color !== undefined) payload.color = options.color;
    if (options.preset_type) payload.preset_type = options.preset_type;
    return request("/api/boards/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getBoard(boardId: string): Promise<{ board: Board }> {
    return request(`/api/boards/${boardId}/`);
  },

  syncBoard(boardId: string, rev?: number): Promise<SyncResponse> {
    const suffix =
      typeof rev === "number" && Number.isFinite(rev)
        ? `?rev=${encodeURIComponent(String(rev))}`
        : "";
    return request(`/api/boards/${boardId}/sync/${suffix}`, {}, false);
  },

  getPins(boardId: string): Promise<{ pins: string[]; pin_version: number }> {
    return request(`/api/boards/${boardId}/pins/`);
  },

  setPin(
    boardId: string,
    itemId: string,
    pinned: boolean
  ): Promise<{ pins: string[]; pin_version: number; changed: boolean }> {
    return request(`/api/boards/${boardId}/pins/`, {
      method: "POST",
      body: JSON.stringify({ item_id: itemId, pinned }),
    });
  },

  renameBoard(boardId: string, name: string): Promise<{ board: BoardSummary }> {
    return request(`/api/boards/${boardId}/`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
  },

  updateBoard(
    boardId: string,
    payload: UpdateBoardPayload
  ): Promise<{ board: BoardSummary }> {
    return request(`/api/boards/${boardId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  updateBoardColor(boardId: string, color: string): Promise<{ board: BoardSummary }> {
    return request(`/api/boards/${boardId}/`, {
      method: "PATCH",
      body: JSON.stringify({ color }),
    });
  },

  archiveBoard(boardId: string): Promise<{ archived: boolean; id: string; name: string }> {
    return request(`/api/boards/${boardId}/`, { method: "DELETE" });
  },

  restoreBoard(boardId: string): Promise<{ board: Board }> {
    return request(`/api/boards/${boardId}/restore/`, { method: "POST" });
  },

  addBoardMember(
    boardId: string,
    email: string,
    role: MemberRole
  ): Promise<{
    board: BoardSummary;
    invitation_sent: boolean;
    email_sent: boolean;
    pending_invite: boolean;
  }> {
    return request(`/api/boards/${boardId}/members/`, {
      method: "POST",
      body: JSON.stringify({ email, role }),
    });
  },

  updateBoardMember(
    boardId: string,
    userId: number,
    role: MemberRole
  ): Promise<{ board: BoardSummary }> {
    return request(`/api/boards/${boardId}/members/${userId}/`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
  },

  removeBoardMember(
    boardId: string,
    userId: number
  ): Promise<{ board: BoardSummary }> {
    return request(`/api/boards/${boardId}/members/${userId}/`, {
      method: "DELETE",
    });
  },

  getBoardActivity(boardId: string): Promise<{ activity: ActivityEntry[] }> {
    return request(`/api/boards/${boardId}/activity/`);
  },

  getBoardLabels(boardId: string): Promise<{ labels: Label[] }> {
    return request(`/api/boards/${boardId}/labels/`);
  },

  createLabel(boardId: string, name: string, color: string): Promise<{ label: Label }> {
    return request(`/api/boards/${boardId}/labels/`, {
      method: "POST",
      body: JSON.stringify({ name, color }),
    });
  },

  updateLabel(labelId: string, payload: UpdateLabelPayload): Promise<{ label: Label }> {
    return request(`/api/labels/${labelId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  deleteLabel(
    labelId: string
  ): Promise<{ deleted: boolean; type: string; id: string }> {
    return request(`/api/labels/${labelId}/`, { method: "DELETE" });
  },

  getWorkspaces(): Promise<{ workspaces: Workspace[] }> {
    return request("/api/workspaces/");
  },

  getWorkspace(workspaceId: string): Promise<{ workspace: Workspace }> {
    return request(`/api/workspaces/${workspaceId}/`);
  },

  createWorkspace(name: string): Promise<{ workspace: Workspace }> {
    return request("/api/workspaces/", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  },

  renameWorkspace(workspaceId: string, name: string): Promise<{ workspace: Workspace }> {
    return request(`/api/workspaces/${workspaceId}/`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
  },

  archiveWorkspace(
    workspaceId: string
  ): Promise<{ archived: boolean; type: string; id: string; name: string }> {
    return request(`/api/workspaces/${workspaceId}/`, { method: "DELETE" });
  },

  addWorkspaceMember(
    workspaceId: string,
    email: string,
    role: Exclude<WorkspaceMember["role"], "owner">
  ): Promise<{ workspace: Workspace }> {
    return request(`/api/workspaces/${workspaceId}/members/`, {
      method: "POST",
      body: JSON.stringify({ email, role }),
    });
  },

  updateWorkspaceMember(
    workspaceId: string,
    userId: number,
    role: Exclude<WorkspaceMember["role"], "owner">
  ): Promise<{ workspace: Workspace }> {
    return request(`/api/workspaces/${workspaceId}/members/${userId}/`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
  },

  removeWorkspaceMember(
    workspaceId: string,
    userId: number
  ): Promise<{ workspace: Workspace }> {
    return request(`/api/workspaces/${workspaceId}/members/${userId}/`, {
      method: "DELETE",
    });
  },

  getLists(query = "", boardId?: string): Promise<{ lists: TodoList[] }> {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (boardId) params.set("board_id", boardId);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return request(`/api/lists/${suffix}`);
  },

  createList(title: string, boardId?: string, color?: string): Promise<{ list: TodoList }> {
    const payload: { title: string; board_id?: string; color?: string } = { title };
    if (boardId) payload.board_id = boardId;
    if (color !== undefined) payload.color = color;
    return request("/api/lists/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateListColor(listId: string, color: string): Promise<{ list: TodoList }> {
    return request(`/api/lists/${listId}/`, {
      method: "PATCH",
      body: JSON.stringify({ color }),
    });
  },

  renameList(listId: string, title: string): Promise<{ list: TodoList }> {
    return request(`/api/lists/${listId}/`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    });
  },

  deleteList(listId: string): Promise<{ deleted: boolean }> {
    return request(`/api/lists/${listId}/`, { method: "DELETE" });
  },

  restoreList(listId: string): Promise<{ list: TodoList }> {
    return request(`/api/lists/${listId}/restore/`, { method: "POST" });
  },

  deleteListForever(listId: string): Promise<{ deleted: boolean; id: string }> {
    return request(`/api/lists/${listId}/delete-forever/`, { method: "DELETE" });
  },

  shareList(
    listId: string,
    email: string
  ): Promise<{
    list: TodoList;
    invitation_sent: boolean;
    email_sent: boolean;
    pending_invite: boolean;
  }> {
    return request(`/api/lists/${listId}/share/`, {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  unshareList(listId: string, userId: number): Promise<{ list: TodoList }> {
    return request(`/api/lists/${listId}/share/${userId}/`, { method: "DELETE" });
  },

  revokeInvitation(invitationId: string): Promise<{ revoked: boolean }> {
    return request(`/api/invitations/${invitationId}/`, { method: "DELETE" });
  },

  clearCompleted(
    listId: string
  ): Promise<{ list: TodoList; deleted_ids: string[] }> {
    return request(`/api/lists/${listId}/clear-completed/`, { method: "POST" });
  },

  reorderItems(listId: string, orderedIds: string[]): Promise<{ reordered: boolean }> {
    return request(`/api/lists/${listId}/reorder/`, {
      method: "POST",
      body: JSON.stringify({ ordered_ids: orderedIds }),
    });
  },

  createItem(
    listId: string,
    payload: CreateItemPayload
  ): Promise<{ item: TodoItem; open_count: number }> {
    return request(`/api/lists/${listId}/items/`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateItem(
    itemId: string,
    payload: UpdateItemPayload
  ): Promise<{ item: TodoItem; open_count: number; next_item?: TodoItem }> {
    return request<{ item: TodoItem; open_count: number; next_item?: TodoItem }>(
      `/api/items/${itemId}/`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ).catch((error: unknown) => {
      if (error instanceof ApiError) throw error;
      const fallback = enqueueOfflineItemUpdate(itemId, payload);
      if (fallback) return fallback;
      throw error;
    });
  },

  uploadCardCover(
    itemId: string,
    file: File
  ): Promise<{ cover_url: string }> {
    const formData = new FormData();
    formData.append("cover", file);
    return fetch(`/api/items/${itemId}/cover/`, {
      method: "POST",
      headers: { "X-CSRFToken": getCsrfToken() },
      credentials: "same-origin",
      body: formData,
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new ApiError(
          data.error || `Request failed (${response.status})`,
          response.status
        );
      }
      return data as { cover_url: string };
    });
  },

  removeCardCover(itemId: string): Promise<{ removed: boolean }> {
    return request(`/api/items/${itemId}/cover/`, { method: "DELETE" });
  },

  moveItem(
    itemId: string,
    listId: string,
    position: number | null = null
  ): Promise<MoveItemResponse> {
    return request(`/api/items/${itemId}/move/`, {
      method: "POST",
      body: JSON.stringify({ list_id: listId, position }),
    });
  },

  deleteItem(
    itemId: string
  ): Promise<{ deleted: boolean; open_count: number; type: string; id: string }> {
    return request(`/api/items/${itemId}/`, { method: "DELETE" });
  },

  restoreItem(itemId: string): Promise<{ item: TodoItem; open_count: number }> {
    return request(`/api/items/${itemId}/restore/`, { method: "POST" });
  },

  deleteItemForever(itemId: string): Promise<{ deleted: boolean; id: string }> {
    return request(`/api/items/${itemId}/delete-forever/`, { method: "DELETE" });
  },

  getActivity(listId: string): Promise<{ activity: ActivityEntry[] }> {
    return request(`/api/lists/${listId}/activity/`);
  },

  getTrash(): Promise<TrashContents> {
    return request("/api/trash/");
  },

  emptyTrash(): Promise<{ emptied: boolean }> {
    return request("/api/trash/empty/", { method: "POST" });
  },

  search(query: string): Promise<{ results: SearchResult[]; query: string }> {
    return request(`/api/search/?q=${encodeURIComponent(query)}`);
  },

  exportData(): Promise<Record<string, unknown>> {
    return request("/api/export/");
  },

  importData(
    payload: unknown
  ): Promise<{ imported_lists: number; imported_items: number; imported_labels?: number }> {
    return request("/api/import/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getStats(): Promise<StatsSummary> {
    return request("/api/stats/");
  },

  getItemComments(itemId: string): Promise<CommentListResponse> {
    return request(`/api/items/${itemId}/comments/`);
  },

  createComment(itemId: string, body: string): Promise<{ comment: CommentEntry }> {
    return request(`/api/items/${itemId}/comments/`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
  },

  updateComment(commentId: string, body: string): Promise<{ comment: CommentEntry }> {
    return request(`/api/comments/${commentId}/`, {
      method: "PATCH",
      body: JSON.stringify({ body }),
    });
  },

  deleteComment(
    commentId: string
  ): Promise<{ deleted: boolean; type: string; id: string }> {
    return request(`/api/comments/${commentId}/`, { method: "DELETE" });
  },

  getNotifications(options: { unread?: boolean; limit?: number } = {}): Promise<NotificationListResponse> {
    const params = new URLSearchParams();
    if (options.unread) params.set("unread", "1");
    if (typeof options.limit === "number") params.set("limit", String(options.limit));
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return request(`/api/notifications/${suffix}`);
  },

  markNotificationRead(
    id: number
  ): Promise<{ notification: NotificationEntry; unread_count: number }> {
    return request(`/api/notifications/${id}/read/`, { method: "POST" });
  },

  markAllNotificationsRead(): Promise<{ updated: number; unread_count: number }> {
    return request("/api/notifications/read-all/", { method: "POST" });
  },

  getBoardAudit(boardId: string): Promise<AuditListResponse> {
    return request(`/api/boards/${boardId}/audit/`);
  },

  getWorkspaceAudit(workspaceId: string): Promise<AuditListResponse> {
    return request(`/api/workspaces/${workspaceId}/audit/`);
  },

  getTemplates(workspace?: string): Promise<{ templates: BoardTemplate[] }> {
    const suffix = workspace
      ? `?workspace=${encodeURIComponent(workspace)}`
      : "";
    return request(`/api/templates/${suffix}`);
  },

  createTemplate(payload: CreateTemplatePayload): Promise<{ template: BoardTemplate }> {
    return request("/api/templates/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteTemplate(
    id: string
  ): Promise<{ deleted: boolean; type: string; id: string }> {
    return request(`/api/templates/${id}/`, { method: "DELETE" });
  },

  applyTemplate(
    id: string,
    payload: ApplyTemplatePayload
  ): Promise<TemplateApplyResult> {
    return request(`/api/templates/${id}/apply/`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getCalendar(start?: string, end?: string): Promise<CalendarResponse> {
    const params = new URLSearchParams();
    if (start) params.set("start", start);
    if (end) params.set("end", end);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return request(`/api/calendar/${suffix}`);
  },

  transferBoard(boardId: string, email: string): Promise<TransferResponse> {
    return request(`/api/boards/${boardId}/transfer/`, {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  getPreferences(): Promise<{ preferences: UserPreferences }> {
    return request("/api/me/preferences/");
  },

  updatePreferences(
    payload: UpdatePreferencesPayload
  ): Promise<{ preferences: UserPreferences }> {
    return request("/api/me/preferences/", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  getOnboarding(): Promise<OnboardingResponse> {
    return request("/api/me/onboarding/");
  },

  updateOnboarding(
    payload: UpdateOnboardingPayload
  ): Promise<OnboardingResponse> {
    return request("/api/me/onboarding/", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  getGuestLinks(boardId: string): Promise<GuestLinkListResponse> {
    return request(`/api/boards/${boardId}/guest-links/`);
  },

  createGuestLink(
    boardId: string,
    payload: CreateGuestLinkPayload
  ): Promise<{ guest_link: GuestLinkEntry }> {
    return request(`/api/boards/${boardId}/guest-links/`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  revokeGuestLink(
    id: string
  ): Promise<{ revoked: boolean; type: string; id: string }> {
    return request(`/api/guest-links/${id}/`, { method: "DELETE" });
  },
};

export type { BoardMember };
