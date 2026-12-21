import Sortable from "sortablejs";
import { api } from "./api";
import { openBoardAudit } from "./audit";
import { cardHTML, PRIORITY_LABEL, updateCardElement } from "./cardView";
import { canManageBoardLabels, canManageBoardLists } from "./chips";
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
let boardRenameInput: HTMLInputElement | null = null;
let renderedBoardId: string | null = null;

// Column position dots: a mobile-only strip below the board scroller (a
// sibling in .main, never inside the wide .board track). Dots are rebuilt
// only when the column count changes; the active dot follows scroll offset.
let boardDotsCount = -1;
let boardDotsActive = -1;
let boardDotsLabel = "";
let boardDotsRaf = 0;

function syncBoardDots(): void {
  const dots = $("#board-dots");
  const scroller = $("#board-scroll");
  const root = $("#board");
  if (!dots || !scroller || !root) return;

  const columns = Array.from(root.querySelectorAll<HTMLElement>(".column"));
  const count = columns.length;
  if (count !== boardDotsCount) {
    boardDotsCount = count;
    boardDotsActive = -1;
    boardDotsLabel = "";
    dots.querySelectorAll(".board-dot").forEach((dot) => dot.remove());
    columns.forEach(() => {
      const dot = document.createElement("span");
      dot.className = "board-dot";
      dot.setAttribute("aria-hidden", "true");
      dots.appendChild(dot);
    });
  }
  dots.classList.toggle("hidden", count <= 1);
  if (!count) return;

  const scrollerRect = scroller.getBoundingClientRect();
  const centre = scrollerRect.left + scrollerRect.width / 2;
  let active = 0;
  let best = Number.POSITIVE_INFINITY;
  columns.forEach((column, index) => {
    const rect = column.getBoundingClientRect();
    const distance = Math.abs(rect.left + rect.width / 2 - centre);
    if (distance < best) {
      best = distance;
      active = index;
    }
  });
  if (active !== boardDotsActive) {
    boardDotsActive = active;
    dots.querySelectorAll(".board-dot").forEach((dot, index) => {
      dot.classList.toggle("is-active", index === active);
    });
  }

  const title =
    columns[active]?.querySelector<HTMLElement>("[data-column-title]")
      ?.textContent ?? "";
  const label = `Column ${active + 1} of ${count}${title ? `: ${title}` : ""}`;
  if (label !== boardDotsLabel) {
    boardDotsLabel = label;
    const labelEl = $("#board-dots-label");
    if (labelEl && labelEl.textContent !== label) labelEl.textContent = label;
  }
}

function scheduleBoardDotsSync(): void {
  if (boardDotsRaf) return;
  boardDotsRaf = window.requestAnimationFrame(() => {
    boardDotsRaf = 0;
    syncBoardDots();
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
  const presetPill = $("#board-preset-pill");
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
    if (title) title.textContent = "Boards";
    if (meta) meta.textContent = "Create a board from the sidebar to get started.";
    if (people) people.innerHTML = "";
    share?.classList.add("hidden");
    newCard?.classList.add("hidden");
    addList?.classList.add("hidden");
    menu?.classList.add("hidden");
    if (workspaceName) workspaceName.textContent = "";
    visibilityPill?.classList.add("hidden");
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
  if (workspaceName) workspaceName.textContent = board.workspace?.name || "No workspace";
  if (presetPill) {
    const preset = board.preset_type ?? "team";
    presetPill.textContent = preset === "personal" ? "Personal board" : "Team board";
    presetPill.dataset.preset = preset;
    presetPill.classList.remove("hidden");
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
  const isBoardOwner = board.is_board_owner || board.is_owner || board.role === "owner";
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
        .map((member) =>
          avatarHTML(member, {
            title: `${member.name || member.email} · ${member.role}`,
            ariaLabel: `${member.name || member.email} · ${member.role}`,
          })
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

  applyBoardAccent(board);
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
      .map((person) =>
        avatarHTML(person, { className: "avatar presence-avatar", ariaHidden: true })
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
    panel.style.width = `${Math.floor(maxWidth)}px`;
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
  panel.style.setProperty("--menu-left", `${Math.round(left)}px`);
  panel.style.setProperty("--menu-top", `${Math.round(top)}px`);
  panel.style.setProperty("--menu-max-height", `${Math.max(0, Math.floor(maxHeight))}px`);
}

function repositionOpenMenus(): void {
  document
    .querySelectorAll<HTMLDetailsElement>("#board-menu[open], .column-menu[open]")
    .forEach((details) => positionFloatingMenu(details));
}

function scheduleMenuReposition(): void {
  if (menuRepositionRaf) return;
  menuRepositionRaf = window.requestAnimationFrame(() => {
    menuRepositionRaf = 0;
    repositionOpenMenus();
  });
}

function handleMenuToggle(event: Event): void {
  const target = event.target;
  if (
    !(target instanceof HTMLDetailsElement) ||
    !target.matches("#board-menu, .column-menu")
  ) {
    return;
  }
  if (target.open) {
    positionFloatingMenu(target);
  } else {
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
    ? `Custom ${kind} color ${selected}, selected`
    : `Custom ${kind} color`;
  return `<input type="color" class="column-color-dot is-custom${isCustomSelected ? " is-selected" : ""}" style="--dot-color:${esc(value)}" ${attrs} value="${esc(value.toLowerCase())}" aria-label="${esc(label)}" title="${esc(isCustomSelected ? `Custom color: ${selected}` : "Custom color")}">`;
}

function columnColorPickerHTML(list: TodoList, selected: string): string {
  const dots = COLUMN_COLORS.map((preset) => {
    const isSelected = preset.value === selected;
    const baseLabel =
      preset.value === ""
        ? "No color"
        : `${preset.name} column color`;
    const swatch =
      preset.value === ""
        ? `<span class="column-color-none" aria-hidden="true"></span>`
        : "";
    return `<button type="button" class="column-color-dot${preset.value === "" ? " is-none" : ""}${isSelected ? " is-selected" : ""}" style="--dot-color:${esc(preset.value || "transparent")}" data-list-color="${esc(preset.value)}" data-color-label="${esc(baseLabel)}" data-list-id="${esc(list.id)}" aria-label="${esc(isSelected ? `${baseLabel}, selected` : baseLabel)}" aria-pressed="${isSelected}" title="${esc(preset.value === "" ? "No color" : preset.name)}">${swatch}</button>`;
  }).join("");
  const custom = customSwatchHTML(
    `data-custom-list-color data-list-id="${esc(list.id)}"`,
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
      preset.value === "" ? "No color" : `${preset.name} board color`;
    const swatch =
      preset.value === ""
        ? `<span class="column-color-none" aria-hidden="true"></span>`
        : "";
    return `<button type="button" class="column-color-dot${preset.value === "" ? " is-none" : ""}${isSelected ? " is-selected" : ""}" style="--dot-color:${esc(preset.value || "transparent")}" data-board-color="${esc(preset.value)}" data-color-label="${esc(baseLabel)}" aria-label="${esc(isSelected ? `${baseLabel}, selected` : baseLabel)}" aria-pressed="${isSelected}" title="${esc(preset.value === "" ? "No color" : preset.name)}">${swatch}</button>`;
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
      dot.setAttribute("aria-label", isSelected ? `${base}, selected` : base);
    });
  column
    .querySelectorAll<HTMLInputElement>("[data-custom-list-color]")
    .forEach((input) => {
      const value = safe || CUSTOM_SWATCH_DEFAULT;
      const isCustomSelected = Boolean(safe) && !isPresetColor(safe);
      input.value = value.toLowerCase();
      input.style.setProperty("--dot-color", value);
      input.classList.toggle("is-selected", isCustomSelected);
      input.title = isCustomSelected ? `Custom color: ${safe}` : "Custom color";
      input.setAttribute(
        "aria-label",
        isCustomSelected
          ? `Custom column color ${safe}, selected`
          : "Custom column color"
      );
    });
}

/** Applies a board accent to the header underline, sidebar item and picker. */
function applyBoardAccent(board: Board, color?: string): void {
  const safe = normalizeAccentColor(color ?? board.color ?? "");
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
    .querySelectorAll<HTMLElement>(`[data-board-id="${CSS.escape(board.id)}"]`)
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
      dot.setAttribute("aria-label", isSelected ? `${base}, selected` : base);
    });
  document
    .querySelectorAll<HTMLInputElement>("[data-board-custom-color]")
    .forEach((input) => {
      const value = safe || CUSTOM_SWATCH_DEFAULT;
      const isCustomSelected = Boolean(safe) && !isPresetColor(safe);
      input.value = value.toLowerCase();
      input.style.setProperty("--dot-color", value);
      input.classList.toggle("is-selected", isCustomSelected);
      input.title = isCustomSelected ? `Custom color: ${safe}` : "Custom color";
      input.setAttribute(
        "aria-label",
        isCustomSelected
          ? `Custom board color ${safe}, selected`
          : "Custom board color"
      );
    });
}

function clearBoardAccentDOM(): void {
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

function columnHTML(list: TodoList, _index: number): string {
  const cards = displayedCards(list);
  const total = list.items.length;
  const done = list.items.filter((item) => item.is_done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const open = list.items.filter((item) => !item.is_done).length;
  const color = columnColor(list);

  const menu = !canManageBoardLists(state.board)
    ? ""
    : `<details class="menu column-menu">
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
    <section class="column${color ? " has-color" : ""}"${color ? ` style="--column-color:${esc(color)}"` : ""} data-list-id="${esc(list.id)}" aria-label="${esc(list.title)} list">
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

export function renderBoard(): void {
  const board = state.board;
  renderHeader(board);
  renderPresence();

  const root = $("#board");
  if (!root) return;

  clearDragFeedback();
  sortables.forEach((instance) => instance.destroy());
  sortables = [];

  // A wholesale board repaint destroys the focused card control. Remember
  // a focused card / complete / edit button so focus can be restored on
  // the replacement node instead of falling back to <body>. Form fields
  // are excluded: quick-add and inline editors manage their own focus.
  const activeBefore = document.activeElement;
  let cardFocus: { cardId: string; kind: "card" | "check" | "action" } | null = null;
  if (
    activeBefore instanceof HTMLElement &&
    root.contains(activeBefore) &&
    !["TEXTAREA", "INPUT", "SELECT"].includes(activeBefore.tagName)
  ) {
    const cardEl = activeBefore.classList.contains("card")
      ? activeBefore
      : activeBefore.closest<HTMLElement>("[data-card-id]");
    const cardId = cardEl?.getAttribute("data-card-id");
    if (cardId) {
      if (activeBefore.classList.contains("card-check")) cardFocus = { cardId, kind: "check" };
      else if (activeBefore.classList.contains("card-action-btn"))
        cardFocus = { cardId, kind: "action" };
      else if (activeBefore.classList.contains("card"))
        cardFocus = { cardId, kind: "card" };
    }
  }

  if (!board) {
    renderedBoardId = null;
    root.innerHTML = `<div class="no-board"><h2>No boards yet</h2><p>Create a board from the sidebar to start.</p></div>`;
    updateHint();
    syncBoardDots();
    return;
  }

  root.innerHTML =
    board.lists.map((list, index) => columnHTML(list, index)).join("") +
    (canManageBoardLists(board) ? newListHTML() : "");

  const boardChanged = board.id !== renderedBoardId;
  renderedBoardId = board.id;

  setupSortables();
  updateHint();
  syncBoardDots();

  if (cardFocus) {
    const nextCard = root.querySelector<HTMLElement>(
      `[data-card-id="${cardFocus.cardId}"]`
    );
    const target =
      cardFocus.kind === "card"
        ? nextCard
        : nextCard?.querySelector<HTMLElement>(
            cardFocus.kind === "check" ? ".card-check" : ".card-action-btn"
          );
    if (target && !(document.activeElement instanceof HTMLElement && root.contains(document.activeElement))) {
      target.focus({ preventScroll: true });
    }
  }

  window.requestAnimationFrame(() => {
    if (boardChanged) {
      const scroller = $("#board-scroll");
      if (scroller) scroller.scrollLeft = 0;
    }
    syncBoardDots();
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
              fromListId === toListId ? "Card reordered" : `Moved to ${targetName}`
            );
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

// ---------------------------------------------------------------------------
// Optimistic check / pin (Phase 1 Stage 2)
//
// Local state and the one affected card paint synchronously in the click
// handler; the network request runs after. Server snapshots reconcile ids
// and fields without a board refresh; failures roll that card back. Focus
// is preserved by updateCardElement. Rapid clicks on the same card coalesce
// into a desired/confirmed loop (same pattern as drawer priority sync), so
// duplicate clicks cannot corrupt state. Pins stay in their separate
// self-scoped slice/endpoint (chart rule A1) — only the timing changes.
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
 * sync resynchronises — it can never make stale data look fresh.
 */
function bumpLocalRevision(): void {
  if (state.board) state.board.revision += 1;
}

function setCardBusy(itemId: string, busy: boolean): void {
  const card = document.querySelector<HTMLElement>(`.card[data-card-id="${itemId}"]`);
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
  if (metaOpen) metaOpen.textContent = `${board.open_count} open`;
  const cards = allCards(board);
  const base = cards.filter(
    (item) => matchesQuery(item, state.query.trim()) && itemMatchesFeatureFilters(item)
  );
  const counts: Record<FilterMode, number> = {
    all: base.length,
    open: base.filter((item) => !item.is_done).length,
    done: base.filter((item) => item.is_done).length,
  };
  (Object.keys(counts) as FilterMode[]).forEach((mode) => {
    const el = document.getElementById(`filter-count-${mode}`);
    if (el) el.textContent = String(counts[mode]);
  });
  for (const list of board.lists) {
    const column = document.querySelector<HTMLElement>(`.column[data-list-id="${list.id}"]`);
    if (!column) continue;
    const countEl = column.querySelector<HTMLElement>(".column-count");
    if (countEl) countEl.textContent = String(displayedCards(list).length);
    const total = list.items.length;
    const done = list.items.filter((item) => item.is_done).length;
    const bar = column.querySelector<HTMLElement>(".column-progress i");
    if (bar) bar.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
  }
}

/**
 * Places ONE card node at its correct sibling position (Stage 3 optimisation:
 * measured full-list re-append pushed 300-card move commit p95 to 11.2ms).
 * Sibling order is already correct after a move/toggle/create of one card.
 */
function placeCardInListOrder(itemId: string): void {
  const located = locateItem(itemId);
  if (!located || located.parent) return;
  const container = document.querySelector<HTMLElement>(
    `.cards[data-cards-for="${located.list.id}"]`,
  );
  const el = document.querySelector<HTMLElement>(`.card[data-card-id="${itemId}"]`);
  if (!container || !el) return;
  const ordered = displayedCards(located.list);
  const idx = ordered.findIndex((entry) => entry.id === itemId);
  if (idx === -1) {
    el.remove();
    ensureColumnEmptyState(located.list.id);
    return;
  }
  if (ordered.length) container.querySelector(".column-empty")?.remove();
  const nextItem = ordered[idx + 1];
  const ref = nextItem
    ? container.querySelector<HTMLElement>(`[data-card-id="${nextItem.id}"]`)
    : null;
  if (ref) container.insertBefore(el, ref);
  else container.appendChild(el);
}

function ensureColumnEmptyState(listId: string): void {
  const list = findList(listId);
  const container = document.querySelector<HTMLElement>(
    `.cards[data-cards-for="${listId}"]`,
  );
  if (!list || !container) return;
  if (displayedCards(list).length || container.querySelector(".column-empty")) return;
  const empty = document.createElement("div");
  empty.className = "column-empty";
  empty.innerHTML = `<span class="column-empty-icon" aria-hidden="true">${ICONS.plus}</span><span>${emptyMessage()}</span>`;
  container.appendChild(empty);
}

function paintPinCard(itemId: string): void {
  const located = locateItem(itemId);
  if (located) updateCardElement(located.item, located.list.can_edit);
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
  updateCardElement(located.item, located.list.can_edit);
  setCardBusy(itemId, checkSync.get(itemId)?.saving ?? false);
  paintCountsAfterLocalChange();
}

function insertCardElement(itemId: string): void {
  const located = locateItem(itemId);
  if (!located || located.parent) return;
  if (document.querySelector(`[data-card-id="${itemId}"]`)) {
    updateCardElement(located.item, located.list.can_edit);
    return;
  }
  const container = document.querySelector<HTMLElement>(
    `.cards[data-cards-for="${located.list.id}"]`
  );
  if (!container) return;
  const tpl = document.createElement("template");
  tpl.innerHTML = cardHTML(located.item, located.list.can_edit).trim();
  const node = tpl.content.firstElementChild;
  if (node) container.appendChild(node);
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
          insertCardElement(result.next_item.id);
          placeCardInListOrder(result.next_item.id);
        }
      }
      // Preserve a newer optimistic value queued during the flight.
      if (sync.desired !== target) applyCheckLocal(itemId, sync.desired);
      else {
        const located = locateItem(itemId);
        if (located) updateCardElement(located.item, located.list.can_edit);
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
    toast(`Completed - next occurrence ${fmtDay(lastNextDue)}`);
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
// existing move endpoint/contract — no client-generated persistent IDs.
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
    const el = document.querySelector<HTMLElement>(`.card[data-card-id="${itemId}"]`);
    const targetContainer = document.querySelector<HTMLElement>(
      `.cards[data-cards-for="${toListId}"]`,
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
      if (located) updateCardElement(located.item, located.list.can_edit);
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
      const el = document.querySelector<HTMLElement>(`.card[data-card-id="${itemId}"]`);
      const sourceContainer = document.querySelector<HTMLElement>(
        `.cards[data-cards-for="${fromListId}"]`,
      );
      if (el && sourceContainer) sourceContainer.appendChild(el);
      const located = locateItem(itemId);
      if (located) updateCardElement(located.item, located.list.can_edit);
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

export interface OptimisticCreatePayload {
  text: string;
  priority: Priority;
  due_date: string | null;
  recurrence?: TodoItem["recurrence"];
}

/**
 * Shared optimistic create (Phase 2): inserts an in-memory temp card
 * (controls disabled, aria-busy, never persisted), then replaces it with
 * the authoritative server item on ack — no board refresh. On failure the
 * temp card is rolled back and the error rethrown for caller handling.
 * Used by quick-add and the modal composer. Existing server contract only.
 */
export async function optimisticCreateCard(
  listId: string,
  payload: OptimisticCreatePayload,
): Promise<TodoItem> {
  const tempId = `temp-${crypto.randomUUID()}`;
  const list = findList(listId);
  const temp: TodoItem = {
    id: tempId,
    text: payload.text,
    notes: "",
    is_done: false,
    due_date: payload.due_date,
    is_overdue: false,
    position: list ? list.items.length + 1 : 0,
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
    insertCardElement(tempId);
    const el = document.querySelector<HTMLElement>(`.card[data-card-id="${tempId}"]`);
    el?.classList.add("is-pending");
    el?.setAttribute("aria-busy", "true");
    el?.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      b.disabled = true;
    });
    placeCardInListOrder(tempId);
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
    document.querySelector(`[data-card-id="${tempId}"]`)?.remove();
    insertServerItem(item, listId);
    if (isDefaultBoardView()) {
      insertCardElement(item.id);
      placeCardInListOrder(item.id);
      const el = document.querySelector<HTMLElement>(`.card[data-card-id="${item.id}"]`);
      el?.classList.add("flash");
      window.setTimeout(() => el?.classList.remove("flash"), 1200);
    } else {
      requestRender("board");
    }
    paintCountsAfterLocalChange();
    return item;
  } catch (error) {
    removeItemLocal(tempId);
    document.querySelector(`[data-card-id="${tempId}"]`)?.remove();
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

  const ok = await moveCardOptimistic(itemId, target.id, null);
  if (ok) {
    toast(`Moved to ${target.title}`);
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-card-id="${itemId}"]`)?.focus({ preventScroll: true });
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
        !details.matches("#board-menu, .column-menu")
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
      if (document.querySelector("#board-menu[open], .column-menu[open]")) {
        closeMenus();
      }
    },
    { passive: true }
  );
  window.addEventListener("resize", scheduleBoardDotsSync, { passive: true });
  window.addEventListener("resize", scheduleMenuReposition, { passive: true });
  window.visualViewport?.addEventListener("resize", scheduleMenuReposition, {
    passive: true,
  });
  syncBoardDots();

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
