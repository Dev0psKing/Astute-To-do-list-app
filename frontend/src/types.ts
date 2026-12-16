export type FilterMode = "all" | "open" | "done";
export type Priority = 1 | 2 | 3;
export type Recurrence = "none" | "daily" | "weekly" | "monthly";

export interface TodoItem {
  id: string;
  text: string;
  is_done: boolean;
  due_date: string | null;
  is_overdue: boolean;
  position: number;
  priority: Priority;
  priority_label: string;
  recurrence: Recurrence;
  recurrence_label: string;
  completed_at: string | null;
  parent_id: string | null;
  subtasks: TodoItem[];
}

export interface SharedUser {
  id: number;
  email: string;
}

export interface TodoList {
  id: string;
  title: string;
  is_owner: boolean;
  owner_email: string;
  shared_with: string[];
  shared_users: SharedUser[];
  open_count: number;
  items: TodoItem[];
}

export interface SearchResult {
  list_id: string;
  list_title: string;
  item: TodoItem;
}

export interface ActivityEntry {
  id: string;
  actor_email: string;
  action: string;
  detail: string;
  created_at: string;
}

export interface TrashList {
  id: string;
  title: string;
  deleted_at: string;
}

export interface TrashItem {
  id: string;
  text: string;
  list_id: string;
  list_title: string;
  deleted_at: string;
}

export interface TrashContents {
  lists: TrashList[];
  items: TrashItem[];
}

export interface CreateItemPayload {
  text: string;
  due_date?: string | null;
  priority?: Priority;
  recurrence?: Recurrence;
  parent_id?: string | null;
}
