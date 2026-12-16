import Sortable from "sortablejs";
import { api } from "./api";
import {
  ActivityEntry,
  FilterMode,
  Priority,
  Recurrence,
  SearchResult,
  TodoItem,
  TodoList,
  TrashContents,
} from "./types";

interface AppState {
  lists: TodoList[];
  activeListId: string | null;
  filter: FilterMode;
  sortByPriority: boolean;
  flashItemId: string | null;
}

const state: AppState = {
  lists: [],
  activeListId: null,
  filter: "all",
  sortByPriority: false,
  flashItemId: null,
};

let sortableInstance: Sortable | null = null;
let justDoneId: string | null = null;
let toastTimer: number | undefined;
let searchTimer: number | undefined;

// DOM References
const listsNav = document.getElementById("lists-nav") as HTMLElement;
const emptyWorkspace = document.getElementById("empty-workspace") as HTMLElement;
const activeListView = document.getElementById("active-list-view") as HTMLElement;
const activeListTitle = document.getElementById("active-list-title") as HTMLElement;
const activeListOpenBadge = document.getElementById("active-list-open-badge") as HTMLElement;
const activeListMeta = document.getElementById("active-list-meta") as HTMLElement;
const itemsListEl = document.getElementById("items-list") as HTMLUListElement;
const statusBanner = document.getElementById("status-banner") as HTMLElement;

const renameListBtn = document.getElementById("rename-list-btn") as HTMLButtonElement;
const shareListBtn = document.getElementById("share-list-btn") as HTMLButtonElement;
const deleteListBtn = document.getElementById("delete-list-btn") as HTMLButtonElement;
const activityBtn = document.getElementById("activity-btn") as HTMLButtonElement;
const clearCompletedBtn = document.getElementById("clear-completed-btn") as HTMLButtonElement;
const sortPriorityBtn = document.getElementById("sort-priority-btn") as HTMLButtonElement;

const deleteModal = document.getElementById("delete-modal") as HTMLElement;
const deleteModalDesc = document.getElementById("delete-modal-desc") as HTMLElement;
const cancelDeleteBtn = document.getElementById("cancel-delete-btn") as HTMLButtonElement;
const confirmDeleteBtn = document.getElementById("confirm-delete-btn") as HTMLButtonElement;

const shareModal = document.getElementById("share-modal") as HTMLElement;
const shareForm = document.getElementById("share-form") as HTMLFormElement;
const shareEmailInput = document.getElementById("share-email-input") as HTMLInputElement;
const sharedUsersList = document.getElementById("shared-users-list") as HTMLElement;
const closeShareBtn = document.getElementById("close-share-btn") as HTMLButtonElement;

const activityModal = document.getElementById("activity-modal") as HTMLElement;
const activityList = document.getElementById("activity-list") as HTMLElement;
const closeActivityBtn = document.getElementById("close-activity-btn") as HTMLButtonElement;

const trashModal = document.getElementById("trash-modal") as HTMLElement;
const trashListsEl = document.getElementById("trash-lists") as HTMLElement;
const trashItemsEl = document.getElementById("trash-items") as HTMLElement;
const closeTrashBtn = document.getElementById("close-trash-btn") as HTMLButtonElement;
const trashBtn = document.getElementById("trash-btn") as HTMLButtonElement;

const paletteModal = document.getElementById("palette-modal") as HTMLElement;
const paletteInput = document.getElementById("palette-input") as HTMLInputElement;
const paletteResults = document.getElementById("palette-results") as HTMLElement;
const paletteHintBtn = document.getElementById("palette-hint-btn") as HTMLButtonElement;

const searchInput = document.getElementById("search-input") as HTMLInputElement;
const searchResults = document.getElementById("search-results") as HTMLElement;
const searchWrap = document.getElementById("search-wrap") as HTMLElement;

const exportBtn = document.getElementById("export-btn") as HTMLButtonElement;
const importBtn = document.getElementById("import-btn") as HTMLButtonElement;
const importFile = document.getElementById("import-file") as HTMLInputElement;

const toast = document.getElementById("toast") as HTMLElement;
const toastMessage = document.getElementById("toast-message") as HTMLElement;
const toastAction = document.getElementById("toast-action") as HTMLButtonElement;

const sidebar = document.getElementById("sidebar") as HTMLElement;
const sidebarBackdrop = document.getElementById("sidebar-backdrop") as HTMLElement;
const mobileMenuBtn = document.getElementById("mobile-menu-btn") as HTMLButtonElement;

const priorityLabels: Record<number, string> = {
  1: "P1 · High",
  2: "P2 · Medium",
  3: "P3 · Low",
};

function showStatus(message: string, isError = false): void {
  statusBanner.textContent = message;
  statusBanner.className = isError ? "banner banner-error" : "banner";
  statusBanner.classList.remove("hidden");
  window.setTimeout(() => statusBanner.classList.add("hidden"), 4000);
}

function hideToast(): void {
  toast.classList.add("hidden");
  window.clearTimeout(toastTimer);
}

function showToast(
  message: string,
  options: { undo?: () => Promise<void>; error?: boolean; duration?: number } = {}
): void {
  toastMessage.textContent = message;
  toast.className = options.error ? "toast toast-error" : "toast";
  toastAction.classList.toggle("hidden", !options.undo);

  if (options.undo) {
    const undo = options.undo;
    toastAction.onclick = async () => {
      hideToast();
      try {
        await undo();
      } catch (err) {
        showStatus((err as Error).message, true);
      }
    };
  }

  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hideToast, options.duration ?? 8000);
}

function getActiveList(): TodoList | undefined {
  return state.lists.find((l) => l.id === state.activeListId);
}

function matchesFilter(item: TodoItem): boolean {
  if (state.filter === "open") return !item.is_done;
  if (state.filter === "done") return item.is_done;
  return true;
}

function sortItemsInList(list: TodoList): void {
  list.items.sort((a, b) => {
    if (a.is_done !== b.is_done) return a.is_done ? 1 : -1;
    if (state.sortByPriority && !a.is_done && a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return a.position - b.position;
  });
  list.items.forEach((item) => {
    item.subtasks.sort((a, b) => {
      if (a.is_done !== b.is_done) return a.is_done ? 1 : -1;
      return a.position - b.position;
    });
  });
}

function toggleMobileSidebar(open: boolean): void {
  if (open) {
    sidebar.classList.remove("-translate-x-full");
    sidebarBackdrop.classList.remove("hidden");
  } else {
    sidebar.classList.add("-translate-x-full");
    sidebarBackdrop.classList.add("hidden");
  }
}

async function refreshLists(): Promise<void> {
  const res = await api.getLists();
  state.lists = res.lists;
  if (!state.lists.some((list) => list.id === state.activeListId)) {
    state.activeListId = state.lists.length > 0 ? state.lists[0].id : null;
  }
  render();
}

function renderSidebar(): void {
  listsNav.innerHTML = "";
  state.lists.forEach((list) => {
    const isActive = list.id === state.activeListId;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("aria-current", String(isActive));
    btn.className = "list-tab";
    btn.title = list.is_owner ? list.title : `${list.title} — shared by ${list.owner_email}`;

    const leftWrap = document.createElement("span");
    leftWrap.textContent = list.is_owner ? list.title : `${list.title} (Shared)`;

    const badge = document.createElement("span");
    badge.className = "count";
    badge.textContent = String(list.open_count);
    badge.setAttribute("aria-label", `${list.open_count} open items`);

    btn.append(leftWrap, badge);
    btn.addEventListener("click", () => {
      state.activeListId = list.id;
      state.flashItemId = null;
      toggleMobileSidebar(false);
      render();
    });

    listsNav.appendChild(btn);
  });
}

function renderFilterButtons(): void {
  document.querySelectorAll<HTMLButtonElement>(".filter-btn").forEach((btn) => {
    const mode = btn.dataset.filter as FilterMode;
    const active = mode === state.filter;
    btn.setAttribute("aria-pressed", String(active));
  });
  sortPriorityBtn.setAttribute("aria-pressed", String(state.sortByPriority));
  sortPriorityBtn.textContent = state.sortByPriority ? "Sorted by priority" : "Sort by priority";
}

function createPill(item: TodoItem): HTMLButtonElement {
  const pill = document.createElement("button");
  pill.type = "button";
  pill.className = `pill prio-${item.priority}`;
  pill.textContent = item.priority_label;
  pill.title = `Priority: ${item.priority_label}. Click to cycle P1 → P2 → P3.`;
  pill.setAttribute("aria-label", `Change priority of "${item.text}" (currently ${item.priority_label})`);

  pill.addEventListener("click", async () => {
    const nextPriority: Priority = item.priority === 1 ? 2 : item.priority === 2 ? 3 : 1;
    try {
      const res = await api.updateItem(item.id, { priority: nextPriority });
      Object.assign(item, res.item);
      const list = getActiveList();
      if (list) sortItemsInList(list);
      render();
      showStatus(`Priority set to ${priorityLabels[nextPriority]}.`);
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });
  return pill;
}

function createSubtaskRow(list: TodoList, item: TodoItem): HTMLLIElement {
  const li = document.createElement("li");
  li.dataset.itemId = item.id;
  li.className = "subtask-row";
  if (item.id === state.flashItemId) li.classList.add("flash");

  const row = document.createElement("div");
  row.className = item.is_done ? "task subtask done" : "task subtask";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = item.is_done;
  checkbox.className = "check check-small";
  checkbox.setAttribute("aria-label", `Mark subtask "${item.text}" as ${item.is_done ? "not done" : "done"}`);
  checkbox.addEventListener("change", async () => {
    try {
      const res = await api.updateItem(item.id, { is_done: checkbox.checked });
      Object.assign(item, res.item);
      list.open_count = res.open_count;
      justDoneId = item.is_done ? item.id : null;
      render();
      justDoneId = null;
    } catch (err) {
      checkbox.checked = !checkbox.checked;
      showStatus((err as Error).message, true);
    }
  });

  const text = document.createElement("span");
  text.className = "task-text";
  text.textContent = item.text;

  const actions = document.createElement("div");
  actions.className = "row";

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "btn-text";
  editBtn.textContent = "Edit";
  editBtn.setAttribute("aria-label", `Edit subtask "${item.text}"`);

  const deleteBtn = document.createElement("button");
  deleteBtn.type = "button";
  deleteBtn.className = "btn-text danger-text";
  deleteBtn.textContent = "Delete";
  deleteBtn.setAttribute("aria-label", `Delete subtask "${item.text}"`);

  const startEditing = () => {
    const input = document.createElement("input");
    input.type = "text";
    input.value = item.text;
    input.maxLength = 500;
    input.className = "field field-small";
    let cancelled = false;

    const commitEdit = async () => {
      if (cancelled) return;
      const trimmed = input.value.trim();
      if (!trimmed || trimmed === item.text) {
        render();
        return;
      }
      try {
        const res = await api.updateItem(item.id, { text: trimmed });
        Object.assign(item, res.item);
        render();
      } catch (err) {
        showStatus((err as Error).message, true);
        render();
      }
    };

    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        commitEdit();
      } else if (event.key === "Escape") {
        cancelled = true;
        render();
      }
    });
    input.addEventListener("blur", commitEdit);

    text.replaceWith(input);
    input.focus();
    input.select();
  };

  editBtn.addEventListener("click", startEditing);
  text.addEventListener("dblclick", startEditing);

  deleteBtn.addEventListener("click", async () => {
    try {
      await api.deleteItem(item.id);
      await refreshLists();
      showToast("Subtask moved to the trash.", {
        undo: async () => {
          await api.restoreItem(item.id);
          await refreshLists();
        },
      });
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  actions.append(editBtn, deleteBtn);
  row.append(checkbox, text, actions);
  li.appendChild(row);
  return li;
}

function createItemRow(list: TodoList, item: TodoItem): HTMLLIElement {
  const li = document.createElement("li");
  li.dataset.itemId = item.id;
  li.className = "task-group";
  if (item.id === state.flashItemId) li.classList.add("flash");

  const row = document.createElement("div");
  row.className = item.is_done ? "task done" : "task";
  if (item.id === justDoneId) row.classList.add("just-done");

  const dragHandle = document.createElement("span");
  dragHandle.className = "drag-handle";
  dragHandle.textContent = "⠿";
  dragHandle.setAttribute("aria-hidden", "true");
  dragHandle.title = "Drag to reorder";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = item.is_done;
  checkbox.setAttribute("aria-label", `Mark "${item.text}" as ${item.is_done ? "not done" : "done"}`);
  checkbox.className = "check";

  checkbox.addEventListener("change", async () => {
    try {
      const res = await api.updateItem(item.id, { is_done: checkbox.checked });
      Object.assign(item, res.item);
      list.open_count = res.open_count;
      if (res.next_item) {
        list.items.push(res.next_item);
        showStatus(
          `Recurring task completed. Next occurrence due ${res.next_item.due_date}.`
        );
      }
      sortItemsInList(list);
      justDoneId = item.is_done ? item.id : null;
      render();
      justDoneId = null;
    } catch (err) {
      checkbox.checked = !checkbox.checked;
      showStatus((err as Error).message, true);
    }
  });

  const textContainer = document.createElement("div");
  textContainer.className = "task-body";

  const textSpan = document.createElement("span");
  textSpan.textContent = item.text;
  textSpan.className = "task-text";

  textContainer.appendChild(textSpan);

  const meta = document.createElement("div");
  meta.className = "task-meta";
  meta.appendChild(createPill(item));

  if (item.due_date) {
    const dueBadge = document.createElement("span");
    dueBadge.textContent = item.is_overdue ? `Overdue: ${item.due_date}` : `Due: ${item.due_date}`;
    dueBadge.className = item.is_overdue ? "due-tag late" : "due-tag";
    meta.appendChild(dueBadge);
  }

  if (item.recurrence !== "none") {
    const recurBadge = document.createElement("span");
    recurBadge.className = "recur-tag";
    recurBadge.textContent = `↻ ${item.recurrence}`;
    recurBadge.title = item.recurrence_label;
    meta.appendChild(recurBadge);
  }

  if (item.subtasks.length > 0) {
    const openSubs = item.subtasks.filter((subtask) => !subtask.is_done).length;
    const subBadge = document.createElement("span");
    subBadge.className = "due-tag";
    subBadge.textContent = `${openSubs}/${item.subtasks.length} subtasks open`;
    meta.appendChild(subBadge);
  }

  textContainer.appendChild(meta);

  // Right: Edit, Subtask, Delete buttons
  const actions = document.createElement("div");
  actions.className = "row task-actions";

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.textContent = "Edit";
  editBtn.setAttribute("aria-label", `Edit "${item.text}"`);
  editBtn.className = "btn-text";

  const startEditing = () => {
    const input = document.createElement("input");
    input.type = "text";
    input.value = item.text;
    input.maxLength = 500;
    input.className = "field field-small";

    let cancelled = false;
    const commitEdit = async () => {
      if (cancelled) return;
      const trimmed = input.value.trim();
      if (!trimmed || trimmed === item.text) {
        render();
        return;
      }
      try {
        const res = await api.updateItem(item.id, { text: trimmed });
        Object.assign(item, res.item);
        render();
      } catch (err) {
        showStatus((err as Error).message, true);
        render();
      }
    };

    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        commitEdit();
      } else if (event.key === "Escape") {
        cancelled = true;
        render();
      }
    });
    input.addEventListener("blur", commitEdit);

    textContainer.innerHTML = "";
    textContainer.appendChild(input);
    input.focus();
    input.select();
  };

  editBtn.addEventListener("click", startEditing);
  textSpan.addEventListener("dblclick", startEditing);

  const subtaskBtn = document.createElement("button");
  subtaskBtn.type = "button";
  subtaskBtn.textContent = "Subtask";
  subtaskBtn.setAttribute("aria-label", `Add a subtask under "${item.text}"`);
  subtaskBtn.className = "btn-text";

  const addSubtask = () => {
    let subList = li.querySelector<HTMLUListElement>(".subtasks");
    if (!subList) {
      subList = document.createElement("ul");
      subList.className = "subtasks";
      li.appendChild(subList);
    }
    if (subList.querySelector(".subtask-add")) {
      subList.querySelector<HTMLInputElement>(".subtask-add input")?.focus();
      return;
    }

    const addRow = document.createElement("li");
    addRow.className = "subtask-add";
    const form = document.createElement("form");
    form.className = "subtask-form";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "field field-small grow";
    input.placeholder = "Subtask…";
    input.maxLength = 500;
    input.setAttribute("aria-label", `New subtask under "${item.text}"`);
    const addBtn = document.createElement("button");
    addBtn.type = "submit";
    addBtn.className = "btn btn-go btn-small";
    addBtn.textContent = "Add";
    form.append(input, addBtn);
    addRow.appendChild(form);
    subList.insertBefore(addRow, subList.firstChild);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) return;
      try {
        await api.createItem(list.id, { text: value, parent_id: item.id });
        await refreshLists();
      } catch (err) {
        showStatus((err as Error).message, true);
      }
    });
    input.focus();
  };

  subtaskBtn.addEventListener("click", addSubtask);

  const deleteBtn = document.createElement("button");
  deleteBtn.type = "button";
  deleteBtn.textContent = "Delete";
  deleteBtn.setAttribute("aria-label", `Delete "${item.text}"`);
  deleteBtn.className = "btn-text danger-text";

  deleteBtn.addEventListener("click", async () => {
    try {
      await api.deleteItem(item.id);
      await refreshLists();
      showToast("Task moved to the trash.", {
        undo: async () => {
          await api.restoreItem(item.id);
          await refreshLists();
        },
      });
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  actions.append(editBtn, subtaskBtn, deleteBtn);
  row.append(dragHandle, checkbox, textContainer, actions);
  li.appendChild(row);

  const visibleSubtasks = item.subtasks.filter(matchesFilter);
  if (visibleSubtasks.length > 0) {
    const subList = document.createElement("ul");
    subList.className = "subtasks";
    visibleSubtasks.forEach((subtask) => subList.appendChild(createSubtaskRow(list, subtask)));
    li.appendChild(subList);
  }

  return li;
}

function initSortable(): void {
  if (sortableInstance) {
    sortableInstance.destroy();
    sortableInstance = null;
  }

  sortableInstance = Sortable.create(itemsListEl, {
    handle: ".drag-handle",
    draggable: ".task-group",
    animation: 150,
    onEnd: async () => {
      const activeList = getActiveList();
      if (!activeList) return;

      const orderedIds = Array.from(itemsListEl.children)
        .map((el) => (el as HTMLElement).dataset.itemId)
        .filter((id): id is string => Boolean(id));

      orderedIds.forEach((id, idx) => {
        const found = activeList.items.find((item) => item.id === id);
        if (found) found.position = idx;
      });

      try {
        await api.reorderItems(activeList.id, orderedIds);
      } catch (err) {
        showStatus((err as Error).message, true);
      }
    },
  });
}

function render(): void {
  renderSidebar();
  renderFilterButtons();

  const activeList = getActiveList();
  if (!activeList) {
    emptyWorkspace.classList.remove("hidden");
    activeListView.classList.add("hidden");
    return;
  }

  sortItemsInList(activeList);

  emptyWorkspace.classList.add("hidden");
  activeListView.classList.remove("hidden");

  activeListTitle.textContent = activeList.title;
  activeListOpenBadge.textContent = String(activeList.open_count);

  if (!activeList.is_owner) {
    activeListMeta.textContent = `Shared by ${activeList.owner_email}`;
  } else if (activeList.shared_with.length > 0) {
    activeListMeta.textContent = `Shared with: ${activeList.shared_with.join(", ")}`;
  } else {
    activeListMeta.textContent = "Private list";
  }

  // Only list owners can share or delete the list
  shareListBtn.classList.toggle("hidden", !activeList.is_owner);
  deleteListBtn.classList.toggle("hidden", !activeList.is_owner);

  const visibleItems = activeList.items.filter(matchesFilter);

  itemsListEl.innerHTML = "";
  if (visibleItems.length === 0) {
    const emptyMsg = document.createElement("li");
    emptyMsg.className = "no-tasks";
    emptyMsg.textContent =
      state.filter === "all"
        ? "No tasks in this list yet. Add one above!"
        : `No ${state.filter} tasks in this list.`;
    itemsListEl.appendChild(emptyMsg);
  } else {
    visibleItems.forEach((item) => {
      itemsListEl.appendChild(createItemRow(activeList, item));
    });

    const canSort = state.filter === "all" && !state.sortByPriority;
    if (canSort) initSortable();
    else if (sortableInstance) sortableInstance.option("disabled", true);
    itemsListEl.classList.toggle("can-sort", canSort);
  }

  if (state.flashItemId) {
    const el = itemsListEl.querySelector<HTMLElement>(
      `[data-item-id="${state.flashItemId}"]`
    );
    if (el) {
      el.classList.add("flash");
      window.setTimeout(() => {
        el.classList.remove("flash");
        state.flashItemId = null;
      }, 2600);
    }
  }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

function hideSearchResults(): void {
  searchResults.classList.add("hidden");
  searchResults.innerHTML = "";
}

async function runSearch(query: string): Promise<void> {
  try {
    const res = await api.search(query);
    if (searchInput.value.trim() !== query) return;
    renderSearchResults(res.results, query);
  } catch (err) {
    showStatus((err as Error).message, true);
  }
}

function renderSearchResults(results: SearchResult[], query: string): void {
  searchResults.innerHTML = "";
  if (results.length === 0) {
    const empty = document.createElement("p");
    empty.className = "search-empty";
    empty.textContent = `No tasks match “${query}”.`;
    searchResults.appendChild(empty);
  } else {
    results.forEach((result) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-result";
      btn.dataset.listId = result.list_id;

      const title = document.createElement("span");
      title.className = "search-result-text";
      title.textContent = result.item.text;
      if (result.item.is_done) title.classList.add("is-done");

      const meta = document.createElement("span");
      meta.className = "search-result-meta";
      meta.textContent = `${result.list_title} · ${result.item.priority_label}${
        result.item.is_done ? " · done" : ""
      }`;

      btn.append(title, meta);
      btn.addEventListener("click", () => jumpToItem(result.list_id, result.item.id));
      searchResults.appendChild(btn);
    });
  }
  searchResults.classList.remove("hidden");
}

function jumpToItem(listId: string, itemId: string): void {
  state.activeListId = listId;
  state.filter = "all";
  state.flashItemId = itemId;
  searchInput.value = "";
  hideSearchResults();
  render();
  const el = itemsListEl.querySelector<HTMLElement>(`[data-item-id="${itemId}"]`);
  el?.scrollIntoView({ behavior: "smooth", block: "center" });
}

// ---------------------------------------------------------------------------
// Share modal (with revoke)
// ---------------------------------------------------------------------------

function renderSharedUsers(list: TodoList): void {
  sharedUsersList.innerHTML = "";
  if (list.shared_users.length === 0) {
    const note = document.createElement("p");
    note.textContent = "Not shared with anyone yet.";
    sharedUsersList.appendChild(note);
    return;
  }

  list.shared_users.forEach((user) => {
    const row = document.createElement("div");
    row.className = "share-row";

    const email = document.createElement("span");
    email.textContent = user.email;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn-text danger-text";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Stop sharing with ${user.email}`);
    remove.addEventListener("click", async () => {
      try {
        const res = await api.unshareList(list.id, user.id);
        Object.assign(list, res.list);
        renderSharedUsers(list);
        render();
        showStatus(`Access revoked for ${user.email}.`);
      } catch (err) {
        showStatus((err as Error).message, true);
      }
    });

    row.append(email, remove);
    sharedUsersList.appendChild(row);
  });
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function renderActivity(entries: ActivityEntry[]): void {
  activityList.innerHTML = "";
  if (entries.length === 0) {
    const empty = document.createElement("p");
    empty.className = "note";
    empty.textContent = "No activity yet. Changes to this list will appear here.";
    activityList.appendChild(empty);
    return;
  }

  entries.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "activity-row";

    const dot = document.createElement("span");
    dot.className = "activity-dot";
    dot.setAttribute("aria-hidden", "true");

    const body = document.createElement("div");
    body.className = "activity-body";

    const text = document.createElement("p");
    const actor = document.createElement("strong");
    actor.textContent = entry.actor_email;
    text.append(actor, document.createTextNode(` ${entry.detail}`));

    const when = document.createElement("span");
    when.className = "activity-when";
    when.textContent = formatWhen(entry.created_at);

    body.append(text, when);
    row.append(dot, body);
    activityList.appendChild(row);
  });
}

async function openActivity(): Promise<void> {
  const activeList = getActiveList();
  if (!activeList) return;
  activityList.innerHTML = '<p class="note">Loading…</p>';
  activityModal.classList.remove("hidden");
  try {
    const res = await api.getActivity(activeList.id);
    renderActivity(res.activity);
  } catch (err) {
    activityList.innerHTML = "";
    showStatus((err as Error).message, true);
  }
}

// ---------------------------------------------------------------------------
// Trash
// ---------------------------------------------------------------------------

function renderTrash(contents: TrashContents): void {
  trashListsEl.innerHTML = "";
  trashItemsEl.innerHTML = "";

  if (contents.lists.length === 0) {
    const empty = document.createElement("p");
    empty.className = "note";
    empty.textContent = "No deleted lists.";
    trashListsEl.appendChild(empty);
  }

  contents.lists.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "trash-row";
    const label = document.createElement("span");
    label.textContent = entry.title;
    const restore = document.createElement("button");
    restore.type = "button";
    restore.className = "btn btn-line btn-small";
    restore.textContent = "Restore";
    restore.addEventListener("click", async () => {
      try {
        await api.restoreList(entry.id);
        await refreshLists();
        await openTrash();
        showStatus(`Restored “${entry.title}”.`);
      } catch (err) {
        showStatus((err as Error).message, true);
      }
    });
    row.append(label, restore);
    trashListsEl.appendChild(row);
  });

  if (contents.items.length === 0) {
    const empty = document.createElement("p");
    empty.className = "note";
    empty.textContent = "No deleted tasks.";
    trashItemsEl.appendChild(empty);
  }

  contents.items.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "trash-row";
    const label = document.createElement("span");
    label.textContent = entry.text;
    const meta = document.createElement("small");
    meta.textContent = entry.list_title;
    const left = document.createElement("span");
    left.append(label, meta);
    const restore = document.createElement("button");
    restore.type = "button";
    restore.className = "btn btn-line btn-small";
    restore.textContent = "Restore";
    restore.addEventListener("click", async () => {
      try {
        await api.restoreItem(entry.id);
        await refreshLists();
        await openTrash();
        showStatus(`Restored “${entry.text}”.`);
      } catch (err) {
        showStatus((err as Error).message, true);
      }
    });
    row.append(left, restore);
    trashItemsEl.appendChild(row);
  });
}

async function openTrash(): Promise<void> {
  trashListsEl.innerHTML = '<p class="note">Loading…</p>';
  trashItemsEl.innerHTML = "";
  trashModal.classList.remove("hidden");
  try {
    const contents = await api.getTrash();
    renderTrash(contents);
  } catch (err) {
    showStatus((err as Error).message, true);
  }
}

// ---------------------------------------------------------------------------
// Command palette
// ---------------------------------------------------------------------------

interface PaletteCommand {
  label: string;
  hint: string;
  run: () => void;
}

let paletteItems: PaletteCommand[] = [];
let paletteActive = 0;

function buildPaletteCommands(): PaletteCommand[] {
  const activeList = getActiveList();
  const commands: PaletteCommand[] = [
    {
      label: "New list",
      hint: "Create",
      run: () => {
        closePalette();
        document.getElementById("new-list-input")?.focus();
      },
    },
    {
      label: "New task",
      hint: "Create",
      run: () => {
        closePalette();
        document.getElementById("new-item-input")?.focus();
      },
    },
    {
      label: "Search tasks",
      hint: "Find",
      run: () => {
        closePalette();
        searchInput.focus();
        searchInput.select();
      },
    },
    {
      label: "Toggle light / dark theme",
      hint: "Theme",
      run: () => {
        closePalette();
        document.getElementById("theme-toggle")?.click();
      },
    },
    {
      label: state.sortByPriority ? "Use manual order" : "Sort by priority",
      hint: "View",
      run: () => {
        closePalette();
        state.sortByPriority = !state.sortByPriority;
        render();
      },
    },
    {
      label: "Open trash",
      hint: "Data",
      run: () => {
        closePalette();
        void openTrash();
      },
    },
    {
      label: "Export data (JSON)",
      hint: "Data",
      run: () => {
        closePalette();
        void exportData();
      },
    },
    {
      label: "Import data (JSON)",
      hint: "Data",
      run: () => {
        closePalette();
        importFile.click();
      },
    },
    {
      label: "Security & two-factor authentication",
      hint: "Account",
      run: () => {
        window.location.href = "/accounts/2fa/";
      },
    },
  ];

  if (activeList) {
    commands.push({
      label: `Activity for “${activeList.title}”`,
      hint: "List",
      run: () => {
        closePalette();
        void openActivity();
      },
    });
  }

  state.lists.forEach((list) => {
    commands.push({
      label: `Go to ${list.title}`,
      hint: list.is_owner ? "List" : "Shared list",
      run: () => {
        closePalette();
        state.activeListId = list.id;
        state.flashItemId = null;
        render();
      },
    });
  });

  return commands;
}

function renderPalette(query: string): void {
  const all = buildPaletteCommands();
  const needle = query.trim().toLowerCase();
  paletteItems = needle
    ? all.filter((command) => command.label.toLowerCase().includes(needle))
    : all;
  paletteActive = 0;
  paletteResults.innerHTML = "";

  if (paletteItems.length === 0) {
    const empty = document.createElement("p");
    empty.className = "search-empty";
    empty.textContent = "No matching commands.";
    paletteResults.appendChild(empty);
    return;
  }

  paletteItems.forEach((command, index) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = index === paletteActive ? "palette-item is-active" : "palette-item";
    const label = document.createElement("span");
    label.textContent = command.label;
    const hint = document.createElement("span");
    hint.className = "palette-hint";
    hint.textContent = command.hint;
    btn.append(label, hint);
    btn.addEventListener("mouseenter", () => {
      paletteActive = index;
      updatePaletteSelection();
    });
    btn.addEventListener("click", () => command.run());
    paletteResults.appendChild(btn);
  });
}

function updatePaletteSelection(): void {
  paletteResults
    .querySelectorAll<HTMLButtonElement>(".palette-item")
    .forEach((btn, index) => {
      btn.classList.toggle("is-active", index === paletteActive);
    });
}

function openPalette(): void {
  paletteInput.value = "";
  paletteModal.classList.remove("hidden");
  renderPalette("");
  paletteInput.focus();
}

function closePalette(): void {
  paletteModal.classList.add("hidden");
  paletteInput.value = "";
}

// ---------------------------------------------------------------------------
// Export / import
// ---------------------------------------------------------------------------

async function exportData(): Promise<void> {
  try {
    const data = await api.exportData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `todo-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    showToast("Export downloaded.");
  } catch (err) {
    showStatus((err as Error).message, true);
  }
}

async function importData(file: File): Promise<void> {
  try {
    const text = await file.text();
    const payload = JSON.parse(text);
    const res = await api.importData(payload);
    await refreshLists();
    showToast(
      `Imported ${res.imported_lists} list(s) and ${res.imported_items} task(s).`
    );
  } catch (err) {
    if (err instanceof SyntaxError) {
      showStatus("That file is not valid JSON.", true);
    } else {
      showStatus((err as Error).message, true);
    }
  } finally {
    importFile.value = "";
  }
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

function setupEventListeners(): void {
  // Dark Mode Toggle
  document.getElementById("theme-toggle")?.addEventListener("click", () => {
    const isLight = document.documentElement.classList.toggle("light");
    document.documentElement.classList.toggle("dark", !isLight);
    localStorage.setItem("theme", isLight ? "light" : "dark");
  });

  // Mobile Sidebar
  mobileMenuBtn?.addEventListener("click", () => toggleMobileSidebar(true));
  sidebarBackdrop?.addEventListener("click", () => toggleMobileSidebar(false));

  // Create New List
  const newListForm = document.getElementById("new-list-form") as HTMLFormElement;
  const newListInput = document.getElementById("new-list-input") as HTMLInputElement;
  newListForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const title = newListInput.value.trim();
    if (!title) return;
    try {
      const res = await api.createList(title);
      state.lists.unshift(res.list);
      state.activeListId = res.list.id;
      newListInput.value = "";
      toggleMobileSidebar(false);
      render();
      showToast(`Created “${res.list.title}”.`);
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  // Rename List (Inline Title Editor)
  renameListBtn.addEventListener("click", () => {
    const activeList = getActiveList();
    if (!activeList) return;
    if (activeListTitle.querySelector("input")) return;

    const input = document.createElement("input");
    input.type = "text";
    input.value = activeList.title;
    input.maxLength = 150;
    input.ariaLabel = "Rename list";
    input.className = "field";

    let cancelled = false;
    const saveRename = async () => {
      if (cancelled) return;
      const nextTitle = input.value.trim();
      if (!nextTitle || nextTitle === activeList.title) {
        render();
        return;
      }
      try {
        const res = await api.renameList(activeList.id, nextTitle);
        Object.assign(activeList, res.list);
        render();
        showStatus("List renamed.");
      } catch (err) {
        showStatus((err as Error).message, true);
        render();
      }
    };

    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        saveRename();
      } else if (event.key === "Escape") {
        cancelled = true;
        render();
      }
    });
    input.addEventListener("blur", saveRename);

    activeListTitle.textContent = "";
    activeListTitle.appendChild(input);
    input.focus();
    input.select();
  });

  // Delete List Modal
  deleteListBtn.addEventListener("click", () => {
    const activeList = getActiveList();
    if (!activeList) return;
    deleteModalDesc.textContent = `“${activeList.title}” and all of its tasks will move to the trash. You can restore it for a while afterwards.`;
    deleteModal.classList.remove("hidden");
    confirmDeleteBtn.focus();
  });

  cancelDeleteBtn.addEventListener("click", () => deleteModal.classList.add("hidden"));

  confirmDeleteBtn.addEventListener("click", async () => {
    const activeList = getActiveList();
    if (!activeList) return;
    try {
      await api.deleteList(activeList.id);
      state.lists = state.lists.filter((list) => list.id !== activeList.id);
      state.activeListId = state.lists.length > 0 ? state.lists[0].id : null;
      deleteModal.classList.add("hidden");
      render();
      showToast("List moved to the trash.", {
        undo: async () => {
          await api.restoreList(activeList.id);
          await refreshLists();
        },
      });
    } catch (err) {
      deleteModal.classList.add("hidden");
      showStatus((err as Error).message, true);
    }
  });

  // Share List Modal
  shareListBtn.addEventListener("click", () => {
    const activeList = getActiveList();
    if (!activeList) return;
    renderSharedUsers(activeList);
    shareEmailInput.value = "";
    shareModal.classList.remove("hidden");
    shareEmailInput.focus();
  });

  closeShareBtn.addEventListener("click", () => shareModal.classList.add("hidden"));

  shareForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const activeList = getActiveList();
    if (!activeList) return;
    try {
      const res = await api.shareList(activeList.id, shareEmailInput.value.trim());
      Object.assign(activeList, res.list);
      shareEmailInput.value = "";
      renderSharedUsers(activeList);
      render();
      showStatus("List shared successfully.");
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  // Add Item Form (text + due date + priority + recurrence)
  const newItemForm = document.getElementById("new-item-form") as HTMLFormElement;
  const newItemInput = document.getElementById("new-item-input") as HTMLInputElement;
  const newItemDue = document.getElementById("new-item-due") as HTMLInputElement;
  const newItemPriority = document.getElementById("new-item-priority") as HTMLSelectElement;
  const newItemRecurrence = document.getElementById("new-item-recurrence") as HTMLSelectElement;

  newItemForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const activeList = getActiveList();
    const text = newItemInput.value.trim();
    if (!activeList || !text) return;

    try {
      const res = await api.createItem(activeList.id, {
        text,
        due_date: newItemDue.value || null,
        priority: Number(newItemPriority.value) as Priority,
        recurrence: newItemRecurrence.value as Recurrence,
      });
      activeList.items.push(res.item);
      activeList.open_count = res.open_count;
      sortItemsInList(activeList);
      newItemInput.value = "";
      newItemDue.value = "";
      newItemPriority.value = "2";
      newItemRecurrence.value = "none";
      render();
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  // Filter Tabs
  document.querySelectorAll<HTMLButtonElement>(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filter = btn.dataset.filter as FilterMode;
      render();
    });
  });

  sortPriorityBtn.addEventListener("click", () => {
    state.sortByPriority = !state.sortByPriority;
    render();
  });

  clearCompletedBtn.addEventListener("click", async () => {
    const activeList = getActiveList();
    if (!activeList) return;
    try {
      const res = await api.clearCompleted(activeList.id);
      const deletedIds = res.deleted_ids;
      Object.assign(activeList, res.list);
      render();
      showToast(`Cleared ${deletedIds.length} completed task(s).`, {
        undo:
          deletedIds.length > 0
            ? async () => {
                for (const id of deletedIds) {
                  await api.restoreItem(id);
                }
                await refreshLists();
              }
            : undefined,
      });
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  // Activity
  activityBtn.addEventListener("click", () => void openActivity());
  closeActivityBtn.addEventListener("click", () => activityModal.classList.add("hidden"));

  // Trash, export, import
  trashBtn.addEventListener("click", () => void openTrash());
  closeTrashBtn.addEventListener("click", () => trashModal.classList.add("hidden"));
  exportBtn.addEventListener("click", () => void exportData());
  importBtn.addEventListener("click", () => importFile.click());
  importFile.addEventListener("change", () => {
    const file = importFile.files?.[0];
    if (file) void importData(file);
  });

  // Command palette
  paletteHintBtn.addEventListener("click", openPalette);
  paletteInput.addEventListener("input", () => renderPalette(paletteInput.value));
  paletteInput.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      paletteActive = (paletteActive + 1) % Math.max(paletteItems.length, 1);
      updatePaletteSelection();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      paletteActive =
        (paletteActive - 1 + Math.max(paletteItems.length, 1)) %
        Math.max(paletteItems.length, 1);
      updatePaletteSelection();
    } else if (event.key === "Enter") {
      event.preventDefault();
      paletteItems[paletteActive]?.run();
    } else if (event.key === "Escape") {
      closePalette();
    }
  });

  // Search with debounce
  searchInput.addEventListener("input", () => {
    const query = searchInput.value.trim();
    window.clearTimeout(searchTimer);
    if (query.length < 2) {
      hideSearchResults();
      return;
    }
    searchTimer = window.setTimeout(() => void runSearch(query), 220);
  });
  searchInput.addEventListener("focus", () => {
    const query = searchInput.value.trim();
    if (query.length >= 2) void runSearch(query);
  });
  document.addEventListener("click", (event) => {
    if (searchWrap && !searchWrap.contains(event.target as Node)) {
      hideSearchResults();
    }
  });

  // Global shortcuts & Escape handling
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (paletteModal.classList.contains("hidden")) openPalette();
      else closePalette();
      return;
    }

    if (event.key === "Escape") {
      deleteModal.classList.add("hidden");
      shareModal.classList.add("hidden");
      activityModal.classList.add("hidden");
      trashModal.classList.add("hidden");
      closePalette();
      hideSearchResults();
      toggleMobileSidebar(false);
    }
  });

  // Close modals when clicking the dark backdrop
  [deleteModal, shareModal, activityModal, trashModal, paletteModal].forEach((modal) => {
    modal.addEventListener("click", (event) => {
      if (event.target === modal) modal.classList.add("hidden");
    });
  });
}

async function init(): Promise<void> {
  setupEventListeners();
  try {
    const res = await api.getLists();
    state.lists = res.lists;
    if (state.lists.length > 0) {
      state.activeListId = state.lists[0].id;
    }
    render();
  } catch (err) {
    showStatus((err as Error).message, true);
  }
}

init();
