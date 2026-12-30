import { api, ApiError, hasPendingLocalRequests } from "./api";
import { PRIORITY_LABEL } from "./cardView";
import { hasCommentDraft } from "./comments";
import { showError, toast } from "./dom";
import { lowDataMode } from "./flags";
import {
  cachedBoard,
  cachedBoards,
  cachedWorkspaces,
  clearSnapshot,
  clearSnapshotBoard,
  isNetworkOffline,
  persistOfflineState,
  readSnapshot,
  scheduleSnapshotPersist,
} from "./offline";
import {
  savedActiveBoard,
  saveActiveBoard,
  state,
} from "./state";
import { Board, BoardSummary, Priority, TodoItem, TodoList, Workspace } from "./types";

export type RenderScope = "sidebar" | "board" | "drawer" | "theme" | "presence";
const ALL_SCOPES: RenderScope[] = ["sidebar", "board", "drawer", "theme", "presence"];

type Listener = (scopes: RenderScope[]) => void;
const listeners = new Set<Listener>();

export function onRender(listener: Listener): void {
  listeners.add(listener);
}

export function requestRender(...scopes: RenderScope[]): void {
  const target = scopes.length ? scopes : ALL_SCOPES;
  listeners.forEach((listener) => listener(target));
}

export async function loadBoards(): Promise<BoardSummary[]> {
  try {
    const { boards } = await api.getBoards();
    state.boards = boards;
    persistOfflineState();
    return boards;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const fallback = cachedBoards();
    if (fallback) {
      state.boards = fallback;
      return fallback;
    }
    throw error;
  }
}

export async function loadWorkspaces(): Promise<Workspace[]> {
  try {
    const { workspaces } = await api.getWorkspaces();
    state.workspaces = Array.isArray(workspaces) ? workspaces : [];
    persistOfflineState();
  } catch (error) {
    if (error instanceof ApiError) {
      state.workspaces = [];
    } else {
      state.workspaces = cachedWorkspaces() ?? [];
    }
  }
  return state.workspaces;
}

function resetMyTasksNav(): void {
  state.myTasksActive = false;
  const btn = document.querySelector<HTMLElement>("#nav-my-tasks");
  btn?.classList.remove("is-active");
  btn?.removeAttribute("aria-current");
  btn?.setAttribute("aria-pressed", "false");
  btn?.setAttribute("aria-label", "My Tasks: show tasks assigned to you");
  const home = document.querySelector<HTMLElement>(".side-nav-item[href='/']");
  if (home && !home.classList.contains("is-active")) {
    document
      .querySelectorAll<HTMLElement>(".side-nav-item.is-active")
      .forEach((node) => {
        node.classList.remove("is-active");
        node.removeAttribute("aria-current");
      });
    home.classList.add("is-active");
    home.setAttribute("aria-current", "page");
  }
  const status = document.querySelector<HTMLElement>("#my-tasks-status");
  if (status) status.textContent = "";
}

function resetBoardViewFilters(resetQuery = true): void {
  state.labelFilter = null;
  state.assignedToMe = false;
  resetMyTasksNav();
  if (!resetQuery) return;
  state.query = "";
  const input = document.getElementById("search-input") as HTMLInputElement | null;
  if (input) input.value = "";
}

async function fetchBoard(id: string): Promise<Board> {
  try {
    const { board } = await api.getBoard(id);
    return board;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const fallback = cachedBoard(id);
    if (fallback) return fallback;
    throw error;
  }
}

async function loadPins(boardId: string, keepOnError = false): Promise<void> {
  try {
    const res = await api.getPins(boardId);
    state.pinnedIds = res.pins;
    state.pinVersion = res.pin_version;
  } catch (error) {
    // With a painted snapshot, a transient pin fetch failure must not wipe
    // the painted pins; authoritative errors (404 revocation) still clear
    // via the caller's board-fetch path.
    if (keepOnError && !(error instanceof ApiError)) return;
    if (keepOnError && error instanceof ApiError && error.status !== 404) return;
    state.pinnedIds = [];
    state.pinVersion = null;
  }
}

interface PaintedSnapshot {
  boardId: string;
  revision: number;
  pinVersion: number | null;
}

/**
 * Paints a user-scoped visit snapshot immediately (Phase 2 instant
 * restoration). Display only: every server operation still revalidates
 * session/permissions in Django, and background revalidation replaces or
 * purges this state. Returns revision/pin-version markers for change
 * detection, or null when no usable snapshot exists for this user/board.
 */
function paintCachedBoard(boardId: string | null): PaintedSnapshot | null {
  const snap = readSnapshot();
  if (!snap) return null;
  const targetId = boardId ?? snap.activeBoardId ?? snap.recentIds[0] ?? null;
  if (!targetId) return null;
  const board = snap.boardsById[targetId];
  if (!board) return null;
  discardPendingRemote();
  if (snap.boards.length) state.boards = snap.boards;
  if (snap.workspaces.length) state.workspaces = snap.workspaces;
  state.board = board;
  state.activeBoardId = board.id;
  state.openCardId = null;
  state.quickAddListId = null;
  state.newListOpen = false;
  resetBoardViewFilters();
  state.presence = [];
  const pins = snap.pinsByBoard[board.id];
  state.pinnedIds = pins ? [...pins.pins] : [];
  state.pinVersion = pins ? pins.version : null;
  saveActiveBoard(board.id);
  requestRender();
  return { boardId: board.id, revision: board.revision, pinVersion: state.pinVersion };
}

export async function selectBoard(id: string, notify = true): Promise<void> {
  const previous = {
    board: state.board,
    activeBoardId: state.activeBoardId,
    pinnedIds: [...state.pinnedIds],
    pinVersion: state.pinVersion,
  };
  const painted = paintCachedBoard(id);
  try {
    // Board and pins fetch in parallel (previously serial board->pins).
    const pinsPromise = loadPins(id, !!painted);
    const board = await fetchBoard(id);
    await pinsPromise;
    discardPendingRemote();
    const unchanged =
      !!painted && board.id === painted.boardId && board.revision === painted.revision && state.pinVersion === painted.pinVersion;
    state.board = board;
    state.activeBoardId = board.id;
    state.openCardId = null;
    state.quickAddListId = null;
    state.newListOpen = false;
    resetBoardViewFilters();
    state.presence = [];
    saveActiveBoard(board.id);
    persistOfflineState();
    scheduleSnapshotPersist();
    if (notify && !unchanged) requestRender();
    startSync();
  } catch (error) {
    if (error instanceof ApiError) {
      // Authoritative refusal (revoked/404, forbidden): purge the snapshot
      // slice and restore the previously displayed board.
      clearSnapshotBoard(id);
      if (painted) {
        state.board = previous.board;
        state.activeBoardId = previous.activeBoardId;
        state.pinnedIds = previous.pinnedIds;
        state.pinVersion = previous.pinVersion;
        if (previous.board) saveActiveBoard(previous.board.id);
        if (notify) requestRender();
      }
      showError(error);
      return;
    }
    if (painted) {
      // Network failure with a painted snapshot: keep the cached board
      // usable; sync retries in the background when connectivity returns.
      saveActiveBoard(id);
      scheduleSnapshotPersist();
      startSync();
      return;
    }
    showError(error);
  }
}

export async function refresh(): Promise<void> {
  discardPendingRemote();
  const previousBoardId = state.board?.id ?? null;
  try {
    const [boards] = await Promise.all([loadBoards(), loadWorkspaces()]);
    let id = state.activeBoardId;
    if (!id || !boards.some((board) => board.id === id)) {
      id = boards[0]?.id ?? null;
    }

    if (id) {
      try {
        const board = await fetchBoard(id);
        state.board = board;
        state.activeBoardId = board.id;
        if (board.id !== previousBoardId) {
          state.presence = [];
          resetBoardViewFilters();
        }
        saveActiveBoard(board.id);
      } catch (boardError) {
        const fallback = boards.find((board) => board.id !== id);
        if (fallback) {
          const board = await fetchBoard(fallback.id);
          state.board = board;
          state.activeBoardId = board.id;
          if (board.id !== previousBoardId) {
            state.presence = [];
            resetBoardViewFilters();
          }
          saveActiveBoard(board.id);
        } else {
          throw boardError;
        }
      }
    } else {
      state.board = null;
      state.activeBoardId = null;
      state.presence = [];
      resetBoardViewFilters();
      saveActiveBoard(null);
    }
  } catch (error) {
    showError(error);
  }
  discardPendingRemote();
  persistOfflineState();
  requestRender();
}

function requestedBoardId(): string | null {
  try {
    const id = new URLSearchParams(window.location.search).get("board");
    return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

function clearBoardQuery(): void {
  try {
    window.history.replaceState(null, "", window.location.pathname + window.location.hash);
  } catch {
    // History rewrite is a nicety; the board still opens if it fails.
  }
}

export async function bootstrap(): Promise<void> {
  let painted: PaintedSnapshot | null = null;
  let suppressBoardRender = false;
  try {
    const requested = requestedBoardId();
    const rememberedBeforePaint =
      requested || state.activeBoardId || savedActiveBoard();
    // Instant paint from the user-scoped visit snapshot (Phase 2), before
    // any network work. Background fetches below revalidate authoritatively
    // and replace/purge this state; if revisions match, no repaint occurs.
    painted = paintCachedBoard(rememberedBeforePaint);
    const remembered =
      rememberedBeforePaint ?? painted?.boardId ?? null;
    // Fetch the remembered board concurrently with the board/workspace
    // lists and pins instead of after them: on hosted deploys each request
    // is a separate round-trip, and serial steps delayed first paint.
    // Falls back to the first listed board when the remembered one is not
    // usable (stale id, lost access, fetch failure).
    const rememberedBoardPromise = remembered
      ? fetchBoard(remembered).catch(() => null)
      : null;
    const pinsPromise = remembered ? loadPins(remembered, !!painted) : null;
    const [boards] = await Promise.all([loadBoards(), loadWorkspaces()]);
    let board: Board | null = rememberedBoardPromise
      ? await rememberedBoardPromise
      : null;
    if (!board || !boards.some((entry) => entry.id === board?.id)) {
      let id = boards[0]?.id ?? null;
      if (!id) {
        const { board: created } = await api.createBoard("My board");
        state.boards = [created];
        id = created.id;
        await loadWorkspaces();
      }
      board = await fetchBoard(id);
      if (pinsPromise) await pinsPromise;
      await loadPins(board.id, !!painted);
    } else if (pinsPromise) {
      await pinsPromise;
    }
    discardPendingRemote();
    const unchanged =
      !!painted &&
      board.id === painted.boardId &&
      board.revision === painted.revision &&
      state.pinVersion === painted.pinVersion;
    state.board = board;
    state.activeBoardId = board.id;
    state.presence = [];
    suppressBoardRender = unchanged;
    saveActiveBoard(board.id);
    if (requested) clearBoardQuery();
  } catch (error) {
    if (painted && !(error instanceof ApiError)) {
      // Offline with a painted snapshot: keep it usable, sync retries later.
      suppressBoardRender = true;
    } else {
      if (error instanceof ApiError) clearSnapshot();
      showError(error);
    }
  } finally {
    state.loading = false;
    persistOfflineState();
    scheduleSnapshotPersist();
    if (suppressBoardRender) requestRender("sidebar", "presence");
    else requestRender();
    startSync();
  }
}

// ---------------------------------------------------------------------------
// Live sync + presence polling
// ---------------------------------------------------------------------------

// Each tick is a full serverless invocation + fresh DB connection on
// hosted deploys, so poll at collaboration-friendly but not chatty rates.
const SYNC_INTERVAL_MS = 10000;
const LOW_DATA_SYNC_INTERVAL_MS = 30000;
const PENDING_FLUSH_DELAY_MS = 180;

function syncIntervalMs(): number {
  return lowDataMode() ? LOW_DATA_SYNC_INTERVAL_MS : SYNC_INTERVAL_MS;
}
const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "submit",
  "reset",
  "checkbox",
  "radio",
  "range",
  "file",
  "color",
  "hidden",
  "image",
]);

let syncStarted = false;
let syncTimer: number | undefined;
let syncToken = 0;
let syncBusy = false;
let syncQueued = false;
let pendingRemoteBoard: Board | null = null;
let pendingFlushTimer: number | undefined;
let pendingFlushRetries = 0;

function clearSyncTimer(): void {
  if (syncTimer !== undefined) {
    window.clearTimeout(syncTimer);
    syncTimer = undefined;
  }
}

function clearPendingFlushTimer(): void {
  if (pendingFlushTimer !== undefined) {
    window.clearTimeout(pendingFlushTimer);
    pendingFlushTimer = undefined;
  }
}

export function discardPendingRemote(): void {
  pendingRemoteBoard = null;
  clearPendingFlushTimer();
  pendingFlushRetries = 0;
}

function scheduleSync(delay = syncIntervalMs()): void {
  clearSyncTimer();
  if (!syncStarted || !state.board || document.visibilityState !== "visible") return;
  if (isNetworkOffline()) return;
  const token = syncToken;
  syncTimer = window.setTimeout(() => {
    syncTimer = undefined;
    void runSyncTick(token);
  }, delay);
}

function triggerSyncNow(): void {
  if (!syncStarted || document.visibilityState !== "visible" || !state.board) return;
  if (isNetworkOffline()) return;
  if (syncBusy) {
    syncQueued = true;
    return;
  }
  clearSyncTimer();
  void runSyncTick(syncToken);
}

function restartSync(): void {
  syncToken += 1;
  syncQueued = false;
  clearSyncTimer();
  discardPendingRemote();
  if (!syncStarted) return;
  if (state.board && document.visibilityState === "visible") triggerSyncNow();
}

function handleVisibilityChange(): void {
  if (!syncStarted) return;
  if (document.visibilityState === "hidden") {
    clearSyncTimer();
    syncQueued = false;
    return;
  }
  triggerSyncNow();
  if (pendingRemoteBoard) schedulePendingFlush(0);
}

function handleWindowFocus(): void {
  if (!syncStarted || document.visibilityState !== "visible") return;
  triggerSyncNow();
  if (pendingRemoteBoard) schedulePendingFlush(0);
}

function handleFocusOut(): void {
  if (pendingRemoteBoard) schedulePendingFlush(PENDING_FLUSH_DELAY_MS);
}

export function startSync(): void {
  if (!syncStarted) {
    syncStarted = true;
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("focusout", handleFocusOut, true);
    window.addEventListener("online", () => {
      if (!syncStarted) return;
      triggerSyncNow();
      if (pendingRemoteBoard) schedulePendingFlush(0);
    });
    window.addEventListener("offline", () => {
      clearSyncTimer();
      syncQueued = false;
    });
    window.addEventListener("astute:low-data-change", () => {
      if (!syncStarted) return;
      clearSyncTimer();
      if (state.board && document.visibilityState === "visible" && !isNetworkOffline()) {
        scheduleSync();
      }
    });
  }
  restartSync();
}

function isEditableElement(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(el.type);
  return false;
}

function hasDraftValue(root: Element): boolean {
  const fields = Array.from(
    root.querySelectorAll<HTMLElement>(
      "input, textarea, select, [contenteditable=''], [contenteditable='true']"
    )
  );
  for (const field of fields) {
    if (field instanceof HTMLInputElement) {
      if (NON_TEXT_INPUT_TYPES.has(field.type)) continue;
      if (field.value.trim() !== "") return true;
    } else if (field instanceof HTMLTextAreaElement) {
      if (field.value.trim() !== "") return true;
    } else if (field instanceof HTMLSelectElement) {
      const selectedDefault = Array.from(field.options).findIndex(
        (option) => option.defaultSelected
      );
      const baseline = selectedDefault === -1 ? 0 : selectedDefault;
      if (field.selectedIndex !== baseline) return true;
    } else if (field.isContentEditable && (field.textContent || "").trim() !== "") {
      return true;
    }
  }
  return false;
}

function boardAreaIsEditing(): boolean {
  const active = document.activeElement;
  if (active instanceof HTMLElement && isEditableElement(active)) {
    if (active.closest("#board, .board-header")) return true;
  }
  if (document.querySelector(".column-title-input, .board-title-input")) return true;
  const quick = document.querySelector<HTMLTextAreaElement>("#board .quick-add-input");
  if (quick && quick.value.trim() !== "") return true;
  const newList = document.querySelector<HTMLInputElement>("#new-list-input");
  if (newList && newList.value.trim() !== "") return true;
  const editable = document.querySelector<HTMLElement>(
    "#board [contenteditable=''], #board [contenteditable='true'], .board-header [contenteditable=''], .board-header [contenteditable='true']"
  );
  if (editable && (editable.textContent || "").trim() !== "") return true;
  return false;
}

function drawerIsEditing(): boolean {
  const drawer = document.querySelector<HTMLElement>("#card-drawer.open");
  if (!drawer) return false;
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    drawer.contains(active) &&
    isEditableElement(active)
  ) {
    return true;
  }

  const located = state.openCardId ? findCard(state.openCardId) : null;
  const title = drawer.querySelector<HTMLTextAreaElement>("#card-title-input");
  if (title && located && title.value.trim() !== located.item.text) return true;
  const notes = drawer.querySelector<HTMLTextAreaElement>("#card-notes");
  if (notes && located && notes.value !== (located.item.notes ?? "")) return true;
  const newSubtask = drawer.querySelector<HTMLInputElement>("#new-subtask");
  if (newSubtask && newSubtask.value.trim() !== "") return true;
  const due = drawer.querySelector<HTMLInputElement>("#drawer-due");
  if (due && located && due.value !== (located.item.due_date ?? "")) return true;
  const repeat = drawer.querySelector<HTMLSelectElement>("#drawer-repeat");
  if (repeat && located && repeat.value !== located.item.recurrence) return true;
  const move = drawer.querySelector<HTMLSelectElement>("#drawer-list");
  if (move && located && move.value && move.value !== located.list.id) return true;
  const commentInput = drawer.querySelector<HTMLTextAreaElement>("#comment-input");
  if (commentInput && commentInput.value.trim() !== "") return true;
  const commentEditForm = drawer.querySelector("[data-comment-edit-form]");
  if (commentEditForm) return true;
  const commentEditInput = drawer.querySelector<HTMLTextAreaElement>(
    "[data-comment-edit-input]"
  );
  if (commentEditInput && commentEditInput.value.trim() !== "") return true;
  if (state.openCardId && hasCommentDraft(state.openCardId)) return true;
  const editable = drawer.querySelector<HTMLElement>(
    "[contenteditable=''], [contenteditable='true']"
  );
  if (editable && (editable.textContent || "").trim() !== "") return true;
  return false;
}

function modalIsEditing(): boolean {
  const active = document.activeElement;
  const modals = Array.from(document.querySelectorAll<HTMLElement>(".modal.open"));
  for (const modal of modals) {
    if (active instanceof HTMLElement && modal.contains(active) && isEditableElement(active)) {
      return true;
    }
    if (hasDraftValue(modal)) return true;
  }
  return false;
}

function isEditingBoard(): boolean {
  return boardAreaIsEditing() || drawerIsEditing() || modalIsEditing();
}

function tryApplyPendingRemote(): boolean {
  const pending = pendingRemoteBoard;
  if (!pending) return true;
  const current = state.board;
  if (!current || current.id !== pending.id) {
    discardPendingRemote();
    return true;
  }
  if (isEditingBoard() || hasPendingLocalRequests()) return false;
  pendingRemoteBoard = null;
  pendingFlushRetries = 0;
  clearPendingFlushTimer();
  state.board = pending;
  state.activeBoardId = pending.id;
  saveActiveBoard(pending.id);
  persistOfflineState();
  requestRender("board", "drawer");
  return true;
}

function schedulePendingFlush(delay = PENDING_FLUSH_DELAY_MS, retry = 0): void {
  if (!pendingRemoteBoard) return;
  clearPendingFlushTimer();
  pendingFlushRetries = retry;
  pendingFlushTimer = window.setTimeout(() => {
    pendingFlushTimer = undefined;
    if (!pendingRemoteBoard) return;
    if (tryApplyPendingRemote()) return;
    if (!isEditingBoard() && hasPendingLocalRequests() && pendingFlushRetries < 20) {
      schedulePendingFlush(200, pendingFlushRetries + 1);
    }
  }, delay);
}

async function runSyncTick(token: number): Promise<void> {
  if (!syncStarted || token !== syncToken) return;
  if (document.visibilityState !== "visible") return;
  if (isNetworkOffline()) return;
  if (pendingRemoteBoard && !isEditingBoard() && !hasPendingLocalRequests()) {
    tryApplyPendingRemote();
  }
  const board = state.board;
  if (!board) return;
  if (syncBusy) {
    syncQueued = true;
    return;
  }
  syncBusy = true;
  const boardId = board.id;
  const sentRevision = board.revision;
  let lostAccess = false;
  try {
    const resp = await api.syncBoard(boardId, sentRevision);
    if (token !== syncToken || state.board?.id !== boardId || state.activeBoardId !== boardId) {
      return;
    }
    if (
      !resp ||
      typeof resp.changed !== "boolean" ||
      typeof resp.revision !== "number" ||
      !Array.isArray(resp.boards) ||
      !Array.isArray(resp.presence)
    ) {
      // Session redirects or malformed replies should not break the loop.
      return;
    }
    if (state.board.revision !== sentRevision) {
      // A local refresh replaced the board while this poll was in flight.
      return;
    }

    // Polling every 10s usually returns identical presence and board
    // summaries; skip redundant assignments and render requests so idle
    // phones don't re-render the sidebar/drawer in the background.
    if (JSON.stringify(state.presence) !== JSON.stringify(resp.presence)) {
      state.presence = resp.presence;
      requestRender("presence");
    }
    if (typeof resp.self_id === "number" && state.selfId !== resp.self_id) {
      state.selfId = resp.self_id;
    }
    if (JSON.stringify(state.boards) !== JSON.stringify(resp.boards)) {
      state.boards = resp.boards;
      requestRender("sidebar");
    }

    // Self-scoped pin slice: refresh only on the caller's own version
    // change, and never while editing (mismatch retries next tick).
    if (
      typeof resp.pin_version === "number" &&
      resp.pin_version !== state.pinVersion &&
      !isEditingBoard() &&
      !hasPendingLocalRequests()
    ) {
      try {
        const pinResp = await api.getPins(boardId);
        if (state.board?.id === boardId) {
          state.pinnedIds = pinResp.pins;
          state.pinVersion = pinResp.pin_version;
          requestRender("board");
        }
      } catch {
        // Next tick retries; lost access is handled by the sync path below.
      }
    }

    if (resp.changed && resp.board && resp.board.id === boardId) {
      if (isEditingBoard() || hasPendingLocalRequests()) {
        pendingRemoteBoard = resp.board;
      } else {
        pendingRemoteBoard = null;
        state.board = resp.board;
        state.activeBoardId = resp.board.id;
        saveActiveBoard(resp.board.id);
        requestRender("board", "drawer");
      }
    } else {
      tryApplyPendingRemote();
    }
    persistOfflineState();
  } catch (error) {
    if (token !== syncToken || state.board?.id !== boardId) return;
    if (error instanceof ApiError && error.status === 404) {
      lostAccess = true;
      await handleLostBoardAccess(boardId);
    }
  } finally {
    syncBusy = false;
    if (!syncStarted || document.visibilityState !== "visible") return;
    if (syncQueued) {
      syncQueued = false;
      if (state.board) triggerSyncNow();
      return;
    }
    if (!lostAccess && token === syncToken && state.board) scheduleSync();
  }
}

async function handleLostBoardAccess(lostBoardId: string): Promise<void> {
  if (state.board?.id !== lostBoardId) return;
  syncToken += 1;
  syncQueued = false;
  clearSyncTimer();
  discardPendingRemote();
  // Confirmed revocation: purge the lost board's self-scoped pin slice so
  // stale markers can never render on the replacement board.
  state.pinnedIds = [];
  state.pinVersion = null;
  state.presence = [];
  requestRender("presence");
  toast("You no longer have access to this board.", undefined, true);

  try {
    const boards = await loadBoards();
    if (state.board?.id !== lostBoardId) {
      requestRender("sidebar");
      startSync();
      return;
    }

    let nextBoard: Board | null = null;
    for (const entry of boards) {
      if (entry.id === lostBoardId) continue;
      try {
        nextBoard = await fetchBoard(entry.id);
        break;
      } catch {
        // Try the next accessible board.
      }
    }

    if (state.board?.id !== lostBoardId) {
      requestRender("sidebar");
      startSync();
      return;
    }

    if (nextBoard) {
      state.board = nextBoard;
      state.activeBoardId = nextBoard.id;
      state.openCardId = null;
      state.quickAddListId = null;
      state.newListOpen = false;
      resetBoardViewFilters();
      state.presence = [];
      saveActiveBoard(nextBoard.id);
      await loadPins(nextBoard.id);
      requestRender();
      startSync();
    } else {
      state.board = null;
      state.activeBoardId = null;
      state.openCardId = null;
      state.quickAddListId = null;
      state.newListOpen = false;
      resetBoardViewFilters();
      state.presence = [];
      state.loading = false;
      saveActiveBoard(null);
      requestRender();
    }
  } catch {
    if (state.board?.id === lostBoardId) {
      state.boards = state.boards.filter((entry) => entry.id !== lostBoardId);
      state.board = null;
      state.activeBoardId = null;
      state.presence = [];
      state.loading = false;
      saveActiveBoard(null);
      requestRender();
    }
  }
}

export function findList(listId: string): TodoList | null {
  return state.board?.lists.find((list) => list.id === listId) ?? null;
}

export interface CardLookup {
  list: TodoList;
  item: TodoItem;
}

export function findCard(itemId: string): CardLookup | null {
  for (const list of state.board?.lists ?? []) {
    for (const item of list.items) {
      if (item.id === itemId) return { list, item };
      if (item.subtasks.some((subtask) => subtask.id === itemId)) {
        return { list, item };
      }
    }
  }
  return null;
}

export function editableLists(): TodoList[] {
  return (state.board?.lists ?? []).filter((list) => list.can_edit);
}

export function boardOpenCount(): number {
  return state.board?.open_count ?? 0;
}

// ---------------------------------------------------------------------------
// Local reconciliation
//
// Mutations return the updated item/list snapshot, so the UI can fold the
// server's answer into state and re-render only the affected sections instead
// of refetching the whole board after every tap.
// ---------------------------------------------------------------------------

export interface ItemLocation {
  list: TodoList;
  item: TodoItem;
  parent: TodoItem | null;
}

export function locateItem(itemId: string): ItemLocation | null {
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

function copyItemFields(target: TodoItem, server: TodoItem): void {
  target.text = server.text;
  target.notes = server.notes ?? "";
  target.is_done = server.is_done;
  target.due_date = server.due_date;
  target.is_overdue = server.is_overdue;
  target.position = server.position;
  target.priority = server.priority;
  target.priority_label = server.priority_label;
  target.recurrence = server.recurrence;
  target.recurrence_label = server.recurrence_label;
  target.completed_at = server.completed_at;
  target.parent_id = server.parent_id;
  target.labels = (server.labels ?? []).map((label) => ({ ...label }));
  target.assignees = (server.assignees ?? []).map((assignee) => ({ ...assignee }));
  target.approval_status = server.approval_status;
  target.approval_by = server.approval_by ?? null;
  target.approval_at = server.approval_at ?? null;
}

function mergeSubtasks(target: TodoItem, incoming: TodoItem[]): void {
  if (!incoming.length) return;
  const existingById = new Map(target.subtasks.map((subtask) => [subtask.id, subtask]));
  const merged: TodoItem[] = [];
  const seen = new Set<string>();
  for (const serverSub of incoming) {
    const existing = existingById.get(serverSub.id);
    if (existing) {
      copyItemFields(existing, serverSub);
      merged.push(existing);
    } else {
      merged.push(serverSub);
    }
    seen.add(serverSub.id);
  }
  // Keep any locally-added subtasks missing from a stale response.
  for (const localSub of target.subtasks) {
    if (!seen.has(localSub.id)) merged.push(localSub);
  }
  target.subtasks = merged;
}

export function applyItemSnapshot(server: TodoItem): ItemLocation | null {
  discardPendingRemote();
  const found = locateItem(server.id);
  if (!found) return null;
  if (found.parent) {
    copyItemFields(found.item, server);
  } else {
    copyItemFields(found.item, server);
    mergeSubtasks(found.item, server.subtasks ?? []);
  }
  return found;
}

export function applyItemPriority(itemId: string, priority: Priority): ItemLocation | null {
  discardPendingRemote();
  const found = locateItem(itemId);
  if (!found) return null;
  found.item.priority = priority;
  found.item.priority_label = PRIORITY_LABEL[priority];
  return found;
}

function itemOrder(a: TodoItem, b: TodoItem): number {
  if (a.is_done !== b.is_done) return a.is_done ? 1 : -1;
  return a.position - b.position;
}

function insertOrdered(items: TodoItem[], item: TodoItem): void {
  let index = items.findIndex((entry) => itemOrder(item, entry) < 0);
  if (index === -1) index = items.length;
  items.splice(index, 0, item);
}

/**
 * Folds a server-created or restored item into the current board. Returns the
 * located item (subtask lookup included), or null when its list/parent is gone.
 */
export function insertServerItem(item: TodoItem, listId?: string): ItemLocation | null {
  discardPendingRemote();
  const board = state.board;
  if (!board) return null;

  if (item.parent_id) {
    const search = listId ? board.lists.filter((list) => list.id === listId) : board.lists;
    const candidates = search.length ? search : board.lists;
    for (const list of candidates) {
      const parent = list.items.find((entry) => entry.id === item.parent_id);
      if (!parent) continue;
      const existing = parent.subtasks.find((subtask) => subtask.id === item.id);
      if (existing) {
        copyItemFields(existing, item);
        return { list, item: existing, parent };
      }
      insertOrdered(parent.subtasks, item);
      return { list, item, parent };
    }
    return null;
  }

  const list = listId ? board.lists.find((entry) => entry.id === listId) : undefined;
  if (!list) return null;
  const existing = list.items.find((entry) => entry.id === item.id);
  if (existing) {
    copyItemFields(existing, item);
    mergeSubtasks(existing, item.subtasks ?? []);
    return { list, item: existing, parent: null };
  }
  insertOrdered(list.items, item);
  return { list, item, parent: null };
}

export interface RemovedItem {
  item: TodoItem;
  listId: string;
  parentId: string | null;
  index: number;
}

export function removeItemLocal(itemId: string): RemovedItem | null {
  discardPendingRemote();
  const board = state.board;
  if (!board) return null;
  for (const list of board.lists) {
    const topIndex = list.items.findIndex((entry) => entry.id === itemId);
    if (topIndex !== -1) {
      const [item] = list.items.splice(topIndex, 1);
      return { item, listId: list.id, parentId: null, index: topIndex };
    }
    for (const parent of list.items) {
      const subIndex = parent.subtasks.findIndex((entry) => entry.id === itemId);
      if (subIndex !== -1) {
        const [subtask] = parent.subtasks.splice(subIndex, 1);
        return { item: subtask, listId: list.id, parentId: parent.id, index: subIndex };
      }
    }
  }
  return null;
}

export function restoreItemLocal(
  item: TodoItem,
  listId: string,
  parentId: string | null = item.parent_id ?? null
): ItemLocation | null {
  discardPendingRemote();
  const board = state.board;
  if (!board) return null;
  const list = board.lists.find((entry) => entry.id === listId);
  if (!list) return null;

  if (parentId) {
    const parent = list.items.find((entry) => entry.id === parentId);
    if (!parent) return null;
    const existing = parent.subtasks.find((subtask) => subtask.id === item.id);
    if (existing) {
      copyItemFields(existing, item);
      return { list, item: existing, parent };
    }
    insertOrdered(parent.subtasks, item);
    return { list, item, parent };
  }

  const existing = list.items.find((entry) => entry.id === item.id);
  if (existing) {
    copyItemFields(existing, item);
    mergeSubtasks(existing, item.subtasks ?? []);
    return { list, item: existing, parent: null };
  }
  insertOrdered(list.items, item);
  return { list, item, parent: null };
}

export interface MoveSnapshot {
  item: TodoItem;
  from_list_id: string;
  to_list_id: string;
}

export function applyMoveLocal(
  result: MoveSnapshot,
  keepPriority?: Priority,
  keepNotes?: string
): boolean {
  discardPendingRemote();
  const board = state.board;
  if (!board) return false;
  const source = board.lists.find((list) => list.id === result.from_list_id);
  const target = board.lists.find((list) => list.id === result.to_list_id);
  const found = locateItem(result.item.id);
  if (found && !found.parent && source && target) {
    const item = found.item;
    if (result.from_list_id !== result.to_list_id) {
      const sourceIndex = source.items.indexOf(item);
      if (sourceIndex !== -1) source.items.splice(sourceIndex, 1);
    }
    // Always drop any existing copy in the target before re-inserting: with
    // optimistic moves the item is already in the target when the ack lands,
    // and insertOrdered would otherwise duplicate it (Phase 1 Stage 3 fix).
    let existingIndex = target.items.indexOf(item);
    while (existingIndex !== -1) {
      target.items.splice(existingIndex, 1);
      existingIndex = target.items.indexOf(item);
    }
    copyItemFields(item, result.item);
    mergeSubtasks(item, result.item.subtasks ?? []);
    if (keepPriority !== undefined) {
      item.priority = keepPriority;
      item.priority_label = PRIORITY_LABEL[keepPriority];
    }
    if (keepNotes !== undefined) {
      item.notes = keepNotes;
    }
    insertOrdered(target.items, item);
  }
  return recomputeOpenCounts();
}

export interface LocalMove {
  fromListId: string;
  fromIndex: number;
  toListId: string;
  index: number;
}

/**
 * Optimistically moves a top-level item in local state (Phase 1 Stage 3).
 * The server assigns authoritative positions on ack (applyMoveLocal); this
 * only mirrors the intended order so the UI can commit immediately.
 * Returns null for subtasks / unknown lists.
 */
export function moveItemLocal(
  itemId: string,
  toListId: string,
  index: number | null,
): LocalMove | null {
  discardPendingRemote();
  const board = state.board;
  if (!board) return null;
  const found = locateItem(itemId);
  if (!found || found.parent) return null;
  const target = board.lists.find((list) => list.id === toListId);
  if (!target) return null;
  const fromList = found.list;
  const fromIndex = fromList.items.indexOf(found.item);
  if (fromIndex === -1) return null;
  fromList.items.splice(fromIndex, 1);
  const at =
    index === null
      ? target.items.length
      : Math.max(0, Math.min(index, target.items.length));
  found.item.position = at;
  target.items.splice(at, 0, found.item);
  recomputeOpenCounts();
  return { fromListId: fromList.id, fromIndex, toListId: target.id, index: at };
}

/**
 * Recomputes list and board counters from the local item tree. Matches the
 * server: list open counts include subtasks, board open counts are top-level
 * cards only. Returns true when the board/sidebar count changed.
 */
export function recomputeOpenCounts(): boolean {
  const board = state.board;
  if (!board) return false;
  const previous = board.open_count;
  let boardOpen = 0;
  for (const list of board.lists) {
    let listOpen = 0;
    for (const item of list.items) {
      if (!item.is_done) {
        boardOpen++;
        listOpen++;
      }
      for (const subtask of item.subtasks) {
        if (!subtask.is_done) listOpen++;
      }
    }
    list.open_count = listOpen;
  }
  board.open_count = boardOpen;
  const summary = state.boards.find((entry) => entry.id === board.id);
  if (summary) summary.open_count = boardOpen;
  return previous !== boardOpen;
}
