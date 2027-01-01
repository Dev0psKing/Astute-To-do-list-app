// ---------------------------------------------------------------------------
// Offline snapshot cache + write queue.
//
// This module intentionally avoids importing api.ts/controller.ts so both can
// depend on it without creating an import cycle. Network calls here use raw
// fetch with the same CSRF/credentials conventions as api.ts.
// ---------------------------------------------------------------------------

import { $, esc } from "./dom";
import { featureOn } from "./flags";
import { state } from "./state";
import {
  Board,
  BoardSummary,
  CreateItemPayload,
  Priority,
  Recurrence,
  TodoItem,
  TodoList,
  Workspace,
  normalizeAccentColor,
} from "./types";

const CACHE_KEY = "astute-offline-cache-v1";
const QUEUE_KEY = "astute-offline-queue-v1";
const SHARED_DEVICE_KEY = "astute-shared-device";
const MAX_CACHED_BOARDS = 5;
const MAX_QUEUE_ENTRIES = 100;

const SUPPORTED_UPDATE_KEYS = new Set([
  "is_done",
  "text",
  "notes",
  "due_date",
  "color",
  "priority",
  "recurrence",
]);

const PRIORITY_LABEL: Record<Priority, string> = {
  1: "High",
  2: "Medium",
  3: "Low",
};

const RECURRENCE_LABEL: Record<Recurrence, string> = {
  none: "Never",
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
};

export interface OfflineUpdatePayload {
  text?: string;
  notes?: string;
  is_done?: boolean;
  due_date?: string | null;
  priority?: number;
  recurrence?: Recurrence;
  label_ids?: string[];
  assignee_ids?: number[];
}

interface OfflineCache {
  userId: number | null;
  boards: BoardSummary[];
  workspaces: Workspace[];
  activeBoardId: string | null;
  boardsById: Record<string, Board>;
  savedAt: string;
}

interface OfflineQueueEntry {
  kind?: "update" | "create";
  itemId: string;
  listId?: string;
  payload: Record<string, unknown>;
  queuedAt: string;
  error?: string;
}

let flushing = false;

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function storageRemove(key: string): boolean {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function currentUserId(): number | null {
  if (state.selfId !== null) return state.selfId;
  const raw = $("#app")?.dataset.userId;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

export function isSharedDevice(): boolean {
  return storageGet(SHARED_DEVICE_KEY) === "1";
}

export function offlineStorageEnabled(): boolean {
  return featureOn("offline") && !isSharedDevice();
}

export function isNetworkOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function readCache(): OfflineCache | null {
  const raw = storageGet(CACHE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<OfflineCache>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      userId: typeof parsed.userId === "number" ? parsed.userId : null,
      boards: Array.isArray(parsed.boards) ? (parsed.boards as BoardSummary[]) : [],
      workspaces: Array.isArray(parsed.workspaces)
        ? (parsed.workspaces as Workspace[])
        : [],
      activeBoardId:
        typeof parsed.activeBoardId === "string" ? parsed.activeBoardId : null,
      boardsById:
        parsed.boardsById && typeof parsed.boardsById === "object"
          ? (parsed.boardsById as Record<string, Board>)
          : {},
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
    };
  } catch {
    return null;
  }
}

function readQueue(): OfflineQueueEntry[] {
  const raw = storageGet(QUEUE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const userId = currentUserId();
    if (userId === null) return [];
    let entries: unknown[];
    if (Array.isArray(parsed)) {
      if (readCache()?.userId !== userId && readSnapshot()?.userId !== userId) return [];
      entries = parsed;
    } else if (parsed?.userId === userId && Array.isArray(parsed?.entries)) {
      entries = parsed.entries;
    } else {
      return [];
    }
    return entries.filter(
      (entry: unknown): entry is OfflineQueueEntry =>
        entry !== null &&
        typeof entry === "object" &&
        "itemId" in entry &&
        typeof entry.itemId === "string" &&
        "payload" in entry &&
        typeof entry.payload === "object" &&
        entry.payload !== null
    ).map((entry: OfflineQueueEntry) => ({
      ...entry,
      kind: entry.kind === "create" ? "create" : "update",
    }));
  } catch {
    return [];
  }
}

function writeQueue(queue: OfflineQueueEntry[]): boolean {
  if (!queue.length) {
    return storageRemove(QUEUE_KEY);
  }
  const userId = currentUserId();
  if (userId === null) return false;
  return storageSet(QUEUE_KEY, JSON.stringify({ userId, entries: queue }));
}

function sameUserCache(cache: OfflineCache | null): OfflineCache | null {
  if (!cache) return null;
  const userId = currentUserId();
  if (userId !== null && cache.userId !== null && cache.userId !== userId) {
    return null;
  }
  return cache;
}

export function persistOfflineState(): void {
  if (!offlineStorageEnabled()) return;
  const existing = sameUserCache(readCache());
  const board = state.board;
  const boards = state.boards.length ? state.boards : existing?.boards ?? [];
  const workspaces = state.workspaces.length
    ? state.workspaces
    : existing?.workspaces ?? [];
  const activeBoardId = state.activeBoardId ?? existing?.activeBoardId ?? null;

  const boardsById: Record<string, Board> = {};
  let kept = 0;
  if (board && board.id) {
    boardsById[board.id] = board;
    kept += 1;
  }
  for (const [id, cached] of Object.entries(existing?.boardsById ?? {})) {
    if (kept >= MAX_CACHED_BOARDS) break;
    if (boardsById[id]) continue;
    boardsById[id] = cached;
    kept += 1;
  }

  const cache: OfflineCache = {
    userId: currentUserId(),
    boards,
    workspaces,
    activeBoardId,
    boardsById,
    savedAt: new Date().toISOString(),
  };
  storageSet(CACHE_KEY, JSON.stringify(cache));
}

export function cachedBoards(): BoardSummary[] | null {
  if (!offlineStorageEnabled()) return null;
  const cache = sameUserCache(readCache());
  return cache?.boards?.length ? cache.boards : null;
}

export function cachedWorkspaces(): Workspace[] | null {
  if (!offlineStorageEnabled()) return null;
  const cache = sameUserCache(readCache());
  return cache?.workspaces ?? null;
}

export function cachedBoard(boardId: string): Board | null {
  if (!offlineStorageEnabled()) return null;
  const cache = sameUserCache(readCache());
  const board = cache?.boardsById?.[boardId];
  return board ?? null;
}

export function cachedActiveBoardId(): string | null {
  if (!offlineStorageEnabled()) return null;
  const cache = sameUserCache(readCache());
  return cache?.activeBoardId ?? null;
}

export function offlineSavedAt(): string {
  return sameUserCache(readCache())?.savedAt ?? "";
}

export function clearOfflineData(): boolean {
  const cacheCleared = storageRemove(CACHE_KEY);
  const queueCleared = storageRemove(QUEUE_KEY);
  updateOfflineBanner();
  return cacheCleared && queueCleared;
}

// ---------------------------------------------------------------------------
// Visit snapshot for instant paint (Phase 2). Deliberately separate from the
// offline feature flag: this is a read-only paint optimisation, not offline
// sync. It is keyed to the signed-in user, disabled on shared devices, and
// purged on logout / 401. Snapshot data is NEVER treated as permission
// state - Django revalidates every operation; a revoked board painted from
// snapshot is purged as soon as the background revalidation returns 404.
// ---------------------------------------------------------------------------

const SNAPSHOT_KEY = "astute-snapshot-v1";
const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SNAPSHOT_MAX_BOARDS = 3;
const SNAPSHOT_PERSIST_DEBOUNCE_MS = 400;

interface VisitSnapshot {
  userId: number;
  boards: BoardSummary[];
  workspaces: Workspace[];
  activeBoardId: string | null;
  boardsById: Record<string, Board>;
  recentIds: string[];
  pinsByBoard: Record<string, { pins: string[]; version: number | null }>;
  savedAt: string;
}

let snapshotTimer: number | undefined;

export function snapshotEnabled(): boolean {
  return !isSharedDevice() && currentUserId() !== null;
}

export function scheduleSnapshotPersist(): void {
  if (!snapshotEnabled()) return;
  if (snapshotTimer !== undefined) window.clearTimeout(snapshotTimer);
  snapshotTimer = window.setTimeout(() => {
    snapshotTimer = undefined;
    persistSnapshotNow();
  }, SNAPSHOT_PERSIST_DEBOUNCE_MS);
}

function containsTempItem(board: Board | null): boolean {
  if (!board) return false;
  for (const list of board.lists) {
    for (const item of list.items) {
      if (item.id.startsWith("temp-")) return true;
      if (item.subtasks.some((s) => s.id.startsWith("temp-"))) return true;
    }
  }
  return false;
}

export function persistSnapshotNow(): void {
  if (!snapshotEnabled()) return;
  const userId = currentUserId();
  if (userId === null || containsTempItem(state.board)) return;
  // While a board is still streaming its deferred tail (Phase 3), wait for
  // the next debounce instead of stringifying/writing the whole snapshot
  // into the first-paint window. The DOM marker is the cross-module signal
  // (this module must not import boardView); persistence resumes as soon
  // as the render completes, at most one debounce later.
  if ($("#board")?.dataset.renderState === "initial") {
    scheduleSnapshotPersist();
    return;
  }
  const existing = readSnapshot();
  const boardsById: Record<string, Board> = { ...(existing?.boardsById ?? {}) };
  let recentIds = [...(existing?.recentIds ?? [])];
  const pinsByBoard: Record<string, VisitSnapshot["pinsByBoard"][string]> = {
    ...(existing?.pinsByBoard ?? {}),
  };
  if (state.board) {
    boardsById[state.board.id] = state.board;
    recentIds = [state.board.id, ...recentIds.filter((id) => id !== state.board?.id)];
    pinsByBoard[state.board.id] = {
      pins: [...state.pinnedIds],
      version: state.pinVersion,
    };
  }
  recentIds = recentIds.slice(0, SNAPSHOT_MAX_BOARDS);
  for (const id of Object.keys(boardsById)) {
    if (!recentIds.includes(id)) delete boardsById[id];
  }
  const snapshot: VisitSnapshot = {
    userId,
    boards: state.boards,
    workspaces: state.workspaces,
    activeBoardId: state.activeBoardId,
    boardsById,
    recentIds,
    pinsByBoard,
    savedAt: new Date().toISOString(),
  };
  storageSet(SNAPSHOT_KEY, JSON.stringify(snapshot));
}

export function readSnapshot(): VisitSnapshot | null {
  if (isSharedDevice()) return null;
  const raw = storageGet(SNAPSHOT_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<VisitSnapshot>;
    if (!parsed || typeof parsed !== "object") return null;
    const userId = currentUserId();
    if (userId !== null && typeof parsed.userId === "number" && parsed.userId !== userId) {
      return null;
    }
    const savedAt = Date.parse(parsed.savedAt || "");
    if (!Number.isFinite(savedAt) || Date.now() - savedAt > SNAPSHOT_MAX_AGE_MS) {
      storageRemove(SNAPSHOT_KEY);
      return null;
    }
    return {
      userId: typeof parsed.userId === "number" ? parsed.userId : (userId ?? 0),
      boards: Array.isArray(parsed.boards) ? parsed.boards : [],
      workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces : [],
      activeBoardId: typeof parsed.activeBoardId === "string" ? parsed.activeBoardId : null,
      boardsById: parsed.boardsById && typeof parsed.boardsById === "object" ? parsed.boardsById : {},
      recentIds: Array.isArray(parsed.recentIds) ? parsed.recentIds : [],
      pinsByBoard: parsed.pinsByBoard && typeof parsed.pinsByBoard === "object" ? parsed.pinsByBoard : {},
      savedAt: parsed.savedAt || "",
    };
  } catch {
    return null;
  }
}

export function offlineWorkspaceSnapshot(): VisitSnapshot | null {
  if (!featureOn("offline") || isSharedDevice()) return null;
  const cached = readCache();
  const snapshot = readSnapshot();
  const cachedAt = Date.parse(cached?.savedAt ?? "");
  const userId = cached?.userId ?? null;
  if (
    !cached ||
    !Number.isFinite(cachedAt) ||
    Date.now() - cachedAt > SNAPSHOT_MAX_AGE_MS ||
    userId === null ||
    (snapshot?.userId !== undefined && cached?.userId !== snapshot.userId)
  ) {
    return null;
  }
  state.selfId = userId;

  const boardsById = { ...(cached.boardsById ?? {}), ...(snapshot?.boardsById ?? {}) };
  const recentIds = [
    ...new Set([...(snapshot?.recentIds ?? []), ...Object.keys(cached.boardsById ?? {})]),
  ];
  const result: VisitSnapshot = {
    userId,
    boards: snapshot?.boards.length ? snapshot.boards : cached?.boards ?? [],
    workspaces: snapshot?.workspaces.length ? snapshot.workspaces : cached?.workspaces ?? [],
    activeBoardId: snapshot?.activeBoardId ?? cached?.activeBoardId ?? null,
    boardsById,
    recentIds: recentIds.filter((id) => id in boardsById).slice(0, MAX_CACHED_BOARDS),
    pinsByBoard: snapshot?.pinsByBoard ?? {},
    savedAt: snapshot?.savedAt ?? cached?.savedAt ?? "",
  };
  replayPendingQueue(result);
  return result;
}

export function clearSnapshot(): boolean {
  return storageRemove(SNAPSHOT_KEY);
}

export function clearSnapshotBoard(boardId: string): void {
  const snap = readSnapshot();
  if (snap && boardId in snap.boardsById) {
    delete snap.boardsById[boardId];
    delete snap.pinsByBoard[boardId];
    snap.recentIds = snap.recentIds.filter((id) => id !== boardId);
    if (snap.activeBoardId === boardId) snap.activeBoardId = snap.recentIds[0] ?? null;
    snap.savedAt = new Date().toISOString();
    storageSet(SNAPSHOT_KEY, JSON.stringify(snap));
  }
  const cache = sameUserCache(readCache());
  if (cache && boardId in cache.boardsById) {
    delete cache.boardsById[boardId];
    cache.boards = cache.boards.filter((board) => board.id !== boardId);
    if (cache.activeBoardId === boardId) {
      cache.activeBoardId = Object.keys(cache.boardsById)[0] ?? null;
    }
    cache.savedAt = new Date().toISOString();
    storageSet(CACHE_KEY, JSON.stringify(cache));
  }
}

export function setSharedDevicePreference(enabled: boolean): void {
  if (enabled) {
    storageSet(SHARED_DEVICE_KEY, "1");
    clearOfflineData();
    clearSnapshot();
  } else {
    storageRemove(SHARED_DEVICE_KEY);
    updateOfflineBanner();
  }
}

function queueKey(id: string): string {
  return id;
}

function isoToday(): string {
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

interface LocatedItem {
  list: TodoList;
  item: TodoItem;
  parent: TodoItem | null;
}

function locate(itemId: string): LocatedItem | null {
  for (const list of state.board?.lists ?? []) {
    for (const item of list.items) {
      if (item.id === itemId) return { list, item, parent: null };
      for (const subtask of item.subtasks) {
        if (subtask.id === itemId) return { list, item: subtask, parent: item };
      }
    }
  }
  return null;
}

function recomputeCounts(): boolean {
  const board = state.board;
  if (!board) return false;
  let boardOpen = 0;
  for (const list of board.lists) {
    let listOpen = 0;
    for (const item of list.items) {
      if (!item.is_done) {
        boardOpen += 1;
        listOpen += 1;
      }
      for (const subtask of item.subtasks) {
        if (!subtask.is_done) listOpen += 1;
      }
    }
    list.open_count = listOpen;
  }
  board.open_count = boardOpen;
  const summary = state.boards.find((entry) => entry.id === board.id);
  if (summary) summary.open_count = boardOpen;
  return true;
}

function applyLocalPayload(item: TodoItem, payload: Record<string, unknown>): void {
  if (typeof payload.text === "string") {
    item.text = payload.text.trim().slice(0, 500);
  }
  if (typeof payload.notes === "string") {
    item.notes = payload.notes.slice(0, 10000);
  }
  if (typeof payload.is_done === "boolean") {
    item.is_done = payload.is_done;
    item.completed_at = payload.is_done ? new Date().toISOString() : null;
  }
  if (typeof payload.priority === "number") {
    const priority = payload.priority as Priority;
    if (priority === 1 || priority === 2 || priority === 3) {
      item.priority = priority;
      item.priority_label = PRIORITY_LABEL[priority];
    }
  }
  if (typeof payload.recurrence === "string") {
    const recurrence = payload.recurrence as Recurrence;
    if (recurrence in RECURRENCE_LABEL) {
      item.recurrence = recurrence;
      item.recurrence_label = RECURRENCE_LABEL[recurrence];
    }
  }
  if ("due_date" in payload) {
    const due =
      typeof payload.due_date === "string" && payload.due_date
        ? payload.due_date.slice(0, 10)
        : null;
    item.due_date = due;
  }
  if ("color" in payload) {
    item.color = normalizeAccentColor(payload.color);
  }
  item.is_overdue = Boolean(
    item.due_date && !item.is_done && item.due_date < isoToday()
  );
}

function offlineItemFromPayload(
  id: string,
  payload: Record<string, unknown>,
  position: number,
): TodoItem {
  const priorityValue = payload.priority;
  const priority: Priority =
    priorityValue === 1 || priorityValue === 3 ? priorityValue : 2;
  const recurrenceValue = payload.recurrence;
  const recurrence: Recurrence =
    typeof recurrenceValue === "string" && recurrenceValue in RECURRENCE_LABEL
      ? (recurrenceValue as Recurrence)
      : "none";
  const dueDate =
    typeof payload.due_date === "string" && payload.due_date
      ? payload.due_date.slice(0, 10)
      : null;
  return {
    id,
    text: typeof payload.text === "string" ? payload.text.trim().slice(0, 500) : "",
    notes: typeof payload.notes === "string" ? payload.notes.slice(0, 10000) : "",
    is_done: false,
    due_date: dueDate,
    is_overdue: Boolean(dueDate && dueDate < isoToday()),
    position,
    color: normalizeAccentColor(payload.color),
    priority,
    priority_label: PRIORITY_LABEL[priority],
    recurrence,
    recurrence_label: RECURRENCE_LABEL[recurrence],
    completed_at: null,
    created_at:
      typeof payload.queuedAt === "string" ? payload.queuedAt : new Date().toISOString(),
    creator: null,
    cover_url: null,
    parent_id: null,
    subtasks: [],
    labels: [],
    assignees: [],
    approval_status: "none",
    approval_by: null,
    approval_at: null,
  };
}

function replayPendingQueue(snapshot: VisitSnapshot): void {
  for (const entry of readQueue()) {
    let located: LocatedItem | null = null;
    for (const board of Object.values(snapshot.boardsById)) {
      for (const list of board.lists) {
        const item = list.items.find((candidate) => candidate.id === entry.itemId);
        if (item) {
          located = { list, item, parent: null };
          break;
        }
        for (const parent of list.items) {
          const subtask = parent.subtasks.find((candidate) => candidate.id === entry.itemId);
          if (subtask) {
            located = { list, item: subtask, parent };
            break;
          }
        }
        if (located) break;
      }
      if (located) break;
    }

    if (entry.kind === "create") {
      const target = Object.values(snapshot.boardsById)
        .flatMap((board) => board.lists)
        .find((list) => list.id === entry.listId);
      if (target && !located) {
        const item = offlineItemFromPayload(
          entry.itemId,
          { ...entry.payload, queuedAt: entry.queuedAt },
          target.items.length,
        );
        target.items.push(item);
      } else if (located) {
        applyLocalPayload(located.item, entry.payload);
      }
    } else if (located) {
      applyLocalPayload(located.item, entry.payload);
    }
  }

  for (const board of Object.values(snapshot.boardsById)) {
    let boardOpen = 0;
    for (const list of board.lists) {
      let listOpen = 0;
      for (const item of list.items) {
        if (!item.is_done) {
          boardOpen += 1;
          listOpen += 1;
        }
        for (const subtask of item.subtasks) {
          if (!subtask.is_done) listOpen += 1;
        }
      }
      list.open_count = listOpen;
    }
    board.open_count = boardOpen;
    const summary = snapshot.boards.find((entry) => entry.id === board.id);
    if (summary) summary.open_count = boardOpen;
  }
}

export function enqueueOfflineItemUpdate(
  itemId: string,
  payload: OfflineUpdatePayload
): { item: TodoItem; open_count: number } | null {
  if (!offlineStorageEnabled()) return null;
  const keys = Object.keys(payload).filter(
    (key) => (payload as Record<string, unknown>)[key] !== undefined
  );
  if (!keys.length) return null;
  if (keys.some((key) => !SUPPORTED_UPDATE_KEYS.has(key))) return null;

  const located = locate(itemId);
  if (!located) return null;

  const clean: Record<string, unknown> = {};
  for (const key of keys) clean[key] = (payload as Record<string, unknown>)[key];

  const queue = readQueue();
  const createIndex = queue.findIndex(
    (entry) => entry.kind === "create" && entry.itemId === itemId
  );
  if (createIndex !== -1) {
    const queuedCreate = queue[createIndex];
    queue[createIndex] = {
      ...queuedCreate,
      payload: { ...queuedCreate.payload, ...clean },
      queuedAt: new Date().toISOString(),
      error: undefined,
    };
    if (!writeQueue(queue)) return null;
    applyLocalPayload(located.item, clean);
    recomputeCounts();
    persistOfflineState();
    scheduleSnapshotPersist();
    updateOfflineBanner();
    return {
      item: { ...located.item, subtasks: located.item.subtasks.map((sub) => ({ ...sub })) },
      open_count: located.list.open_count,
    };
  }
  const existingIndex = queue.findIndex((entry) => entry.itemId === itemId);
  if (existingIndex !== -1) {
    const existing = queue[existingIndex];
    queue.splice(existingIndex, 1);
    queue.push({
      itemId,
      payload: { ...existing.payload, ...clean },
      queuedAt: new Date().toISOString(),
      error: undefined,
    });
  } else {
    if (queue.length >= MAX_QUEUE_ENTRIES) return null;
    queue.push({ kind: "update", itemId, payload: clean, queuedAt: new Date().toISOString() });
  }
  if (!writeQueue(queue)) return null;
  applyLocalPayload(located.item, clean);

  recomputeCounts();
  persistOfflineState();
  scheduleSnapshotPersist();
  updateOfflineBanner();

  return {
    item: { ...located.item, subtasks: located.item.subtasks.map((sub) => ({ ...sub })) },
    open_count: located.list.open_count,
  };
}

function newOfflineId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function enqueueOfflineItemCreate(
  listId: string,
  payload: CreateItemPayload
): TodoItem | null {
  if (!offlineStorageEnabled()) return null;
  const list = state.board?.lists.find((entry) => entry.id === listId);
  const text = payload.text.trim().slice(0, 500);
  if (!list || !list.can_edit || !text || payload.parent_id) return null;
  const id = newOfflineId();
  const queuedAt = new Date().toISOString();
  const queuedPayload: Record<string, unknown> = {
    text,
    notes: payload.notes?.slice(0, 10000) ?? "",
    due_date: payload.due_date || null,
    priority: payload.priority ?? 2,
    recurrence: payload.recurrence ?? "none",
  };
  if (payload.label_ids) queuedPayload.label_ids = payload.label_ids;
  if (payload.assignee_ids) queuedPayload.assignee_ids = payload.assignee_ids;
  const queue = readQueue();
  if (queue.length >= MAX_QUEUE_ENTRIES) return null;
  queue.push({ kind: "create", itemId: id, listId, payload: queuedPayload, queuedAt });
  if (!writeQueue(queue)) return null;
  const item = offlineItemFromPayload(id, { ...queuedPayload, queuedAt }, list.items.length);
  list.items.push(item);
  list.open_count += 1;
  if (state.board) {
    state.board.open_count += 1;
    const summary = state.boards.find((entry) => entry.id === state.board?.id);
    if (summary) summary.open_count = state.board.open_count;
  }
  persistOfflineState();
  scheduleSnapshotPersist();
  updateOfflineBanner();
  return item;
}

export function pendingOfflineUpdates(): number {
  return readQueue().length;
}

export function failedOfflineUpdates(): number {
  return readQueue().filter((entry) => Boolean(entry.error)).length;
}

export function retryOfflineUpdates(): boolean {
  const saved = writeQueue(readQueue().map((entry) => ({ ...entry, error: undefined })));
  updateOfflineBanner();
  return saved;
}

function getCsrfToken(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]');
  return meta ? meta.content : "";
}

function removeQueueItem(itemId: string): boolean {
  const queue = readQueue().filter((entry) => entry.itemId !== itemId);
  return writeQueue(queue);
}

export async function flushOfflineQueue(): Promise<number> {
  if (flushing || !offlineStorageEnabled() || isNetworkOffline()) return 0;
  if (!readQueue().length) {
    updateOfflineBanner();
    return 0;
  }
  flushing = true;
  let flushed = 0;
  try {
    for (;;) {
      const queue = readQueue();
      const entry = queue[0];
      if (!entry) break;
      if (isNetworkOffline()) break;
      if (entry.error) {
        queue.shift();
        queue.push(entry);
        if (!writeQueue(queue)) break;
        if (queue.every((queued) => queued.error)) break;
        continue;
      }
      let response: Response;
      try {
        const isCreate = entry.kind === "create";
        response = await fetch(
          isCreate
            ? tHTML`/api/lists/${encodeURIComponent(entry.listId ?? "")}/items/`
            : tHTML`/api/items/${encodeURIComponent(entry.itemId)}/`,
          {
          method: isCreate ? "POST" : "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": getCsrfToken(),
          },
          credentials: "same-origin",
          redirect: "error",
          body: JSON.stringify(isCreate ? { ...entry.payload, id: entry.itemId } : entry.payload),
          }
        );
      } catch {
        break;
      }
      if (response.ok) {
        if (!removeQueueItem(entry.itemId)) break;
        flushed += 1;
        continue;
      }
      if ([400, 403, 404, 409, 410, 422].includes(response.status)) {
        const queueAfterFailure = readQueue().map((queued) =>
          queued.itemId === entry.itemId
            ? { ...queued, error: "Could not sync. Check that the list and your edit access still exist." }
            : queued
        );
        if (!writeQueue(queueAfterFailure)) break;
        continue;
      }
      if (!response.ok) {
        break;
      }
    }
  } finally {
    flushing = false;
  }
  updateOfflineBanner();
  if (flushed > 0) {
    window.dispatchEvent(
      new CustomEvent("astute:offline-flushed", { detail: { count: flushed } })
    );
  }
  return flushed;
}

export function updateOfflineBanner(): void {
  const banner = $("#offline-banner");
  if (!banner) return;
  if (!featureOn("offline")) {
    banner.setAttribute("hidden", "");
    return;
  }
  const pending = pendingOfflineUpdates();
  const offline = isNetworkOffline();
  if (!offline && pending === 0) {
    banner.setAttribute("hidden", "");
    banner.classList.remove("is-offline", "is-pending");
    return;
  }
  banner.removeAttribute("hidden");
  banner.classList.toggle("is-offline", offline);
  banner.classList.toggle("is-pending", !offline && pending > 0);
  const text = banner.querySelector<HTMLElement>("[data-offline-banner-text]");
  if (text) {
    if (offline) {
      text.innerHTML = pending
        ? tHTML`You're offline. ${esc(pending)} ${pending === 1 ? "change is" : "changes are"} saved on this device and will sync when you reconnect.`
        : "You're offline. Boards stay available from this device and changes save locally.";
    } else {
      const failed = readQueue().filter((entry) => Boolean(entry.error)).length;
      text.textContent = failed
        ? tHTML`${failed} saved ${failed === 1 ? "change needs" : "changes need"} attention before syncing.`
        : tHTML`Syncing ${pending} saved ${pending === 1 ? "change" : "changes"}…`;
    }
  }
}

export function initOffline(): void {
  updateOfflineBanner();
  window.addEventListener("online", () => {
    updateOfflineBanner();
    void flushOfflineQueue();
  });
  window.addEventListener("offline", updateOfflineBanner);
  if (!isNetworkOffline()) void flushOfflineQueue();
  // Purge paint snapshots on logout / session loss so a later user of this
  // browser profile can never paint the previous user's boards.
  document.addEventListener(
    "submit",
    (event) => {
      const form = event.target as HTMLFormElement | null;
      if (form && typeof form.action === "string" && form.action.includes("/accounts/logout")) {
        clearSnapshot();
        clearOfflineData();
      }
    },
    true,
  );
  window.addEventListener("astute:unauthorized", () => {
    clearSnapshot();
  });
}
