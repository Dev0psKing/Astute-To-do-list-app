// ---------------------------------------------------------------------------
// Calendar / agenda modal.
// ---------------------------------------------------------------------------

import { api } from "./api";
import { selectBoard } from "./controller";
import {
  $,
  closeModal,
  esc,
  fmtDay,
  isoInDays,
  isoToday,
  openModal,
  toast,
} from "./dom";
import { openCard } from "./drawer";
import { featureOn } from "./flags";
import { state } from "./state";
import { CalendarItem } from "./types";

let startDate = "";
let endDate = "";
let items: CalendarItem[] = [];
let loading = false;
let loadError = "";
let initialized = false;
let requestToken = 0;

function daysBetween(start: string, end: string): number {
  const a = new Date(tHTML`${start}T00:00:00`);
  const b = new Date(tHTML`${end}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return NaN;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function setCalendarError(message: string): void {
  const region = $("#calendar-error");
  if (!region) return;
  region.textContent = message;
  region.classList.toggle("hidden", !message);
}

function dateHeading(date: string): string {
  const today = isoToday();
  const tomorrow = isoInDays(1);
  if (date === today) return `Today · ${fmtDay(date)}`;
  if (date === tomorrow) return `Tomorrow · ${fmtDay(date)}`;
  return fmtDay(date);
}

function calendarItemHTML(item: CalendarItem): string {
  const labels = (item.labels ?? [])
    .map(
      (label) =>
        tHTML`<span class="calendar-label"><i style="background:${esc(
          label.color
        )}" aria-hidden="true"></i>${esc(label.name)}</span>`
    )
    .join("");
  const classes = [
    "calendar-item",
    item.is_done ? "is-done" : "",
    item.is_overdue && !item.is_done ? "is-overdue" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return `
    <li>
      <button type="button" class="${classes}" data-calendar-item="${esc(
        item.id
      )}" data-calendar-board="${esc(item.board.id)}">
        <span class="calendar-status-dot" aria-hidden="true"></span>
        <span class="calendar-item-main">
          <span class="calendar-item-text">${esc(item.text)}</span>
          <span class="calendar-item-meta">${esc(item.board.name)} · ${esc(
            item.list.title
          )} · ${esc(item.priority_label)} priority${
            item.is_done ? " · Done" : item.is_overdue ? " · Overdue" : ""
          }</span>
          ${labels ? tHTML`<span class="calendar-labels">${labels}</span>` : ""}
        </span>
      </button>
    </li>`;
}

function renderCalendar(): void {
  const body = $("#calendar-modal-body");
  if (!body) return;
  const defaultEnd = isoInDays(30);
  if (!startDate) startDate = isoToday();
  if (!endDate) endDate = defaultEnd;
  const groups = new Map<string, CalendarItem[]>();
  for (const item of items) {
    if (!item.due_date) continue;
    const existing = groups.get(item.due_date);
    if (existing) existing.push(item);
    else groups.set(item.due_date, [item]);
  }
  const groupHTML = Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([date, entries]) => tHTML`
        <section class="calendar-day" aria-label="${esc(dateHeading(date))}">
          <h3 class="calendar-day-head">${esc(dateHeading(date))}</h3>
          <ul class="calendar-list">${entries.map(calendarItemHTML).join("")}</ul>
        </section>`
    )
    .join("");

  body.innerHTML = tHTML`
    <p class="modal-lead">See every card with a due date across your boards and lists.</p>
    <form class="calendar-filter-form" id="calendar-filter-form">
      <div class="field-group">
        <label class="field-label" for="calendar-start">From</label>
        <input class="field-control" id="calendar-start" type="date" value="${esc(
          startDate
        )}" required />
      </div>
      <div class="field-group">
        <label class="field-label" for="calendar-end">To</label>
        <input class="field-control" id="calendar-end" type="date" value="${esc(
          endDate
        )}" required />
      </div>
      <button type="submit" class="btn btn-line">Update</button>
    </form>
    <p class="form-error hidden" id="calendar-error" role="alert" aria-live="assertive"></p>
    <div id="calendar-results">
      ${
        loading
          ? tHTML`<p class="modal-note">Loading calendar…</p>`
          : loadError
          ? tHTML`<div class="empty-state"><strong>Could not load the calendar</strong>${esc(
              loadError
            )}</div>`
          : items.length
          ? groupHTML
          : tHTML`<div class="empty-state"><strong>No due dates in this range</strong>Add due dates to cards to see them on the calendar.</div>`
      }
    </div>`;
  bindCalendar();
}

function bindCalendar(): void {
  const body = $("#calendar-modal-body");
  if (!body) return;
  const form = body.querySelector<HTMLFormElement>("#calendar-filter-form");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const start = form.querySelector<HTMLInputElement>("#calendar-start")?.value || "";
    const end = form.querySelector<HTMLInputElement>("#calendar-end")?.value || "";
    if (!start || !end) {
      setCalendarError("Choose a start and end date.");
      return;
    }
    if (end < start) {
      setCalendarError("End date must be on or after start date.");
      return;
    }
    if (daysBetween(start, end) > 366) {
      setCalendarError("Calendar range cannot exceed 366 days.");
      return;
    }
    startDate = start;
    endDate = end;
    setCalendarError("");
    void loadCalendar();
  });

  body.querySelectorAll<HTMLButtonElement>("[data-calendar-item]").forEach((button) => {
    button.addEventListener("click", () => {
      const itemId = button.dataset.calendarItem;
      const boardId = button.dataset.calendarBoard;
      if (!itemId || !boardId) return;
      void (async () => {
        closeModal("calendar-modal");
        if (state.board?.id !== boardId) await selectBoard(boardId);
        if (state.board?.id === boardId) openCard(itemId);
        else toast("This card is on a board you cannot open right now.", undefined, true);
      })();
    });
  });
}

async function loadCalendar(): Promise<void> {
  const token = ++requestToken;
  loading = true;
  loadError = "";
  renderCalendar();
  try {
    const data = await api.getCalendar(startDate, endDate);
    if (token !== requestToken) return;
    items = Array.isArray(data.items) ? data.items : [];
    startDate = data.start || startDate;
    endDate = data.end || endDate;
  } catch (error) {
    if (token !== requestToken) return;
    items = [];
    loadError =
      error instanceof Error && error.message
        ? error.message
        : "Could not load the calendar.";
  } finally {
    if (token === requestToken) {
      loading = false;
      renderCalendar();
    }
  }
}

export function openCalendarModal(start?: string, end?: string): void {
  if (!featureOn("calendar")) return;
  const body = $("#calendar-modal-body");
  if (!body) return;
  startDate = start || isoToday();
  endDate = end || isoInDays(30);
  items = [];
  loading = true;
  loadError = "";
  body.innerHTML = tHTML`<p class="modal-lead">Loading calendar…</p>`;
  openModal("calendar-modal");
  void loadCalendar();
}

export function initCalendar(): void {
  if (initialized) return;
  initialized = true;
  $("#calendar-btn")?.addEventListener("click", () => openCalendarModal());
  document.addEventListener("astute:open-calendar", () => openCalendarModal());
}
