import { api } from "./api";
import { showError } from "./dom";
import {
  savedActiveBoard,
  saveActiveBoard,
  state,
} from "./state";
import { Board, BoardSummary, TodoItem, TodoList } from "./types";

type Listener = () => void;
const listeners = new Set<Listener>();

export function onRender(listener: Listener): void {
  listeners.add(listener);
}

export function requestRender(): void {
  listeners.forEach((listener) => listener());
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
