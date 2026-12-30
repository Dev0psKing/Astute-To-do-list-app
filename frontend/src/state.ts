import {
  Board,
  BoardSummary,
  FilterMode,
  PresenceUser,
  SortMode,
  Workspace,
} from "./types";

export interface AppState {
  boards: BoardSummary[];
  workspaces: Workspace[];
  board: Board | null;
  activeBoardId: string | null;
  filter: FilterMode;
  sort: SortMode;
  query: string;
  labelFilter: string | null;
  assignedToMe: boolean;
  myTasksActive: boolean;
  selfId: number | null;
  quickAddListId: string | null;
  newListOpen: boolean;
  openCardId: string | null;
  flashItemId: string | null;
  presence: PresenceUser[];
  loading: boolean;
  pinnedIds: string[];
  pinVersion: number | null;
}

export const state: AppState = {
  boards: [],
  workspaces: [],
  board: null,
  activeBoardId: null,
  filter: "all",
  sort: "manual",
  query: "",
  labelFilter: null,
  assignedToMe: false,
  myTasksActive: false,
  selfId: null,
  quickAddListId: null,
  newListOpen: false,
  openCardId: null,
  flashItemId: null,
  presence: [],
  loading: true,
  pinnedIds: [],
  pinVersion: null,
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
