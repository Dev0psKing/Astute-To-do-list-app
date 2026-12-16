export interface TodoItem {
  id: string;
  text: string;
  is_done: boolean;
  due_date: string | null;
  is_overdue: boolean;
  position: number;
}

export interface TodoList {
  id: string;
  title: string;
  is_owner: boolean;
  owner_email: string;
  shared_with: string[];
  open_count: number;
  items: TodoItem[];
}

export type FilterMode = "all" | "open" | "done";