import Sortable from "sortablejs";
import { api } from "./api";
import { openBoardAudit } from "./audit";
import { cardHTML, cardSignature, PRIORITY_LABEL, updateCardElement } from "./cardView";
import { canManageBoardLabels, canManageBoardLists, stageForTitle } from "./chips";
import {
  applyItemSnapshot,
  applyMoveLocal,
  findList,
  insertServerItem,
  locateItem,
  moveItemLocal,
  recomputeOpenCounts,
  refresh,
  removeItemLocal,
  requestRender,
} from "./controller";
import { itemMatchesFeatureFilters, openLabelManager, renderBoardFeatureFilters, setBoardPreset, setBoardReview, setBoardVisibility } from "./features";
import { openGuestLinksModal } from "./guestLinks";
import { featureOn } from "./flags";
import { openTransferModal } from "./ownership";
import { openTemplatesModal } from "./templates";
import {
  $,
  $$,
  ICONS,
  closeMenus,
  confirmAction,
  esc,
  avatarHTML,
  fmtDay,
  initials,
  isoInDays,
  isoToday,
  plural,
  showError,
  toast,
} from "./dom";
import { openCard } from "./drawer";
import { openBoardActivity, openCardModal, openNewCardForCurrentList, openShareModal } from "./modals";
import { state } from "./state";
import { exportBoard } from "./transfer";
import { Board, BoardVisibility, COLUMN_COLORS, FilterMode, normalizeAccentColor, Priority, SortMode, TodoItem, TodoList } from "./types";

let sortables: Sortable[] = [];
// Sortables keyed by list id (Phase 3): ordinary same-board updates reuse the
// instance bound to a container; only genuine container/board changes create
// or destroy instances.
const sortableByList = new Map<string, Sortable>();
let boardRenameInput: HTMLInputElement | null = null;
let renderedBoardId: string | null = null;
// Shell facets that columnHTML bakes into the DOM. When any of them change,
// keyed reconciliation is not a safe substitute for a rebuild.
let renderedShellSignature = "";
// Card signatures (cardSignature) for nodes we created, keyed by element so
// reconciliation can skip rebuilding unchanged cards.
const cardSignatures = new WeakMap<HTMLElement, string>();

// ---------------------------------------------------------------------------
// Progressive rendering (Phase 3)
// ---------------------------------------------------------------------------
// Boards with more than PROGRESSIVE_THRESHOLD displayed cards commit an
// initial usable chunk synchronously (column shells + up to
// INITIAL_CARD_BUDGET cards, round-robin across lists) and append the tail
// in time-sliced idle batches. Every renderBoard call bumps the generation
// token, so batches scheduled for a superseded board/view/state can never
// commit. Batch appends additionally verify that the cards already in the
// container still form a prefix of the live displayed order; if a local
// mutation (check-ack reorder, move, create) broke that invariant, the
// pending render is cancelled and a normal renderBoard reconciles instead.
const PROGRESSIVE_THRESHOLD = 60;
const INITIAL_CARD_BUDGET = 32;
const CHUNK_CARDS_PER_LIST = 6;
const CHUNK_TIME_BUDGET_MS = 8;
// First chunk waits briefly so the initial paint, focus restoration and any
// immediate revalidation render win the first frames uncontended (a changed
// revision cancels these batches anyway); the tail still streams in shortly
// after and flash/search flush it on demand.
const PROGRESSIVE_START_DELAY_MS = 350;

interface PendingRender {
  token: number;
  boardId: string;
  listIds: Set<string>;
  handle: number;
  useIdle: boolean;
}
let pendingRender: PendingRender | null = null;
let pendingRenderToken = 0;
let pendingFocusRestore: { cardId: string; kind: "card" | "check" | "action" | "move" | "pin" } | null = null;

function cancelPendingRender(): void {
  pendingRenderToken += 1;
  pendingFocusRestore = null;
  if (!pendingRender) return;
  if (pendingRender.useIdle) window.cancelIdleCallback?.(pendingRender.handle);
  else window.clearTimeout(pendingRender.handle);
  pendingRender = null;
}

function schedulePendingChunk(): void {
  if (!pendingRender) return;
  const token = pendingRender.token;
  const run = () => {
    if (!pendingRender || pendingRender.token !== token) return;
    runPendingChunk(token);
  };
  if (typeof window.requestIdleCallback === "function") {
    pendingRender.useIdle = true;
    pendingRender.handle = window.requestIdleCallback(run, { timeout: 300 });
  } else {
    pendingRender.useIdle = false;
    pendingRender.handle = window.setTimeout(run, 16);
  }
}

function shellSignature(board: Board): string {
  return `${board.id}|${canManageBoardLists(board)}|${board.preset_type ?? "team"}`;
}

function boardDragDisabled(): boolean {
  return (
    state.sort !== "manual" ||
    state.filter !== "all" ||
    !!state.query.trim() ||
    Boolean(state.labelFilter) ||
    state.assignedToMe
  );
}

function rememberCardSignature(
  el: HTMLElement,
  item: TodoItem,
  editable: boolean,
  listId: string,
): void {
  cardSignatures.set(el, cardSignature(item, editable, listId));
}

// Column position dots: a mobile-only strip below the board scroller (a
// sibling in .main, never inside the wide .board track). Dots are rebuilt
// only when the column count changes; the active dot follows scroll offset.
let boardDotsCount = -1;
let boardDotsActive = -1;
let boardDotsLabel = "";
let boardDotsRaf = 0;

// Column metrics are refreshed only when the board DOM or viewport changes,
// so scroll frames read scrollLeft/clientWidth instead of measuring every
// column (and every chip's title/count) on each scroll event.
let boardMetricsDirty = true;
let boardMetricColumns: HTMLElement[] = [];
let boardMetricCentres: number[] = [];
let boardMetricTitles: string[] = [];
let boardMetricCounts: string[] = [];
let boardDotEls: HTMLElement[] = [];
let boardChipEls: HTMLButtonElement[] = [];

function invalidateBoardMetrics(): void {
  boardMetricsDirty = true;
}

function refreshBoardMetrics(root: HTMLElement, scroller: HTMLElement): void {
  boardMetricsDirty = false;
  const columns = Array.from(root.querySelectorAll<HTMLElement>(".column"));
  boardMetricColumns = columns;
  const scrollerRect = scroller.getBoundingClientRect();
  const scrollLeft = scroller.scrollLeft;
  boardMetricCentres = columns.map((column) => {
    const rect = column.getBoundingClientRect();
    return scrollLeft + rect.left + rect.width / 2 - scrollerRect.left;
  });
  boardMetricTitles = columns.map(
    (column) =>
      column.querySelector<HTMLElement>("[data-column-title]")?.textContent ?? "",
  );
  boardMetricCounts = columns.map(
    (column) => column.querySelector<HTMLElement>(".column-count")?.textContent ?? "",
  );
}

// Phone column switcher: tappable list chips with counts (design:
  // "To Do 5 | In Progress 4 | …"). Synced from the same active-column
  // computation as the dots so swipe and tap agree; rebuilt only when a
  // title/count signature changes, never on scroll.
let columnChipsSignature = "";

function scrollColumnToIndex(index: number): void {
  const scroller = $("#board-scroll");
  const root = $("#board");
  const column = root?.querySelectorAll<HTMLElement>(".column")[index];
  if (!scroller || !root || !column) return;
  const padLeft = parseFloat(getComputedStyle(root).paddingLeft) || 0;
  const box = scroller.getBoundingClientRect();
  const rect = column.getBoundingClientRect();
  const left = scroller.scrollLeft + (rect.left - box.left) - padLeft;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  scroller.scrollTo({ left, behavior: reduced ? "auto" : "smooth" });
}

function syncColumnChips(active: number, root: HTMLElement, count: number): void {
  const switcher = $("#column-switcher");
  const chipsEl = $("#column-chips");
  if (!switcher || !chipsEl) return;
  const titles = boardMetricTitles;
  const counts = boardMetricCounts;
  const signature = titles.map((title, i) => tHTML`${title}${counts[i]}`).join("");
  const isListView = root.dataset.view === "list";
  const switcherHidden = count === 0 || isListView;
  if (switcher.classList.contains("hidden") !== switcherHidden) {
    switcher.classList.toggle("hidden", switcherHidden);
  }
  const chipsHidden = count <= 1;
  if (chipsEl.classList.contains("hidden") !== chipsHidden) {
    chipsEl.classList.toggle("hidden", chipsHidden);
  }
  if (!count || isListView) return;
  if (signature !== columnChipsSignature) {
    columnChipsSignature = signature;
    const chips = titles.map((title, index) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "column-chip";
      chip.dataset.columnChip = String(index);
      const name = document.createElement("span");
      name.textContent = title;
      const countEl = document.createElement("span");
      countEl.className = "column-chip-count";
      countEl.textContent = counts[index] ?? "";
      chip.append(name, countEl);
      return chip;
    });
    chipsEl.replaceChildren(...chips);
    boardChipEls = chips;
  } else if (
    boardChipEls.length !== count ||
    boardChipEls.some((chip) => !chip.isConnected)
  ) {
    boardChipEls = Array.from(
      chipsEl.querySelectorAll<HTMLButtonElement>("[data-column-chip]"),
    );
  }
  let activeChanged = false;
  for (let index = 0; index < boardChipEls.length; index++) {
    const chip = boardChipEls[index];
    const on = index === active;
    if (on) {
      if (!chip.classList.contains("is-active")) {
        chip.classList.add("is-active");
        activeChanged = true;
      }
      if (chip.getAttribute("aria-current") !== "true") {
        chip.setAttribute("aria-current", "true");
      }
    } else {
      if (chip.classList.contains("is-active")) chip.classList.remove("is-active");
      if (chip.hasAttribute("aria-current")) chip.removeAttribute("aria-current");
    }
  }
  if (activeChanged && chipsEl.offsetParent !== null) {
    boardChipEls[active]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function syncBoardDots(): void {
  const dots = $("#board-dots");
  const scroller = $("#board-scroll");
  const root = $("#board");
  if (!dots || !scroller || !root) return;

  if (boardMetricsDirty) refreshBoardMetrics(root, scroller);
  const columns = boardMetricColumns;
  const count = columns.length;
  if (count !== boardDotsCount) {
    boardDotsCount = count;
    boardDotsActive = -1;
    boardDotsLabel = "";
    dots.replaceChildren();
    boardDotEls = [];
    for (let index = 0; index < count; index++) {
      const dot = document.createElement("span");
      dot.className = "board-dot";
      dot.setAttribute("aria-hidden", "true");
      dots.appendChild(dot);
      boardDotEls.push(dot);
    }
  } else if (boardDotEls.length !== count) {
    boardDotEls = Array.from(dots.querySelectorAll<HTMLElement>(".board-dot"));
  }
  const dotsHidden = count <= 1;
  if (dots.classList.contains("hidden") !== dotsHidden) {
    dots.classList.toggle("hidden", dotsHidden);
  }
  if (!count) {
    syncColumnChips(0, root, 0);
    return;
  }

  const centre = scroller.scrollLeft + scroller.clientWidth / 2;
  let active = 0;
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < count; index++) {
    const distance = Math.abs(boardMetricCentres[index] - centre);
    if (distance < best) {
      best = distance;
      active = index;
    }
  }
  if (active !== boardDotsActive) {
    const previous = boardDotsActive;
    boardDotsActive = active;
    if (previous >= 0) boardDotEls[previous]?.classList.remove("is-active");
    boardDotEls[active]?.classList.add("is-active");
  }
  syncColumnChips(active, root, count);

  const title = boardMetricTitles[active] ?? "";
  const label = tHTML`Column ${active + 1} of ${count}${title ? tHTML`: ${title}` : ""}`;
  if (label !== boardDotsLabel) {
    boardDotsLabel = label;
    const labelEl = $("#board-dots-label");
    if (labelEl && labelEl.textContent !== label) labelEl.textContent = label;
  }
}

function scheduleBoardDotsSync(): void {
  if (boardDotsRaf) return;
  // Defer the layout reads to after the next paint (Phase 3): reading column
  // rects synchronously right after a board (re)build forces a full style +
  // layout pass over every card before first paint (measured 72-150ms on a
  // 300-card board). The dots are a passive indicator; one frame late is
  // invisible, and scroll-triggered syncs still run on a clean layout.
  boardDotsRaf = window.requestAnimationFrame(() => {
    if (boardMetricsDirty) {
      boardDotsRaf = window.setTimeout(() => {
        boardDotsRaf = 0;
        syncBoardDots();
      }, 0);
    } else {
      boardDotsRaf = 0;
      syncBoardDots();
    }
  });
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

function allCards(board: Board): TodoItem[] {
  return board.lists.reduce<TodoItem[]>((cards, list) => cards.concat(list.items), []);
}

function matchesQuery(item: TodoItem, query: string): boolean {
  if (!query) return true;
  const subtaskText = item.subtasks
    .map((subtask) => tHTML`${subtask.text} ${subtask.notes ?? ""}`)
    .join(" ");
  const haystack = tHTML`${item.text} ${item.notes ?? ""} ${subtaskText}`;
  return haystack.toLowerCase().includes(query.toLowerCase());
}

function matchesFilter(item: TodoItem): boolean {
  if (state.filter === "open") return !item.is_done;
  if (state.filter === "done") return item.is_done;
  return true;
}

function displayedCards(list: TodoList): TodoItem[] {
  const query = state.query.trim();
  let cards = list.items.filter(
    (item) =>
      matchesFilter(item) &&
      itemMatchesFeatureFilters(item) &&
      matchesQuery(item, query)
  );
  if (state.sort === "priority") {
    cards = cards.slice().sort((a, b) => {
      if (a.is_done !== b.is_done) return a.is_done ? 1 : -1;
      return a.priority - b.priority || a.position - b.position;
    });
  } else if (state.sort === "due") {
    cards = cards.slice().sort((a, b) => {
      if (a.is_done !== b.is_done) return a.is_done ? 1 : -1;
      if (!a.due_date && !b.due_date) return a.position - b.position;
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return a.due_date.localeCompare(b.due_date) || a.position - b.position;
    });
  }
  return cards;
}

function renderHeader(board: Board | null): void {
  const openCount = $("#board-open-count");
  const guestPill = $("#guest-pill");
  const title = $("#board-title");
  const meta = $("#board-meta");
  const people = $("#board-people");
  const share = $("#share-board-btn");
  const newCard = $("#new-card-btn");
  const addList = $("#add-list-btn");
  const menu = $("#board-menu");
  const sortButton = $("#sort-priority-btn");
  const workspaceName = $("#board-workspace-name");
  const visibilityPill = $("#board-visibility-pill");
  const presetPill = $("#board-preset-pill");
  const presetMenu = $("#preset-menu");
  const presetGlyph = $("#board-preset-glyph");
  const presetLabelEl = $("#board-preset-label");
  const presetWorkspace = $("#board-preset-workspace");
  const presetToggle = $("#board-preset-toggle");
  const presetNote = $("#board-preset-note");
  const visibilityAction = $("#board-visibility-action");
  const presetAction = $("#board-preset-action");
  const reviewAction = $("#board-review-action");
  const labelsAction = $("#board-labels-action");
  const templatesAction = $("#board-templates-action");
  const guestLinksAction = $("#board-guest-links-action");
  const auditAction = $("#board-audit-action");
  const transferAction = $("#board-transfer-action");

  if (!board) {
    clearBoardAccentDOM();
    if (openCount) openCount.textContent = "0";
    if (guestPill) guestPill.classList.add("hidden");
    if (title) {
      title.textContent = "Boards";
      title.removeAttribute("aria-label");
    }
    if (meta) meta.textContent = "Create a board from the sidebar to get started.";
    if (people) people.innerHTML = "";
    share?.classList.add("hidden");
    newCard?.classList.add("hidden");
    addList?.classList.add("hidden");
    menu?.classList.add("hidden");
    if (workspaceName) workspaceName.textContent = "";
    visibilityPill?.classList.add("hidden");
    presetMenu?.classList.add("hidden");
    presetPill?.classList.add("hidden");
    visibilityAction?.classList.add("hidden");
    presetAction?.classList.add("hidden");
    reviewAction?.classList.add("hidden");
    labelsAction?.classList.add("hidden");
    templatesAction?.classList.add("hidden");
    guestLinksAction?.classList.add("hidden");
    auditAction?.classList.add("hidden");
    transferAction?.classList.add("hidden");
    ["all", "open", "done"].forEach((filter) => {
      const el = document.getElementById(tHTML`filter-count-${filter}`);
      if (el) el.textContent = "0";
    });
    renderBoardFeatureFilters();
    document.title = "Boards · Astute";
    return;
  }

  renderBoardFeatureFilters();

  const cards = allCards(board);
  const open = board.open_count;
  const done = cards.filter((item) => item.is_done).length;
  const query = state.query.trim();
  const base = cards.filter(
    (item) => matchesQuery(item, query) && itemMatchesFeatureFilters(item)
  );

  if (openCount) openCount.textContent = String(open);
  if (title) {
    title.textContent = board.name;
    title.setAttribute(
      "aria-label",
      state.assignedToMe ? tHTML`${board.name}, assigned to me` : board.name
    );
  }
  if (guestPill) guestPill.classList.toggle("hidden", board.role !== "guest");
  const isBoardOwner = board.is_board_owner || board.is_owner || board.role === "owner";
  if (workspaceName || presetWorkspace) {
    const rawName = board.workspace?.name || "Unfiled";
    const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    if (workspaceName) workspaceName.textContent = displayName;
    if (presetWorkspace) {
      presetWorkspace.textContent = board.workspace?.name
        ? tHTML`${displayName} workspace`
        : "Unfiled boards";
    }
  }
  if (presetPill) {
    const preset = board.preset_type ?? "team";
    const isPersonal = preset === "personal";
    const label = isPersonal ? "Personal" : "Team";
    if (presetGlyph) presetGlyph.textContent = isPersonal ? "P" : "T";
    if (presetLabelEl) presetLabelEl.textContent = label;
    presetPill.dataset.preset = preset;
    presetPill.setAttribute("aria-label", tHTML`${label} board, board type menu`);
    presetPill.title = tHTML`${label} board`;
    presetPill.classList.remove("hidden");
    presetMenu?.classList.remove("hidden");
    if (presetToggle) {
      presetToggle.textContent = isPersonal ? "Make team board" : "Make personal board";
      presetToggle.classList.toggle("hidden", !isBoardOwner);
    }
    if (presetNote) {
      presetNote.textContent =
        board.visibility === "workspace"
          ? "Visible to workspace members"
          : "Private to board members";
    }
  }
  if (visibilityPill) {
    const shared = board.visibility === "workspace";
    visibilityPill.textContent = shared ? "Workspace" : "Private";
    visibilityPill.dataset.visibility = shared ? "workspace" : "private";
    visibilityPill.classList.remove("hidden");
  }
  if (visibilityAction) {
    const shared = board.visibility === "workspace";
    visibilityAction.textContent = shared ? "Make board private" : "Share with workspace";
    visibilityAction.classList.toggle("hidden", !board.can_manage);
  }
  if (presetAction) {
    presetAction.textContent =
      board.preset_type === "personal" ? "Make team board" : "Make personal board";
    presetAction.classList.toggle("hidden", !isBoardOwner);
  }
  if (reviewAction) {
    reviewAction.textContent = board.review_enabled ? "Turn review off" : "Turn review on";
    reviewAction.classList.toggle(
      "hidden",
      !(board.can_manage && board.preset_type === "team")
    );
  }
  labelsAction?.classList.toggle("hidden", !canManageBoardLabels(board));
  templatesAction?.classList.toggle("hidden", !featureOn("templates"));
  guestLinksAction?.classList.toggle(
    "hidden",
    !(featureOn("guest_links") && canManageBoardLists(board))
  );
  auditAction?.classList.toggle(
    "hidden",
    !(featureOn("audit") && board.can_manage)
  );
  transferAction?.classList.toggle(
    "hidden",
    !(
      featureOn("transfer") &&
      (board.is_board_owner || board.is_owner || board.role === "owner")
    )
  );

  if (meta) {
    const hasFilters = Boolean(state.labelFilter || state.assignedToMe);
    const listCountLabel = tHTML`${board.lists.length} ${board.lists.length === 1 ? "list" : "lists"}`;
    const matchNote =
      query || hasFilters
        ? tHTML` <span class="meta-rest">${base.length} ${base.length === 1 ? "matching task" : "matching tasks"}</span>`
        : "";
    const overdue = board.lists.reduce(
      (n, list) => n + list.items.filter((item) => item.is_overdue).length,
      0,
    );
    const tasksWord = open === 1 ? "task" : "tasks";
    const overdueHTML = overdue
      ? tHTML` <span class="meta-overdue-wrap"><span class="meta-dot" aria-hidden="true">•</span> <span class="meta-overdue">${overdue} overdue</span><span class="meta-overdue-badge" aria-hidden="true">!</span></span>`
      : tHTML` <span class="meta-overdue-wrap hidden"></span>`;
    if (board.role === "guest") {
      const names = board.lists.map((list) => list.title).join(", ");
      meta.innerHTML =
        tHTML`<span class="meta-open">${open} ${tasksWord}</span>` +
        overdueHTML +
        tHTML` <span class="meta-rest meta-guest">Guest access to ${esc(names || "one list")}</span>` +
        matchNote;
    } else {
      meta.innerHTML =
        tHTML`<span class="meta-open">${open} ${tasksWord}</span>` +
        overdueHTML +
        tHTML` <span class="meta-rest">across ${listCountLabel}, ${done} done</span>` +
        matchNote;
    }
  }

  if (people) {
    const members = board.members.length
      ? board.members
      : [{ email: board.owner_email, name: board.owner_email, role: "owner" }];
    const shown = members.slice(0, 4);
    const rest = members.length - shown.length;
    people.innerHTML =
      shown
        .map((member) =>
          avatarHTML(member, {
            title: tHTML`${member.name || member.email}, ${member.role}`,
            ariaLabel: tHTML`${member.name || member.email}, ${member.role}`,
          })
        )
        .join("") +
      (rest > 0 ? tHTML`<span class="avatar avatar-more" title="${rest} more">+${rest}</span>` : "");
  }

  if (share) {
    share.classList.remove("hidden");
    const shareLabel = board.role === "guest" ? "List access" : "Share";
    const labelEl = share.querySelector<HTMLElement>(".btn-label");
    if (labelEl) labelEl.textContent = shareLabel;
    else share.textContent = shareLabel;
    share.setAttribute("aria-label", shareLabel === "Share" ? "Share board" : shareLabel);
    share.title =
      board.role === "guest"
        ? "You have access to one list only"
        : "Share this board or a single list";
  }
  newCard?.classList.toggle("hidden", !board.lists.some((list) => list.can_edit));
  addList?.classList.toggle("hidden", !canManageBoardLists(board));
  // The … menu now also hosts Show/filter/sort controls for every role;
  // manage-only actions inside it are toggled individually below.
  menu?.classList.remove("hidden");
  $("#board-rename-action")?.classList.toggle("hidden", !board.can_manage);
  $("#board-archive-action")?.classList.toggle("hidden", !board.can_manage);

  const counts: Record<FilterMode, number> = {
    all: base.length,
    open: base.filter((item) => !item.is_done).length,
    done: base.filter((item) => item.is_done).length,
  };
  $$<HTMLButtonElement>("#filter-tabs button").forEach((button) => {
    const filter = button.dataset.filter as FilterMode | undefined;
    if (!filter) return;
    button.setAttribute("aria-pressed", String(filter === state.filter));
    const count = document.getElementById(tHTML`filter-count-${filter}`);
    if (count) count.textContent = String(counts[filter] ?? 0);
  });

  if (sortButton) {
    const labels: Record<SortMode, string> = {
      manual: "Manual",
      priority: "Priority",
      due: "Due date",
    };
    const label = labels[state.sort];
    sortButton.innerHTML =
      tHTML`<svg class="sort-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M5 8l3-3 3 3M16 19V5M13 16l3 3 3-3" /></svg>` +
      tHTML`<span class="sort-prefix">Sort:</span><span class="sort-value">${label}</span>`;
    sortButton.setAttribute("aria-label", tHTML`Sort: ${label}`);
    sortButton.title =
      state.sort === "manual"
        ? "Cards can be dragged"
        : "Switch back to Manual to drag cards";
    sortButton.classList.toggle("is-active", state.sort !== "manual");
  }

  applyBoardAccent(board);
  document.title = tHTML`${board.name} · Astute`;
}

export function renderPresence(): void {
  const el = $("#board-presence");
  if (!el) return;
  const board = state.board;
  const people = state.presence ?? [];
  const hasOthers = people.some((person) => !person.is_self);
  if (!board || !people.length || !hasOthers) {
    if (
      el.hidden &&
      el.childElementCount === 0 &&
      !el.classList.contains("is-multi") &&
      !el.hasAttribute("title") &&
      !el.hasAttribute("aria-label") &&
      !el.dataset.presenceHtml
    ) {
      return;
    }
    el.hidden = true;
    el.innerHTML = "";
    el.classList.remove("is-multi");
    delete el.dataset.presenceHtml;
    el.removeAttribute("title");
    el.removeAttribute("aria-label");
    return;
  }

  const ordered = people
    .slice()
    .sort((a, b) => Number(b.is_self) - Number(a.is_self));
  const names = ordered.map((person) =>
    person.is_self ? "You" : person.name || person.email
  );
  const count = ordered.length;
  const summary = tHTML`${count} viewing: ${names.join(", ")}`;
  const shown = ordered.slice(0, 3);
  const extra = count - shown.length;
  const avatars =
    shown
      .map((person) =>
        avatarHTML(person, { className: "avatar presence-avatar", ariaHidden: true })
      )
      .join("") +
    (extra > 0
      ? tHTML`<span class="avatar avatar-more presence-avatar" aria-hidden="true">+${extra}</span>`
      : "");
  const markup = tHTML`<span class="presence-stack" aria-hidden="true">${avatars}</span><span class="presence-text" aria-hidden="true">${esc(
    tHTML`${count} viewing`
  )}</span>`;

  if (el.dataset.presenceHtml !== markup) {
    el.innerHTML = markup;
    el.dataset.presenceHtml = markup;
  }
  if (el.hidden) el.hidden = false;
  const multi = count > 1;
  if (el.classList.contains("is-multi") !== multi) {
    el.classList.toggle("is-multi", multi);
  }
  if (el.title !== summary) el.title = summary;
  if (el.getAttribute("aria-label") !== summary) el.setAttribute("aria-label", summary);
}

// ---------------------------------------------------------------------------
// Columns and cards
// ---------------------------------------------------------------------------

function emptyMessage(): string {
  if (state.query.trim())
    return t('No cards match "{query}"', { query: esc(state.query.trim()) });
  if (state.labelFilter || state.assignedToMe) return t("No cards match these filters.");
  if (state.filter === "done") return t("Nothing done here yet.");
  if (state.filter === "open") return t("No open tasks. Nice.");
  return t("No tasks yet. Tap + to add your first one.");
}

function quickAddHTML(list: TodoList): string {
  return `
    <form class="quick-add" data-quick-list="${esc(list.id)}">
      <label class="sr-only" for="quick-add-${esc(list.id)}">New card in ${esc(list.title)}</label>
      <textarea id="quick-add-${esc(list.id)}" class="quick-add-input" placeholder="Write a card…  !1 high  #today due" required></textarea>
      <div class="quick-add-foot">
        <span class="quick-add-hint">Enter adds. Shift Enter for a new line.</span>
        <div class="quick-add-actions">
          <button class="btn btn-primary btn-sm" type="submit">Add</button>
          <button class="btn-text" type="button" data-quick-cancel>Cancel</button>
        </div>
      </div>
    </form>`;
}

/** Only validated hex colours (preset or custom) ever reach the DOM. */
function columnColor(list: TodoList): string {
  return normalizeAccentColor(list.color ?? "");
}

function isPresetColor(value: string): boolean {
  return COLUMN_COLORS.some((preset) => preset.value === value);
}

const CUSTOM_SWATCH_DEFAULT = "#5B8DEF";
const MENU_EDGE = 12;
let menuRepositionRaf = 0;
// Open floating menus are tracked so scroll/resize never query the whole
// document just to discover that no menu is open.
const openFloatingMenus = new Set<HTMLDetailsElement>();

function safeAreaInsets(): { top: number; right: number; bottom: number; left: number } {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const insets = {
    top: parseFloat(style.paddingTop) || 0,
    right: parseFloat(style.paddingRight) || 0,
    bottom: parseFloat(style.paddingBottom) || 0,
    left: parseFloat(style.paddingLeft) || 0,
  };
  probe.remove();
  return insets;
}

function resetFloatingMenu(details: HTMLDetailsElement): void {
  const panel = details.querySelector<HTMLElement>(".menu-panel");
  if (!panel) return;
  panel.classList.remove("is-floating");
  panel.style.removeProperty("--menu-left");
  panel.style.removeProperty("--menu-top");
  panel.style.removeProperty("--menu-max-height");
  panel.style.removeProperty("width");
}

function positionFloatingMenu(details: HTMLDetailsElement): void {
  const panel = details.querySelector<HTMLElement>(".menu-panel");
  if (!details.open || !panel) {
    resetFloatingMenu(details);
    return;
  }
  const summary = details.querySelector<HTMLElement>(":scope > summary");
  if (!summary) return;

  panel.classList.add("is-floating");
  panel.style.removeProperty("width");
  panel.style.setProperty("--menu-left", "0px");
  panel.style.setProperty("--menu-top", "0px");
  panel.style.setProperty("--menu-max-height", "none");

  const trigger = summary.getBoundingClientRect();
  const safe = safeAreaInsets();
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const viewportHeight = window.innerHeight;
  const minLeft = MENU_EDGE + safe.left;
  const maxRight = viewportWidth - MENU_EDGE - safe.right;
  const minTop = MENU_EDGE + safe.top;
  const maxBottom = viewportHeight - MENU_EDGE - safe.bottom;
  const maxWidth = Math.max(0, maxRight - minLeft);

  let panelWidth = panel.getBoundingClientRect().width;
  if (panelWidth > maxWidth) {
    panel.style.width = tHTML`${Math.floor(maxWidth)}px`;
    panelWidth = maxWidth;
  }

  const gap = details.classList.contains("board-menu") ? 6 : 4;
  const below = trigger.bottom + gap;
  const above = trigger.top - gap;
  const naturalHeight = panel.offsetHeight;
  const viewportHeightAvailable = Math.max(0, maxBottom - minTop);

  let top: number;
  let maxHeight: number;
  if (naturalHeight <= viewportHeightAvailable) {
    maxHeight = naturalHeight;
    if (naturalHeight <= maxBottom - below) {
      top = below;
    } else if (naturalHeight <= above - minTop) {
      top = above - naturalHeight;
    } else {
      top = Math.max(minTop, maxBottom - naturalHeight);
    }
  } else {
    top = minTop;
    maxHeight = viewportHeightAvailable;
  }

  const left = Math.min(
    Math.max(minLeft, trigger.right - panelWidth),
    Math.max(minLeft, maxRight - panelWidth)
  );
  panel.style.setProperty("--menu-left", tHTML`${Math.round(left)}px`);
  panel.style.setProperty("--menu-top", tHTML`${Math.round(top)}px`);
  panel.style.setProperty("--menu-max-height", tHTML`${Math.max(0, Math.floor(maxHeight))}px`);
}

function repositionOpenMenus(): void {
  for (const details of openFloatingMenus) {
    if (!details.isConnected || !details.open) {
      openFloatingMenus.delete(details);
      continue;
    }
    positionFloatingMenu(details);
  }
}

function scheduleMenuReposition(): void {
  if (menuRepositionRaf || openFloatingMenus.size === 0) return;
  menuRepositionRaf = window.requestAnimationFrame(() => {
    menuRepositionRaf = 0;
    repositionOpenMenus();
  });
}

function handleMenuToggle(event: Event): void {
  const target = event.target;
  if (
    !(target instanceof HTMLDetailsElement) ||
    !target.matches("#board-menu, .column-menu, .preset-menu")
  ) {
    return;
  }
  if (target.open) {
    openFloatingMenus.add(target);
    positionFloatingMenu(target);
  } else {
    openFloatingMenus.delete(target);
    resetFloatingMenu(target);
  }
}

function customSwatchHTML(
  attrs: string,
  selected: string,
  kind: "column" | "board"
): string {
  const isCustomSelected = Boolean(selected) && !isPresetColor(selected);
  const value = selected || CUSTOM_SWATCH_DEFAULT;
  const label = isCustomSelected
    ? tHTML`Custom ${kind} color ${selected}, selected`
    : tHTML`Custom ${kind} color`;
  return `<input type="color" class="column-color-dot is-custom${isCustomSelected ? " is-selected" : ""}" style="--dot-color:${esc(value)}" ${attrs} value="${esc(value.toLowerCase())}" aria-label="${esc(label)}" title="${esc(isCustomSelected ? tHTML`Custom color: ${selected}` : "Custom color")}">`;
}

function columnColorPickerHTML(list: TodoList, selected: string): string {
  const dots = COLUMN_COLORS.map((preset) => {
    const isSelected = preset.value === selected;
    const baseLabel =
      preset.value === ""
        ? "No color"
        : tHTML`${preset.name} column color`;
    const swatch =
      preset.value === ""
        ? tHTML`<span class="column-color-none" aria-hidden="true"></span>`
        : "";
    return `<button type="button" class="column-color-dot${preset.value === "" ? " is-none" : ""}${isSelected ? " is-selected" : ""}" style="--dot-color:${esc(preset.value || "transparent")}" data-list-color="${esc(preset.value)}" data-color-label="${esc(baseLabel)}" data-list-id="${esc(list.id)}" aria-label="${esc(isSelected ? tHTML`${baseLabel}, selected` : baseLabel)}" aria-pressed="${isSelected}" title="${esc(preset.value === "" ? "No color" : preset.name)}">${swatch}</button>`;
  }).join("");
  const custom = customSwatchHTML(
    tHTML`data-custom-list-color data-list-id="${esc(list.id)}"`,
    selected,
    "column"
  );
  return `
          <div class="column-color-picker">
            <span class="column-color-label" id="column-color-label-${esc(list.id)}">Column color</span>
            <div class="column-color-dots" role="group" aria-labelledby="column-color-label-${esc(list.id)}">${dots}${custom}</div>
          </div>`;
}

function boardColorPickerHTML(selected: string): string {
  const dots = COLUMN_COLORS.map((preset) => {
    const isSelected = preset.value === selected;
    const baseLabel =
      preset.value === "" ? "No color" : tHTML`${preset.name} board color`;
    const swatch =
      preset.value === ""
        ? tHTML`<span class="column-color-none" aria-hidden="true"></span>`
        : "";
    return `<button type="button" class="column-color-dot${preset.value === "" ? " is-none" : ""}${isSelected ? " is-selected" : ""}" style="--dot-color:${esc(preset.value || "transparent")}" data-board-color="${esc(preset.value)}" data-color-label="${esc(baseLabel)}" aria-label="${esc(isSelected ? tHTML`${baseLabel}, selected` : baseLabel)}" aria-pressed="${isSelected}" title="${esc(preset.value === "" ? "No color" : preset.name)}">${swatch}</button>`;
  }).join("");
  const custom = customSwatchHTML("data-board-custom-color", selected, "board");
  return `
          <div class="column-color-picker">
            <span class="column-color-label" id="board-color-label">Board color</span>
            <div class="column-color-dots" role="group" aria-labelledby="board-color-label">${dots}${custom}</div>
          </div>`;
}

function applyColumnColor(column: HTMLElement | null, color: string): void {
  if (!column) return;
  const safe = normalizeAccentColor(color);
  column.classList.toggle("has-color", Boolean(safe));
  if (safe) {
    column.style.setProperty("--column-color", safe);
  } else {
    column.style.removeProperty("--column-color");
  }
  column
    .querySelectorAll<HTMLButtonElement>("[data-list-color]")
    .forEach((dot) => {
      const isSelected = (dot.dataset.listColor ?? "") === safe;
      dot.classList.toggle("is-selected", isSelected);
      dot.setAttribute("aria-pressed", String(isSelected));
      const base = dot.dataset.colorLabel || dot.getAttribute("aria-label") || "";
      dot.setAttribute("aria-label", isSelected ? tHTML`${base}, selected` : base);
    });
  column
    .querySelectorAll<HTMLInputElement>("[data-custom-list-color]")
    .forEach((input) => {
      const value = safe || CUSTOM_SWATCH_DEFAULT;
      const isCustomSelected = Boolean(safe) && !isPresetColor(safe);
      input.value = value.toLowerCase();
      input.style.setProperty("--dot-color", value);
      input.classList.toggle("is-selected", isCustomSelected);
      input.title = isCustomSelected ? tHTML`Custom color: ${safe}` : "Custom color";
      input.setAttribute(
        "aria-label",
        isCustomSelected
          ? tHTML`Custom column color ${safe}, selected`
          : "Custom column color"
      );
    });
}

/** Applies a board accent to its work surface, header, sidebar item and picker. */
function applyBoardAccent(board: Board, color?: string): void {
  const safe = normalizeAccentColor(color ?? board.color ?? "");
  const main = document.querySelector<HTMLElement>(".main");
  if (main) {
    main.classList.toggle("has-board-color", Boolean(safe));
    if (safe) {
      main.style.setProperty("--board-color", safe);
    } else {
      main.style.removeProperty("--board-color");
    }
  }
  const header = document.querySelector<HTMLElement>(".board-header");
  if (header) {
    header.classList.toggle("has-board-color", Boolean(safe));
    if (safe) {
      header.style.setProperty("--board-color", safe);
    } else {
      header.style.removeProperty("--board-color");
    }
  }
  document
    .querySelectorAll<HTMLElement>(tHTML`[data-board-id="${CSS.escape(board.id)}"]`)
    .forEach((item) => {
      item.classList.toggle("has-board-color", Boolean(safe));
      if (safe) {
        item.style.setProperty("--board-color", safe);
      } else {
        item.style.removeProperty("--board-color");
      }
    });
  document
    .querySelectorAll<HTMLButtonElement>("[data-board-color]")
    .forEach((dot) => {
      const isSelected = (dot.dataset.boardColor ?? "") === safe;
      dot.classList.toggle("is-selected", isSelected);
      dot.setAttribute("aria-pressed", String(isSelected));
      const base = dot.dataset.colorLabel || dot.getAttribute("aria-label") || "";
      dot.setAttribute("aria-label", isSelected ? tHTML`${base}, selected` : base);
    });
  document
    .querySelectorAll<HTMLInputElement>("[data-board-custom-color]")
    .forEach((input) => {
      const value = safe || CUSTOM_SWATCH_DEFAULT;
      const isCustomSelected = Boolean(safe) && !isPresetColor(safe);
      input.value = value.toLowerCase();
      input.style.setProperty("--dot-color", value);
      input.classList.toggle("is-selected", isCustomSelected);
      input.title = isCustomSelected ? tHTML`Custom color: ${safe}` : "Custom color";
      input.setAttribute(
        "aria-label",
        isCustomSelected
          ? tHTML`Custom board color ${safe}, selected`
          : "Custom board color"
      );
    });
}

function clearBoardAccentDOM(): void {
  const main = document.querySelector<HTMLElement>(".main");
  main?.classList.remove("has-board-color");
  main?.style.removeProperty("--board-color");
  const header = document.querySelector<HTMLElement>(".board-header");
  if (!header) return;
  header.classList.remove("has-board-color");
  header.style.removeProperty("--board-color");
}

async function setBoardColor(color: string): Promise<void> {
  const board = state.board;
  if (!board || !board.can_manage) return;
  const previous = normalizeAccentColor(board.color ?? "");
  const next = normalizeAccentColor(color);
  const menu = document.querySelector<HTMLDetailsElement>("#board-menu");
  const summary = menu?.querySelector<HTMLElement>("summary");
  if (menu) menu.open = false;
  summary?.focus({ preventScroll: true });
  if (next === previous) return;

  board.color = next;
  applyBoardAccent(board, next);
  try {
    const { board: serverBoard } = await api.updateBoardColor(board.id, next);
    board.color = normalizeAccentColor(serverBoard.color);
    const listed = state.boards.find((item) => item.id === board.id);
    if (listed) listed.color = board.color;
    applyBoardAccent(board, board.color);
  } catch (error) {
    board.color = previous;
    applyBoardAccent(board, previous);
    showError(error);
  }
}

async function setListColor(
  list: TodoList,
  color: string,
  trigger: HTMLElement
): Promise<void> {
  const column = trigger.closest<HTMLElement>(".column");
  const details = trigger.closest<HTMLDetailsElement>("details");
  const previous = columnColor(list);
  const next = normalizeAccentColor(color);
  const summary = details?.querySelector<HTMLElement>("summary");
  if (details) details.open = false;
  summary?.focus({ preventScroll: true });
  if (next === previous) return;

  // Optimistic local update; rolled back to the server-backed value on failure.
  list.color = next;
  applyColumnColor(column, next);
  try {
    const { list: serverList } = await api.updateListColor(list.id, next);
    list.color = normalizeAccentColor(serverList.color ?? next);
    applyColumnColor(column, list.color);
  } catch (error) {
    list.color = previous;
    applyColumnColor(column, previous);
    showError(error);
  }
}

function columnHTML(
  list: TodoList,
  _index: number,
  displayedOverride?: TodoItem[],
  renderCardsOverride?: TodoItem[]
): string {
  const cards = displayedOverride ?? displayedCards(list);
  const renderCards = renderCardsOverride ?? cards;
  const total = list.items.length;
  const done = list.items.filter((item) => item.is_done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const open = list.items.filter((item) => !item.is_done).length;
  const color = columnColor(list);
  // Stage defaults: recognised workflow titles only (stageForTitle); CSS
  // applies the tint behind :not(.has-color) so saved user colours win.
  const stage = stageForTitle(list.title);

  const menu = !canManageBoardLists(state.board)
    ? ""
    : tHTML`<details class="menu column-menu">
        <summary aria-label="Actions for ${esc(list.title)}">${ICONS.dots}</summary>
        <div class="menu-panel">
          <button type="button" data-list-action="rename" data-list-id="${esc(list.id)}">Rename list</button>
          <button type="button" data-list-action="share" data-list-id="${esc(list.id)}">Share this list</button>
          <button type="button" data-list-action="clear-done" data-list-id="${esc(list.id)}">Clear done cards</button>
          <div class="sep"></div>${columnColorPickerHTML(list, color)}
          <div class="sep"></div>
          <button type="button" class="danger" data-list-action="delete" data-list-id="${esc(list.id)}">Delete list</button>
        </div>
      </details>`;

  const cardMarkup = renderCards.map((item) => cardHTML(item, list.can_edit, list.id)).join("");
  const addArea = !list.can_edit
    ? ""
    : state.quickAddListId === list.id
      ? quickAddHTML(list)
      : state.filter === "done"
        ? ""
        : stage === "done"
          ? tHTML`<button class="quick-add-btn" type="button" data-view-all="${esc(
              list.id
            )}">${ICONS.plus}View all</button>`
          : tHTML`<button class="quick-add-btn" type="button" data-add-card="${esc(
              list.id
            )}">${ICONS.plus}Add a task</button>`;

  return `
    <section class="column${color ? " has-color" : ""}"${color ? tHTML` style="--column-color:${esc(color)}"` : ""}${stage ? tHTML` data-stage="${stage}"` : ""} data-list-id="${esc(list.id)}" aria-label="${esc(list.title)} list">
      <header class="column-head">
        <h2 data-column-title="${esc(list.title)}">${esc(list.title)}</h2>
        <span class="column-count" title="${open} open of ${total}">${cards.length}</span>
        ${menu}
      </header>
      <div class="column-progress" title="${done} of ${total} done"><i style="width:${pct}%"></i></div>
      <div class="cards" data-cards-for="${esc(list.id)}">
        ${cardMarkup}
        ${!cards.length ? tHTML`<div class="column-empty"><span class="column-empty-icon" aria-hidden="true">${ICONS.plus}</span><span>${emptyMessage()}</span></div>` : ""}
      </div>
      ${addArea}
    </section>`;
}

function newListHTML(): string {
  if (state.newListOpen) {
    return `
      <div class="column-new" data-new-list>
        <form class="new-list-form" id="new-list-form">
          <label class="sr-only" for="new-list-input">List name</label>
          <input id="new-list-input" maxlength="150" placeholder="List name" required />
          <div class="form-actions">
            <button class="btn btn-primary btn-sm" type="submit">Add list</button>
            <button class="btn-text" type="button" data-cancel-list>Cancel</button>
          </div>
        </form>
      </div>`;
  }
  return `
    <div class="column-new" data-new-list>
      <button class="column-new-btn" type="button" data-new-list-btn>${ICONS.plus}Add another list</button>
    </div>`;
}

const TOUCH_HINT_KEY = "astute.touchMoveHintDismissed";
const coarsePointer = window.matchMedia("(pointer: coarse)");
let touchHintMemoryDismissed = false;

function touchHintDismissed(): boolean {
  if (touchHintMemoryDismissed) return true;
  try {
    return window.localStorage.getItem(TOUCH_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

function updateTouchHint(): void {
  const hint = $("#touch-move-hint");
  if (!hint) return;
  const text = $("#touch-move-hint-text");
  const board = state.board;
  const editableLists = board
    ? board.lists.filter((list) => list.can_edit)
    : [];

  if (
    !coarsePointer.matches ||
    touchHintDismissed() ||
    !board ||
    !text ||
    editableLists.length === 0
  ) {
    hint.hidden = true;
    return;
  }

  const query = state.query.trim();
  let copy: string;
  if (query) {
    copy =
      "Clear the search to drag cards, or tap a card and use <strong>Move to list</strong>.";
  } else if (state.sort !== "manual") {
    copy =
      "Switch sort to <strong>Manual</strong> to drag, or tap a card and use <strong>Move to list</strong>.";
  } else if (state.labelFilter || state.assignedToMe) {
    copy =
      "Clear the label or assignee filters to drag, or tap a card and use <strong>Move to list</strong>.";
  } else if (state.filter !== "all") {
    copy =
      "Show <strong>All</strong> cards to drag, or tap a card and use <strong>Move to list</strong>.";
  } else if (editableLists.length < 2) {
    copy = "Press and hold a card to reorder it within this list.";
  } else {
    copy =
      "Press and hold a card to drag it between lists, or tap a card and use <strong>Move to list</strong>.";
  }
  text.innerHTML = copy;
  hint.hidden = false;
}

function updateHint(): void {
  updateTouchHint();
  const hint = $("#board-hint");
  if (!hint) return;
  const board = state.board;
  const query = state.query.trim();
  const parts: string[] = [];

  if (!board) {
    parts.push("Create a board from the sidebar");
  } else {
    if (board.role === "guest") parts.push("Guest access to one list");
    if (query) {
      const matches = board.lists.reduce(
        (total, list) => total + displayedCards(list).length,
        0
      );
      parts.push(tHTML`${matches} ${matches === 1 ? "match" : "matches"} for “${query}”`);
    } else if (state.labelFilter || state.assignedToMe) {
      parts.push("Clear the label or assignee filters to drag cards");
    } else if (state.sort !== "manual") {
      parts.push("Switch to Manual sort to drag cards");
    } else if (state.filter !== "all") {
      parts.push("Show All cards to drag cards");
    } else {
      parts.push("Drag cards between lists");
    }
  }

  hint.innerHTML = tHTML`${esc(parts.join(". "))}. <kbd>Ctrl K</kbd> for commands`;
}

function clearDragFeedback(): void {
  document.body.classList.remove("is-dragging");
  document
    .querySelectorAll<HTMLElement>(".column.drop-target")
    .forEach((column) => column.classList.remove("drop-target"));
  document
    .querySelectorAll<HTMLElement>(".card.is-dragging")
    .forEach((card) => card.classList.remove("is-dragging"));
}

function highlightDropColumn(cardsEl: HTMLElement | null | undefined): void {
  if (!cardsEl) return;
  const column = cardsEl.closest<HTMLElement>(".column");
  if (!column) return;
  document
    .querySelectorAll<HTMLElement>(".column.drop-target")
    .forEach((el) => {
      if (el !== column) el.classList.remove("drop-target");
    });
  column.classList.add("drop-target");
}

type CardFocusKind = "card" | "check" | "action" | "move" | "pin";
interface CardFocus {
  cardId: string;
  kind: CardFocusKind;
}

// A wholesale board repaint destroys the focused card control. Remember a
// focused card / complete / pin / edit / move control so focus can be restored
// on the replacement node. Text fields and inline editors manage their own focus.
function captureCardFocus(root: HTMLElement): CardFocus | null {
  const activeBefore = document.activeElement;
  if (
    !(activeBefore instanceof HTMLElement) ||
    !root.contains(activeBefore) ||
    (["TEXTAREA", "INPUT", "SELECT"].includes(activeBefore.tagName) &&
      !activeBefore.matches("[data-card-move]"))
  ) {
    return null;
  }
  const cardEl = activeBefore.classList.contains("card")
    ? activeBefore
    : activeBefore.closest<HTMLElement>("[data-card-id]");
  const cardId = cardEl?.getAttribute("data-card-id");
  if (!cardId) return null;
  if (activeBefore.matches("[data-card-move]")) return { cardId, kind: "move" };
  if (activeBefore.classList.contains("card-check")) return { cardId, kind: "check" };
  if (activeBefore.classList.contains("pin-btn")) return { cardId, kind: "pin" };
  if (activeBefore.classList.contains("card-action-btn")) return { cardId, kind: "action" };
  if (activeBefore.classList.contains("card")) return { cardId, kind: "card" };
  return null;
}

function restoreCardFocus(root: HTMLElement, focus: CardFocus | null): void {
  if (!focus) return;
  const card = root.querySelector<HTMLElement>(tHTML`[data-card-id="${focus.cardId}"]`);
  if (!card) {
    // The card is in a deferred chunk: retry when its batch lands.
    if (pendingRender) pendingFocusRestore = focus;
    return;
  }
  if (focus.kind === "move") {
    card.classList.add("is-actions-open");
    card
      .querySelector<HTMLButtonElement>("[data-card-menu]")
      ?.setAttribute("aria-expanded", "true");
  }
  const target =
    focus.kind === "card"
      ? card
      : card.querySelector<HTMLElement>(
          focus.kind === "check"
            ? ".card-check"
            : focus.kind === "pin"
              ? ".pin-btn"
              : focus.kind === "move"
                ? ".card-move-select"
                : ".card-action-btn"
        );
  if (target && !(document.activeElement instanceof HTMLElement && root.contains(document.activeElement))) {
    if (focus.kind === "move") target.focus();
    else target.focus({ preventScroll: true });
  }
}

function applyPendingFocusRestore(): void {
  const root = $("#board");
  const focus = pendingFocusRestore;
  if (!root || !focus) return;
  pendingFocusRestore = null;
  restoreCardFocus(root, focus);
}

function parseHTMLNode(html: string): HTMLElement | null {
  const tpl = document.createElement("template");
  tpl.innerHTML = html.trim();
  const node = tpl.content.firstElementChild;
  return node instanceof HTMLElement ? node : null;
}

function createCardElement(item: TodoItem, editable: boolean, listId: string): HTMLElement | null {
  return parseHTMLNode(cardHTML(item, editable, listId));
}

function columnsStructureMatches(board: Board, root: HTMLElement): boolean {
  const columns = $$<HTMLElement>(".column[data-list-id]", root);
  if (columns.length !== board.lists.length) return false;
  return columns.every(
    (column, index) =>
      column.dataset.listId === board.lists[index].id &&
      !!root.querySelector(tHTML`.cards[data-cards-for="${board.lists[index].id}"]`)
  );
}

function enableListSortable(listId: string): void {
  sortableByList.get(listId)?.option("disabled", boardDragDisabled());
}

function finishPendingRender(): void {
  const root = $("#board");
  const boardId = pendingRender?.boardId;
  pendingRender = null;
  pendingRenderToken += 1;
  if (root && state.board?.id === boardId) root.dataset.renderState = "complete";
  applyPendingFocusRestore();
}

function runPendingChunk(token: number): void {
  const pending = pendingRender;
  if (!pending || pending.token !== token) return;
  const board = state.board;
  const root = $("#board");
  if (!board || board.id !== pending.boardId || !root) {
    cancelPendingRender();
    return;
  }
  const deadline = performance.now() + CHUNK_TIME_BUDGET_MS;
  let guardFailed = false;
  for (const listId of [...pending.listIds]) {
    const list = board.lists.find((entry) => entry.id === listId);
    const container = root.querySelector<HTMLElement>(tHTML`.cards[data-cards-for="${listId}"]`);
    if (!list || !container) {
      guardFailed = true;
      break;
    }
    const displayed = displayedCards(list);
    const present = $$<HTMLElement>(".card", container);
    let prefixOk = present.length <= displayed.length;
    if (prefixOk) {
      for (let i = 0; i < present.length; i++) {
        if (present[i].dataset.cardId !== displayed[i].id) {
          prefixOk = false;
          break;
        }
      }
    }
    if (!prefixOk) {
      guardFailed = true;
      break;
    }
    const nextItems = displayed.slice(present.length, present.length + CHUNK_CARDS_PER_LIST);
    if (!nextItems.length) {
      pending.listIds.delete(listId);
      enableListSortable(listId);
      continue;
    }
    container.insertAdjacentHTML(
      "beforeend",
      nextItems.map((item) => cardHTML(item, list.can_edit, list.id)).join("")
    );
    const appended = container.querySelectorAll<HTMLElement>(".card");
    for (let i = present.length; i < appended.length; i++) {
      rememberCardSignature(appended[i], displayed[i], list.can_edit, list.id);
    }
    if (
      pendingFocusRestore &&
      nextItems.some((item) => item.id === pendingFocusRestore?.cardId)
    ) {
      applyPendingFocusRestore();
    }
    if (displayed.length <= present.length + nextItems.length) {
      pending.listIds.delete(listId);
      enableListSortable(listId);
    }
    if (performance.now() >= deadline) break;
  }
  if (guardFailed) {
    // A local mutation changed order/membership under the pending batches.
    // Cancel them and let a normal render reconcile from live state.
    cancelPendingRender();
    requestRender("board");
    return;
  }
  if (pending.listIds.size === 0) finishPendingRender();
  else schedulePendingChunk();
}

/** Synchronously commits every deferred card (used by flash-to-card). */
function flushPendingRender(): void {
  if (!pendingRender) return;
  const focusToRestore = pendingFocusRestore;
  cancelPendingRender();
  const board = state.board;
  const root = $("#board");
  if (!board || !root) return;
  reconcileColumns(board, root);
  setupSortables();
  root.dataset.renderState = "complete";
  if (focusToRestore) {
    pendingFocusRestore = null;
    restoreCardFocus(root, focusToRestore);
  }
}

function renderBoardProgressive(board: Board, root: HTMLElement): void {
  destroyAllSortables();
  const displayedByList = board.lists.map((list) => displayedCards(list));
  const total = displayedByList.reduce((sum, cards) => sum + cards.length, 0);
  const initialCounts = displayedByList.map((cards) => cards.length);
  let pendingListIds: string[] = [];
  if (total > PROGRESSIVE_THRESHOLD) {
    initialCounts.fill(0);
    let budget = INITIAL_CARD_BUDGET;
    let progressed = true;
    while (budget > 0 && progressed) {
      progressed = false;
      for (let i = 0; i < displayedByList.length && budget > 0; i++) {
        if (initialCounts[i] < displayedByList[i].length) {
          initialCounts[i] += 1;
          budget -= 1;
          progressed = true;
        }
      }
    }
    pendingListIds = board.lists
      .filter((list, i) => initialCounts[i] < displayedByList[i].length)
      .map((list) => list.id);
  }
  root.innerHTML =
    board.lists
      .map((list, index) =>
        columnHTML(list, index, displayedByList[index], displayedByList[index].slice(0, initialCounts[index]))
      )
      .join("") +
    (canManageBoardLists(board) ? newListHTML() : "");

  const initialById = new Map<string, { item: TodoItem; editable: boolean; listId: string }>();
  board.lists.forEach((list, i) => {
    displayedByList[i].slice(0, initialCounts[i]).forEach((item) => {
      initialById.set(item.id, { item, editable: list.can_edit, listId: list.id });
    });
  });
  root.querySelectorAll<HTMLElement>(".card").forEach((el) => {
    const hit = el.dataset.cardId ? initialById.get(el.dataset.cardId) : undefined;
    if (hit) rememberCardSignature(el, hit.item, hit.editable, hit.listId);
  });

  if (pendingListIds.length) {
    pendingRender = {
      token: ++pendingRenderToken,
      boardId: board.id,
      listIds: new Set(pendingListIds),
      handle: 0,
      useIdle: false,
    };
    root.dataset.renderState = "initial";
    const token = pendingRender.token;
    pendingRender.handle = window.setTimeout(() => {
      if (pendingRender?.token === token) schedulePendingChunk();
    }, PROGRESSIVE_START_DELAY_MS);
  } else {
    root.dataset.renderState = "complete";
  }
}

function reconcileAddArea(column: HTMLElement, list: TodoList): void {
  const stage = stageForTitle(list.title);
  const addBtnHTML =
    stage === "done"
      ? tHTML`<button class="quick-add-btn" type="button" data-view-all="${esc(list.id)}">${ICONS.plus}View all</button>`
      : tHTML`<button class="quick-add-btn" type="button" data-add-card="${esc(list.id)}">${ICONS.plus}Add a task</button>`;
  const quickForm = column.querySelector<HTMLFormElement>(":scope > .quick-add");
  const addBtn = column.querySelector<HTMLButtonElement>(":scope > .quick-add-btn");
  if (!list.can_edit || state.filter === "done") {
    quickForm?.remove();
    addBtn?.remove();
    return;
  }
  if (state.quickAddListId === list.id) {
    if (!quickForm) {
      const formNode = parseHTMLNode(quickAddHTML(list));
      if (formNode) {
        if (addBtn) addBtn.replaceWith(formNode);
        else column.appendChild(formNode);
      }
    }
    return;
  }
  if (quickForm) {
    const btnNode = parseHTMLNode(addBtnHTML);
    if (btnNode) quickForm.replaceWith(btnNode);
  } else if (!addBtn) {
    const btnNode = parseHTMLNode(addBtnHTML);
    if (btnNode) column.appendChild(btnNode);
  }
}

function reconcileNewListFooter(board: Board, root: HTMLElement): void {
  const existing = root.querySelector<HTMLElement>("[data-new-list]");
  if (!canManageBoardLists(board)) {
    existing?.remove();
    return;
  }
  if (existing) {
    const hasForm = !!existing.querySelector("#new-list-form");
    if (hasForm === state.newListOpen) return;
    const node = parseHTMLNode(newListHTML());
    if (node) existing.replaceWith(node);
    return;
  }
  const node = parseHTMLNode(newListHTML());
  if (node) root.appendChild(node);
}

function reconcileColumnHeader(column: HTMLElement, list: TodoList, displayed: TodoItem[]): void {
  const titleEl = column.querySelector<HTMLElement>("[data-column-title]");
  if (titleEl) {
    if (titleEl.textContent !== list.title) titleEl.textContent = list.title;
    if (titleEl.dataset.columnTitle !== list.title) titleEl.dataset.columnTitle = list.title;
  }
  const aria = tHTML`${list.title} list`;
  if (column.getAttribute("aria-label") !== aria) column.setAttribute("aria-label", aria);
  const total = list.items.length;
  const open = total - list.items.filter((item) => item.is_done).length;
  const countEl = column.querySelector<HTMLElement>(".column-count");
  const countText = String(displayed.length);
  if (countEl && countEl.textContent !== countText) countEl.textContent = countText;
  if (countEl) {
    const countTitle = tHTML`${open} open of ${total}`;
    if (countEl.title !== countTitle) countEl.title = countTitle;
  }
  const progress = column.querySelector<HTMLElement>(".column-progress");
  const done = total - open;
  if (progress) {
    const progressTitle = tHTML`${done} of ${total} done`;
    if (progress.title !== progressTitle) progress.title = progressTitle;
    const bar = progress.querySelector<HTMLElement>("i");
    const width = tHTML`${total ? Math.round((done / total) * 100) : 0}%`;
    if (bar && bar.style.width !== width) bar.style.width = width;
  }
  const color = columnColor(list);
  if (column.style.getPropertyValue("--column-color").trim() !== color) {
    applyColumnColor(column, color);
  }
}

function reconcileCards(
  container: HTMLElement,
  list: TodoList,
  displayed: TodoItem[]
): void {
  const existingById = new Map<string, HTMLElement>();
  container.querySelectorAll<HTMLElement>(".card").forEach((el) => {
    if (el.dataset.cardId) existingById.set(el.dataset.cardId, el);
  });
  const desiredIds = new Set(displayed.map((item) => item.id));
  for (const [id, el] of existingById) {
    if (!desiredIds.has(id)) {
      el.remove();
      existingById.delete(id);
    }
  }
  if (displayed.length) container.querySelector(".column-empty")?.remove();
  let cursor: HTMLElement | null = null;
  for (const item of displayed) {
    let el = existingById.get(item.id) ?? null;
    const sig = cardSignature(item, list.can_edit, list.id);
    if (el && cardSignatures.get(el) !== sig) {
      updateCardElement(item, list.can_edit, list.id);
      el = container.querySelector<HTMLElement>(tHTML`[data-card-id="${item.id}"]`);
    } else if (!el) {
      el = createCardElement(item, list.can_edit, list.id);
    }
    if (!el) continue;
    cardSignatures.set(el, sig);
    const next: Element | null = cursor ? cursor.nextElementSibling : container.firstElementChild;
    if (el !== next) {
      if (cursor) cursor.after(el);
      else container.prepend(el);
    }
    cursor = el;
  }
  if (!displayed.length) ensureColumnEmptyState(list.id);
}

function reconcileColumns(board: Board, root: HTMLElement): void {
  for (const list of board.lists) {
    const column = root.querySelector<HTMLElement>(tHTML`.column[data-list-id="${list.id}"]`);
    const container = root.querySelector<HTMLElement>(tHTML`.cards[data-cards-for="${list.id}"]`);
    if (!column || !container) continue;
    const displayed = displayedCards(list);
    reconcileColumnHeader(column, list, displayed);
    reconcileCards(container, list, displayed);
    reconcileAddArea(column, list);
  }
  reconcileNewListFooter(board, root);
}

const BOARD_VIEW_KEY = "astute-board-view";

function applyBoardView(): void {
  let view = "kanban";
  try {
    view = window.localStorage.getItem(BOARD_VIEW_KEY) === "list" ? "list" : "kanban";
  } catch {
    view = "kanban";
  }
  const root = $("#board");
  if (root) root.dataset.view = view;
  $$<HTMLButtonElement>("#board-view-toggle [data-board-view]").forEach((button) => {
    const active = button.dataset.boardView === view;
    button.setAttribute("aria-pressed", String(active));
    button.classList.toggle("is-active", active);
    button.classList.toggle("active", active);
  });
  $$<HTMLButtonElement>("#board-menu [data-board-view-menu]").forEach((button) => {
    const active = button.dataset.boardViewMenu === view;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  // The column switcher retires in List view; resync without a re-render.
  invalidateBoardMetrics();
  scheduleBoardDotsSync();
}

function setBoardView(view: string): void {
  try {
    window.localStorage.setItem(BOARD_VIEW_KEY, view);
  } catch {
    // Storage can be unavailable; the view still applies for this session.
  }
  applyBoardView();
}

export function renderBoard(): void {
  const board = state.board;
  invalidateBoardMetrics();
  applyBoardView();
  renderHeader(board);
  renderPresence();

  const root = $("#board");
  if (!root) return;
  // Preset density context for CSS: derived only from the persisted
  // backend-supplied preset_type (never name/members/visibility).
  root.dataset.preset = board?.preset_type === "personal" ? "personal" : "team";

  // Every render supersedes previously scheduled deferred batches.
  const wasPending = !!pendingRender;
  cancelPendingRender();
  clearDragFeedback();
  const cardFocus = captureCardFocus(root);

  if (!board) {
    destroyAllSortables();
    renderedBoardId = null;
    renderedShellSignature = "";
    root.innerHTML = tHTML`<div class="no-board">
      <span class="no-board-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="16" rx="1.5" /><rect x="17" y="4" width="5" height="16" rx="1.5" /></svg>
      </span>
      <h2>No boards yet</h2>
      <p>Create your first board to start organising tasks. It only takes a moment.</p>
      <button class="btn btn-primary" type="button" id="no-board-create-btn">Create your first board</button>
    </div>`;
    root.dataset.renderState = "complete";
    updateHint();
    scheduleBoardDotsSync();
    return;
  }

  const boardChanged = board.id !== renderedBoardId;
  const sig = shellSignature(board);
  const canReconcile =
    !wasPending &&
    !boardChanged &&
    sig === renderedShellSignature &&
    columnsStructureMatches(board, root);

  if (canReconcile) {
    reconcileColumns(board, root);
    root.dataset.renderState = "complete";
  } else {
    renderBoardProgressive(board, root);
  }
  renderedBoardId = board.id;
  renderedShellSignature = sig;

  setupSortables();
  restoreCardFocus(root, cardFocus);
  updateHint();

  schedulePostRenderTasks(root, boardChanged);
}

function schedulePostRenderTasks(root: HTMLElement, boardChanged: boolean): void {
  window.requestAnimationFrame(() => {
    if (boardChanged) {
      const scroller = $("#board-scroll");
      if (scroller) scroller.scrollLeft = 0;
    }
    scheduleBoardDotsSync();
    if (state.quickAddListId) {
      const form = root.querySelector<HTMLFormElement>(
        tHTML`[data-quick-list="${state.quickAddListId}"]`
      );
      const input = form?.querySelector<HTMLTextAreaElement>(".quick-add-input");
      if (input) {
        input.style.height = "auto";
        input.style.height = tHTML`${Math.max(input.scrollHeight, 64)}px`;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
    if (state.newListOpen) {
      root.querySelector<HTMLInputElement>("#new-list-input")?.focus();
    }
    if (state.flashItemId) {
      const id = state.flashItemId;
      let card = root.querySelector<HTMLElement>(tHTML`[data-card-id="${id}"]`);
      if (!card && pendingRender) {
        // Jump/flash targets must not wait for idle batches.
        flushPendingRender();
        card = root.querySelector<HTMLElement>(tHTML`[data-card-id="${id}"]`);
      }
      if (card) {
        card.classList.add("flash");
        card.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      state.flashItemId = null;
    }
  });
}


function destroyAllSortables(): void {
  sortables.forEach((instance) => instance.destroy());
  sortables = [];
  sortableByList.clear();
}

function setupSortables(): void {
  const root = $("#board");
  if (!root || !state.board) return;

  const boardDisabled = boardDragDisabled();
  root.classList.toggle("no-drag", boardDisabled);

  $$<HTMLElement>(".cards[data-cards-for]", root).forEach((element) => {
    const listId = element.dataset.cardsFor ?? "";
    // A list whose tail is still streaming in stays non-draggable until its
    // batches land: DOM indices would not map to full-list positions.
    const pendingDisabled =
      !!pendingRender &&
      pendingRender.boardId === state.board?.id &&
      pendingRender.listIds.has(listId);
    const disabled = boardDisabled || pendingDisabled;
    const existing = sortableByList.get(listId);
    if (existing) {
      existing.option("disabled", disabled);
      return;
    }
    const instance = new Sortable(element, {
      group: "astute-cards",
      animation: 150,
      draggable: ".card",
      // Drag initiation only from the card body: buttons, form controls,
      // links and the informational overflow badge never start a drag.
      // preventOnFilter stays false so taps/clicks on filtered controls
      // (pin toggle, completion check) keep working normally.
      filter: ".pin-btn, .card-check, .card-action-btn, button, input, textarea, select, a, .avatar-more",
      preventOnFilter: false,
      disabled,
      ghostClass: "sortable-ghost",
      dragClass: "sortable-drag",
      chosenClass: "sortable-chosen",
      // On touch, a short press scrolls the board or taps the card; a held
      // press picks the card up. This keeps horizontal column swipes natural.
      delay: 200,
      delayOnTouchOnly: true,
      touchStartThreshold: 5,
      onStart: (event) => {
        event.item.classList.add("is-dragging");
        document.body.classList.add("is-dragging");
        highlightDropColumn(event.from as HTMLElement);
      },
      onMove: (event) => {
        highlightDropColumn(event.to as HTMLElement);
      },
      onEnd: (event) => {
        event.item.classList.remove("is-dragging");
        clearDragFeedback();
        const itemId = (event.item as HTMLElement).dataset.cardId;
        const fromListId = (event.from as HTMLElement).dataset.cardsFor;
        const toListId = (event.to as HTMLElement).dataset.cardsFor;
        if (!itemId || !fromListId || !toListId) return;
        if (fromListId === toListId && event.oldIndex === event.newIndex) return;
        const targetName = findList(toListId)?.title ?? "list";

        void (async () => {
          const ok = await moveCardOptimistic(itemId, toListId, event.newIndex ?? null);
          if (ok) {
            toast(
              fromListId === toListId ? "Card reordered" : tHTML`Moved to ${targetName}`
            );
          }
        })();
      },
    });
    sortableByList.set(listId, instance);
    sortables.push(instance);
  });
}

// ---------------------------------------------------------------------------
// Card and list actions
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Optimistic check / pin (Phase 1 Stage 2)
//
// Local state and the one affected card paint synchronously in the click
// handler; the network request runs after. Server snapshots reconcile ids
// and fields without a board refresh; failures roll that card back. Focus
// is preserved by updateCardElement. Rapid clicks on the same card coalesce
// into a desired/confirmed loop (same pattern as drawer priority sync), so
// duplicate clicks cannot corrupt state. Pins stay in their separate
// self-scoped slice/endpoint (chart rule A1) - only the timing changes.
// ---------------------------------------------------------------------------

interface DesiredSync {
  desired: boolean;
  confirmed: boolean;
  saving: boolean;
}
const checkSync = new Map<string, DesiredSync>();
const pinSync = new Map<string, DesiredSync>();

function isDefaultBoardView(): boolean {
  return (
    state.sort === "manual" &&
    state.filter === "all" &&
    !state.query.trim() &&
    !state.labelFilter &&
    !state.assignedToMe
  );
}

/**
 * The server bumps Board.revision exactly once per successful item
 * create/update/move (verified in tasks/views.py). Mirroring that +1 on ack
 * keeps the next sync poll "unchanged" instead of repainting the whole
 * board ~10s after every optimistic edit. If another user edited in
 * between, the incremented value simply mismatches once and the following
 * sync resynchronises - it can never make stale data look fresh.
 */
function bumpLocalRevision(): void {
  if (state.board) state.board.revision += 1;
}

function setCardBusy(itemId: string, busy: boolean): void {
  const card = document.querySelector<HTMLElement>(tHTML`.card[data-card-id="${itemId}"]`);
  if (!card) return;
  if (busy) card.setAttribute("aria-busy", "true");
  else card.removeAttribute("aria-busy");
}

/** Repaints header/column counts from local state without a board render. */
function paintCountsAfterLocalChange(): void {
  const board = state.board;
  if (!board) return;
  recomputeOpenCounts();
  const openCount = $("#board-open-count");
  if (openCount) openCount.textContent = String(board.open_count);
  const metaOpen = document.querySelector<HTMLElement>("#board-meta .meta-open");
  if (metaOpen) {
    metaOpen.textContent = tHTML`${board.open_count} ${board.open_count === 1 ? "task" : "tasks"}`;
  }
  const overdueWrap = document.querySelector<HTMLElement>("#board-meta .meta-overdue-wrap");
  if (overdueWrap) {
    const overdue = board.lists.reduce(
      (n, list) => n + list.items.filter((item) => item.is_overdue).length,
      0,
    );
    overdueWrap.classList.toggle("hidden", overdue === 0);
    const overdueEl = overdueWrap.querySelector<HTMLElement>(".meta-overdue");
    if (overdueEl) overdueEl.textContent = tHTML`${overdue} overdue`;
  }
  // Fast path (the common case): with no search/feature filters every card
  // passes, so counts come from one pass instead of re-filtering the whole
  // board and every list through displayedCards. Outputs are identical.
  const noSearchFilters =
    !state.query.trim() && !state.labelFilter && !state.assignedToMe;
  let counts: Record<FilterMode, number>;
  const perListCounts = new Map<string, { total: number; done: number; open: number }>();
  if (noSearchFilters) {
    let all = 0;
    let open = 0;
    let done = 0;
    for (const list of board.lists) {
      let listDone = 0;
      for (const item of list.items) {
        all += 1;
        if (item.is_done) listDone += 1;
      }
      perListCounts.set(list.id, {
        total: list.items.length,
        done: listDone,
        open: list.items.length - listDone,
      });
      done += listDone;
      open += list.items.length - listDone;
    }
    counts = { all, open, done };
  } else {
    const cards = allCards(board);
    const base = cards.filter(
      (item) => matchesQuery(item, state.query.trim()) && itemMatchesFeatureFilters(item)
    );
    counts = {
      all: base.length,
      open: base.filter((item) => !item.is_done).length,
      done: base.filter((item) => item.is_done).length,
    };
  }
  (Object.keys(counts) as FilterMode[]).forEach((mode) => {
    const el = document.getElementById(tHTML`filter-count-${mode}`);
    if (el) el.textContent = String(counts[mode]);
  });
  for (const list of board.lists) {
    const column = document.querySelector<HTMLElement>(tHTML`.column[data-list-id="${list.id}"]`);
    if (!column) continue;
    const countEl = column.querySelector<HTMLElement>(".column-count");
    const fast = perListCounts.get(list.id);
    let displayedCount: number;
    let total: number;
    let done: number;
    if (fast) {
      total = fast.total;
      done = fast.done;
      displayedCount =
        state.filter === "open" ? fast.open : state.filter === "done" ? fast.done : fast.total;
    } else {
      displayedCount = displayedCards(list).length;
      total = list.items.length;
      done = list.items.filter((item) => item.is_done).length;
    }
    if (countEl) countEl.textContent = String(displayedCount);
    const bar = column.querySelector<HTMLElement>(".column-progress i");
    if (bar) bar.style.width = tHTML`${total ? Math.round((done / total) * 100) : 0}%`;
  }
  invalidateBoardMetrics();
}

/**
 * Places ONE card node at its correct sibling position (Stage 3 optimisation:
 * measured full-list re-append pushed 300-card move commit p95 to 11.2ms).
 * Sibling order is already correct after a move/toggle/create of one card.
 */
function placeCardInListOrder(itemId: string, knownEl?: HTMLElement | null): void {
  const located = locateItem(itemId);
  if (!located || located.parent) return;
  const container = document.querySelector<HTMLElement>(
    tHTML`.cards[data-cards-for="${located.list.id}"]`,
  );
  const el = knownEl ?? document.querySelector<HTMLElement>(tHTML`.card[data-card-id="${itemId}"]`);
  if (!container || !el) return;
  // Default view: displayed order is exactly the list array order.
  const ordered = isDefaultBoardView() ? located.list.items : displayedCards(located.list);
  const idx = ordered.findIndex((entry) => entry.id === itemId);
  if (idx === -1) {
    el.remove();
    ensureColumnEmptyState(located.list.id);
    return;
  }
  if (ordered.length) container.querySelector(".column-empty")?.remove();
  const nextItem = ordered[idx + 1];
  const ref = nextItem
    ? container.querySelector<HTMLElement>(tHTML`[data-card-id="${nextItem.id}"]`)
    : null;
  if (ref) container.insertBefore(el, ref);
  else container.appendChild(el);
}

function ensureColumnEmptyState(listId: string): void {
  const list = findList(listId);
  const container = document.querySelector<HTMLElement>(
    tHTML`.cards[data-cards-for="${listId}"]`,
  );
  if (!list || !container) return;
  if (displayedCards(list).length || container.querySelector(".column-empty")) return;
  const empty = document.createElement("div");
  empty.className = "column-empty";
  empty.innerHTML = tHTML`<span class="column-empty-icon" aria-hidden="true">${ICONS.plus}</span><span>${emptyMessage()}</span>`;
  container.appendChild(empty);
}

function paintPinCard(itemId: string): void {
  const located = locateItem(itemId);
  if (located) updateCardElement(located.item, located.list.can_edit, located.list.id);
}

function applyPinLocal(itemId: string, pinned: boolean): void {
  const at = state.pinnedIds.indexOf(itemId);
  if (pinned && at === -1) state.pinnedIds.push(itemId);
  if (!pinned && at !== -1) state.pinnedIds.splice(at, 1);
  paintPinCard(itemId);
  setCardBusy(itemId, pinSync.get(itemId)?.saving ?? false);
}

async function flushPin(itemId: string, sync: DesiredSync): Promise<void> {
  if (!state.board) return;
  sync.saving = true;
  setCardBusy(itemId, true);
  while (sync.desired !== sync.confirmed) {
    const target = sync.desired;
    try {
      const res = await api.setPin(state.board.id, itemId, target);
      state.pinnedIds = [...res.pins];
      state.pinVersion = res.pin_version;
      sync.confirmed = target;
      // Fold the authoritative slice in, then re-apply a newer desired value
      // queued while the request was in flight.
      if (sync.desired !== target) applyPinLocal(itemId, sync.desired);
      else paintPinCard(itemId);
    } catch (error) {
      pinSync.delete(itemId);
      sync.saving = false;
      applyPinLocal(itemId, sync.confirmed);
      setCardBusy(itemId, false);
      showError(error);
      return;
    }
  }
  sync.saving = false;
  pinSync.delete(itemId);
  setCardBusy(itemId, false);
  paintPinCard(itemId);
}

function togglePin(itemId: string): void {
  if (!state.board) return;
  const desired = !state.pinnedIds.includes(itemId);
  let sync = pinSync.get(itemId);
  if (!sync) {
    sync = { desired, confirmed: !desired, saving: false };
    pinSync.set(itemId, sync);
  } else {
    sync.desired = desired;
  }
  applyPinLocal(itemId, desired);
  if (!sync.saving) void flushPin(itemId, sync);
}

function applyCheckLocal(itemId: string, done: boolean): void {
  const located = locateItem(itemId);
  if (!located || located.parent) return;
  located.item.is_done = done;
  located.item.completed_at = done ? new Date().toISOString() : null;
  updateCardElement(located.item, located.list.can_edit, located.list.id);
  setCardBusy(itemId, checkSync.get(itemId)?.saving ?? false);
  paintCountsAfterLocalChange();
}

function insertCardElement(itemId: string): HTMLElement | null {
  const located = locateItem(itemId);
  if (!located || located.parent) return null;
  if (document.querySelector(tHTML`[data-card-id="${itemId}"]`)) {
    updateCardElement(located.item, located.list.can_edit, located.list.id);
    return document.querySelector<HTMLElement>(tHTML`.card[data-card-id="${itemId}"]`);
  }
  const container = document.querySelector<HTMLElement>(
    tHTML`.cards[data-cards-for="${located.list.id}"]`
  );
  if (!container) return null;
  const tpl = document.createElement("template");
  tpl.innerHTML = cardHTML(located.item, located.list.can_edit, located.list.id).trim();
  const node = tpl.content.firstElementChild;
  if (node) container.appendChild(node);
  return node instanceof HTMLElement ? node : null;
}

async function flushCheck(itemId: string, sync: DesiredSync): Promise<void> {
  sync.saving = true;
  setCardBusy(itemId, true);
  let lastNextDue: string | null = null;
  while (sync.desired !== sync.confirmed) {
    const target = sync.desired;
    try {
      const result = await api.updateItem(itemId, { is_done: target });
      bumpLocalRevision();
      sync.confirmed = result.item.is_done;
      lastNextDue = result.next_item?.due_date ?? null;
      applyItemSnapshot(result.item);
      if (result.next_item) {
        const source = locateItem(itemId);
        insertServerItem(result.next_item, source?.list.id);
        if (isDefaultBoardView()) {
          const inserted = insertCardElement(result.next_item.id);
          placeCardInListOrder(result.next_item.id, inserted);
        }
      }
      // Preserve a newer optimistic value queued during the flight.
      if (sync.desired !== target) applyCheckLocal(itemId, sync.desired);
      else {
        const located = locateItem(itemId);
        if (located) updateCardElement(located.item, located.list.can_edit, located.list.id);
      }
    } catch (error) {
      checkSync.delete(itemId);
      sync.saving = false;
      applyCheckLocal(itemId, sync.confirmed);
      setCardBusy(itemId, false);
      paintCountsAfterLocalChange();
      showError(error);
      return;
    }
  }
  sync.saving = false;
  checkSync.delete(itemId);
  setCardBusy(itemId, false);
  const located = locateItem(itemId);
  if (located) {
    if (isDefaultBoardView()) {
      // Server order is (is_done, position): mirror it locally after ack so
      // the completed/open card settles without a board-wide repaint.
      located.list.items.sort((a, b) =>
        a.is_done !== b.is_done ? (a.is_done ? 1 : -1) : a.position - b.position,
      );
      placeCardInListOrder(itemId);
    } else {
      requestRender("board");
    }
    paintCountsAfterLocalChange();
  }
  if (lastNextDue) {
    toast(tHTML`Completed - next occurrence ${fmtDay(lastNextDue)}`);
  } else if (sync.desired) {
    toast("Card completed", {
      label: "Undo",
      run: async () => {
        setCardDone(itemId, false);
      },
    });
  } else {
    toast("Card reopened");
  }
}

function setCardDone(itemId: string, done: boolean): void {
  const located = locateItem(itemId);
  if (!located || located.parent) return;
  let sync = checkSync.get(itemId);
  if (!sync) {
    sync = { desired: done, confirmed: located.item.is_done, saving: false };
    checkSync.set(itemId, sync);
  } else {
    sync.desired = done;
  }
  applyCheckLocal(itemId, done);
  if (!sync.saving) void flushCheck(itemId, sync);
}

function toggleCard(itemId: string, currentlyDone: boolean): void {
  setCardDone(itemId, !currentlyDone);
}

// ---------------------------------------------------------------------------
// Optimistic move (Phase 1 Stage 3): drag and keyboard moves commit locally
// first (Sortable has already moved the DOM node for drags), then reconcile
// from the server snapshot. Failures move the card back locally. Uses the
// existing move endpoint/contract - no client-generated persistent IDs.
// ---------------------------------------------------------------------------

const movingCards = new Set<string>();

async function moveCardOptimistic(
  itemId: string,
  toListId: string,
  index: number | null,
): Promise<boolean> {
  if (movingCards.has(itemId)) return false;
  const before = locateItem(itemId);
  if (!before || before.parent) return false;
  const fromListId = before.list.id;
  const fromIndex = before.list.items.indexOf(before.item);
  const moved = moveItemLocal(itemId, toListId, index);
  if (!moved) return false;
  movingCards.add(itemId);
  setCardBusy(itemId, true);
  if (isDefaultBoardView()) {
    const el = document.querySelector<HTMLElement>(tHTML`.card[data-card-id="${itemId}"]`);
    const targetContainer = document.querySelector<HTMLElement>(
      tHTML`.cards[data-cards-for="${toListId}"]`,
    );
    if (el && targetContainer) targetContainer.appendChild(el);
    placeCardInListOrder(itemId);
    ensureColumnEmptyState(fromListId);
    paintCountsAfterLocalChange();
  }
  try {
    const result = await api.moveItem(itemId, toListId, index);
    bumpLocalRevision();
    applyMoveLocal(result);
    if (isDefaultBoardView()) {
      const located = locateItem(itemId);
      if (located) updateCardElement(located.item, located.list.can_edit, located.list.id);
      placeCardInListOrder(itemId);
      ensureColumnEmptyState(fromListId);
    } else {
      requestRender("board");
    }
    paintCountsAfterLocalChange();
    movingCards.delete(itemId);
    setCardBusy(itemId, false);
    return true;
  } catch (error) {
    moveItemLocal(itemId, fromListId, fromIndex);
    if (isDefaultBoardView()) {
      const el = document.querySelector<HTMLElement>(tHTML`.card[data-card-id="${itemId}"]`);
      const sourceContainer = document.querySelector<HTMLElement>(
        tHTML`.cards[data-cards-for="${fromListId}"]`,
      );
      if (el && sourceContainer) sourceContainer.appendChild(el);
      const located = locateItem(itemId);
      if (located) updateCardElement(located.item, located.list.can_edit, located.list.id);
      placeCardInListOrder(itemId);
      ensureColumnEmptyState(toListId);
    } else {
      requestRender("board");
    }
    paintCountsAfterLocalChange();
    movingCards.delete(itemId);
    setCardBusy(itemId, false);
    showError(error);
    return false;
  }
}

async function clearDone(list: TodoList): Promise<void> {
  if (!list.items.some((item) => item.is_done)) {
    toast("No done cards to clear.");
    return;
  }
  try {
    const result = await api.clearCompleted(list.id);
    await refresh();
    if (!result.deleted_ids.length) {
      toast("No done cards to clear.");
      return;
    }
    toast(tHTML`Cleared ${result.deleted_ids.length} done ${plural(result.deleted_ids.length, "card")}`, {
      run: async () => {
        for (const id of result.deleted_ids) {
          await api.restoreItem(id);
        }
        await refresh();
      },
    });
  } catch (error) {
    showError(error);
  }
}

async function deleteList(list: TodoList): Promise<void> {
  const ok = await confirmAction({
    title: tHTML`Delete “${list.title}”?`,
    message: "The list and its cards move to trash. You can undo this or restore them later.",
    confirmLabel: "Delete list",
  });
  if (!ok) return;

  try {
    await api.deleteList(list.id);
    await refresh();
    toast(tHTML`“${list.title}” moved to trash`, {
      run: async () => {
        await api.restoreList(list.id);
        await refresh();
      },
    });
  } catch (error) {
    showError(error);
  }
}

function startListRename(listId: string): void {
  const column = document.querySelector<HTMLElement>(tHTML`[data-list-id="${listId}"]`);
  const heading = column?.querySelector<HTMLElement>("[data-column-title]");
  if (!column || !heading) return;

  const previous = heading.textContent || "";
  heading.classList.add("hidden");
  const input = document.createElement("input");
  input.className = "column-title-input";
  input.value = previous;
  input.maxLength = 150;
  input.setAttribute("aria-label", "List name");
  heading.insertAdjacentElement("afterend", input);
  input.focus();
  input.select();

  let settled = false;
  const finish = (save: boolean): void => {
    if (settled) return;
    settled = true;
    const value = input.value.trim();
    input.remove();
    heading.classList.remove("hidden");
    heading.textContent = value || previous;
    invalidateBoardMetrics();

    if (!save || !value || value === previous) return;
    api
      .renameList(listId, value)
      .then(async () => {
        await refresh();
        toast("List renamed");
      })
      .catch((error: unknown) => {
        showError(error);
        heading.textContent = previous;
        invalidateBoardMetrics();
      });
  };

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
}

function startBoardRename(): void {
  const board = state.board;
  if (!board?.can_manage || boardRenameInput) return;
  const heading = $("#board-title");
  if (!heading) return;

  const previous = board.name;
  heading.classList.add("hidden");
  const input = document.createElement("input");
  input.className = "board-title-input";
  input.value = previous;
  input.maxLength = 150;
  input.setAttribute("aria-label", "Board name");
  heading.insertAdjacentElement("afterend", input);
  boardRenameInput = input;
  input.focus();
  input.select();

  let settled = false;
  const finish = (save: boolean): void => {
    if (settled) return;
    settled = true;
    const value = input.value.trim();
    input.remove();
    heading.classList.remove("hidden");
    heading.textContent = value || previous;
    boardRenameInput = null;

    if (!save || !value || value === previous) return;
    api
      .renameBoard(board.id, value)
      .then(async () => {
        await refresh();
        toast("Board renamed");
      })
      .catch((error: unknown) => {
        showError(error);
        heading.textContent = previous;
      });
  };

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
}

async function archiveBoard(): Promise<void> {
  const board = state.board;
  if (!board?.can_manage) return;

  const ok = await confirmAction({
    title: tHTML`Archive “${board.name}”?`,
    message: "The board disappears from your sidebar and its lists move to trash. You can restore it from Trash.",
    confirmLabel: "Archive board",
  });
  if (!ok) return;

  try {
    await api.archiveBoard(board.id);
    await refresh();
    toast(tHTML`“${board.name}” archived`, {
      run: async () => {
        await api.restoreBoard(board.id);
        await refresh();
      },
    });
  } catch (error) {
    showError(error);
  }
}

// ---------------------------------------------------------------------------
// Quick add parsing
// ---------------------------------------------------------------------------

interface QuickAddResult {
  text: string;
  priority: Priority;
  due_date: string | null;
}

function validIso(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(new Date(tHTML`${value}T00:00:00`).getTime());
}

function parseQuickAdd(raw: string): QuickAddResult {
  let text = raw;
  let priority: Priority = 2;
  let dueDate: string | null = null;

  text = text.replace(/!(high|medium|low)\b/gi, (_match, word: string) => {
    priority = word.toLowerCase() === "high" ? 1 : word.toLowerCase() === "low" ? 3 : 2;
    return "";
  });
  text = text.replace(/!([1-3])\b/g, (_match, value: string) => {
    priority = Number(value) as Priority;
    return "";
  });
  text = text.replace(/#(today|tomorrow)\b/gi, (_match, word: string) => {
    dueDate = word.toLowerCase() === "today" ? isoToday() : isoInDays(1);
    return "";
  });
  text = text.replace(/#(\d{4}-\d{2}-\d{2})\b/g, (_match, value: string) => {
    if (validIso(value)) dueDate = value;
    return "";
  });

  return {
    text: text.replace(/\s+/g, " ").trim(),
    priority,
    due_date: dueDate,
  };
}

export interface OptimisticCreatePayload {
  text: string;
  priority: Priority;
  due_date: string | null;
  recurrence?: TodoItem["recurrence"];
  color?: string;
}

/**
 * Shared optimistic create (Phase 2): inserts an in-memory temp card
 * (controls disabled, aria-busy, never persisted), then replaces it with
 * the authoritative server item on ack - no board refresh. On failure the
 * temp card is rolled back and the error rethrown for caller handling.
 * Used by quick-add and the modal composer. Existing server contract only.
 */
export async function optimisticCreateCard(
  listId: string,
  payload: OptimisticCreatePayload,
): Promise<TodoItem> {
  const tempId = tHTML`temp-${crypto.randomUUID()}`;
  const list = findList(listId);
  const temp: TodoItem = {
    id: tempId,
    text: payload.text,
    notes: "",
    is_done: false,
    due_date: payload.due_date,
    is_overdue: false,
    position: list ? list.items.length + 1 : 0,
    color: normalizeAccentColor(payload.color),
    priority: payload.priority,
    priority_label: PRIORITY_LABEL[payload.priority],
    recurrence: payload.recurrence ?? "none",
    recurrence_label: "Never",
    completed_at: null,
    created_at: null,
    creator: null,
    cover_url: null,
    parent_id: null,
    subtasks: [],
    labels: [],
    assignees: [],
    approval_status: "none",
  };
  insertServerItem(temp, listId);
  if (isDefaultBoardView()) {
    const el = insertCardElement(tempId);
    el?.classList.add("is-pending");
    el?.setAttribute("aria-busy", "true");
    el?.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      b.disabled = true;
    });
    placeCardInListOrder(tempId, el);
    paintCountsAfterLocalChange();
  }

  try {
    const { item } = await api.createItem(listId, {
      text: payload.text,
      priority: payload.priority,
      due_date: payload.due_date,
      recurrence: payload.recurrence,
    });
    bumpLocalRevision();
    removeItemLocal(tempId);
    document.querySelector(tHTML`[data-card-id="${tempId}"]`)?.remove();
    insertServerItem(item, listId);
    if (isDefaultBoardView()) {
      const el = insertCardElement(item.id);
      placeCardInListOrder(item.id, el);
      el?.classList.add("flash");
      window.setTimeout(() => el?.classList.remove("flash"), 1200);
    } else {
      requestRender("board");
    }
    paintCountsAfterLocalChange();
    return item;
  } catch (error) {
    removeItemLocal(tempId);
    document.querySelector(tHTML`[data-card-id="${tempId}"]`)?.remove();
    if (isDefaultBoardView()) ensureColumnEmptyState(listId);
    else requestRender("board");
    paintCountsAfterLocalChange();
    throw error;
  }
}

async function createQuickCard(listId: string, form: HTMLFormElement): Promise<void> {
  const input = form.querySelector<HTMLTextAreaElement>(".quick-add-input");
  if (!input) return;
  const parsed = parseQuickAdd(input.value);
  if (!parsed.text) {
    toast("Write a card title first.", undefined, true);
    input.focus();
    return;
  }

  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit) submit.disabled = true;
  const submittedText = input.value;
  input.value = "";
  input.style.height = "auto";
  try {
    await optimisticCreateCard(listId, {
      text: parsed.text,
      priority: parsed.priority,
      due_date: parsed.due_date,
    });
    if (submit) submit.disabled = false;
    input.focus({ preventScroll: true });
  } catch (error) {
    input.value = submittedText;
    if (submit) submit.disabled = false;
    showError(error);
  }
}

async function createListFromForm(form: HTMLFormElement): Promise<void> {
  const board = state.board;
  const input = form.querySelector<HTMLInputElement>("#new-list-input");
  const title = input?.value.trim() || "";
  if (!board || !title) return;

  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    await api.createList(title, board.id);
    state.newListOpen = false;
    await refresh();
    toast(tHTML`Added “${title}”`);
  } catch (error) {
    showError(error);
    if (submit) submit.disabled = false;
  }
}

async function moveCardByKeyboard(card: HTMLElement, direction: -1 | 1): Promise<void> {
  const itemId = card.dataset.cardId;
  const column = card.closest<HTMLElement>("[data-list-id]");
  const listId = column?.dataset.listId;
  if (!itemId || !listId || !state.board) return;

  const editable = state.board.lists.filter((list) => list.can_edit);
  const index = editable.findIndex((list) => list.id === listId);
  if (index === -1) {
    toast("View only: ask the board owner for edit access.", undefined, true);
    return;
  }
  const target = editable[index + direction];
  if (!target) {
    toast(direction < 0 ? "Already in the first editable list." : "Already in the last editable list.");
    return;
  }

  const ok = await moveCardOptimistic(itemId, target.id, null);
  if (ok) {
    toast(tHTML`Moved to ${target.title}`);
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(tHTML`[data-card-id="${itemId}"]`)?.focus({ preventScroll: true });
    });
  }
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

export function initBoardView(): void {
  const boardRoot = $("#board");

  document.addEventListener("toggle", handleMenuToggle, true);
  document.addEventListener(
    "click",
    (event) => {
      const summary = (event.target as Element | null)?.closest?.("summary");
      const details = summary?.parentElement;
      if (
        !(details instanceof HTMLDetailsElement) ||
        !details.matches("#board-menu, .column-menu, .preset-menu")
      ) {
        return;
      }
      // Position before the next paint so the menu never flashes clipped.
      window.requestAnimationFrame(() => {
        if (details.open) {
          positionFloatingMenu(details);
        } else {
          resetFloatingMenu(details);
        }
      });
    },
    true
  );

  const boardColorSlot = $("#board-color-picker-slot");
  if (boardColorSlot) {
    boardColorSlot.innerHTML = boardColorPickerHTML(
      normalizeAccentColor(state.board?.color ?? "")
    );
  }

  boardRoot?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;

    const cardMoveSelect = target.closest<HTMLSelectElement>("[data-card-move]");
    if (cardMoveSelect) {
      event.stopPropagation();
      return;
    }

    const cardMenuBtn = target.closest<HTMLButtonElement>("[data-card-menu]");
    if (cardMenuBtn) {
      event.stopPropagation();
      const card = cardMenuBtn.closest<HTMLElement>(".card");
      const willOpen = card ? !card.classList.contains("is-actions-open") : false;
      boardRoot.querySelectorAll(".card.is-actions-open").forEach((openCard) => {
        openCard.classList.remove("is-actions-open");
        openCard.querySelector("[data-card-menu]")?.setAttribute("aria-expanded", "false");
      });
      if (card && willOpen) {
        card.classList.add("is-actions-open");
        cardMenuBtn.setAttribute("aria-expanded", "true");
      }
      return;
    }
    if (!target.closest(".card-actions")) {
      boardRoot.querySelectorAll(".card.is-actions-open").forEach((openCard) => {
        openCard.classList.remove("is-actions-open");
        openCard.querySelector("[data-card-menu]")?.setAttribute("aria-expanded", "false");
      });
    }

    const pinBtn = target.closest<HTMLButtonElement>("[data-pin-card]");
    if (pinBtn?.dataset.pinCard) {
      event.stopPropagation();
      void togglePin(pinBtn.dataset.pinCard);
      return;
    }

    const cardAction = target.closest<HTMLButtonElement>('[data-card-action="edit"]');
    if (cardAction?.dataset.cardId) {
      event.stopPropagation();
      openCard(cardAction.dataset.cardId);
      return;
    }

    const check = target.closest<HTMLButtonElement>("[data-check-card]");
    if (check?.dataset.checkCard) {
      event.stopPropagation();
      void toggleCard(check.dataset.checkCard, check.getAttribute("aria-pressed") === "true");
      return;
    }

    const opener = target.closest<HTMLButtonElement>("[data-card-open]");
    if (opener?.dataset.cardOpen) {
      event.stopPropagation();
      openCard(opener.dataset.cardOpen);
      return;
    }

    const colorDot = target.closest<HTMLButtonElement>("[data-list-color]");
    if (colorDot && colorDot.dataset.listId) {
      const list = findList(colorDot.dataset.listId);
      if (!list) return;
      void setListColor(list, colorDot.dataset.listColor ?? "", colorDot);
      return;
    }

    const action = target.closest<HTMLButtonElement>("[data-list-action]");
    if (action?.dataset.listId && action.dataset.listAction) {
      const list = findList(action.dataset.listId);
      if (!list) return;
      const kind = action.dataset.listAction;
      const details = action.closest<HTMLDetailsElement>("details");
      if (details) details.open = false;
      if (kind === "rename") startListRename(list.id);
      if (kind === "share") openShareModal(list.id);
      if (kind === "clear-done") void clearDone(list);
      if (kind === "delete") void deleteList(list);
      return;
    }

    const viewAll = target.closest<HTMLButtonElement>("[data-view-all]");
    if (viewAll?.dataset.viewAll) {
      state.filter = "done";
      requestRender();
      return;
    }

    const add = target.closest<HTMLButtonElement>("[data-add-card]");
    if (add?.dataset.addCard) {
      state.quickAddListId = add.dataset.addCard;
      requestRender();
      return;
    }

    if (target.closest("[data-quick-cancel]")) {
      state.quickAddListId = null;
      requestRender();
      return;
    }

    if (target.closest("[data-new-list-btn]")) {
      state.newListOpen = true;
      requestRender();
      return;
    }

    if (target.closest("[data-cancel-list]")) {
      state.newListOpen = false;
      requestRender();
      return;
    }

    if (target.closest("button, a, input, select, textarea, summary")) return;
    const card = target.closest<HTMLElement>(".card");
    if (card?.dataset.cardId) openCard(card.dataset.cardId);
  });

  boardRoot?.addEventListener("change", (event) => {
    const moveSelect = (event.target as HTMLElement).closest<HTMLSelectElement>(
      "[data-card-move]",
    );
    if (moveSelect?.dataset.cardMove) {
      const itemId = moveSelect.dataset.cardMove;
      const toListId = moveSelect.value;
      if (!toListId) return;
      const card = moveSelect.closest<HTMLElement>(".card");
      const fromListId = moveSelect.closest<HTMLElement>(".cards")?.dataset.cardsFor;
      if (!card || !fromListId) {
        moveSelect.value = "";
        showError(new Error("The card's current list could not be found."));
        return;
      }
      if (toListId === fromListId) {
        moveSelect.value = "";
        return;
      }
      const targetList = findList(toListId);
      if (!targetList?.can_edit) {
        moveSelect.value = "";
        showError(new Error("That list is no longer available for moving cards."));
        return;
      }
      const keepActionsOpen = card.classList.contains("is-actions-open");
      const restoreMoveControl = () => {
        const currentCard = document.querySelector<HTMLElement>(
          tHTML`.card[data-card-id="${itemId}"]`,
        );
        const currentSelect = currentCard?.querySelector<HTMLSelectElement>("[data-card-move]");
        if (currentSelect) {
          currentSelect.value = "";
          currentSelect.disabled = false;
        }
        if (!keepActionsOpen || !currentCard || !currentSelect) return;
        currentCard.classList.add("is-actions-open");
        currentCard
          .querySelector<HTMLButtonElement>("[data-card-menu]")
          ?.setAttribute("aria-expanded", "true");
        currentSelect.focus({ preventScroll: true });
      };
      moveSelect.disabled = true;
      void (async () => {
        const moved = await moveCardOptimistic(itemId, toListId, null);
        if (!moved) {
          restoreMoveControl();
          return;
        }
        const targetIndex = state.board?.lists.findIndex((list) => list.id === toListId) ?? -1;
        if (targetIndex >= 0 && window.matchMedia("(max-width: 760px)").matches) {
          scrollColumnToIndex(targetIndex);
        }
        restoreMoveControl();
        toast(tHTML`Moved to ${targetList.title}`);
      })();
      return;
    }

    const input = (event.target as HTMLElement).closest<HTMLInputElement>(
      "[data-custom-list-color]"
    );
    if (!input?.dataset.listId) return;
    const list = findList(input.dataset.listId);
    if (!list) return;
    void setListColor(list, input.value, input);
  });

  boardRoot?.addEventListener("input", (event) => {
    const textarea = (event.target as HTMLElement).closest<HTMLTextAreaElement>(
      ".quick-add-input"
    );
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = tHTML`${Math.max(textarea.scrollHeight, 64)}px`;
  });

  boardRoot?.addEventListener("submit", (event) => {
    const form = event.target as HTMLFormElement;
    if (!(form instanceof HTMLFormElement)) return;

    if (form.classList.contains("quick-add")) {
      event.preventDefault();
      const listId = form.dataset.quickList;
      if (listId) void createQuickCard(listId, form);
      return;
    }

    if (form.id === "new-list-form") {
      event.preventDefault();
      void createListFromForm(form);
    }
  });

  boardRoot?.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement;
    const quickInput = target.closest<HTMLTextAreaElement>(".quick-add-input");
    if (quickInput && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      quickInput.form?.requestSubmit();
      return;
    }
    if (target.closest("input, textarea, select, button, summary")) return;
    const card = target.closest<HTMLElement>(".card");
    if (!card?.dataset.cardId) return;

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openCard(card.dataset.cardId);
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key === "ArrowLeft") {
      event.preventDefault();
      void moveCardByKeyboard(card, -1);
    } else if ((event.ctrlKey || event.metaKey) && event.key === "ArrowRight") {
      event.preventDefault();
      void moveCardByKeyboard(card, 1);
    }
  });

  $$<HTMLButtonElement>("#filter-tabs button").forEach((button) => {
    button.addEventListener("click", () => {
      const filter = button.dataset.filter as FilterMode | undefined;
      if (!filter) return;
      state.filter = filter;
      requestRender();
    });
  });

  $("#sort-priority-btn")?.addEventListener("click", () => {
    const order: SortMode[] = ["manual", "priority", "due"];
    const index = order.indexOf(state.sort);
    state.sort = order[(index + 1) % order.length];
    requestRender();
  });

  $("#new-card-btn")?.addEventListener("click", openNewCardForCurrentList);
  $("#tablet-fab")?.addEventListener("click", openNewCardForCurrentList);
  $$<HTMLButtonElement>("#board-menu [data-board-view-menu]").forEach((button) => {
    button.addEventListener("click", () => {
      closeMenus();
      setBoardView(button.dataset.boardViewMenu === "list" ? "list" : "kanban");
    });
  });
  const tabletPromo = $("#tablet-promo");
  try {
    if (window.localStorage.getItem("astute-tablet-promo-dismissed") === "1") {
      tabletPromo?.classList.add("hidden");
    }
  } catch { /* storage unavailable; banner simply shows */ }
  $("#tablet-promo-close")?.addEventListener("click", () => {
    tabletPromo?.classList.add("hidden");
    try { window.localStorage.setItem("astute-tablet-promo-dismissed", "1"); } catch { /* ignore */ }
  });
  $("#bottomnav-add")?.addEventListener("click", openNewCardForCurrentList);
  $("#bottomnav-search")?.addEventListener("click", () => {
    $("#mobile-search-btn")?.click();
  });
  $("#column-chips")?.addEventListener("click", (event) => {
    const chip = (event.target as HTMLElement).closest<HTMLButtonElement>(
      "[data-column-chip]",
    );
    if (!chip) return;
    scrollColumnToIndex(Number(chip.dataset.columnChip));
  });
  $("#column-add-task")?.addEventListener("click", () => {
    const columns = $("#board")?.querySelectorAll<HTMLElement>(".column");
    const index = boardDotsActive >= 0 ? boardDotsActive : 0;
    const quickAdd = columns?.[index]?.querySelector<HTMLButtonElement>(".quick-add-btn");
    if (quickAdd) quickAdd.click();
    else openNewCardForCurrentList();
  });
  $$<HTMLButtonElement>("#board-view-toggle [data-board-view]").forEach((button) => {
    button.addEventListener("click", () => {
      setBoardView(button.dataset.boardView === "list" ? "list" : "kanban");
    });
  });
  applyBoardView();

  $("#add-list-btn")?.addEventListener("click", () => {
    if (!state.board || !canManageBoardLists(state.board)) return;
    closeMenus();
    state.newListOpen = true;
    requestRender();
  });
  $("#share-board-btn")?.addEventListener("click", () => openShareModal());
  $("#activity-btn")?.addEventListener("click", () => void openBoardActivity());

  $("#board-title")?.addEventListener("click", () => {
    if (state.board?.can_manage) startBoardRename();
  });
  $("#board-title")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && state.board?.can_manage) {
      event.preventDefault();
      startBoardRename();
    }
  });

  $("#board-menu")?.addEventListener("click", (event) => {
    const boardDot = (event.target as HTMLElement).closest<HTMLButtonElement>(
      "[data-board-color]"
    );
    if (boardDot) {
      void setBoardColor(boardDot.dataset.boardColor ?? "");
      return;
    }
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-board-action]");
    if (!button?.dataset.boardAction) return;
    closeMenus();
    const action = button.dataset.boardAction;
    if (action === "rename") startBoardRename();
    if (action === "people") openShareModal();
    if (action === "activity") void openBoardActivity();
    if (action === "export" && state.board) void exportBoard(state.board);
    if (action === "visibility") {
      const next: BoardVisibility =
        state.board?.visibility === "workspace" ? "private" : "workspace";
      void setBoardVisibility(next);
    }
    if (action === "preset") {
      void setBoardPreset(state.board?.preset_type === "personal" ? "team" : "personal");
    }
    if (action === "review") {
      void setBoardReview(!state.board?.review_enabled);
    }
    if (action === "labels") openLabelManager();
    if (action === "templates") openTemplatesModal();
    if (action === "guest-links") openGuestLinksModal();
    if (action === "audit") openBoardAudit();
    if (action === "transfer") openTransferModal();
    if (action === "archive") void archiveBoard();
  });

  $("#board-preset-toggle")?.addEventListener("click", () => {
    const menu = document.querySelector<HTMLDetailsElement>("#preset-menu");
    const summary = menu?.querySelector<HTMLElement>("summary");
    if (menu) menu.open = false;
    summary?.focus({ preventScroll: true });
    void setBoardPreset(state.board?.preset_type === "personal" ? "team" : "personal");
  });

  $("#board-menu")?.addEventListener("change", (event) => {
    const input = (event.target as HTMLElement).closest<HTMLInputElement>(
      "[data-board-custom-color]"
    );
    if (!input) return;
    void setBoardColor(input.value);
  });

  $("#touch-move-hint-dismiss")?.addEventListener("click", () => {
    touchHintMemoryDismissed = true;
    try {
      window.localStorage.setItem(TOUCH_HINT_KEY, "1");
    } catch {
      // Storage can be unavailable (private mode); hiding still works for the view.
    }
    updateTouchHint();
  });

  $("#board-scroll")?.addEventListener("scroll", scheduleBoardDotsSync, {
    passive: true,
  });
  $("#board-scroll")?.addEventListener(
    "scroll",
    () => {
      if (openFloatingMenus.size === 0) return;
      let hasOpen = false;
      for (const details of openFloatingMenus) {
        if (details.isConnected && details.open) {
          hasOpen = true;
          break;
        }
        if (!details.isConnected) openFloatingMenus.delete(details);
      }
      if (hasOpen) closeMenus();
    },
    { passive: true }
  );
  window.addEventListener(
    "resize",
    () => {
      invalidateBoardMetrics();
      scheduleBoardDotsSync();
    },
    { passive: true }
  );
  window.addEventListener("resize", scheduleMenuReposition, { passive: true });
  window.visualViewport?.addEventListener("resize", scheduleMenuReposition, {
    passive: true,
  });
  scheduleBoardDotsSync();

  if (typeof coarsePointer.addEventListener === "function") {
    coarsePointer.addEventListener("change", updateTouchHint);
  } else {
    coarsePointer.addListener(updateTouchHint);
  }
  updateTouchHint();
}

export function focusList(listId: string): void {
  const column = document.querySelector<HTMLElement>(tHTML`[data-list-id="${listId}"]`);
  if (column) {
    column.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    column.classList.add("drop-target");
    window.setTimeout(() => column.classList.remove("drop-target"), 900);
  }
}
