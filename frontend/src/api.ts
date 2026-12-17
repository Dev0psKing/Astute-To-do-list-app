import {
  ActivityEntry,
  Board,
  BoardMember,
  BoardSummary,
  CreateItemPayload,
  MemberRole,
  Recurrence,
  SearchResult,
  StatsSummary,
  SyncResponse,
  TodoItem,
  TodoList,
  TrashContents,
} from "./types";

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

async function request<T>(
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
      throw new ApiError(data.error || `Request failed (${response.status})`, response.status);
    }
    return data as T;
  } finally {
    if (trackLocal) pendingLocalRequests = Math.max(0, pendingLocalRequests - 1);
  }
}

export interface UpdateItemPayload {
  text?: string;
  notes?: string;
  is_done?: boolean;
  due_date?: string | null;
  priority?: number;
  recurrence?: Recurrence;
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

  createBoard(name: string): Promise<{ board: Board }> {
    return request("/api/boards/", {
      method: "POST",
      body: JSON.stringify({ name }),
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

  renameBoard(boardId: string, name: string): Promise<{ board: BoardSummary }> {
    return request(`/api/boards/${boardId}/`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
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

  getLists(query = "", boardId?: string): Promise<{ lists: TodoList[] }> {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (boardId) params.set("board_id", boardId);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return request(`/api/lists/${suffix}`);
  },

  createList(title: string, boardId?: string): Promise<{ list: TodoList }> {
    return request("/api/lists/", {
      method: "POST",
      body: JSON.stringify(boardId ? { title, board_id: boardId } : { title }),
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
    return request(`/api/items/${itemId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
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

  getActivity(listId: string): Promise<{ activity: ActivityEntry[] }> {
    return request(`/api/lists/${listId}/activity/`);
  },

  getTrash(): Promise<TrashContents> {
    return request("/api/trash/");
  },

  search(query: string): Promise<{ results: SearchResult[]; query: string }> {
    return request(`/api/search/?q=${encodeURIComponent(query)}`);
  },

  exportData(): Promise<Record<string, unknown>> {
    return request("/api/export/");
  },

  importData(payload: unknown): Promise<{ imported_lists: number; imported_items: number }> {
    return request("/api/import/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getStats(): Promise<StatsSummary> {
    return request("/api/stats/");
  },
};

export type { BoardMember };
