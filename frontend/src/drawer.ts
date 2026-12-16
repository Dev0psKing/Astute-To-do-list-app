import { api } from "./api";
import { PRIORITY_LABEL, RECURRENCE_LABEL } from "./cardView";
import { findCard, refresh } from "./controller";
import {
  $,
  $$,
  ICONS,
  esc,
  fmtDay,
  isoInDays,
  isoToday,
  showError,
  toast,
} from "./dom";
import { state } from "./state";
import { Priority, Recurrence } from "./types";

let lastFocused: HTMLElement | null = null;
let focusSubtaskInput = false;

function growTextarea(el: HTMLTextAreaElement, min = 42): void {
  el.style.height = "auto";
  el.style.height = `${Math.max(el.scrollHeight, min)}px`;
}

function drawerOpen(): boolean {
  return $("#card-drawer")?.classList.contains("open") ?? false;
}

export function closeDrawer(restoreFocus = true): void {
  const drawer = $("#card-drawer");
  drawer?.classList.remove("open");
  drawer?.setAttribute("aria-hidden", "true");
  $("#drawer-overlay")?.classList.remove("open");
  state.openCardId = null;
  if (restoreFocus && lastFocused && document.contains(lastFocused)) {
    lastFocused.focus({ preventScroll: true });
  }
  lastFocused = null;
}

export function openCard(itemId: string): void {
  const found = findCard(itemId);
  if (!found) {
    toast("That card is no longer available.", undefined, true);
    return;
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
    title.focus();
    title.setSelectionRange(title.value.length, title.value.length);
  });
}

export function initDrawer(): void {
  $("#drawer-overlay")?.addEventListener("click", () => closeDrawer());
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
  const scroll = $(".drawer-scroll");
  const scrollTop = drawerOpen() && scroll ? scroll.scrollTop : 0;

  const repeatOptions = (["none", "daily", "weekly", "monthly"] as Recurrence[])
    .map(
      (value) =>
        `<option value="${value}" ${
          item.recurrence === value ? "selected" : ""
        }>${RECURRENCE_LABEL[value]}</option>`
    )
    .join("");

  const subtasks = item.subtasks.length
    ? item.subtasks
        .map(
          (subtask) => `<li class="subtask-row ${subtask.is_done ? "is-done" : ""}">
            <label class="check-toggle">
              <input type="checkbox" data-subtask-toggle="${esc(subtask.id)}" ${
                subtask.is_done ? "checked" : ""
              } aria-label="${esc(subtask.text)}" ${editable ? "" : "disabled"} />
              <span>${esc(subtask.text)}</span>
            </label>
            ${
              editable
                ? `<button class="subtask-del" type="button" data-subtask-delete="${esc(
                    subtask.id
                  )}" aria-label="Delete subtask ${esc(subtask.text)}">${ICONS.close}</button>`
                : ""
            }
          </li>`
        )
        .join("")
    : `<li class="subtask-empty">${
        editable ? "Break this card into small, checkable pieces." : "No subtasks."
      }</li>`;

  const completedLabel =
    item.is_done && item.completed_at
      ? `Completed ${fmtDay(item.completed_at.slice(0, 10))}`
      : editable
        ? "Changes save automatically"
        : "View only";

  content.innerHTML = `
    <div class="drawer-scroll">
      <div class="drawer-top">
        <span class="drawer-kicker">Card in <strong>${esc(list.title)}</strong></span>
        <button class="icon-btn" type="button" data-close-drawer aria-label="Close card">${ICONS.close}</button>
      </div>

      <textarea class="drawer-title" id="card-title-input" rows="1" aria-label="Card title" ${
        editable ? "" : "readonly"
      }>${esc(item.text)}</textarea>

      <div class="drawer-status">
        <label class="check-toggle">
          <input type="checkbox" id="drawer-done" ${item.is_done ? "checked" : ""} ${
            editable ? "" : "disabled"
          } />
          Mark complete
        </label>
        <span class="drawer-updated">${esc(completedLabel)}</span>
      </div>

      <div class="field-grid">
        <div class="field-group full">
          <span class="field-label" id="priority-label">Priority</span>
          <div class="seg" role="group" aria-labelledby="priority-label">
            ${[1, 2, 3]
              .map(
                (value) =>
                  `<button type="button" data-card-priority="${value}" aria-pressed="${
                    item.priority === value
                  }" ${editable ? "" : "disabled"}>${PRIORITY_LABEL[value]}</button>`
              )
              .join("")}
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="drawer-due">Due date</label>
          <input class="field-control" id="drawer-due" type="date" value="${esc(
            item.due_date || ""
          )}" ${editable ? "" : "disabled"} />
          ${
            editable
              ? `<div class="due-quick">
                   <button type="button" data-due-quick="0">Today</button>
                   <button type="button" data-due-quick="1">Tomorrow</button>
                   <button type="button" data-due-quick="clear">Clear date</button>
                 </div>`
              : ""
          }
        </div>

        <div class="field-group">
          <label class="field-label" for="drawer-repeat">Repeat</label>
          <select class="field-control" id="drawer-repeat" ${editable ? "" : "disabled"}>
            ${repeatOptions}
          </select>
        </div>

        <div class="field-group">
          <label class="field-label" for="drawer-list">List</label>
          <select class="field-control" id="drawer-list" ${
            targetLists.length < 2 || !editable ? "disabled" : ""
          }>
            ${targetLists
              .map(
                (entry) =>
                  `<option value="${esc(entry.id)}" ${
                    entry.id === list.id ? "selected" : ""
                  }>${esc(entry.title)}</option>`
              )
              .join("")}
          </select>
        </div>

        <div class="field-group move-quick-group">
          <span class="field-label">Move quickly</span>
          <span class="field-control" style="display:flex;align-items:center;color:var(--faint);font-size:.7rem">${
            editable ? "Ctrl ← / → on a focused card" : "View only"
          }</span>
        </div>
      </div>

      <div class="drawer-section">
        <div class="drawer-section-head">
          <h3 id="subtask-label">Subtasks</h3>
          <span class="subtask-count" id="subtask-count">${subtaskDone}/${subtaskTotal}</span>
        </div>
        <div class="subtask-meter" aria-hidden="true"><i id="subtask-meter" style="width:${subtaskPct}%"></i></div>
        <ul class="subtask-list" aria-labelledby="subtask-label">${subtasks}</ul>
        ${
          editable
            ? `<form class="subtask-form" id="subtask-form">
                 <label class="sr-only" for="new-subtask">New subtask</label>
                 <input class="field-control" id="new-subtask" maxlength="120" placeholder="Add a subtask" required />
                 <button class="btn btn-line btn-sm" type="submit">Add</button>
               </form>`
            : ""
        }
      </div>

      <div class="drawer-foot">
        ${
          editable
            ? `<button class="btn-text danger-text" type="button" data-delete-card>${ICONS.trash} Move to trash</button>
               <span class="btn-text drawer-save-note">Changes save automatically</span>`
            : `<span class="btn-text">${ICONS.lock} View only — ask the board owner for edit access</span>`
        }
      </div>
    </div>`;

  if (scrollTop) {
    window.requestAnimationFrame(() => {
      const next = $(".drawer-scroll");
      if (next) next.scrollTop = scrollTop;
    });
  }

  bindDrawer(item.id, list.id, editable);

  if (focusSubtaskInput) {
    focusSubtaskInput = false;
    window.requestAnimationFrame(() => $("#new-subtask")?.focus());
  }
}

function bindDrawer(itemId: string, listId: string, editable: boolean): void {
  const content = $("#drawer-content");
  if (!content) return;

  content.querySelector<HTMLButtonElement>("[data-close-drawer]")?.addEventListener("click", () => {
    closeDrawer();
  });

  const title = content.querySelector<HTMLTextAreaElement>("#card-title-input");
  if (title) {
    growTextarea(title);
    let saved = title.value;
    title.addEventListener("input", () => growTextarea(title));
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
        toast("Card title cannot be empty.", undefined, true);
        return;
      }
      if (value === saved) return;
      api
        .updateItem(itemId, { text: value })
        .then(async () => {
          saved = value;
          await refresh();
        })
        .catch((error: unknown) => {
          showError(error);
          title.value = saved;
          growTextarea(title);
        });
    });
  }

  const done = content.querySelector<HTMLInputElement>("#drawer-done");
  done?.addEventListener("change", () => {
    const next = done.checked;
    done.disabled = true;
    api
      .updateItem(itemId, { is_done: next })
      .then(async (result) => {
        if (result.next_item?.due_date) {
          toast(`Completed — next occurrence ${fmtDay(result.next_item.due_date)}`);
        } else if (next) {
          toast("Card completed", {
            label: "Undo",
            run: async () => {
              await api.updateItem(itemId, { is_done: false });
              await refresh();
            },
          });
        } else {
          toast("Card reopened");
        }
        await refresh();
      })
      .catch((error: unknown) => {
        showError(error);
        done.checked = !next;
        done.disabled = false;
      });
  });

  $$<HTMLButtonElement>("[data-card-priority]", content).forEach((button) => {
    button.addEventListener("click", () => {
      const priority = Number(button.dataset.cardPriority) as Priority;
      $$<HTMLButtonElement>("[data-card-priority]", content).forEach((entry) => {
        entry.disabled = true;
      });
      api
        .updateItem(itemId, { priority })
        .then(async () => {
          await refresh();
        })
        .catch((error: unknown) => {
          showError(error);
          $$<HTMLButtonElement>("[data-card-priority]", content).forEach((entry) => {
            entry.disabled = false;
          });
        });
    });
  });

  const saveDue = (value: string): void => {
    api
      .updateItem(itemId, { due_date: value || null })
      .then(async () => {
        toast(value ? `Due ${fmtDay(value)}` : "Due date cleared");
        await refresh();
      })
      .catch(showError);
  };

  const due = content.querySelector<HTMLInputElement>("#drawer-due");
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
      .then(async () => {
        await refresh();
      })
      .catch(showError);
  });

  const move = content.querySelector<HTMLSelectElement>("#drawer-list");
  move?.addEventListener("change", () => {
    const targetId = move.value;
    if (!targetId || targetId === listId) return;
    move.disabled = true;
    api
      .moveItem(itemId, targetId, null)
      .then(async () => {
        await refresh();
        toast("Card moved");
      })
      .catch((error: unknown) => {
        showError(error);
        move.value = listId;
        move.disabled = false;
      });
  });

  content.querySelector<HTMLFormElement>("#subtask-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = content.querySelector<HTMLInputElement>("#new-subtask");
    const text = input?.value.trim() || "";
    if (!text) return;
    if (input) input.disabled = true;
    api
      .createItem(listId, { text, parent_id: itemId })
      .then(async () => {
        focusSubtaskInput = true;
        await refresh();
      })
      .catch((error: unknown) => {
        showError(error);
        if (input) input.disabled = false;
      });
  });

  $$<HTMLInputElement>("[data-subtask-toggle]", content).forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      const subtaskId = checkbox.dataset.subtaskToggle;
      if (!subtaskId) return;
      checkbox.disabled = true;
      api
        .updateItem(subtaskId, { is_done: checkbox.checked })
        .then(async () => {
          await refresh();
        })
        .catch((error: unknown) => {
          showError(error);
          checkbox.checked = !checkbox.checked;
          checkbox.disabled = false;
        });
    });
  });

  $$<HTMLButtonElement>("[data-subtask-delete]", content).forEach((button) => {
    button.addEventListener("click", () => {
      const subtaskId = button.dataset.subtaskDelete;
      if (!subtaskId) return;
      api
        .deleteItem(subtaskId)
        .then(async () => {
          await refresh();
          toast("Subtask moved to trash", {
            label: "Undo",
            run: async () => {
              await api.restoreItem(subtaskId);
              await refresh();
            },
          });
        })
        .catch(showError);
    });
  });

  content.querySelector<HTMLButtonElement>("[data-delete-card]")?.addEventListener("click", () => {
    const found = findCard(itemId);
    const name = found?.item.text || "Card";
    api
      .deleteItem(itemId)
      .then(async () => {
        closeDrawer(false);
        await refresh();
        toast(`“${name}” moved to trash`, {
          label: "Undo",
          run: async () => {
            await api.restoreItem(itemId);
            await refresh();
          },
        });
      })
      .catch(showError);
  });
}
