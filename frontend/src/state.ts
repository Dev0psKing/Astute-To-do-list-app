import { Board, BoardSummary, FilterMode, PresenceUser, SortMode } from "./types";

export interface AppState {
  boards: BoardSummary[];
  board: Board | null;
  activeBoardId: string | null;
  filter: FilterMode;
  sort: SortMode;
  query: string;
  quickAddListId: string | null;
  newListOpen: boolean;
  openCardId: string | null;
  flashItemId: string | null;
  presence: PresenceUser[];
  loading: boolean;
}

export const state: AppState = {
  boards: [],
  board: null,
  activeBoardId: null,
  filter: "all",
  sort: "manual",
  query: "",
  quickAddListId: null,
  newListOpen: false,
  openCardId: null,
  flashItemId: null,
  presence: [],
  loading: true,
};

export const BOARD_STORAGE_KEY = "astute-active-board";

export function saveActiveBoard(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(BOARD_STORAGE_KEY, id);
    } else {
      localStorage.removeItem(BOARD_STORAGE_KEY);
    }
  } catch {
    // Private browsing can reject storage; the in-memory state still works.
  }
}

export function savedActiveBoard(): string | null {
  try {
    return localStorage.getItem(BOARD_STORAGE_KEY);
  } catch {
    return null;
  }
}
