export type FilterMode = "all" | "open" | "done";
export type Priority = 1 | 2 | 3;
export type Recurrence = "none" | "daily" | "weekly" | "monthly";
export type SortMode = "manual" | "priority" | "due";
export type BoardRole =
  | "owner"
  | "admin"
  | "editor"
  | "viewer"
  | "guest"
  | "workspace_viewer";
export type MemberRole = "admin" | "editor" | "viewer";
export type WorkspaceRole = "owner" | "admin" | "member";
export type BoardVisibility = "private" | "workspace";

/** Experience preset (D1): never a permission. */
export type BoardPreset = "personal" | "team";

export interface WorkspaceMember {
  id: number;
  user_id: number;
  email: string;
  name: string;
  role: WorkspaceRole;
}

export interface Workspace {
  id: string;
  name: string;
  role: WorkspaceRole | null;
  is_owner: boolean;
  boards_count: number;
  members?: WorkspaceMember[];
  created_at?: string;
  archived_at?: string | null;
}

export interface Label {
  id: string;
  name: string;
  color: string;
  position: number;
}

export interface ItemLabel {
  id: string;
  name: string;
  color: string;
}

export interface ItemAssignee {
  id: number;
  name: string;
  email: string;
  avatar_url?: string | null;
}

export interface CreatorSummary {
  id: number;
  name: string;
  email: string;
  avatar_url?: string | null;
}

export interface TodoItem {
  id: string;
  text: string;
  notes: string;
  is_done: boolean;
  due_date: string | null;
  is_overdue: boolean;
  position: number;
  color: string;
  priority: Priority;
  priority_label: string;
  recurrence: Recurrence;
  recurrence_label: string;
  completed_at: string | null;
  created_at?: string | null;
  creator?: CreatorSummary | null;
  cover_url?: string | null;
  parent_id: string | null;
  subtasks: TodoItem[];
  labels?: ItemLabel[];
  assignees?: ItemAssignee[];
  approval_status?: "none" | "pending" | "approved";
  approval_by?: ItemAssignee | null;
  approval_at?: string | null;
}

export interface SharedUser {
  id: number;
  email: string;
  avatar_url?: string | null;
}

export interface BoardMember {
  id: number;
  user_id: number;
  email: string;
  name: string;
  role: BoardRole;
  avatar_url?: string | null;
}

export interface PresenceUser {
  id: number;
  user_id: number;
  name: string;
  email: string;
  is_self: boolean;
  avatar_url?: string | null;
}

export interface PendingInvite {
  id: string;
  email: string;
  role: MemberRole;
  kind: "board" | "list";
  created_at: string;
  expires_at: string;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Canonical accent colour: uppercase ``#RRGGBB`` for any valid hex value
 * (preset or custom), or ``""`` for anything else / no accent. Only values
 * passing this check may reach inline styles.
 */
export function normalizeAccentColor(value: unknown): string {
  return typeof value === "string" && HEX_COLOR_RE.test(value)
    ? value.toUpperCase()
    : "";
}

/** Curated accent presets. Empty string means the default appearance. */
export const COLUMN_COLORS = [
  { name: "None", value: "" },
  { name: "Red", value: "#E45858" },
  { name: "Orange", value: "#E8853D" },
  { name: "Amber", value: "#D5A323" },
  { name: "Green", value: "#4FA886" },
  { name: "Teal", value: "#3DA5A5" },
  { name: "Blue", value: "#5B8DEF" },
  { name: "Purple", value: "#9B7EDE" },
  { name: "Pink", value: "#D4699E" },
  { name: "Slate", value: "#7C9CB8" },
] as const;

export interface TodoList {
  id: string;
  title: string;
  color: string;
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
  color: string;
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
  preset_type?: BoardPreset;
  review_enabled?: boolean;
  workspace?: { id: string; name: string } | null;
  visibility?: BoardVisibility;
  labels?: Label[];
}

export interface Board extends BoardSummary {
  lists: TodoList[];
}

export interface SyncResponse {
  changed: boolean;
  revision: number;
  pin_version?: number;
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
  purge_after: string | null;
}

export interface TrashItem {
  id: string;
  text: string;
  list_id: string;
  list_title: string;
  board_id: string;
  board_name: string;
  deleted_at: string;
  purge_after: string | null;
  can_delete: boolean;
}

export interface TrashContents {
  boards: TrashBoard[];
  lists: TrashList[];
  items: TrashItem[];
  can_empty: boolean;
}

export interface CreateItemPayload {
  text: string;
  notes?: string;
  due_date?: string | null;
  priority?: Priority;
  recurrence?: Recurrence;
  color?: string;
  parent_id?: string | null;
  label_ids?: string[];
  assignee_ids?: number[];
}

export interface StatsSummary {
  members: number;
  active_now: number;
}

export interface UserSummary {
  id: number;
  name: string;
  email: string;
  avatar_url?: string | null;
}

export interface CommentEntry {
  id: string;
  item_id: string;
  author: UserSummary | null;
  author_name: string;
  author_email: string;
  body: string;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  is_deleted: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export interface CommentListResponse {
  comments: CommentEntry[];
  can_comment: boolean;
}

export interface NotificationEntry {
  id: number;
  kind: string;
  message: string;
  read_at: string | null;
  is_read: boolean;
  created_at: string;
  actor: UserSummary | null;
  board_id: string | null;
  list_id: string | null;
  item_id: string | null;
  comment_id: string | null;
}

export interface NotificationListResponse {
  notifications: NotificationEntry[];
  unread_count: number;
}

export interface AuditEventEntry {
  id: number;
  action: string;
  actor: UserSummary | null;
  workspace_id: string | null;
  board: { id: string; name: string } | null;
  target_type: string;
  target_id: string;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface AuditListResponse {
  events: AuditEventEntry[];
}

export interface TemplateLabel {
  name: string;
  color: string;
}

export interface TemplateItem {
  text: string;
  notes?: string;
  priority?: Priority;
  recurrence?: Recurrence;
  due_offset_days?: number | null;
  labels?: string[];
}

export interface TemplateList {
  title: string;
  color?: string;
  items: TemplateItem[];
}

export interface TemplateStructure {
  labels?: TemplateLabel[];
  lists?: TemplateList[];
  color?: string;
}

export interface BoardTemplate {
  id: string;
  name: string;
  description: string;
  structure: TemplateStructure;
  is_system: boolean;
  workspace: { id: string; name: string } | null;
  created_at: string;
  can_delete: boolean;
}

export interface TemplateApplyResult {
  template: BoardTemplate;
  board: Board;
  created: boolean;
  applied: {
    labels_created: number;
    lists_created: number;
    items_created: number;
  };
}

export interface CreateTemplatePayload {
  name: string;
  description?: string;
  structure?: TemplateStructure;
  board_id?: string;
  workspace?: string;
}

export interface ApplyTemplatePayload {
  board_id?: string;
  name?: string;
  workspace?: string;
  visibility?: BoardVisibility;
}

export interface CalendarItem {
  id: string;
  text: string;
  is_done: boolean;
  is_overdue: boolean;
  due_date: string | null;
  priority: Priority;
  priority_label: string;
  board: { id: string; name: string };
  list: { id: string; title: string };
  labels: ItemLabel[];
}

export interface CalendarResponse {
  start: string;
  end: string;
  items: CalendarItem[];
}

export interface TransferResponse {
  transferred: boolean;
  board: BoardSummary;
  new_owner: UserSummary;
}

export interface LanguageOption {
  code: string;
  name: string;
}

export interface UserPreferences {
  data_saver: boolean;
  shared_device: boolean;
  language: string;
  languages: LanguageOption[];
  plan: PlanSummary;
}

export interface PlanSummary {
  code: "standard" | "pro";
  name: string;
  limits: Record<string, number | null>;
  trash_retention_days: number;
  activity_retention_days: number;
  pro_trash_retention_options: number[];
}

export interface UpdatePreferencesPayload {
  data_saver?: boolean;
  shared_device?: boolean;
  language?: string;
  trash_retention_days?: number;
}

export interface GuestLinkEntry {
  id: string;
  token: string;
  url: string;
  board_id: string;
  list: { id: string; title: string } | null;
  role: "viewer" | "editor";
  expires_at: string | null;
  has_password: boolean;
  revoked_at: string | null;
  created_at: string;
  is_expired: boolean;
  is_active: boolean;
}

export interface CreateGuestLinkPayload {
  role: "viewer" | "editor";
  list_id?: string;
  expires_in_days?: number;
  expires_at?: string;
  password?: string;
}

export interface GuestLinkListResponse {
  guest_links: GuestLinkEntry[];
}

export interface UserOnboardingState {
  starter_board_created: boolean;
  tour_completed: boolean;
}

export interface OnboardingResponse {
  onboarding: UserOnboardingState;
  show_tour: boolean;
}

export interface UpdateOnboardingPayload {
  tour_completed: boolean;
}
