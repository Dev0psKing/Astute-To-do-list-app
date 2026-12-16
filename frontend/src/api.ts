import {
  ActivityEntry,
  CreateItemPayload,
  Recurrence,
  SearchResult,
  TodoItem,
  TodoList,
  TrashContents,
} from "./types";

function getCsrfToken(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]');
  return meta ? meta.content : "";
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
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
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data as T;
}

export interface UpdateItemPayload {
  text?: string;
  is_done?: boolean;
  due_date?: string | null;
  priority?: number;
  recurrence?: Recurrence;
}

export const api = {
  getLists(query = ""): Promise<{ lists: TodoList[] }> {
    const suffix = query ? `?q=${encodeURIComponent(query)}` : "";
    return request(`/api/lists/${suffix}`);
  },

  createList(title: string): Promise<{ list: TodoList }> {
    return request("/api/lists/", {
      method: "POST",
      body: JSON.stringify({ title }),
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

  shareList(listId: string, email: string): Promise<{ list: TodoList }> {
    return request(`/api/lists/${listId}/share/`, {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  unshareList(listId: string, userId: number): Promise<{ list: TodoList }> {
    return request(`/api/lists/${listId}/share/${userId}/`, { method: "DELETE" });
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
};
