import Sortable from "sortablejs";
import { api } from "./api";
import { FilterMode, TodoItem, TodoList } from "./types";

interface AppState {
  lists: TodoList[];
  activeListId: string | null;
  filter: FilterMode;
}

const state: AppState = {
  lists: [],
  activeListId: null,
  filter: "all",
};

let sortableInstance: Sortable | null = null;
let justDoneId: string | null = null;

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
const clearCompletedBtn = document.getElementById("clear-completed-btn") as HTMLButtonElement;

const deleteModal = document.getElementById("delete-modal") as HTMLElement;
const deleteModalDesc = document.getElementById("delete-modal-desc") as HTMLElement;
const cancelDeleteBtn = document.getElementById("cancel-delete-btn") as HTMLButtonElement;
const confirmDeleteBtn = document.getElementById("confirm-delete-btn") as HTMLButtonElement;

const shareModal = document.getElementById("share-modal") as HTMLElement;
const shareForm = document.getElementById("share-form") as HTMLFormElement;
const shareEmailInput = document.getElementById("share-email-input") as HTMLInputElement;
const sharedUsersList = document.getElementById("shared-users-list") as HTMLElement;
const closeShareBtn = document.getElementById("close-share-btn") as HTMLButtonElement;

const sidebar = document.getElementById("sidebar") as HTMLElement;
const sidebarBackdrop = document.getElementById("sidebar-backdrop") as HTMLElement;
const mobileMenuBtn = document.getElementById("mobile-menu-btn") as HTMLButtonElement;

function showStatus(message: string, isError = false): void {
  statusBanner.textContent = message;
  statusBanner.className = isError ? "banner banner-error" : "banner";
  statusBanner.classList.remove("hidden");
  window.setTimeout(() => statusBanner.classList.add("hidden"), 4000);
}

function getActiveList(): TodoList | undefined {
  return state.lists.find((l) => l.id === state.activeListId);
}

function sortItemsInList(list: TodoList): void {
  list.items.sort((a, b) => {
    if (a.is_done !== b.is_done) return a.is_done ? 1 : -1;
    return a.position - b.position;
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

function renderSidebar(): void {
  listsNav.innerHTML = "";
  state.lists.forEach((list) => {
    const isActive = list.id === state.activeListId;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("aria-current", String(isActive));
    btn.className = "list-tab";

    const leftWrap = document.createElement("span");
    leftWrap.textContent = list.is_owner ? list.title : `${list.title} (Shared)`;

    const badge = document.createElement("span");
    badge.className = "count";
    badge.textContent = String(list.open_count);
    badge.setAttribute("aria-label", `${list.open_count} open items`);

    btn.append(leftWrap, badge);
    btn.addEventListener("click", () => {
      state.activeListId = list.id;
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
}

function createItemRow(list: TodoList, item: TodoItem): HTMLLIElement {
  const li = document.createElement("li");
  li.dataset.itemId = item.id;
  li.className = item.is_done ? "task done" : "task";
  if (item.id === justDoneId) li.classList.add("just-done");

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

  if (item.due_date) {
    const dueBadge = document.createElement("span");
    dueBadge.textContent = item.is_overdue ? `Overdue: ${item.due_date}` : `Due: ${item.due_date}`;
    dueBadge.className = item.is_overdue ? "due-tag late" : "due-tag";
    textContainer.appendChild(dueBadge);
  }

  // Right: Edit & Delete buttons
  const actions = document.createElement("div");
  actions.className = "row";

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
    input.className = "field";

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

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commitEdit();
      } else if (e.key === "Escape") {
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

  const deleteBtn = document.createElement("button");
  deleteBtn.type = "button";
  deleteBtn.textContent = "Delete";
  deleteBtn.setAttribute("aria-label", `Delete "${item.text}"`);
  deleteBtn.className = "btn btn-danger btn-small";

  deleteBtn.addEventListener("click", async () => {
    try {
      const res = await api.deleteItem(item.id);
      list.items = list.items.filter((i) => i.id !== item.id);
      list.open_count = res.open_count;
      render();
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  actions.append(editBtn, deleteBtn);
  li.append(dragHandle, checkbox, textContainer, actions);
  return li;
}

function initSortable(list: TodoList): void {
  if (sortableInstance) {
    sortableInstance.destroy();
    sortableInstance = null;
  }

  sortableInstance = Sortable.create(itemsListEl, {
    handle: ".drag-handle",
    animation: 150,
    onEnd: async () => {
      const orderedIds = Array.from(itemsListEl.children)
        .map((el) => (el as HTMLElement).dataset.itemId)
        .filter((id): id is string => Boolean(id));

      // Update local positions immediately
      orderedIds.forEach((id, idx) => {
        const found = list.items.find((i) => i.id === id);
        if (found) found.position = idx;
      });

      try {
        await api.reorderItems(list.id, orderedIds);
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

  const visibleItems = activeList.items.filter((item) => {
    if (state.filter === "open") return !item.is_done;
    if (state.filter === "done") return item.is_done;
    return true;
  });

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
    if (state.filter === "all") initSortable(activeList);
    else sortableInstance?.option("disabled", true);
  }
  itemsListEl.classList.toggle("can-sort", state.filter === "all");
}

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
  newListForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = newListInput.value.trim();
    if (!title) return;
    try {
      const res = await api.createList(title);
      state.lists.unshift(res.list);
      state.activeListId = res.list.id;
      newListInput.value = "";
      toggleMobileSidebar(false);
      render();
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  // Rename List (Inline Title Editor)
  renameListBtn.addEventListener("click", () => {
    const activeList = getActiveList();
    if (!activeList) return;

    // Prevent opening multiple inputs if already editing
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

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        saveRename();
      } else if (e.key === "Escape") {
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
    deleteModalDesc.textContent = `Are you sure you want to permanently delete "${activeList.title}" and all of its items?`;
    deleteModal.classList.remove("hidden");
    confirmDeleteBtn.focus();
  });

  cancelDeleteBtn.addEventListener("click", () => deleteModal.classList.add("hidden"));

  confirmDeleteBtn.addEventListener("click", async () => {
    const activeList = getActiveList();
    if (!activeList) return;
    try {
      await api.deleteList(activeList.id);
      state.lists = state.lists.filter((l) => l.id !== activeList.id);
      state.activeListId = state.lists.length > 0 ? state.lists[0].id : null;
      deleteModal.classList.add("hidden");
      render();
      showStatus("List deleted.");
    } catch (err) {
      deleteModal.classList.add("hidden");
      showStatus((err as Error).message, true);
    }
  });

  // Share List Modal
  shareListBtn.addEventListener("click", () => {
    const activeList = getActiveList();
    if (!activeList) return;
    sharedUsersList.textContent =
      activeList.shared_with.length > 0
        ? `Currently shared with: ${activeList.shared_with.join(", ")}`
        : "Not shared with anyone yet.";
    shareEmailInput.value = "";
    shareModal.classList.remove("hidden");
    shareEmailInput.focus();
  });

  closeShareBtn.addEventListener("click", () => shareModal.classList.add("hidden"));

  shareForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const activeList = getActiveList();
    if (!activeList) return;
    try {
      const res = await api.shareList(activeList.id, shareEmailInput.value.trim());
      Object.assign(activeList, res.list);
      shareEmailInput.value = "";
      sharedUsersList.textContent = `Currently shared with: ${activeList.shared_with.join(", ")}`;
      render();
      showStatus("List shared successfully.");
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  // Add Item Form
  const newItemForm = document.getElementById("new-item-form") as HTMLFormElement;
  const newItemInput = document.getElementById("new-item-input") as HTMLInputElement;
  const newItemDue = document.getElementById("new-item-due") as HTMLInputElement;

  newItemForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const activeList = getActiveList();
    const text = newItemInput.value.trim();
    if (!activeList || !text) return;

    try {
      const res = await api.createItem(activeList.id, text, newItemDue.value || null);
      activeList.items.push(res.item);
      activeList.open_count = res.open_count;
      sortItemsInList(activeList);
      newItemInput.value = "";
      newItemDue.value = "";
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

  // Clear Completed
  clearCompletedBtn.addEventListener("click", async () => {
    const activeList = getActiveList();
    if (!activeList) return;
    try {
      const res = await api.clearCompleted(activeList.id);
      Object.assign(activeList, res.list);
      render();
      showStatus("Completed items cleared.");
    } catch (err) {
      showStatus((err as Error).message, true);
    }
  });

  // Global Escape Key for Modals & Mobile Drawer
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      deleteModal.classList.add("hidden");
      shareModal.classList.add("hidden");
      toggleMobileSidebar(false);
    }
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