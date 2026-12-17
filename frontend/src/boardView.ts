import Sortable from "sortablejs";
import { api } from "./api";
import { openBoardAudit } from "./audit";
import { cardHTML } from "./cardView";
import { canManageBoardLabels, canManageBoardLists } from "./chips";
import { findList, refresh, requestRender } from "./controller";
import { itemMatchesFeatureFilters, openLabelManager, renderBoardFeatureFilters, setBoardVisibility } from "./features";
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
import { Board, BoardVisibility, FilterMode, Priority, SortMode, TodoItem, TodoList } from "./types";

let sortables: Sortable[] = [];
let boardRenameInput: HTMLInputElement | null = null;

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

function allCards(board: Board): TodoItem[] {
  return board.lists.reduce<TodoItem[]>((cards, list) => cards.concat(list.items), []);
}

function matchesQuery(item: TodoItem, query: string): boolean {
  if (!query) return true;
  const subtaskText = item.subtasks
    .map((subtask) => `${subtask.text} ${subtask.notes ?? ""}`)
    .join(" ");
  const haystack = `${item.text} ${item.notes ?? ""} ${subtaskText}`;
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
  const visibilityAction = $("#board-visibility-action");
  const labelsAction = $("#board-labels-action");
  const templatesAction = $("#board-templates-action");
  const guestLinksAction = $("#board-guest-links-action");
  const auditAction = $("#board-audit-action");
  const transferAction = $("#board-transfer-action");

  if (!board) {
    if (openCount) openCount.textContent = "0";
    if (guestPill) guestPill.classList.add("hidden");
    if (title) title.textContent = "Boards";
    if (meta) meta.textContent = "Create a board from the sidebar to get started.";
    if (people) people.innerHTML = "";
    share?.classList.add("hidden");
    newCard?.classList.add("hidden");
    addList?.classList.add("hidden");
    menu?.classList.add("hidden");
    if (workspaceName) workspaceName.textContent = "";
    visibilityPill?.classList.add("hidden");
    visibilityAction?.classList.add("hidden");
    labelsAction?.classList.add("hidden");
    templatesAction?.classList.add("hidden");
    guestLinksAction?.classList.add("hidden");
    auditAction?.classList.add("hidden");
    transferAction?.classList.add("hidden");
    ["all", "open", "done"].forEach((filter) => {
      const el = document.getElementById(`filter-count-${filter}`);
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
  if (title) title.textContent = board.name;
  if (guestPill) guestPill.classList.toggle("hidden", board.role !== "guest");
  if (workspaceName) workspaceName.textContent = board.workspace?.name || "Personal";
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
    const matchNote =
      query || hasFilters
        ? ` · ${base.length} ${base.length === 1 ? "match" : "matches"}`
        : "";
    if (board.role === "guest") {
      const names = board.lists.map((list) => list.title).join(", ");
      meta.textContent = `Guest access · ${names || "one list"} · ${open} open${matchNote}`;
    } else {
      // Split the open count so the phone header can lift it into a status chip.
      // The trailing detail is numeric + fixed labels only (no board text).
      const rest = ` · ${board.lists.length} ${plural(
        board.lists.length,
        "list"
      )} · ${done} done${matchNote}`;
      meta.innerHTML = `<span class="meta-open">${open} open</span><span class="meta-rest">${rest}</span>`;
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
        .map(
          (member) =>
            `<span class="avatar" title="${esc(member.name || member.email)} · ${esc(
              member.role
            )}" aria-label="${esc(member.name || member.email)} · ${esc(member.role)}">${esc(
              initials(member.name || member.email)
            )}</span>`
        )
        .join("") +
      (rest > 0 ? `<span class="avatar avatar-more" title="${rest} more">+${rest}</span>` : "");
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
  menu?.classList.toggle("hidden", !board.can_manage);

  const counts: Record<FilterMode, number> = {
    all: base.length,
    open: base.filter((item) => !item.is_done).length,
    done: base.filter((item) => item.is_done).length,
  };
  $$<HTMLButtonElement>("#filter-tabs button").forEach((button) => {
    const filter = button.dataset.filter as FilterMode | undefined;
    if (!filter) return;
    button.setAttribute("aria-pressed", String(filter === state.filter));
    const count = document.getElementById(`filter-count-${filter}`);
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
      `<svg class="sort-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M5 8l3-3 3 3M16 19V5M13 16l3 3 3-3" /></svg>` +
      `<span class="sort-prefix">Sort:</span><span class="sort-value">${label}</span>`;
    sortButton.setAttribute("aria-label", `Sort: ${label}`);
    sortButton.title =
      state.sort === "manual"
        ? "Cards can be dragged"
        : "Switch back to Manual to drag cards";
    sortButton.classList.toggle("is-active", state.sort !== "manual");
  }

  document.title = `${board.name} · Astute`;
}

export function renderPresence(): void {
  const el = $("#board-presence");
  if (!el) return;
  const board = state.board;
  const people = state.presence ?? [];
  const hasOthers = people.some((person) => !person.is_self);
  if (!board || !people.length || !hasOthers) {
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
  const summary = `${count} viewing · ${names.join(", ")}`;
  const shown = ordered.slice(0, 3);
  const extra = count - shown.length;
  const avatars =
    shown
      .map(
        (person) =>
          `<span class="avatar presence-avatar" aria-hidden="true">${esc(
            initials(person.name || person.email)
          )}</span>`
      )
      .join("") +
    (extra > 0
      ? `<span class="avatar avatar-more presence-avatar" aria-hidden="true">+${extra}</span>`
      : "");
  const markup = `<span class="presence-stack" aria-hidden="true">${avatars}</span><span class="presence-text" aria-hidden="true">${esc(
    `${count} viewing`
  )}</span>`;

  if (el.dataset.presenceHtml !== markup) {
    el.innerHTML = markup;
    el.dataset.presenceHtml = markup;
  }
  el.hidden = false;
  el.classList.toggle("is-multi", count > 1);
  el.title = summary;
  el.setAttribute("aria-label", summary);
}

// ---------------------------------------------------------------------------
// Columns and cards
// ---------------------------------------------------------------------------

function emptyMessage(): string {
  if (state.query.trim()) return `No cards match “${esc(state.query.trim())}”`;
  if (state.labelFilter || state.assignedToMe) return "No cards match these filters.";
  if (state.filter === "done") return "Nothing done here yet.";
  if (state.filter === "open") return "No open cards. Nice.";
  return "No cards yet. Add the first one below.";
}

function quickAddHTML(list: TodoList): string {
  return `
    <form class="quick-add" data-quick-list="${esc(list.id)}">
      <label class="sr-only" for="quick-add-${esc(list.id)}">New card in ${esc(list.title)}</label>
      <textarea id="quick-add-${esc(list.id)}" class="quick-add-input" placeholder="Write a card…  !1 high · #today due" required></textarea>
      <div class="quick-add-foot">
        <span class="quick-add-hint">Enter adds · Shift Enter for a new line</span>
        <div class="quick-add-actions">
          <button class="btn btn-primary btn-sm" type="submit">Add</button>
          <button class="btn-text" type="button" data-quick-cancel>Cancel</button>
        </div>
      </div>
    </form>`;
}

function columnHTML(list: TodoList, _index: number): string {
  const cards = displayedCards(list);
  const total = list.items.length;
  const done = list.items.filter((item) => item.is_done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const open = list.items.filter((item) => !item.is_done).length;

  const menu = !canManageBoardLists(state.board)
    ? ""
    : `<details class="menu column-menu">
        <summary aria-label="Actions for ${esc(list.title)}">${ICONS.dots}</summary>
        <div class="menu-panel">
          <button type="button" data-list-action="rename" data-list-id="${esc(list.id)}">Rename list</button>
          <button type="button" data-list-action="share" data-list-id="${esc(list.id)}">Share this list</button>
          <button type="button" data-list-action="clear-done" data-list-id="${esc(list.id)}">Clear done cards</button>
          <div class="sep"></div>
          <button type="button" class="danger" data-list-action="delete" data-list-id="${esc(list.id)}">Delete list</button>
        </div>
      </details>`;

  const cardMarkup = cards.map((item) => cardHTML(item, list.can_edit)).join("");
  const addArea = !list.can_edit
    ? ""
    : state.quickAddListId === list.id
      ? quickAddHTML(list)
      : state.filter === "done"
        ? ""
        : `<button class="quick-add-btn" type="button" data-add-card="${esc(
            list.id
          )}">${ICONS.plus}Add a card</button>`;

  return `
    <section class="column" data-list-id="${esc(list.id)}" aria-label="${esc(list.title)} list">
      <header class="column-head">
        <h2 data-column-title="${esc(list.title)}">${esc(list.title)}</h2>
        <span class="column-count" title="${open} open of ${total}">${cards.length}</span>
        ${menu}
      </header>
      <div class="column-progress" title="${done} of ${total} done"><i style="width:${pct}%"></i></div>
      <div class="cards" data-cards-for="${esc(list.id)}">
        ${cardMarkup}
        ${!cards.length ? `<div class="column-empty"><span class="column-empty-icon" aria-hidden="true">${ICONS.plus}</span><span>${emptyMessage()}</span></div>` : ""}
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
      parts.push(`${matches} ${matches === 1 ? "match" : "matches"} for “${query}”`);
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

  hint.innerHTML = `${esc(parts.join(" · "))} · <kbd>Ctrl K</kbd> for commands`;
}

export function renderBoard(): void {
  const board = state.board;
  renderHeader(board);
  renderPresence();

  const root = $("#board");
  if (!root) return;

  sortables.forEach((instance) => instance.destroy());
  sortables = [];

  if (!board) {
    root.innerHTML = `<div class="no-board"><h2>No boards yet</h2><p>Create a board from the sidebar to start.</p></div>`;
    updateHint();
    return;
  }

  root.innerHTML =
    board.lists.map((list, index) => columnHTML(list, index)).join("") +
    (canManageBoardLists(board) ? newListHTML() : "");

  setupSortables();
  updateHint();

  window.requestAnimationFrame(() => {
    if (state.quickAddListId) {
      const form = root.querySelector<HTMLFormElement>(
        `[data-quick-list="${state.quickAddListId}"]`
      );
      const input = form?.querySelector<HTMLTextAreaElement>(".quick-add-input");
      if (input) {
        input.style.height = "auto";
        input.style.height = `${Math.max(input.scrollHeight, 64)}px`;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
    if (state.newListOpen) {
      root.querySelector<HTMLInputElement>("#new-list-input")?.focus();
    }
    if (state.flashItemId) {
      const id = state.flashItemId;
      const card = root.querySelector<HTMLElement>(`[data-card-id="${id}"]`);
      if (card) {
        card.classList.add("flash");
        card.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      state.flashItemId = null;
    }
  });
}

function setupSortables(): void {
  const root = $("#board");
  if (!root || !state.board) return;

  const disabled =
    state.sort !== "manual" ||
    state.filter !== "all" ||
    !!state.query.trim() ||
    Boolean(state.labelFilter) ||
    state.assignedToMe;
  root.classList.toggle("no-drag", disabled);

  $$<HTMLElement>(".cards[data-cards-for]", root).forEach((element) => {
    const instance = new Sortable(element, {
      group: "astute-cards",
      animation: 150,
      draggable: ".card",
      disabled,
      // On touch, a short press scrolls the board or taps the card; a held
      // press picks the card up. This keeps horizontal column swipes natural.
      delay: 200,
      delayOnTouchOnly: true,
      touchStartThreshold: 5,
      onStart: (event) => {
        event.item.classList.add("is-dragging");
      },
      onEnd: (event) => {
        event.item.classList.remove("is-dragging");
        const itemId = (event.item as HTMLElement).dataset.cardId;
        const fromListId = (event.from as HTMLElement).dataset.cardsFor;
        const toListId = (event.to as HTMLElement).dataset.cardsFor;
        if (!itemId || !fromListId || !toListId) return;
        if (fromListId === toListId && event.oldIndex === event.newIndex) return;
        const targetName = findList(toListId)?.title ?? "list";

        void (async () => {
          try {
            await api.moveItem(itemId, toListId, event.newIndex ?? null);
            state.flashItemId = itemId;
            await refresh();
            toast(
              fromListId === toListId ? "Card reordered" : `Moved to ${targetName}`
            );
          } catch (error) {
            showError(error);
            await refresh();
          }
        })();
      },
    });
    sortables.push(instance);
  });
}

// ---------------------------------------------------------------------------
// Card and list actions
// ---------------------------------------------------------------------------

async function toggleCard(itemId: string, currentlyDone: boolean): Promise<void> {
  try {
    const result = await api.updateItem(itemId, { is_done: !currentlyDone });
    state.flashItemId = itemId;
    await refresh();

    if (result.next_item?.due_date) {
      toast(`Completed - next occurrence ${fmtDay(result.next_item.due_date)}`);
      return;
    }
    if (currentlyDone) {
      toast("Card reopened");
    } else {
      toast("Card completed", {
        label: "Undo",
        run: async () => {
          await api.updateItem(itemId, { is_done: false });
          await refresh();
        },
      });
    }
  } catch (error) {
    showError(error);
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
    toast(`Cleared ${result.deleted_ids.length} done ${plural(result.deleted_ids.length, "card")}`, {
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
    title: `Delete “${list.title}”?`,
    message: "The list and its cards move to trash. You can undo this or restore them later.",
    confirmLabel: "Delete list",
  });
  if (!ok) return;

  try {
    await api.deleteList(list.id);
    await refresh();
    toast(`“${list.title}” moved to trash`, {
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
  const column = document.querySelector<HTMLElement>(`[data-list-id="${listId}"]`);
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
    title: `Archive “${board.name}”?`,
    message: "The board disappears from your sidebar and its lists move to trash. You can restore it from Trash.",
    confirmLabel: "Archive board",
  });
  if (!ok) return;

  try {
    await api.archiveBoard(board.id);
    await refresh();
    toast(`“${board.name}” archived`, {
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
  return !Number.isNaN(new Date(`${value}T00:00:00`).getTime());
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
  try {
    const { item } = await api.createItem(listId, {
      text: parsed.text,
      priority: parsed.priority,
      due_date: parsed.due_date,
    });
    input.value = "";
    state.flashItemId = item.id;
    await refresh();
  } catch (error) {
    showError(error);
  } finally {
    if (submit) submit.disabled = false;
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
    toast(`Added “${title}”`);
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

  try {
    await api.moveItem(itemId, target.id, null);
    state.flashItemId = itemId;
    await refresh();
    toast(`Moved to ${target.title}`);
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-card-id="${itemId}"]`)?.focus();
    });
  } catch (error) {
    showError(error);
  }
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

export function initBoardView(): void {
  const boardRoot = $("#board");

  boardRoot?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;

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

  boardRoot?.addEventListener("input", (event) => {
    const textarea = (event.target as HTMLElement).closest<HTMLTextAreaElement>(
      ".quick-add-input"
    );
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.max(textarea.scrollHeight, 64)}px`;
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
  $("#add-list-btn")?.addEventListener("click", () => {
    if (!state.board || !canManageBoardLists(state.board)) return;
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
    if (action === "labels") openLabelManager();
    if (action === "templates") openTemplatesModal();
    if (action === "guest-links") openGuestLinksModal();
    if (action === "audit") openBoardAudit();
    if (action === "transfer") openTransferModal();
    if (action === "archive") void archiveBoard();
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

  if (typeof coarsePointer.addEventListener === "function") {
    coarsePointer.addEventListener("change", updateTouchHint);
  } else {
    coarsePointer.addListener(updateTouchHint);
  }
  updateTouchHint();
}

export function focusList(listId: string): void {
  const column = document.querySelector<HTMLElement>(`[data-list-id="${listId}"]`);
  if (column) {
    column.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    column.classList.add("drop-target");
    window.setTimeout(() => column.classList.remove("drop-target"), 900);
  }
}
