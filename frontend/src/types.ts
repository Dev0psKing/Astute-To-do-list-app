export type FilterMode = "all" | "open" | "done";
export type Priority = 1 | 2 | 3;
export type Recurrence = "none" | "daily" | "weekly" | "monthly";
export type SortMode = "manual" | "priority" | "due";
export type BoardRole = "owner" | "editor" | "viewer" | "guest";
export type MemberRole = "editor" | "viewer";

export interface TodoItem {
  id: string;
  text: string;
  notes: string;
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

export interface BoardMember {
  id: number;
  user_id: number;
  email: string;
  name: string;
  role: BoardRole;
}

export interface PresenceUser {
  id: number;
  user_id: number;
  name: string;
  email: string;
  is_self: boolean;
}

export interface PendingInvite {
  id: string;
  email: string;
  role: MemberRole;
  kind: "board" | "list";
  created_at: string;
  expires_at: string;
}

export interface TodoList {
  id: string;
  title: string;
  board_id: string;
  board_name: string;
  is_owner: boolean;
  is_list_owner: boolean;
  is_board_owner: boolean;
  can_manage: boolean;
  can_edit: boolean;
  read_only: boolean;
  role: BoardRole | null;
  owner_email: string;
  shared_with: string[];
  shared_users: SharedUser[];
  pending_invites: PendingInvite[];
  open_count: number;
  items: TodoItem[];
}

export interface BoardSummary {
  id: string;
  name: string;
  owner_email: string;
  role: BoardRole | null;
  is_owner: boolean;
  is_board_owner: boolean;
  can_manage: boolean;
  member_count: number;
  members: BoardMember[];
  pending_invites: PendingInvite[];
  list_count: number;
  open_count: number;
  revision: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface Board extends BoardSummary {
  lists: TodoList[];
}

export interface SyncResponse {
  changed: boolean;
  revision: number;
  boards: BoardSummary[];
  presence: PresenceUser[];
  self_id: number;
  board?: Board;
}

export interface SearchResult {
  list_id: string;
  list_title: string;
  board_id: string;
  board_name: string;
  item: TodoItem;
}

export interface ActivityEntry {
  id: string;
  list_id?: string | null;
  list_title?: string | null;
  actor_email: string;
  action: string;
  detail: string;
  created_at: string;
}

export interface TrashBoard {
  id: string;
  name: string;
  archived_at: string;
  list_count: number;
}

export interface TrashList {
  id: string;
  title: string;
  board_id: string;
  board_name: string;
  deleted_at: string;
}

export interface TrashItem {
  id: string;
  text: string;
  list_id: string;
  list_title: string;
  board_id: string;
  board_name: string;
  deleted_at: string;
}

export interface TrashContents {
  boards: TrashBoard[];
  lists: TrashList[];
  items: TrashItem[];
}

export interface CreateItemPayload {
  text: string;
  notes?: string;
  due_date?: string | null;
  priority?: Priority;
  recurrence?: Recurrence;
  parent_id?: string | null;
}

export interface StatsSummary {
  members: number;
  active_now: number;
}
