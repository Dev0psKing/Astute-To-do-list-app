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
  Priority,
  Recurrence,
  TodoItem,
  TodoList,
  Workspace,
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
  itemId: string;
  payload: Record<string, unknown>;
  queuedAt: string;
}

let flushing = false;

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode / quota); offline mode degrades.
  }
}

function storageRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore unavailable storage.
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
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is OfflineQueueEntry =>
        Boolean(entry) &&
        typeof entry.itemId === "string" &&
        typeof entry.payload === "object" &&
        entry.payload !== null
    );
  } catch {
    return [];
  }
}

function writeQueue(queue: OfflineQueueEntry[]): void {
  if (!queue.length) {
    storageRemove(QUEUE_KEY);
    return;
  }
  storageSet(QUEUE_KEY, JSON.stringify(queue));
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

export function clearOfflineData(): void {
  storageRemove(CACHE_KEY);
  storageRemove(QUEUE_KEY);
  updateOfflineBanner();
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

export function clearSnapshot(): void {
  storageRemove(SNAPSHOT_KEY);
}

export function clearSnapshotBoard(boardId: string): void {
  const snap = readSnapshot();
  if (!snap || !(boardId in snap.boardsById)) return;
  delete snap.boardsById[boardId];
  delete snap.pinsByBoard[boardId];
  snap.recentIds = snap.recentIds.filter((id) => id !== boardId);
  if (snap.activeBoardId === boardId) snap.activeBoardId = snap.recentIds[0] ?? null;
  snap.savedAt = new Date().toISOString();
  storageSet(SNAPSHOT_KEY, JSON.stringify(snap));
}

export function setSharedDevicePreference(enabled: boolean): void {
  if (enabled) {
    storageSet(SHARED_DEVICE_KEY, "1");
    clearOfflineData();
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
  item.is_overdue = Boolean(
    item.due_date && !item.is_done && item.due_date < isoToday()
  );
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

  applyLocalPayload(located.item, clean);

  const queue = readQueue();
  const existingIndex = queue.findIndex((entry) => entry.itemId === itemId);
  if (existingIndex !== -1) {
    const existing = queue[existingIndex];
    queue.splice(existingIndex, 1);
    queue.push({
      itemId,
      payload: { ...existing.payload, ...clean },
      queuedAt: new Date().toISOString(),
    });
  } else {
    queue.push({ itemId, payload: clean, queuedAt: new Date().toISOString() });
  }
  while (queue.length > MAX_QUEUE_ENTRIES) queue.shift();
  writeQueue(queue);

  recomputeCounts();
  persistOfflineState();
  updateOfflineBanner();

  return {
    item: { ...located.item, subtasks: located.item.subtasks.map((sub) => ({ ...sub })) },
    open_count: located.list.open_count,
  };
}

export function pendingOfflineUpdates(): number {
  return readQueue().length;
}

function getCsrfToken(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]');
  return meta ? meta.content : "";
}

function removeQueueItem(itemId: string): void {
  const queue = readQueue().filter((entry) => entry.itemId !== itemId);
  writeQueue(queue);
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
      let response: Response;
      try {
        response = await fetch(`/api/items/${encodeURIComponent(entry.itemId)}/`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": getCsrfToken(),
          },
          credentials: "same-origin",
          body: JSON.stringify(entry.payload),
        });
      } catch {
        break;
      }
      if (response.ok) {
        removeQueueItem(entry.itemId);
        flushed += 1;
        continue;
      }
      if ([400, 403, 404, 409, 410, 422].includes(response.status)) {
        removeQueueItem(entry.itemId);
        continue;
      }
      break;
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
        ? `You're offline. ${esc(pending)} ${pending === 1 ? "change is" : "changes are"} saved on this device and will sync when you reconnect.`
        : "You're offline. Boards stay available from this device and changes save locally.";
    } else {
      text.textContent = `Syncing ${pending} saved ${pending === 1 ? "change" : "changes"}…`;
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
