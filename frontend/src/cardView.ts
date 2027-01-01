import { cardAriaMeta, cardMetaHTML } from "./chips";
import { ICONS, dueInfo, esc, recurrenceShort } from "./dom";
import { state } from "./state";
import { COLUMN_COLORS, normalizeAccentColor, TodoItem } from "./types";

export const PRIORITY_LABEL: Record<number, string> = {
  1: "High",
  2: "Medium",
  3: "Low",
};

export const RECURRENCE_LABEL: Record<string, string> = {
  none: "Never",
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
};

/**
 * Stable signature of cardHTML fields, including list context and move
 * targets. Keyed reconciliation skips rebuilding unchanged card nodes.
 */
export function cardSignature(item: TodoItem, editable: boolean, listId: string): string {
  const pinned = state.pinnedIds.includes(item.id);
  const doneSubtasks = item.subtasks.reduce((n, s) => n + (s.is_done ? 1 : 0), 0);
  const moveTargets =
    state.board?.lists
      .filter((list) => list.can_edit && list.id !== listId)
      .map((list) => [list.id, list.title]) ?? [];
  return JSON.stringify([
    item.text,
    item.notes ?? "",
    item.is_done,
    item.priority,
    item.due_date,
    item.recurrence,
    item.color ?? "",
    item.subtasks.length,
    doneSubtasks,
    item.approval_status ?? "none",
    item.cover_url ?? null,
    editable,
    pinned,
    (item.labels ?? []).map((l) => [l.id, l.name, l.color]),
    (item.assignees ?? []).map((a) => [a.id, a.name, a.email, a.avatar_url ?? null]),
    item.creator ? [item.creator.id, item.creator.name, item.creator.email, item.creator.avatar_url ?? null] : null,
    listId,
    moveTargets,
  ]);
}

export function updateCardElement(item: TodoItem, editable: boolean, listId: string): void {
  const card = document.querySelector<HTMLElement>(
    tHTML`.card[data-card-id="${item.id}"]`
  );
  if (!card) return;
  // Replacing the card node would drop keyboard focus to <body> when the
  // focused control (the card itself, its complete button, or its edit
  // button) is inside it. Remember which one had focus and restore it on
  // the replacement node.
  const active = document.activeElement;
  const restoreKind =
    active instanceof HTMLElement && card.contains(active)
      ? active.classList.contains("card-check")
        ? "check"
        : active.classList.contains("pin-btn")
          ? "pin"
          : active.classList.contains("card-move-select")
            ? "move"
            : active.classList.contains("card-action-btn")
              ? "action"
              : active === card
                ? "card"
                : null
      : null;
  card.outerHTML = cardHTML(item, editable, listId).trim();
  if (!restoreKind) return;
  const next = document.querySelector<HTMLElement>(
    tHTML`.card[data-card-id="${item.id}"]`
  );
  if (restoreKind === "move") {
    next?.classList.add("is-actions-open");
    next
      ?.querySelector<HTMLButtonElement>("[data-card-menu]")
      ?.setAttribute("aria-expanded", "true");
  }
  const target =
    restoreKind === "card"
      ? next
      : next?.querySelector<HTMLElement>(
          restoreKind === "check"
            ? ".card-check"
            : restoreKind === "pin"
              ? ".pin-btn"
              : restoreKind === "move"
                ? ".card-move-select"
                : ".card-action-btn"
        );
  if (restoreKind === "move") target?.focus();
  else target?.focus({ preventScroll: true });
}

export function cardHTML(item: TodoItem, editable: boolean, listId: string): string {
  const due = dueInfo(item);
  const total = item.subtasks.length;
  const doneSubtasks = item.subtasks.filter((subtask) => subtask.is_done).length;
  const hasNotes = Boolean(item.notes && item.notes.trim());
  const taskColor = normalizeAccentColor(item.color ?? "");
  const taskColorPreset = taskColor
    ? COLUMN_COLORS.find((preset) => preset.value === taskColor)
    : undefined;
  const taskColorLabel = taskColorPreset
    ? tHTML`${taskColorPreset.name} task color.`
    : taskColor
      ? tHTML`Custom task color ${taskColor}.`
      : "";
  const moveTargets =
    state.board?.lists.filter((list) => list.can_edit && list.id !== listId) ?? [];

  const tags: string[] = [];
  tags.push(
    tHTML`<span class="card-tag prio-label p${item.priority}">${PRIORITY_LABEL[item.priority]}</span>`
  );
  if (due) {
    tags.push(
      tHTML`<span class="card-tag ${due.cls}" title="Due ${esc(item.due_date || "")}">${ICONS.calendar}${esc(
        due.label
      )}</span>`
    );
  }
  if (item.recurrence !== "none") {
    tags.push(
      tHTML`<span class="card-tag" title="Repeats ${esc(RECURRENCE_LABEL[item.recurrence] || "")}">${ICONS.repeat}${esc(
        recurrenceShort(item.recurrence)
      )}</span>`
    );
  }
  if (total > 0) {
    tags.push(
      tHTML`<span class="card-tag subtasks ${doneSubtasks === total ? "is-complete" : ""}" title="${doneSubtasks} of ${total} subtasks done">${ICONS.subtasks}${doneSubtasks}/${total}</span>`
    );
  }
  if (item.approval_status === "pending") {
    tags.push(tHTML`<span class="card-tag approval-pending">Awaiting approval</span>`);
  } else if (item.approval_status === "approved") {
    tags.push(tHTML`<span class="card-tag approval-approved">Approved</span>`);
  }

  const label = [
    item.text,
    item.is_done ? "Done." : "",
    tHTML`${PRIORITY_LABEL[item.priority]} priority.`,
    due ? tHTML`Due ${due.label}.` : "",
    item.recurrence !== "none" ? tHTML`Repeats ${RECURRENCE_LABEL[item.recurrence]}.` : "",
    total ? tHTML`${doneSubtasks} of ${total} subtasks done.` : "",
    hasNotes ? "Has notes." : "",
    taskColorLabel,
    item.approval_status === "pending"
      ? "Awaiting approval."
      : item.approval_status === "approved"
        ? "Approved."
        : "",
    cardAriaMeta(item),
  ]
    .filter(Boolean)
    .join(" ");

  const notesPreview = hasNotes
    ? tHTML`<p class="card-notes">${esc(item.notes.trim())}</p>`
    : "";
  const isPinned = state.pinnedIds.includes(item.id);
  const moveAction =
    editable && moveTargets.length
      ? tHTML`<div class="card-move-row">
          <select class="card-move-select" data-card-move="${esc(item.id)}" aria-label="Move ${esc(item.text)} to list">
            <option value="" selected disabled>Move to list</option>
            ${moveTargets
              .map(
                (list) =>
                  tHTML`<option value="${esc(list.id)}">${esc(list.title)}</option>`
              )
              .join("")}
          </select>
        </div>`
      : "";
  const hoverActions = tHTML`<span class="card-actions">
        <button class="pin-btn" type="button" data-pin-card="${esc(item.id)}" data-card-id="${esc(item.id)}" aria-pressed="${isPinned}"
          aria-label="${isPinned ? "Unpin" : "Pin"} card: ${esc(item.text)}" title="${isPinned ? "Unpin" : "Pin"} (only you see this)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v7M8 9h8l-1 5H9L8 9zM11 14h2v8h-2z"/></svg></button>
        ${
          editable
            ? tHTML`<button class="card-action-btn" type="button" data-card-action="edit" data-card-id="${esc(item.id)}" data-card-open="${esc(item.id)}"
          aria-label="Edit card: ${esc(item.text)}" title="Edit card">${ICONS.edit}</button>`
            : ""
        }
      </span>`;

  const cover = item.cover_url
    ? tHTML`<div class="card-cover"><img src="${esc(item.cover_url)}" alt="" loading="lazy" onerror="this.remove()"></div>`
    : "";

  return `
    <article class="card ${item.is_done ? "done" : ""} ${taskColor ? "has-task-color" : ""} ${state.pinnedIds.includes(item.id) ? "is-pinned" : ""} prio-${item.priority} ${
      editable ? "" : "readonly"
    }" data-card-id="${esc(item.id)}"${taskColor ? ` style="--task-color:${esc(taskColor)}"` : ""} tabindex="0" aria-label="${esc(label)}">
      ${cover}
      <div class="card-title-row">
        <button class="card-check" type="button" data-check-card="${esc(item.id)}" data-tour-step="finish-task"
          aria-pressed="${item.is_done}" aria-label="${
            item.is_done ? "Mark open" : "Mark complete"
          }: ${esc(item.text)}" ${editable ? "" : "disabled"}>
          ${ICONS.check}
        </button>
        <h3 class="card-title">${esc(item.text)}</h3>
        <span class="card-grip" aria-hidden="true">${ICONS.grip}</span>
        ${hoverActions}
        <button class="card-menu-btn" type="button" data-card-menu="${esc(item.id)}" aria-expanded="false"
          aria-label="More actions for card: ${esc(item.text)}" title="More actions"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="12" cy="19" r="1.9" /></svg></button>
      </div>
      ${moveAction}
      ${notesPreview}
      <div class="card-meta">${tags.join("")}${cardMetaHTML(item, state.board?.preset_type === "personal" ? "compact" : "standard")}</div>
    </article>`;
}
