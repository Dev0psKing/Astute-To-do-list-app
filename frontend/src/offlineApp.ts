import "./i18n";
import { esc } from "./dom";
import {
  clearOfflineData,
  clearSnapshot,
  enqueueOfflineItemCreate,
  enqueueOfflineItemUpdate,
  failedOfflineUpdates,
  offlineWorkspaceSnapshot,
  offlineSavedAt,
  pendingOfflineUpdates,
  persistOfflineState,
  retryOfflineUpdates,
  scheduleSnapshotPersist,
  type OfflineUpdatePayload,
} from "./offline";
import { state } from "./state";
import { Board, Priority, Recurrence, TodoItem } from "./types";

const root = document.querySelector<HTMLElement>("#offline-app");
const app = document.querySelector<HTMLElement>("#app");
const connection = document.querySelector<HTMLElement>("#offline-connection");
const workspace = offlineWorkspaceSnapshot();

function currentBoard(): Board | null {
  return state.board;
}

function setStatus(message: string): void {
  const status = root?.querySelector<HTMLElement>("[data-offline-status]");
  if (status) status.textContent = message;
}

function itemMarkup(item: TodoItem, canEdit: boolean): string {
  const disabled = canEdit ? "" : " disabled";
  const dueDate = item.due_date
    ? `<span class="task-meta">Due ${esc(item.due_date)}</span>`
    : "";
  return `
    <article class="task${item.is_done ? " done" : ""}">
      <input class="task-check" type="checkbox" data-action="done" data-item-id="${esc(item.id)}"
        aria-label="${item.is_done ? "Mark incomplete" : "Mark complete"}: ${esc(item.text)}"
        ${item.is_done ? "checked" : ""}${disabled} />
      <input class="task-text" type="text" maxlength="500" data-action="text"
        data-item-id="${esc(item.id)}" aria-label="Task name" value="${esc(item.text)}"${disabled} />
      <div class="task-meta">${dueDate}${item.priority_label ? `Priority: ${esc(item.priority_label)}` : ""}</div>
      <details>
        <summary>Notes</summary>
        <textarea maxlength="10000" data-action="notes" data-item-id="${esc(item.id)}"
          aria-label="Task notes"${disabled}>${esc(item.notes || "")}</textarea>
        <label>Due date
          <input type="date" data-action="due_date" data-item-id="${esc(item.id)}"
            value="${esc(item.due_date || "")}"${disabled} />
        </label>
        <label>Priority
          <select data-action="priority" data-item-id="${esc(item.id)}"${disabled}>
            ${([1, 2, 3] as Priority[]).map((value) =>
              `<option value="${value}"${item.priority === value ? " selected" : ""}>${value === 1 ? "High" : value === 2 ? "Medium" : "Low"}</option>`
            ).join("")}
          </select>
        </label>
        <label>Repeat
          <select data-action="recurrence" data-item-id="${esc(item.id)}"${disabled}>
            ${(["none", "daily", "weekly", "monthly"] as Recurrence[]).map((value) =>
              `<option value="${value}"${item.recurrence === value ? " selected" : ""}>${value === "none" ? "Never" : value[0].toUpperCase() + value.slice(1)}</option>`
            ).join("")}
          </select>
        </label>
      </details>
    </article>`;
}

function listMarkup(board: Board): string {
  return board.lists
    .map((list) => {
      const canEdit = list.can_edit === true && list.read_only !== true;
      const cards = list.items.length
        ? list.items.map((item) => itemMarkup(item, canEdit)).join("")
        : `<p class="empty">No tasks saved in this list.</p>`;
      return `
        <section class="list" aria-labelledby="list-${esc(list.id)}">
          <h2 id="list-${esc(list.id)}">${esc(list.title)}</h2>
          ${cards}
          ${
            canEdit
              ? `<form class="add-task" data-list-id="${esc(list.id)}">
                   <label class="sr-only" for="new-${esc(list.id)}">Add a task to ${esc(list.title)}</label>
                   <input id="new-${esc(list.id)}" name="text" type="text" maxlength="500"
                     placeholder="Add a task" required />
                   <button class="primary" type="submit">Add offline</button>
                 </form>`
              : `<p class="empty">This list is read-only offline.</p>`
          }
        </section>`;
    })
    .join("");
}

function render(): void {
  if (!root || !workspace) return;
  const board = currentBoard();
  const boardChoices = workspace.recentIds
    .map((id) => workspace.boardsById[id])
    .filter((entry): entry is Board => Boolean(entry));
  const pending = pendingOfflineUpdates();
  const failed = failedOfflineUpdates();
  const savedAtIso = offlineSavedAt();
  const savedAt = savedAtIso
    ? new Date(savedAtIso).toLocaleString()
    : "Unknown";
  root.innerHTML = `
    <section class="offline-intro">
      <h1>${board ? esc(board.name) : "Your saved workspace"}</h1>
      <p>Saved on this device. Edits are queued here and sent to Astute when you reconnect.</p>
    </section>
    <div class="notice" role="status">
      ${failed
        ? `${failed} saved ${failed === 1 ? "change needs" : "changes need"} attention before syncing.`
        : pending
        ? `${pending} unsynced ${pending === 1 ? "change" : "changes"} saved locally.`
        : "No changes are waiting to sync."}
      Last saved: <time data-offline-saved-at="${esc(savedAtIso)}">${esc(savedAt)}</time>.
    </div>
    <div class="toolbar">
      ${
        boardChoices.length > 1
          ? `<label>Saved board
               <select class="board-select" id="offline-board-select">
                 ${boardChoices.map((choice) =>
                   `<option value="${esc(choice.id)}"${choice.id === board?.id ? " selected" : ""}>${esc(choice.name)}</option>`
                 ).join("")}
               </select>
             </label>`
          : ""
      }
      <button class="primary" type="button" id="offline-sync-now">Reconnect and sync</button>
      ${pending ? `<button type="button" id="offline-retry">Retry saved changes</button>` : ""}
      <button class="danger" type="button" id="offline-clear">Clear saved data</button>
    </div>
    <p id="data-offline-status" data-offline-status role="status" aria-live="polite"></p>
    ${board ? listMarkup(board) : `<p class="empty">No saved board is available on this device.</p>`}
    <p>Offline mode keeps task edits local until Astute can verify your account and permissions online. Sign-in on a new device still requires a network connection.</p>`;
}

async function reconnectAndSync(): Promise<void> {
  const button = root?.querySelector<HTMLButtonElement>("#offline-sync-now");
  if (button) button.disabled = true;
  setStatus("Checking the connection…");
  try {
    const response = await fetch("/", { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error(`Astute returned ${response.status}.`);
    window.location.assign("/");
  } catch {
    setStatus("Astute is not reachable yet. Your saved changes are still on this device.");
    if (button) button.disabled = false;
  }
}

root?.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.id === "offline-board-select" && target instanceof HTMLSelectElement && workspace) {
    const board = workspace.boardsById[target.value];
    if (!board) return;
    state.board = board;
    state.activeBoardId = board.id;
    persistOfflineState();
    scheduleSnapshotPersist();
    render();
    return;
  }

  const action = target.dataset.action;
  const itemId = target.dataset.itemId;
  if (!action || !itemId) return;
  const payload: OfflineUpdatePayload = {};
  if (action === "done" && target instanceof HTMLInputElement) {
    payload.is_done = target.checked;
  } else if (action === "text" && target instanceof HTMLInputElement) {
    const text = target.value.trim();
    if (!text) {
      render();
      setStatus("Task names cannot be empty.");
      return;
    }
    payload.text = text;
  } else if (action === "notes" && target instanceof HTMLTextAreaElement) {
    payload.notes = target.value;
  } else if (action === "due_date" && target instanceof HTMLInputElement) {
    payload.due_date = target.value || null;
  } else if (action === "priority" && target instanceof HTMLSelectElement) {
    const priority = Number(target.value);
    if (priority !== 1 && priority !== 2 && priority !== 3) return;
    payload.priority = priority;
  } else if (action === "recurrence" && target instanceof HTMLSelectElement) {
    if (!["none", "daily", "weekly", "monthly"].includes(target.value)) return;
    payload.recurrence = target.value as Recurrence;
  } else {
    return;
  }
  const updated = enqueueOfflineItemUpdate(itemId, payload);
  if (!updated) {
    setStatus("That task could not be saved for offline editing.");
    render();
    return;
  }
  render();
});

root?.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches(".add-task")) return;
  event.preventDefault();
  const listId = form.dataset.listId;
  const input = form.elements.namedItem("text");
  if (!listId || !(input instanceof HTMLInputElement)) return;
  const created = enqueueOfflineItemCreate(listId, { text: input.value });
  if (!created) {
    setStatus("This task was not saved. Check that the list is editable and that this device has room for offline changes.");
    return;
  }
  render();
  setStatus("Task saved on this device. It will sync after you reconnect.");
});

root?.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest("#offline-sync-now")) {
    void reconnectAndSync();
  } else if (target.closest("#offline-retry")) {
    if (!retryOfflineUpdates()) {
      setStatus("The retry could not be saved in this browser.");
      return;
    }
    void reconnectAndSync();
  } else if (target.closest("#offline-clear")) {
    if (!window.confirm("Clear this device's saved boards and unsynced changes? This cannot be undone.")) {
      return;
    }
    const cleared = clearOfflineData() && clearSnapshot();
    if (!cleared) {
      setStatus("Some saved data could not be removed from this browser.");
      return;
    }
    window.location.reload();
  }
});

window.addEventListener("online", () => {
  if (connection) connection.textContent = "Network detected. Reconnect and sync when ready.";
});
window.addEventListener("offline", () => {
  if (connection) connection.textContent = "No network connection. Saved work remains on this device.";
});

if (connection) {
  connection.textContent = navigator.onLine
    ? "Offline workspace available"
    : "No network connection";
}

if (!root || !app || !workspace || !workspace.recentIds.some((id) => workspace.boardsById[id])) {
  if (root) {
    root.innerHTML = `
      <section class="offline-intro">
        <h1>No saved workspace yet</h1>
        <p>Connect to the internet, sign in, and open a board once. Astute can then keep that workspace available on this device.</p>
      </section>
      <div class="notice">Offline sign-in cannot verify a new session. Your existing account and server data are not changed.</div>
      <button class="primary" type="button" id="offline-sync-now">Try connecting to Astute</button>
      <p id="data-offline-status" data-offline-status role="status" aria-live="polite"></p>`;
    root.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest("#offline-sync-now")) {
        void reconnectAndSync();
      }
    });
  }
} else {
  state.selfId = workspace.userId;
  app.dataset.userId = String(workspace.userId);
  state.boards = workspace.boards;
  state.workspaces = workspace.workspaces;
  const activeId =
    workspace.activeBoardId && workspace.boardsById[workspace.activeBoardId]
      ? workspace.activeBoardId
      : workspace.recentIds[0];
  state.board = workspace.boardsById[activeId] ?? null;
  state.activeBoardId = state.board?.id ?? null;
  render();
}
