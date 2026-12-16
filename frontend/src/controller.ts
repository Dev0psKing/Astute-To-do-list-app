import { api } from "./api";
import { PRIORITY_LABEL } from "./cardView";
import { showError } from "./dom";
import {
  savedActiveBoard,
  saveActiveBoard,
  state,
} from "./state";
import { Board, BoardSummary, Priority, TodoItem, TodoList } from "./types";

export type RenderScope = "sidebar" | "board" | "drawer" | "theme";
const ALL_SCOPES: RenderScope[] = ["sidebar", "board", "drawer", "theme"];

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
  const { boards } = await api.getBoards();
  state.boards = boards;
  return boards;
}

async function fetchBoard(id: string): Promise<Board> {
  const { board } = await api.getBoard(id);
  return board;
}

export async function selectBoard(id: string, notify = true): Promise<void> {
  try {
    const board = await fetchBoard(id);
    state.board = board;
    state.activeBoardId = board.id;
    state.openCardId = null;
    state.quickAddListId = null;
    state.newListOpen = false;
    state.query = "";
    const input = document.getElementById("search-input") as HTMLInputElement | null;
    if (input) input.value = "";
    saveActiveBoard(board.id);
    if (notify) requestRender();
  } catch (error) {
    showError(error);
  }
}

export async function refresh(): Promise<void> {
  try {
    const boards = await loadBoards();
    let id = state.activeBoardId;
    if (!id || !boards.some((board) => board.id === id)) {
      id = boards[0]?.id ?? null;
    }

    if (id) {
      try {
        const board = await fetchBoard(id);
        state.board = board;
        state.activeBoardId = board.id;
        saveActiveBoard(board.id);
      } catch (boardError) {
        const fallback = boards.find((board) => board.id !== id);
        if (fallback) {
          const board = await fetchBoard(fallback.id);
          state.board = board;
          state.activeBoardId = board.id;
          saveActiveBoard(board.id);
        } else {
          throw boardError;
        }
      }
    } else {
      state.board = null;
      state.activeBoardId = null;
      saveActiveBoard(null);
    }
  } catch (error) {
    showError(error);
  }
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
  try {
    const boards = await loadBoards();
    const requested = requestedBoardId();
    const remembered = requested || state.activeBoardId || savedActiveBoard();
    let id =
      remembered && boards.some((board) => board.id === remembered)
        ? remembered
        : boards[0]?.id ?? null;

    if (!id) {
      const { board } = await api.createBoard("My board");
      state.boards = [board];
      id = board.id;
    }

    const board = await fetchBoard(id);
    state.board = board;
    state.activeBoardId = board.id;
    saveActiveBoard(board.id);
    if (requested) clearBoardQuery();
  } catch (error) {
    showError(error);
  } finally {
    state.loading = false;
    requestRender();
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

export function applyMoveLocal(result: MoveSnapshot, keepPriority?: Priority): boolean {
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
    } else {
      const existingIndex = target.items.indexOf(item);
      if (existingIndex !== -1) target.items.splice(existingIndex, 1);
    }
    copyItemFields(item, result.item);
    mergeSubtasks(item, result.item.subtasks ?? []);
    if (keepPriority !== undefined) {
      item.priority = keepPriority;
      item.priority_label = PRIORITY_LABEL[keepPriority];
    }
    insertOrdered(target.items, item);
  }
  return recomputeOpenCounts();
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
