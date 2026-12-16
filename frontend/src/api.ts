import { TodoItem, TodoList } from "./types";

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

export const api = {
  getLists(): Promise<{ lists: TodoList[] }> {
    return request("/api/lists/");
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
    return request(`/api/lists/${listId}/`, {
      method: "DELETE",
    });
  },

  shareList(listId: string, email: string): Promise<{ list: TodoList }> {
    return request(`/api/lists/${listId}/share/`, {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  clearCompleted(listId: string): Promise<{ list: TodoList }> {
    return request(`/api/lists/${listId}/clear-completed/`, {
      method: "POST",
    });
  },

  reorderItems(listId: string, orderedIds: string[]): Promise<{ reordered: boolean }> {
    return request(`/api/lists/${listId}/reorder/`, {
      method: "POST",
      body: JSON.stringify({ ordered_ids: orderedIds }),
    });
  },

  createItem(listId: string, text: string, dueDate: string | null): Promise<{ item: TodoItem; open_count: number }> {
    return request(`/api/lists/${listId}/items/`, {
      method: "POST",
      body: JSON.stringify({ text, due_date: dueDate || null }),
    });
  },

  updateItem(
    itemId: string,
    payload: Partial<{ text: string; is_done: boolean; due_date: string | null }>
  ): Promise<{ item: TodoItem; open_count: number }> {
    return request(`/api/items/${itemId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  deleteItem(itemId: string): Promise<{ deleted: boolean; open_count: number }> {
    return request(`/api/items/${itemId}/`, {
      method: "DELETE",
    });
  },
};