import { avatarHTML, esc, initials } from "./dom";
import {
  Board,
  BoardMember,
  ItemAssignee,
  ItemLabel,
  Label,
  TodoItem,
  Workspace,
} from "./types";

export const DEFAULT_LABEL_COLOR = "#f2b50d";
const LABEL_FALLBACK = DEFAULT_LABEL_COLOR;
const HEX6 = /^#[0-9a-f]{6}$/;

type BoardPermissionShape = Pick<Board, "is_board_owner" | "role"> | null | undefined;

/**
 * Normalizes `#rgb` / `#rrggbb` values into a safe lowercase 6-digit hex color.
 * Anything invalid falls back to the Astute signal yellow so callers can always
 * drop the result into a style attribute.
 */
export function normalizeHexColor(raw: unknown, fallback = LABEL_FALLBACK): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim().toLowerCase();
  if (HEX6.test(value)) return value;
  if (/^#[0-9a-f]{3}$/.test(value)) {
    return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`;
  }
  return fallback;
}

export function isValidHexColor(raw: unknown): raw is string {
  return typeof raw === "string" && HEX6.test(raw.trim().toLowerCase());
}

function relativeLuminance(hex: string): number {
  const color = normalizeHexColor(hex, "#000000");
  const channels = [1, 3, 5].map((offset) => {
    const value = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a: number, b: number): number {
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

const INK_DARK = "#0c2a3a";
const INK_LIGHT = "#ffffff";

/** Picks whichever ink color meets the stronger WCAG contrast on a hex fill. */
export function labelInkColor(background: string): string {
  const bg = relativeLuminance(background);
  const dark = contrastRatio(bg, relativeLuminance(INK_DARK));
  const light = contrastRatio(bg, relativeLuminance(INK_LIGHT));
  return dark >= light ? INK_DARK : INK_LIGHT;
}

/** Workflow stage inferred from a list title (never from column position). */
export type ColumnStage = "todo" | "doing" | "review" | "done";

const COLUMN_STAGES: Record<string, ColumnStage> = {
  "to do": "todo",
  todo: "todo",
  "to-do": "todo",
  doing: "doing",
  "in progress": "doing",
  "in-progress": "doing",
  wip: "doing",
  "work in progress": "doing",
  progress: "doing",
  review: "review",
  "in review": "review",
  "in-review": "review",
  done: "done",
  completed: "done",
  complete: "done",
};

/** Maps recognised workflow titles (starter stages + target aliases) to a
 * stage tint. Custom titles return undefined and keep the neutral lane
 * (or their saved user colour). */
export function stageForTitle(title: string): ColumnStage | undefined {
  return COLUMN_STAGES[title.trim().toLowerCase()];
}

export function canManageBoardLabels(board: BoardPermissionShape): boolean {
  return Boolean(
    board && (board.is_board_owner || board.role === "owner" || board.role === "admin")
  );
}

export function canManageBoardLists(board: BoardPermissionShape): boolean {
  return Boolean(
    board && (board.is_board_owner || board.role === "owner" || board.role === "admin")
  );
}

export function canManageWorkspace(workspace: Workspace | null | undefined): boolean {
  return Boolean(
    workspace &&
      (workspace.is_owner || workspace.role === "owner" || workspace.role === "admin")
  );
}

export function cardLabelHTML(label: ItemLabel): string {
  const bg = normalizeHexColor(label.color);
  const ink = labelInkColor(bg);
  return `<span class="card-label" style="background:${bg};color:${ink};--label-color:${bg}" title="${esc(
    label.name
  )}">${esc(label.name)}</span>`;
}

export function cardAssigneeHTML(assignee: ItemAssignee): string {
  const name = assignee.name || assignee.email;
  const text = tHTML`Assigned to ${name}`;
  return avatarHTML(assignee, {
    className: "avatar card-assignee",
    title: text,
    ariaLabel: text,
  });
}

export type IdentityDensity = "standard" | "compact";

/** Label pills + identity cluster appended to the card's metadata row.
 * Hierarchy: assignees first, then creator, then explicit Unassigned.
 * Density only changes how many avatars show; the logic is identical. */
export function cardMetaHTML(
  item: Pick<TodoItem, "labels" | "assignees" | "creator"> | null | undefined,
  density: IdentityDensity = "standard"
): string {
  const labels = item?.labels ?? [];
  const assignees = item?.assignees ?? [];
  const labelHTML = labels.length
    ? tHTML`<span class="card-labels">${labels.map(cardLabelHTML).join("")}</span>`
    : "";
  let identityHTML = "";
  if (assignees.length) {
    const cap = density === "compact" ? 1 : 3;
    const shown = assignees.slice(0, cap);
    const overflow = assignees.length - shown.length;
    identityHTML = tHTML`<span class="card-assignees">${shown.map(cardAssigneeHTML).join("")}${
      overflow > 0
        ? tHTML`<span class="avatar card-assignee avatar-more" aria-hidden="true">+${overflow}</span>`
        : ""
    }</span>`;
  } else if (item?.creator) {
    const creatorName = item.creator.name || item.creator.email;
    identityHTML = tHTML`<span class="card-assignees">${avatarHTML(item.creator, {
      className: "avatar card-assignee",
      title: tHTML`Created by ${creatorName}`,
      ariaLabel: tHTML`Created by ${creatorName}`,
    })}</span>`;
  } else {
    // No identity on the card face (absence is not rendered as text);
    // the accessible name still reports "Unassigned." via cardAriaMeta.
    identityHTML = "";
  }
  return labelHTML + identityHTML;
}

/** Screen-reader summary appended to the card's accessible name. */
export function cardAriaMeta(
  item: Pick<TodoItem, "labels" | "assignees" | "creator"> | null | undefined
): string {
  const labels = item?.labels ?? [];
  const assignees = item?.assignees ?? [];
  const parts: string[] = [];
  if (labels.length) parts.push(tHTML`Labels: ${labels.map((label) => label.name).join(", ")}.`);
  if (assignees.length) {
    parts.push(
      tHTML`Assigned to: ${assignees
        .map((assignee) => assignee.name || assignee.email)
        .join(", ")}.`
    );
  }
  if (item?.creator && !assignees.some((a) => a.id === item.creator?.id)) {
    parts.push(
      tHTML`Created by: ${item.creator.name || item.creator.email}.`
    );
  } else if (!item?.creator && !assignees.length) {
    parts.push("Unassigned.");
  }
  return parts.join(" ");
}

function pickerEmptyHTML(editable: boolean, empty: string): string {
  return `<p class="picker-empty">${
    editable ? tHTML`No ${empty} yet.` : tHTML`No ${empty}.`
  }</p>`;
}

/** Checkbox list for toggling labels on a card inside the drawer. */
export function labelPickerHTML(
  labels: Label[] | null | undefined,
  selectedIds: Iterable<string>,
  editable: boolean
): string {
  const list = labels ?? [];
  if (!list.length) return pickerEmptyHTML(editable, "labels");
  const selected = new Set(selectedIds);
  const rows = list
    .map((label) => {
      const id = tHTML`drawer-label-${label.id}`;
      const bg = normalizeHexColor(label.color);
      const ink = labelInkColor(bg);
      return `<li class="picker-row">
        <label class="check-toggle picker-check" for="${esc(id)}">
          <input id="${esc(id)}" type="checkbox" data-drawer-label="${esc(
            label.id
          )}" ${selected.has(label.id) ? "checked" : ""} ${editable ? "" : "disabled"} />
          <span class="label-pill" style="background:${bg};color:${ink}">${esc(
            label.name
          )}</span>
        </label>
      </li>`;
    })
    .join("");
  return `<ul class="picker-list" aria-label="Labels">${rows}</ul>`;
}

/** Checkbox list for toggling assignees on a card inside the drawer. */
export function assigneePickerHTML(
  members: BoardMember[] | null | undefined,
  selectedIds: Iterable<number>,
  editable: boolean
): string {
  const candidates = (members ?? []).filter(
    (member) => member.role !== "guest" && member.role !== "workspace_viewer"
  );
  if (!candidates.length) return pickerEmptyHTML(editable, "board members");
  const selected = new Set(selectedIds);
  const seen = new Set<number>();
  const rows = candidates
    .map((member) => {
      const userId = member.user_id ?? member.id;
      if (seen.has(userId)) return "";
      seen.add(userId);
      const id = tHTML`drawer-assignee-${userId}`;
      const name = member.name || member.email;
      return `<li class="picker-row">
        <label class="check-toggle picker-check" for="${esc(id)}">
          <input id="${esc(id)}" type="checkbox" data-drawer-assignee="${esc(
            userId
          )}" ${selected.has(userId) ? "checked" : ""} ${editable ? "" : "disabled"} />
          ${avatarHTML(member, {
            className: "avatar picker-avatar",
            ariaHidden: true,
          })}
          <span class="picker-name">${esc(name)}</span>
          <span class="picker-role">${esc(member.role)}</span>
        </label>
      </li>`;
    })
    .join("");
  return `<ul class="picker-list" aria-label="Assignees">${rows}</ul>`;
}
