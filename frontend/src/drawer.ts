import { api } from "./api";
import { PRIORITY_LABEL, RECURRENCE_LABEL, updateCardElement } from "./cardView";
import { assigneePickerHTML, labelPickerHTML, stageForTitle } from "./chips";
import { mountComments } from "./comments";
import {
  applyItemPriority,
  applyItemSnapshot,
  applyMoveLocal,
  findCard,
  insertServerItem,
  locateItem,
  moveItemLocal,
  recomputeOpenCounts,
  removeItemLocal,
  requestRender,
  restoreItemLocal,
} from "./controller";
import {
  $,
  $$,
  ICONS,
  avatarHTML,
  esc,
  fmtDay,
  isoInDays,
  isoToday,
  showError,
  toast,
  trapFocus,
} from "./dom";
import { bindDrawerPickers } from "./features";
import { featureOn } from "./flags";
import { state } from "./state";
import {
  COLUMN_COLORS,
  normalizeAccentColor,
  Priority,
  Recurrence,
  TodoItem,
} from "./types";

let lastFocused: HTMLElement | null = null;
let focusSubtaskInput = false;

const MAX_NOTES_LENGTH = 10000;
const NOTES_DEBOUNCE_MS = 650;
const CUSTOM_TASK_COLOR_DEFAULT = "#5B8DEF";

interface PrioritySync {
  desired: Priority;
  confirmed: Priority;
  saving: boolean;
}

// One coalescing queue per item: rapid taps always show immediately and only
// the latest desired value is sent; older in-flight results never win.
const prioritySync = new Map<string, PrioritySync>();

interface TaskColorSync {
  desired: string;
  confirmed: string;
  saving: boolean;
}

const taskColorSync = new Map<string, TaskColorSync>();

interface NotesSync {
  desired: string;
  confirmed: string;
  saving: boolean;
  timer: number | undefined;
}

// Notes are debounced per card. The same coalescing rules as priority apply:
// the latest text always wins, and a failed save rolls back to the last
// server-confirmed value.
const notesSync = new Map<string, NotesSync>();
let notesUiItemId: string | null = null;
let notesExpanded = false;

function statusLabel(item: TodoItem, editable: boolean): string {
  if (item.is_done && item.completed_at) {
    return `Completed ${fmtDay(item.completed_at.slice(0, 10))}`;
  }
  return editable ? "Changes save automatically" : "View only";
}

function taskColorPickerHTML(value: string, editable: boolean): string {
  const selected = normalizeAccentColor(value);
  return COLUMN_COLORS.map((preset) => {
    const isSelected = preset.value === selected;
    const label =
      preset.value === "" ? tHTML`No task color` : tHTML`${preset.name} task color`;
    const noColorMark =
      preset.value === ""
        ? tHTML`<span class="column-color-none" aria-hidden="true"></span>`
        : "";
    return `<button type="button" class="task-color-dot${preset.value === "" ? " is-none" : ""}${isSelected ? " is-selected" : ""}" style="--dot-color:${esc(preset.value || "transparent")}" data-task-color="${esc(preset.value)}" data-color-label="${esc(label)}" aria-label="${esc(isSelected ? tHTML`${label}, selected` : label)}" aria-pressed="${isSelected}" title="${esc(label)}" ${editable ? "" : "disabled"}>${noColorMark}</button>`;
  }).join("") + taskCustomColorHTML(selected, editable);
}

function taskCustomColorHTML(selected: string, editable: boolean): string {
  const isCustomSelected =
    Boolean(selected) && !COLUMN_COLORS.some((preset) => preset.value === selected);
  const value = selected || CUSTOM_TASK_COLOR_DEFAULT;
  const label = isCustomSelected
    ? tHTML`Custom task color ${selected}, selected`
    : tHTML`Custom task color`;
  return `<input type="color" class="task-color-dot is-custom${isCustomSelected ? " is-selected" : ""}" style="--dot-color:${esc(value)}" data-custom-task-color value="${esc(value.toLowerCase())}" aria-label="${esc(label)}" title="${esc(label)}" ${editable ? "" : "disabled"}>`;
}

// Folds a server snapshot into state without clobbering optimistic priority,
// color or notes edits that are still queued/saving for the same item.
function applyServerSnapshot(server: TodoItem): void {
  const pending = prioritySync.get(server.id);
  const pendingColor = taskColorSync.get(server.id);
  const pendingNotes = notesSync.get(server.id);
  const found = applyItemSnapshot(server);
  if (found && pending) {
    found.item.priority = pending.desired;
    found.item.priority_label = PRIORITY_LABEL[pending.desired];
  }
  if (found && pendingColor) {
    found.item.color = pendingColor.desired;
  }
  if (found && pendingNotes) {
    found.item.notes = pendingNotes.desired;
  }
}

function paintCardNotes(itemId: string): void {
  const found = locateItem(itemId);
  if (found) updateCardElement(found.item, found.list.can_edit, found.list.id);
}

function paintNotesCount(itemId: string): void {
  if (state.openCardId !== itemId) return;
  const item = locateItem(itemId)?.item;
  const count = $("#notes-count");
  if (!item || !count) return;
  const length = item.notes.length;
  count.textContent = tHTML`${length.toLocaleString()}/${MAX_NOTES_LENGTH.toLocaleString()}`;
  count.classList.toggle("is-near", length >= MAX_NOTES_LENGTH - 500);
}

function setNotesStatus(itemId: string, text: string, saved = false): void {
  if (state.openCardId !== itemId) return;
  const status = $("#notes-status");
  if (!status) return;
  status.textContent = text;
  if (saved) {
    status.dataset.saved = "1";
  } else {
    delete status.dataset.saved;
  }
}

function flushNotesNow(itemId: string | null): void {
  if (!itemId) return;
  const sync = notesSync.get(itemId);
  if (!sync) return;
  if (sync.timer !== undefined) {
    window.clearTimeout(sync.timer);
    sync.timer = undefined;
  }
  if (sync.saving) return;
  if (sync.desired === sync.confirmed) {
    notesSync.delete(itemId);
    return;
  }
  void flushNotes(itemId, sync);
}

function cancelNotes(itemId: string): void {
  const sync = notesSync.get(itemId);
  if (!sync) return;
  if (sync.timer !== undefined) window.clearTimeout(sync.timer);
  notesSync.delete(itemId);
}

async function flushNotes(itemId: string, sync: NotesSync): Promise<void> {
  if (sync.timer !== undefined) {
    window.clearTimeout(sync.timer);
    sync.timer = undefined;
  }
  if (sync.saving) return;
  if (sync.desired === sync.confirmed) {
    if (notesSync.get(itemId) === sync) notesSync.delete(itemId);
    setNotesStatus(itemId, "");
    return;
  }
  sync.saving = true;
  while (true) {
    const target = sync.desired;
    if (target === sync.confirmed) {
      if (notesSync.get(itemId) === sync) notesSync.delete(itemId);
      setNotesStatus(itemId, "");
      break;
    }
    try {
      const result = await api.updateItem(itemId, { notes: target });
      const serverNotes = result.item.notes ?? "";
      sync.confirmed = serverNotes;
      if (sync.desired === target) {
        if (notesSync.get(itemId) === sync) notesSync.delete(itemId);
        applyServerSnapshot(result.item);
        if (state.openCardId === itemId) {
          const textarea = $("#card-notes") as HTMLTextAreaElement | null;
          // The server may normalize whitespace-only notes or line endings;
          // mirror that back into the open field when nothing newer is queued.
          if (textarea && textarea.value !== serverNotes) textarea.value = serverNotes;
        }
        paintCardNotes(itemId);
        paintNotesCount(itemId);
        setNotesStatus(itemId, "Saved", true);
        break;
      }
      // The user typed again while this request was in flight; loop and send
      // the newer desired value without touching state yet.
    } catch (error: unknown) {
      if (sync.desired === target) {
        if (notesSync.get(itemId) === sync) notesSync.delete(itemId);
        const located = locateItem(itemId);
        if (located) located.item.notes = sync.confirmed;
        if (state.openCardId === itemId) {
          const textarea = $("#card-notes") as HTMLTextAreaElement | null;
          if (textarea) textarea.value = sync.confirmed;
        }
        paintCardNotes(itemId);
        paintNotesCount(itemId);
        setNotesStatus(itemId, "");
        showError(error);
        break;
      }
    }
  }
  sync.saving = false;
}

function paintPriority(itemId: string, priority: Priority): void {
  const found = locateItem(itemId);
  if (found) {
    if (state.sort === "priority") {
      requestRender("board");
    } else {
      updateCardElement(found.item, found.list.can_edit, found.list.id);
    }
  }
  if (state.openCardId !== itemId) return;
  const content = $("#drawer-content");
  if (!content) return;
  $$<HTMLButtonElement>("[data-card-priority]", content).forEach((button) => {
    const value = Number(button.dataset.cardPriority);
    button.setAttribute("aria-pressed", String(value === priority));
  });
  const metaPill = content.querySelector<HTMLElement>("#drawer-meta-priority");
  const metaText = content.querySelector<HTMLElement>("#drawer-meta-priority-text");
  if (metaPill) metaPill.dataset.priority = String(priority);
  if (metaText) metaText.textContent = tHTML`${PRIORITY_LABEL[priority]} priority`;
}

function paintTaskColor(itemId: string, color: string): void {
  const safe = normalizeAccentColor(color);
  const found = locateItem(itemId);
  if (found) {
    updateCardElement(found.item, found.list.can_edit, found.list.id);
  }
  if (state.openCardId !== itemId) return;
  const content = $("#drawer-content");
  if (!content) return;
  $$<HTMLButtonElement>("[data-task-color]", content).forEach((button) => {
    const isSelected = (button.dataset.taskColor ?? "") === safe;
    button.classList.toggle("is-selected", isSelected);
    button.setAttribute("aria-pressed", String(isSelected));
    const label = button.dataset.colorLabel || button.getAttribute("aria-label") || "";
    button.setAttribute("aria-label", isSelected ? tHTML`${label}, selected` : label);
  });
  const custom = content.querySelector<HTMLInputElement>("[data-custom-task-color]");
  if (custom) {
    const value = safe || CUSTOM_TASK_COLOR_DEFAULT;
    const isCustomSelected =
      Boolean(safe) && !COLUMN_COLORS.some((preset) => preset.value === safe);
    custom.value = value.toLowerCase();
    custom.style.setProperty("--dot-color", value);
    custom.classList.toggle("is-selected", isCustomSelected);
    custom.setAttribute(
      "aria-label",
      isCustomSelected
        ? tHTML`Custom task color ${safe}, selected`
        : tHTML`Custom task color`
    );
    custom.title = isCustomSelected
      ? tHTML`Custom task color ${safe}, selected`
      : tHTML`Custom task color`;
  }
}

function queueTaskColor(itemId: string, color: string): void {
  const located = locateItem(itemId);
  if (!located) return;
  const next = normalizeAccentColor(color);
  let sync = taskColorSync.get(itemId);
  if (sync?.desired === next || (!sync && normalizeAccentColor(located.item.color) === next)) {
    return;
  }
  const previous = normalizeAccentColor(located.item.color);
  located.item.color = next;
  paintTaskColor(itemId, next);

  if (!sync) {
    sync = { desired: next, confirmed: previous, saving: false };
    taskColorSync.set(itemId, sync);
  } else {
    sync.desired = next;
  }
  if (!sync.saving) void flushTaskColor(itemId, sync);
}

async function flushTaskColor(itemId: string, sync: TaskColorSync): Promise<void> {
  sync.saving = true;
  while (true) {
    const target = sync.desired;
    if (target === sync.confirmed) {
      taskColorSync.delete(itemId);
      break;
    }
    try {
      const result = await api.updateItem(itemId, { color: target });
      sync.confirmed = normalizeAccentColor(result.item.color);
      if (sync.desired === target) {
        taskColorSync.delete(itemId);
        const located = locateItem(itemId);
        if (located) located.item.color = sync.confirmed;
        paintTaskColor(itemId, sync.confirmed);
        break;
      }
    } catch (error: unknown) {
      if (sync.desired === target) {
        taskColorSync.delete(itemId);
        const located = locateItem(itemId);
        if (located) located.item.color = sync.confirmed;
        paintTaskColor(itemId, sync.confirmed);
        showError(error);
        break;
      }
    }
  }
  sync.saving = false;
}

function paintApproval(itemId: string, status: string): void {
  if (state.openCardId !== itemId) return;
  const content = $("#drawer-content");
  if (!content) return;
  $$<HTMLButtonElement>("[data-approval-status]", content).forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.approvalStatus === status)
    );
  });
  const current = content.querySelector<HTMLElement>("[data-approval-current]");
  if (current) {
    current.textContent =
      status === "approved"
        ? "Approved"
        : status === "pending"
          ? "Awaiting approval"
          : "Not submitted for approval";
  }
}

function paintListPill(
  pill: HTMLElement | null,
  list: { title: string; color?: string } | undefined
): void {
  if (!pill || !list) return;
  pill.textContent = list.title;
  const stage = stageForTitle(list.title);
  pill.classList.toggle("has-color", Boolean(list.color));
  if (!list.color && stage) pill.dataset.stage = stage;
  else delete pill.dataset.stage;
  if (list.color) pill.style.setProperty("--column-color", list.color);
  else pill.style.removeProperty("--column-color");
}

function paintDueState(input: HTMLInputElement | null, value: string, isDone: boolean): void {
  if (!input) return;
  const today = isoToday();
  const overdue = Boolean(value) && !isDone && value < today;
  const isToday = Boolean(value) && !isDone && value === today;
  input.classList.toggle("is-overdue", overdue);
  input.classList.toggle("is-today", isToday);

  const metaPill = document.getElementById("drawer-meta-due");
  const metaText = document.getElementById("drawer-meta-due-text");
  if (metaText) metaText.textContent = value ? tHTML`Due ${fmtDay(value)}` : "No due date";
  if (metaPill) {
    metaPill.classList.toggle("is-overdue", overdue);
    metaPill.classList.toggle("is-today", isToday);
  }

  const helper =
    input.closest(".field-group")?.querySelector<HTMLElement>(".due-state") ??
    document.querySelector<HTMLElement>("#drawer-due-state");
  if (!helper) return;
  if (!value || isDone) {
    delete helper.dataset.state;
    helper.textContent = "";
    return;
  }
  if (overdue) {
    helper.dataset.state = "overdue";
    helper.textContent = tHTML`Overdue. Was due ${fmtDay(value)}.`;
  } else if (isToday) {
    helper.dataset.state = "today";
    helper.textContent = "Due today.";
  } else {
    helper.dataset.state = "upcoming";
    helper.textContent = tHTML`Due ${fmtDay(value)}.`;
  }
}

function queuePriority(itemId: string, priority: Priority): void {
  const located = locateItem(itemId);
  if (!located) return;
  const previous = located.item.priority;
  // Update state + UI synchronously, before any network work starts.
  applyItemPriority(itemId, priority);
  paintPriority(itemId, priority);

  let sync = prioritySync.get(itemId);
  if (!sync) {
    sync = { desired: priority, confirmed: previous, saving: false };
    prioritySync.set(itemId, sync);
  } else {
    sync.desired = priority;
  }
  if (!sync.saving) void flushPriority(itemId, sync);
}

async function flushPriority(itemId: string, sync: PrioritySync): Promise<void> {
  sync.saving = true;
  while (true) {
    const target = sync.desired;
    try {
      const result = await api.updateItem(itemId, { priority: target });
      sync.confirmed = result.item.priority;
      if (sync.desired === target) {
        prioritySync.delete(itemId);
        // Priority PATCH only touches priority; don't overwrite newer fields.
        applyItemPriority(itemId, result.item.priority);
        break;
      }
    } catch (error: unknown) {
      if (sync.desired === target) {
        prioritySync.delete(itemId);
        // Roll back only when the failed value is still the one on screen.
        applyItemPriority(itemId, sync.confirmed);
        paintPriority(itemId, sync.confirmed);
        showError(error);
        break;
      }
    }
  }
  sync.saving = false;
}

function growTextarea(el: HTMLTextAreaElement, min = 42): void {
  el.style.height = "auto";
  el.style.height = tHTML`${Math.max(el.scrollHeight, min)}px`;
}

/** Shrinks oversized photos client-side; the server re-validates regardless. */
async function prepareCoverFile(file: File): Promise<File> {
  const MAX_DIM = 1600;
  if (file.size <= 4 * 1024 * 1024 || typeof createImageBitmap !== "function") {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85)
    );
    return blob ? new File([blob], "card-cover.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

function drawerOpen(): boolean {
  return $("#card-drawer")?.classList.contains("open") ?? false;
}

export function closeDrawer(restoreFocus = true): void {
  flushNotesNow(state.openCardId);
  const closingCardId = state.openCardId;
  const drawer = $("#card-drawer");
  drawer?.classList.remove("open");
  drawer?.setAttribute("aria-hidden", "true");
  $("#drawer-overlay")?.classList.remove("open");
  state.openCardId = null;
  if (restoreFocus && lastFocused && document.contains(lastFocused)) {
    lastFocused.focus({ preventScroll: true });
  } else if (restoreFocus && closingCardId) {
    // The board repainted the originating card while the drawer was open
    // (e.g. a priority change), disconnecting the stored element. Fall
    // back to the current card node for this card.
    document
      .querySelector<HTMLElement>(tHTML`.card[data-card-id="${closingCardId}"]`)
      ?.focus({ preventScroll: true });
  }
  lastFocused = null;
}

export function openCard(itemId: string): void {
  const found = findCard(itemId);
  if (!found) {
    toast("That card is no longer available.", undefined, true);
    return;
  }
  if (state.openCardId && state.openCardId !== found.item.id) {
    flushNotesNow(state.openCardId);
  }
  if (!drawerOpen() || notesUiItemId !== found.item.id) {
    notesUiItemId = found.item.id;
    // Phones start collapsed for empty notes and expanded when notes exist.
    notesExpanded = Boolean(found.item.notes.trim());
  }
  lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  state.openCardId = found.item.id;
  renderDrawer();
  const drawer = $("#card-drawer");
  drawer?.classList.add("open");
  drawer?.setAttribute("aria-hidden", "false");
  $("#drawer-overlay")?.classList.add("open");

  window.requestAnimationFrame(() => {
    const title = $("#card-title-input") as HTMLTextAreaElement | null;
    if (!title) return;
    growTextarea(title);
    // On touch devices, focusing the title would summon the keyboard and hide
    // the card the moment it opens. Desktop keeps the original quick-edit flow.
    if (window.matchMedia("(pointer: coarse)").matches) return;
    const focusTitle = (): void => {
      if (state.openCardId !== itemId || !drawerOpen()) return;
      if (document.activeElement === title) return;
      title.focus();
      if (document.activeElement === title) {
        title.setSelectionRange(title.value.length, title.value.length);
      }
    };
    focusTitle();
    // The drawer's visibility transition can still be settling on the
    // first frame, where focus() silently does not stick (verified in
    // the Phase 5 focus probe); retry once shortly after.
    window.setTimeout(focusTitle, 80);
  });
}

export function initDrawer(): void {
  $("#drawer-overlay")?.addEventListener("click", () => closeDrawer());
  // Keep Tab cycling inside the open task detail drawer (aria-modal); confirmation
  // dialogs opened from inside own the trap while they are up.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    if (document.querySelector(".modal.open")) return;
    const drawer = $("#card-drawer");
    if (drawer?.classList.contains("open")) trapFocus(event, drawer);
  });
}

export function renderDrawer(): void {
  const content = $("#drawer-content");
  if (!content) return;

  const found = state.openCardId ? findCard(state.openCardId) : null;
  if (!found) {
    if (drawerOpen()) closeDrawer(false);
    return;
  }

  const { list, item } = found;
  const board = state.board;
  const editable = list.can_edit;
  const targetLists = (board?.lists ?? []).filter((entry) => entry.can_edit);
  const subtaskDone = item.subtasks.filter((subtask) => subtask.is_done).length;
  const subtaskTotal = item.subtasks.length;
  const subtaskPct = subtaskTotal ? Math.round((subtaskDone / subtaskTotal) * 100) : 0;
  const scroll = content.querySelector<HTMLElement>(".drawer-scroll");
  const scrollTop = drawerOpen() && scroll ? scroll.scrollTop : 0;

  const repeatOptions = (["none", "daily", "weekly", "monthly"] as Recurrence[])
    .map(
      (value) =>
        tHTML`<option value="${value}" ${
          item.recurrence === value ? "selected" : ""
        }>${RECURRENCE_LABEL[value]}</option>`
    )
    .join("");

  const subtasks = item.subtasks.length
    ? item.subtasks
        .map(
          (subtask) => tHTML`<li class="subtask-row ${subtask.is_done ? "is-done" : ""}">
            <label class="check-toggle">
              <input type="checkbox" data-subtask-toggle="${esc(subtask.id)}" ${
                subtask.is_done ? "checked" : ""
              } aria-label="${esc(subtask.text)}" ${editable ? "" : "disabled"} />
              <span>${esc(subtask.text)}</span>
            </label>
            ${
              editable
                ? tHTML`<button class="subtask-del" type="button" data-subtask-delete="${esc(
                    subtask.id
                  )}" aria-label="Delete subtask ${esc(subtask.text)}">${ICONS.close}</button>`
                : ""
            }
          </li>`
        )
        .join("")
    : tHTML`<li class="subtask-empty">${
        editable ? "Break this card into small, checkable pieces." : "No subtasks."
      }</li>`;

  const completedLabel = statusLabel(item, editable);
  // Current-list pill context (stage tint for recognised stage titles,
  // saved user colour when customised) and due-state tint class.
  const stage = stageForTitle(list.title);
  const dueStateClass = !item.due_date || item.is_done
    ? ""
    : item.due_date < isoToday()
      ? " is-overdue"
      : item.due_date === isoToday()
        ? " is-today"
        : "";
  const notes = item.notes ?? "";
  const hasNotes = notes.trim().length > 0;
  const showNotesSection = editable || hasNotes;
  const labelIds = (item.labels ?? []).map((label) => label.id);
  const assigneeIds = (item.assignees ?? []).map((assignee) => assignee.id);
  // Read-only summary pills in the main column (the sidebar controls stay
  // authoritative); kept in sync by paintPriority/paintDueState/the repeat
  // handler and paintDrawerPickerInputs for assignees.
  const metaAssignees = item.assignees ?? [];
  const metaAssigneesHTML = metaAssignees.length
    ? metaAssignees
        .slice(0, 3)
        .map((assignee) =>
          avatarHTML(assignee, {
            className: "avatar drawer-meta-avatar",
            ariaLabel: tHTML`Assigned to ${assignee.name || assignee.email}`,
          })
        )
        .join("") +
      (metaAssignees.length > 3
        ? tHTML`<span class="avatar drawer-meta-avatar avatar-more" aria-hidden="true">+${metaAssignees.length - 3}</span>`
        : "")
    : tHTML`<span class="drawer-meta-empty">Unassigned</span>`;
  const metaDueText = item.due_date ? tHTML`Due ${fmtDay(item.due_date.slice(0, 10))}` : "No due date";
  const metaRepeatText =
    item.recurrence && item.recurrence !== "none"
      ? RECURRENCE_LABEL[item.recurrence]
      : "No repeat";
  const notesStatus = notesSync.has(item.id) ? "Saving…" : "";
  if (notesUiItemId !== item.id) {
    notesUiItemId = item.id;
    notesExpanded = hasNotes;
  }

  // Rebuilding the drawer replaces every node, which drops keyboard focus
  // to <body> on any re-render (autosave echoes, sync refreshes). When the
  // drawer is already open and focus is inside it, remember the control
  // (by id, else by its data attribute) and restore it after the rebuild.
  const activeBefore =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let focusRestore: { selector: string; start: number | null; end: number | null } | null =
    null;
  if (drawerOpen() && activeBefore && content.contains(activeBefore)) {
    let selector: string | null = null;
    if (activeBefore.id) {
      selector = tHTML`[id="${activeBefore.id}"]`;
    } else {
      // Match on every data attribute so similarly-shaped controls (e.g.
      // per-comment action buttons) restore to the same element, not the
      // first one in the drawer.
      const parts = Object.entries(activeBefore.dataset).map(([key, value]) => {
        const attr = tHTML`data-${key.replace(/[A-Z]/g, (ch) => tHTML`-${ch.toLowerCase()}`)}`;
        return value ? tHTML`[${attr}="${value}"]` : tHTML`[${attr}]`;
      });
      if (parts.length) selector = parts.join("");
    }
    if (selector) {
      const start =
        activeBefore instanceof HTMLInputElement ||
        activeBefore instanceof HTMLTextAreaElement
          ? activeBefore.selectionStart
          : null;
      const end =
        activeBefore instanceof HTMLInputElement ||
        activeBefore instanceof HTMLTextAreaElement
          ? activeBefore.selectionEnd
          : null;
      focusRestore = { selector, start, end };
    }
  }

  content.innerHTML = tHTML`
    <div class="drawer-head">
        <span class="drawer-head-icon" aria-hidden="true">${ICONS.check}</span>
        <div class="drawer-head-text">
          <span class="drawer-head-title" id="drawer-title-label" data-last-value="${esc(item.text)}">${esc(item.text)}</span>
          <span class="drawer-head-sub">Card in <strong class="drawer-list-pill${list.color ? " has-color" : ""}"${!list.color && stage ? tHTML` data-stage="${stage}"` : ""}${list.color ? tHTML` style="--column-color:${esc(list.color)}"` : ""}>${esc(list.title)}</strong>${item.creator ? tHTML`<span class="drawer-head-creator">Created by ${esc(item.creator.name || item.creator.email)}</span>` : ""}</span>
        </div>
        <button class="icon-btn drawer-close-btn" type="button" data-close-drawer aria-label="Close card">${ICONS.close}</button>
      </div>

      <div class="drawer-scroll">
      <div class="drawer-layout">
      <div class="drawer-main">
      <div class="drawer-title-row">
        <label class="check-toggle drawer-done-toggle">
          <input type="checkbox" id="drawer-done" aria-label="Mark complete" ${item.is_done ? "checked" : ""} ${
            editable ? "" : "disabled"
          } />
          <span class="sr-only">Mark complete</span>
        </label>
        <textarea class="drawer-title" id="card-title-input" rows="1" aria-label="Card title" ${
          editable ? "" : "readonly"
        }>${esc(item.text)}</textarea>
      </div>
      <div class="drawer-statusline">
        <span class="drawer-updated">${esc(completedLabel)}</span>
      </div>

      <div class="drawer-meta-row" aria-hidden="true">
        <span class="drawer-meta-pill" id="drawer-meta-priority" data-priority="${item.priority}">${ICONS.flag}<span id="drawer-meta-priority-text">${esc(PRIORITY_LABEL[item.priority])} priority</span></span>
        <span class="drawer-meta-pill${dueStateClass}" id="drawer-meta-due">${ICONS.calendar}<span id="drawer-meta-due-text">${esc(metaDueText)}</span></span>
        <span class="drawer-meta-pill" id="drawer-meta-repeat">${ICONS.repeat}<span id="drawer-meta-repeat-text">${esc(metaRepeatText)}</span></span>
        <span class="drawer-meta-pill" id="drawer-meta-assignees">${metaAssigneesHTML}</span>
      </div>

      <section class="drawer-section task-color-section" aria-labelledby="drawer-task-color-label">
        <div class="drawer-section-head">
          <h3 id="drawer-task-color-label">Task color</h3>
        </div>
        <div class="task-color-dots" role="group" aria-labelledby="drawer-task-color-label">
          ${taskColorPickerHTML(item.color ?? "", editable)}
        </div>
      </section>

      ${
        showNotesSection
          ? tHTML`<div class="drawer-section notes-section">
               <div class="drawer-section-head notes-head">
                 <h3 id="notes-label"><span class="drawer-section-icon" aria-hidden="true">${ICONS.note}</span>Description</h3>
                 <div class="notes-head-actions">
                   <span class="notes-status" id="notes-status" role="status" aria-live="polite">${esc(
                     notesStatus
                   )}</span>
                   <button type="button" class="notes-toggle" data-notes-toggle aria-expanded="${notesExpanded}" aria-controls="notes-panel">${
                     notesExpanded ? "Hide description" : "Show description"
                   }</button>
                 </div>
               </div>
               <div class="notes-panel ${notesExpanded ? "" : "is-collapsed"}" id="notes-panel">
                 <textarea class="field-control notes-input" id="card-notes" rows="4" maxlength="${MAX_NOTES_LENGTH}" placeholder="Add a description (optional)..." aria-labelledby="notes-label" aria-describedby="notes-hint notes-count" ${
                   editable ? "" : "readonly"
                 }>${esc(notes)}</textarea>
                 <div class="notes-meta">
                   <span class="notes-hint" id="notes-hint">${
                     editable
                       ? "Plain text. Line breaks are kept; notes save with the card."
                       : "View only"
                   }</span>
                   <span class="notes-count" id="notes-count">${notes.length.toLocaleString()}/${MAX_NOTES_LENGTH.toLocaleString()}</span>
                 </div>
               </div>
             </div>`
          : ""
      }

      <div class="drawer-section drawer-labels-section">
        <div class="drawer-section-head">
          <h3 id="drawer-label-picker-label"><span class="drawer-section-icon" aria-hidden="true">${ICONS.tag}</span>Labels</h3>
        </div>
        <div class="field-group full drawer-picker" id="drawer-label-picker" role="group" aria-labelledby="drawer-label-picker-label">
          ${labelPickerHTML(board?.labels, labelIds, editable)}
        </div>
      </div>

      ${
        editable || item.cover_url
          ? tHTML`<div class="drawer-section">
          <div class="drawer-section-head">
            <h3 id="drawer-cover-label"><span class="drawer-section-icon" aria-hidden="true">${ICONS.image}</span>Cover image</h3>
          </div>
          ${
            item.cover_url
              ? tHTML`<img class="drawer-cover-preview" src="${esc(
                  item.cover_url
                )}" alt="Card cover image" loading="lazy" onerror="this.remove()">`
              : ""
          }
          ${
            editable
              ? tHTML`<div class="drawer-cover-actions">
          <label class="btn btn-line btn-sm drawer-cover-upload">${
            item.cover_url ? "Replace image" : "Add image"
          }<input type="file" id="drawer-cover-input" class="sr-only" accept="image/jpeg,image/png,image/webp" aria-labelledby="drawer-cover-label" /></label>
          ${
            item.cover_url
              ? tHTML`<button type="button" class="btn-text" data-cover-remove>Remove</button>`
              : ""
          }
        </div>
        <span class="field-hint">JPEG, PNG or WebP up to 10 MB. Large photos shrink automatically.</span>`
              : ""
          }
        </div>`
          : ""
      }

      <div class="drawer-section">
        <div class="drawer-section-head">
          <h3 id="subtask-label"><span class="drawer-section-icon" aria-hidden="true">${ICONS.subtasks}</span>Subtasks</h3>
          <span class="subtask-count" id="subtask-count">${subtaskDone}/${subtaskTotal}</span>
        </div>
        <div class="subtask-meter" aria-hidden="true"><i id="subtask-meter" style="width:${subtaskPct}%"></i></div>
        <ul class="subtask-list" aria-labelledby="subtask-label">${subtasks}</ul>
        ${
          editable
            ? tHTML`<form class="subtask-form" id="subtask-form">
                 <label class="sr-only" for="new-subtask">New subtask</label>
                 <input class="field-control" id="new-subtask" maxlength="120" placeholder="Add a subtask" required />
                 <button class="btn btn-line btn-sm" type="submit">Add</button>
               </form>`
            : ""
        }
      </div>

      ${
        featureOn("comments")
          ? tHTML`<section class="drawer-section comments-section" id="comments-section" aria-labelledby="comments-label">
               <div class="drawer-section-head">
                 <h2 id="comments-label"><span class="drawer-section-icon" aria-hidden="true">${ICONS.comment}</span>Comments</h2>
                 <span class="comments-count" id="comments-count"></span>
               </div>
               <ul class="comments-list" id="comments-list" aria-live="polite"></ul>
               <div class="comments-composer" id="comments-composer-slot"></div>
             </section>`
          : ""
      }
      </div>

      <aside class="drawer-props">
        ${
          board?.preset_type === "team" && board?.review_enabled && !item.parent_id
            ? tHTML`<section class="drawer-prop field-group" aria-labelledby="drawer-approval-label">
          <span class="drawer-prop-label field-label" id="drawer-approval-label"><span class="drawer-prop-icon" aria-hidden="true">${ICONS.check}</span>Approval</span>
          <span class="field-hint" data-approval-current>${
            item.approval_status === "approved"
              ? tHTML`Approved${
                  item.approval_by
                    ? tHTML` by ${esc(item.approval_by.name || item.approval_by.email)}`
                    : ""
                }`
              : item.approval_status === "pending"
                ? "Awaiting approval"
                : "Not submitted for approval"
          }</span>
          <div class="seg" role="group" aria-label="Set approval status">
            <button type="button" data-approval-status="pending" aria-pressed="${
              item.approval_status === "pending"
            }" ${editable ? "" : "disabled"}>Awaiting approval</button>
            <button type="button" data-approval-status="approved" aria-pressed="${
              item.approval_status === "approved"
            }" ${editable ? "" : "disabled"}>Approve</button>
            <button type="button" data-approval-status="none" aria-pressed="${
              !item.approval_status || item.approval_status === "none"
            }" ${editable ? "" : "disabled"}>Clear</button>
          </div>
        </section>`
            : ""
        }

        <section class="drawer-prop" aria-labelledby="drawer-board-label">
          <span class="drawer-prop-label field-label" id="drawer-board-label"><span class="drawer-prop-icon" aria-hidden="true">${ICONS.board}</span>Board</span>
          <div class="drawer-prop-control drawer-board-name" title="${esc(board?.name || "")}">${esc(board?.name || "-")}</div>
        </section>

        <section class="drawer-prop" aria-labelledby="drawer-assignee-picker-label">
          <span class="drawer-prop-label field-label" id="drawer-assignee-picker-label"><span class="drawer-prop-icon" aria-hidden="true">${ICONS.users}</span>Assignee(s)</span>
          <div class="field-group full drawer-picker" id="drawer-assignee-picker" role="group" aria-labelledby="drawer-assignee-picker-label">
            ${assigneePickerHTML(board?.members, assigneeIds, editable)}
          </div>
        </section>

        <section class="drawer-prop" aria-labelledby="priority-label">
          <span class="drawer-prop-label field-label" id="priority-label"><span class="drawer-prop-icon" aria-hidden="true">${ICONS.flag}</span>Priority</span>
          <div class="seg" role="group" aria-labelledby="priority-label">
            ${[1, 2, 3]
              .map(
                (value) =>
                  tHTML`<button type="button" data-card-priority="${value}" aria-pressed="${
                    item.priority === value
                  }" ${editable ? "" : "disabled"}>${PRIORITY_LABEL[value]}</button>`
              )
              .join("")}
          </div>
        </section>

        <section class="drawer-prop field-group" aria-labelledby="drawer-due-label">
          <label class="drawer-prop-label field-label" id="drawer-due-label" for="drawer-due"><span class="drawer-prop-icon" aria-hidden="true">${ICONS.calendar}</span>Due date</label>
          <input class="field-control${dueStateClass}" id="drawer-due" type="date" value="${esc(
            item.due_date || ""
          )}" ${editable ? "" : "disabled"} />
          <p class="due-state" id="drawer-due-state" aria-live="polite"></p>
          ${
            editable
              ? tHTML`<div class="due-quick">
                   <button type="button" data-due-quick="0">Today</button>
                   <button type="button" data-due-quick="1">Tomorrow</button>
                   <button type="button" data-due-quick="clear">Clear date</button>
                 </div>`
              : ""
          }
        </section>

        <section class="drawer-prop" aria-labelledby="drawer-repeat-label">
          <label class="drawer-prop-label field-label" id="drawer-repeat-label" for="drawer-repeat"><span class="drawer-prop-icon" aria-hidden="true">${ICONS.repeat}</span>Repeat</label>
          <select class="field-control" id="drawer-repeat" ${editable ? "" : "disabled"}>
            ${repeatOptions}
          </select>
        </section>

        <section class="drawer-prop field-group drawer-list-group" aria-labelledby="drawer-list-label">
          <label class="drawer-prop-label field-label" id="drawer-list-label" for="drawer-list"><span class="drawer-prop-icon" aria-hidden="true">${ICONS.list}</span>Move to list</label>
          <select class="field-control" id="drawer-list" ${
            targetLists.length < 2 || !editable ? "disabled" : ""
          }>
            ${targetLists
              .map(
                (entry) =>
                  tHTML`<option value="${esc(entry.id)}" ${
                    entry.id === list.id ? "selected" : ""
                  }>${esc(entry.title)}</option>`
              )
              .join("")}
          </select>
          ${
            !editable
              ? ""
              : tHTML`<p class="drawer-move-hint">${
                  targetLists.length >= 2
                    ? "Pick a list to move this card, or press and hold it on the board to drag."
                    : "This is the only list you can edit on this board."
                }</p>`
          }
        </section>

        <section class="drawer-prop move-quick-group" aria-labelledby="move-quick-label">
          <span class="drawer-prop-label field-label" id="move-quick-label"><span class="drawer-prop-icon" aria-hidden="true">${ICONS.bolt}</span>Move quickly</span>
          <span class="field-control move-quick-hint drawer-move-quick-box">${
            editable ? "Ctrl ← / → on a focused card" : "View only"
          }</span>
        </section>

        ${
          item.creator
            ? tHTML`<section class="drawer-prop" aria-labelledby="drawer-creator-label">
          <span class="drawer-prop-label field-label" id="drawer-creator-label"><span class="drawer-prop-icon" aria-hidden="true">${ICONS.user}</span>Created by</span>
          <span class="drawer-creator">${avatarHTML(item.creator, {
            ariaLabel: tHTML`Created by ${item.creator.name || item.creator.email}`,
          })}<span>${esc(item.creator.name || item.creator.email)}${
                item.created_at ? tHTML`, ${esc(fmtDay(item.created_at.slice(0, 10)))}` : ""
              }</span></span>
        </section>`
            : ""
        }
      </aside>
      </div>

      <div class="drawer-foot">
        ${
          editable
            ? tHTML`<button class="btn-text danger-text" type="button" data-delete-card>${ICONS.trash} Move to trash</button>
               <span class="btn-text drawer-save-note">Changes save automatically</span>`
            : tHTML`<span class="btn-text">${ICONS.lock} View only: ask the board owner for edit access</span>`
        }
      </div>
      </div>
`;

  // Restore before paint so rebuilding the drawer never flashes at the top.
  const nextScroll = content.querySelector<HTMLElement>(".drawer-scroll");
  if (nextScroll && scrollTop) nextScroll.scrollTop = scrollTop;

  paintDueState(
    content.querySelector<HTMLInputElement>("#drawer-due"),
    item.due_date ?? "",
    item.is_done
  );
  bindDrawer(item.id, list.id, editable);
  if (featureOn("comments")) mountComments(item.id);

  if (focusRestore) {
    const target = content.querySelector<HTMLElement>(focusRestore.selector);
    const disabled =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLButtonElement
        ? target.disabled
        : false;
    if (target && !disabled) {
      target.focus({ preventScroll: true });
      if (
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
        focusRestore.start !== null &&
        focusRestore.end !== null &&
        focusRestore.end <= target.value.length
      ) {
        try {
          target.setSelectionRange(focusRestore.start, focusRestore.end);
        } catch {
          // Selection ranges are unsupported for some input types.
        }
      }
    }
  }

  if (focusSubtaskInput) {
    focusSubtaskInput = false;
    window.requestAnimationFrame(() => $("#new-subtask")?.focus());
  }
}

function bindDrawer(itemId: string, listId: string, editable: boolean): void {
  const content = $("#drawer-content");
  if (!content) return;
  bindDrawerPickers(itemId, editable);
  let activeListId = listId;

  const syncStatusText = (): void => {
    const item = locateItem(itemId)?.item;
    if (!item) return;
    const status = content.querySelector<HTMLElement>(".drawer-updated");
    if (status) status.textContent = statusLabel(item, editable);
  };

  const syncSubtaskUI = (): void => {
    const item = locateItem(itemId)?.item;
    if (!item) return;
    const total = item.subtasks.length;
    const doneCount = item.subtasks.filter((subtask) => subtask.is_done).length;
    const pct = total ? Math.round((doneCount / total) * 100) : 0;
    const count = content.querySelector<HTMLElement>("#subtask-count");
    if (count) count.textContent = tHTML`${doneCount}/${total}`;
    const meter = content.querySelector<HTMLElement>("#subtask-meter");
    if (meter) meter.style.width = tHTML`${pct}%`;
    item.subtasks.forEach((subtask) => {
      const checkbox = content.querySelector<HTMLInputElement>(
        tHTML`[data-subtask-toggle="${subtask.id}"]`
      );
      if (!checkbox) return;
      checkbox.checked = subtask.is_done;
      const row = checkbox.closest(".subtask-row");
      if (row) row.classList.toggle("is-done", subtask.is_done);
    });
  };

  const paintCard = (): void => {
    const found = locateItem(itemId);
    if (found) updateCardElement(found.item, found.list.can_edit, found.list.id);
  };

  const coverInput = content.querySelector<HTMLInputElement>("#drawer-cover-input");
  coverInput?.addEventListener("change", () => {
    const file = coverInput.files?.[0];
    const located = locateItem(itemId);
    if (!file || !located) return;
    void (async () => {
      try {
        const prepared = await prepareCoverFile(file);
        const { cover_url } = await api.uploadCardCover(itemId, prepared);
        located.item.cover_url = cover_url;
        paintCard();
        renderDrawer();
        toast("Cover image added");
      } catch (error) {
        showError(error);
      }
    })();
  });

  content
    .querySelector<HTMLButtonElement>("[data-cover-remove]")
    ?.addEventListener("click", () => {
      const located = locateItem(itemId);
      if (!located) return;
      void (async () => {
        try {
          await api.removeCardCover(itemId);
          located.item.cover_url = null;
          paintCard();
          renderDrawer();
          toast("Cover removed");
        } catch (error) {
          showError(error);
        }
      })();
    });

  content.querySelector<HTMLButtonElement>("[data-close-drawer]")?.addEventListener("click", () => {
    closeDrawer();
  });

  const notesPanel = content.querySelector<HTMLElement>("#notes-panel");
  const notesToggle = content.querySelector<HTMLButtonElement>("[data-notes-toggle]");
  if (notesPanel && notesToggle) {
    notesToggle.addEventListener("click", () => {
      notesExpanded = !notesExpanded;
      notesUiItemId = itemId;
      notesToggle.setAttribute("aria-expanded", String(notesExpanded));
      notesToggle.textContent = notesExpanded ? "Hide description" : "Show description";
      notesPanel.classList.toggle("is-collapsed", !notesExpanded);
    });
  }

  const notesInput = content.querySelector<HTMLTextAreaElement>("#card-notes");
  if (notesInput && editable) {
    notesInput.addEventListener("input", () => {
      const located = locateItem(itemId);
      if (!located) return;
      const value = notesInput.value.slice(0, MAX_NOTES_LENGTH);
      if (notesInput.value.length > MAX_NOTES_LENGTH) notesInput.value = value;
      const previous = located.item.notes ?? "";
      if (value === previous && !notesSync.has(itemId)) return;
      located.item.notes = value;
      let sync = notesSync.get(itemId);
      if (!sync) {
        sync = {
          desired: value,
          confirmed: previous,
          saving: false,
          timer: undefined,
        };
        notesSync.set(itemId, sync);
      } else {
        sync.desired = value;
      }
      if (sync.desired === sync.confirmed && !sync.saving) {
        if (sync.timer !== undefined) {
          window.clearTimeout(sync.timer);
          sync.timer = undefined;
        }
        notesSync.delete(itemId);
        setNotesStatus(itemId, "");
      } else {
        setNotesStatus(itemId, "Saving…");
        if (sync.timer !== undefined) window.clearTimeout(sync.timer);
        sync.timer = window.setTimeout(() => {
          if (notesSync.get(itemId) !== sync) return;
          sync.timer = undefined;
          void flushNotes(itemId, sync);
        }, NOTES_DEBOUNCE_MS);
      }
      paintNotesCount(itemId);
      paintCardNotes(itemId);
    });
    notesInput.addEventListener("blur", () => flushNotesNow(itemId));
  }

  const title = content.querySelector<HTMLTextAreaElement>("#card-title-input");
  if (title) {
    growTextarea(title);
    let saved = title.value;
    // Header title is a read-only mirror of this single editable field;
    // it follows typing and any rollback so the two never drift apart.
    // The dataset guard skips redundant writes; no rAF batching - the write
    // is a single textContent with no layout read-back, and a deferred write
    // could land on a detached node after a re-render.
    const syncHeadTitle = (): void => {
      const headTitle = content.querySelector<HTMLElement>("#drawer-title-label");
      if (!headTitle || headTitle.dataset.lastValue === title.value) return;
      headTitle.textContent = title.value;
      headTitle.dataset.lastValue = title.value;
    };
    title.addEventListener("input", () => {
      growTextarea(title);
      syncHeadTitle();
    });
    title.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        title.blur();
      }
    });
    title.addEventListener("blur", () => {
      if (!editable) return;
      const value = title.value.trim();
      if (!value) {
        title.value = saved;
        growTextarea(title);
        syncHeadTitle();
        toast("Card title cannot be empty.", undefined, true);
        return;
      }
      if (value === saved) return;
      const previous = saved;
      saved = value;
      api
        .updateItem(itemId, { text: value })
        .then((result) => {
          applyServerSnapshot(result.item);
          requestRender("board");
        })
        .catch((error: unknown) => {
          showError(error);
          if (saved !== value) return;
          saved = previous;
          if (title.value.trim() === value) {
            title.value = previous;
            growTextarea(title);
            syncHeadTitle();
          }
        });
    });
  }

  const done = content.querySelector<HTMLInputElement>("#drawer-done");
  done?.addEventListener("change", () => {
    const next = done.checked;
    done.disabled = true;
    api
      .updateItem(itemId, { is_done: next })
      .then((result) => {
        applyServerSnapshot(result.item);
        let boardChanged = recomputeOpenCounts();
        if (result.next_item) {
          const nextListId = locateItem(itemId)?.list.id ?? activeListId;
          if (insertServerItem(result.next_item, nextListId)) {
            boardChanged = recomputeOpenCounts() || boardChanged;
          }
        }
        done.disabled = false;
        done.checked = result.item.is_done;
        syncStatusText();
        syncSubtaskUI();
        requestRender("board");
        if (boardChanged) requestRender("sidebar");

        if (result.next_item?.due_date) {
          toast(tHTML`Completed - next occurrence ${fmtDay(result.next_item.due_date)}`);
        } else if (next) {
          toast("Card completed", {
            label: "Undo",
            run: async () => {
              const reopened = await api.updateItem(itemId, { is_done: false });
              applyServerSnapshot(reopened.item);
              const changed = recomputeOpenCounts();
              requestRender("board");
              if (changed) requestRender("sidebar");
              if (state.openCardId === itemId) requestRender("drawer");
            },
          });
        } else {
          toast("Card reopened");
        }
      })
      .catch((error: unknown) => {
        showError(error);
        done.checked = !next;
        done.disabled = false;
      });
  });

  $$<HTMLButtonElement>("[data-card-priority]", content).forEach((button) => {
    button.addEventListener("click", () => {
      if (!editable) return;
      const priority = Number(button.dataset.cardPriority) as Priority;
      if (priority !== 1 && priority !== 2 && priority !== 3) return;
      if (locateItem(itemId)?.item.priority === priority) return;
      queuePriority(itemId, priority);
    });
  });

  $$<HTMLButtonElement>("[data-task-color]", content).forEach((button) => {
    button.addEventListener("click", () => {
      if (!editable) return;
      queueTaskColor(itemId, button.dataset.taskColor ?? "");
    });
  });

  content
    .querySelector<HTMLInputElement>("[data-custom-task-color]")
    ?.addEventListener("change", (event) => {
      if (!editable) return;
      const input = event.currentTarget;
      if (input instanceof HTMLInputElement) queueTaskColor(itemId, input.value);
    });

  $$<HTMLButtonElement>("[data-approval-status]", content).forEach((button) => {
    button.addEventListener("click", () => {
      if (!editable) return;
      const value = button.dataset.approvalStatus;
      if (value !== "pending" && value !== "approved" && value !== "none") return;
      api
        .updateItem(itemId, { approval_status: value })
        .then((result) => {
          applyServerSnapshot(result.item);
          paintApproval(itemId, result.item.approval_status ?? "none");
          requestRender("board");
        })
        .catch((error: unknown) => {
          showError(error, "the approval change");
        });
    });
  });

  const due = content.querySelector<HTMLInputElement>("#drawer-due");
  const saveDue = (value: string): void => {
    api
      .updateItem(itemId, { due_date: value || null })
      .then((result) => {
        applyServerSnapshot(result.item);
        const nextDue = result.item.due_date;
        if (due) due.value = nextDue ?? "";
        paintDueState(due, nextDue ?? "", result.item.is_done);
        requestRender("board");
        toast(nextDue ? tHTML`Due ${fmtDay(nextDue)}` : "Due date cleared");
      })
      .catch((error: unknown) => {
        showError(error);
        const current = locateItem(itemId)?.item;
        if (due && current) due.value = current.due_date ?? "";
        paintDueState(due, current?.due_date ?? "", current?.is_done ?? false);
      });
  };

  due?.addEventListener("change", () => saveDue(due.value));

  $$<HTMLButtonElement>("[data-due-quick]", content).forEach((button) => {
    button.addEventListener("click", () => {
      const token = button.dataset.dueQuick;
      const value = token === "0" ? isoToday() : token === "1" ? isoInDays(1) : "";
      if (due) due.value = value;
      saveDue(value);
    });
  });

  const repeat = content.querySelector<HTMLSelectElement>("#drawer-repeat");
  repeat?.addEventListener("change", () => {
    api
      .updateItem(itemId, { recurrence: repeat.value as Recurrence })
      .then((result) => {
        applyServerSnapshot(result.item);
        if (repeat.value !== result.item.recurrence) repeat.value = result.item.recurrence;
        const metaRepeat = content.querySelector<HTMLElement>("#drawer-meta-repeat-text");
        if (metaRepeat) {
          metaRepeat.textContent =
            result.item.recurrence && result.item.recurrence !== "none"
              ? RECURRENCE_LABEL[result.item.recurrence]
              : "No repeat";
        }
        requestRender("board");
      })
      .catch((error: unknown) => {
        showError(error);
        const current = locateItem(itemId)?.item;
        if (current) repeat.value = current.recurrence;
      });
  });

  const move = content.querySelector<HTMLSelectElement>("#drawer-list");
  move?.addEventListener("change", () => {
    const targetId = move.value;
    if (!targetId || targetId === activeListId) return;
    // Optimistic local move (Stage 3): state + drawer kicker update now;
    // the board behind the drawer reconciles on ack via applyMoveLocal.
    const previousListId = activeListId;
    const previousIndex =
      locateItem(itemId)?.list.items.findIndex((entry) => entry.id === itemId) ?? 0;
    const moved = moveItemLocal(itemId, targetId, null);
    if (moved) {
      activeListId = targetId;
      const targetList = state.board?.lists.find((entry) => entry.id === targetId);
      paintListPill(content.querySelector<HTMLElement>(".drawer-list-pill"), targetList);
    }
    move.disabled = true;
    api
      .moveItem(itemId, targetId, null)
      .then((result) => {
        activeListId = result.to_list_id;
        const countsChanged = applyMoveLocal(
          result,
          prioritySync.get(itemId)?.desired,
          notesSync.get(itemId)?.desired
        );
        const targetList = state.board?.lists.find((entry) => entry.id === result.to_list_id);
        paintListPill(content.querySelector<HTMLElement>(".drawer-list-pill"), targetList);
        move.disabled = false;
        move.value = result.to_list_id;
        requestRender("board");
        if (countsChanged) requestRender("sidebar");
        toast("Card moved");
      })
      .catch((error: unknown) => {
        if (moved) moveItemLocal(itemId, previousListId, previousIndex);
        activeListId = previousListId;
        paintListPill(
          content.querySelector<HTMLElement>(".drawer-list-pill"),
          state.board?.lists.find((entry) => entry.id === previousListId)
        );
        showError(error);
        move.value = activeListId;
        move.disabled = false;
      });
  });

  content.querySelector<HTMLFormElement>("#subtask-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const targetListId = activeListId;
    const input = content.querySelector<HTMLInputElement>("#new-subtask");
    const text = input?.value.trim() || "";
    if (!text || !input) return;
    input.disabled = true;
    api
      .createItem(targetListId, { text, parent_id: itemId })
      .then((result) => {
        insertServerItem(result.item, targetListId);
        recomputeOpenCounts();
        focusSubtaskInput = true;
        requestRender("drawer");
        requestRender("board");
      })
      .catch((error: unknown) => {
        showError(error);
        input.disabled = false;
      });
  });

  $$<HTMLInputElement>("[data-subtask-toggle]", content).forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      const subtaskId = checkbox.dataset.subtaskToggle;
      if (!subtaskId) return;
      const next = checkbox.checked;
      checkbox.disabled = true;
      // Tick the row + card badge immediately; roll back if the save fails.
      const located = locateItem(subtaskId);
      if (located) located.item.is_done = next;
      syncSubtaskUI();
      paintCard();

      api
        .updateItem(subtaskId, { is_done: next })
        .then((result) => {
          applyServerSnapshot(result.item);
          recomputeOpenCounts();
          checkbox.disabled = false;
          syncSubtaskUI();
          paintCard();
        })
        .catch((error: unknown) => {
          showError(error);
          const target = locateItem(subtaskId);
          if (target) target.item.is_done = !next;
          checkbox.disabled = false;
          syncSubtaskUI();
          paintCard();
        });
    });
  });

  $$<HTMLButtonElement>("[data-subtask-delete]", content).forEach((button) => {
    button.addEventListener("click", () => {
      const subtaskId = button.dataset.subtaskDelete;
      if (!subtaskId) return;
      if (button.disabled) return;
      button.disabled = true;
      const listIdForSubtask = locateItem(subtaskId)?.list.id ?? activeListId;
      const parentId = locateItem(subtaskId)?.parent?.id ?? itemId;
      api
        .deleteItem(subtaskId)
        .then(() => {
          removeItemLocal(subtaskId);
          recomputeOpenCounts();
          requestRender("drawer");
          requestRender("board");
          toast("Subtask moved to trash", {
            label: "Undo",
            run: async () => {
              const restored = await api.restoreItem(subtaskId);
              insertServerItem(restored.item, listIdForSubtask);
              recomputeOpenCounts();
              if (state.openCardId === parentId) requestRender("drawer");
              requestRender("board");
            },
          });
        })
        .catch((error: unknown) => {
          showError(error);
          button.disabled = false;
        });
    });
  });

  content.querySelector<HTMLButtonElement>("[data-delete-card]")?.addEventListener("click", (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    if (button.disabled) return;
    const found = locateItem(itemId);
    const name = found?.item.text || "Card";
    const listIdForRestore = found?.list.id ?? activeListId;
    button.disabled = true;
    api
      .deleteItem(itemId)
      .then(() => {
        cancelNotes(itemId);
        removeItemLocal(itemId);
        recomputeOpenCounts();
        closeDrawer(false);
        requestRender("sidebar");
        requestRender("board");
        toast(tHTML`“${name}” moved to trash`, {
          label: "Undo",
          run: async () => {
            const restored = await api.restoreItem(itemId);
            restoreItemLocal(restored.item, listIdForRestore, null);
            recomputeOpenCounts();
            requestRender("sidebar");
            requestRender("board");
          },
        });
      })
      .catch((error: unknown) => {
        showError(error);
        button.disabled = false;
      });
  });
}
