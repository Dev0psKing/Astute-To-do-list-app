import { api, UpdateItemPayload } from "./api";
import { openWorkspaceAudit } from "./audit";
import {
  DEFAULT_LABEL_COLOR,
  canManageBoardLabels,
  canManageWorkspace,
  normalizeHexColor,
} from "./chips";
import {
  applyItemSnapshot,
  locateItem,
  refresh,
  requestRender,
} from "./controller";
import {
  $,
  $$,
  ICONS,
  closeModal,
  avatarHTML,
  confirmAction,
  esc,
  initials,
  openModal,
  showError,
  toast,
} from "./dom";
import { featureOn } from "./flags";
import { state } from "./state";
import {
  BoardPreset,
  BoardVisibility,
  Label,
  TodoItem,
  Workspace,
  WorkspaceMember,
} from "./types";

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function errorText(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "We couldn't save that change. Check your connection and try again.";
}

function setRegionError(id: string, message: string): void {
  const el = document.getElementById(id);
  if (!el) {
    if (message) showError(new Error(message));
    return;
  }
  el.textContent = message;
  el.classList.toggle("hidden", !message);
}

// ---------------------------------------------------------------------------
// Toolbar filters: label + assigned to me
// ---------------------------------------------------------------------------

let filterSignature: string | null = null;

export function itemMatchesFeatureFilters(item: TodoItem): boolean {
  if (state.labelFilter) {
    const labels = item.labels ?? [];
    if (!labels.some((label) => label.id === state.labelFilter)) return false;
  }
  if (state.assignedToMe) {
    const selfId = state.selfId;
    if (selfId === null) return false;
    const assignees = item.assignees ?? [];
    if (!assignees.some((assignee) => assignee.id === selfId)) return false;
  }
  return true;
}

export function clearMyTasksNavFromFeatures(): void {
  state.myTasksActive = false;
  const btn = document.querySelector<HTMLElement>("#nav-my-tasks");
  btn?.classList.remove("is-active");
  btn?.removeAttribute("aria-current");
  btn?.setAttribute("aria-pressed", "false");
  btn?.setAttribute("aria-label", "My Tasks: show tasks assigned to you");
  const home = document.querySelector<HTMLElement>(".side-nav-item[href='/']");
  if (home && !home.classList.contains("is-active")) {
    document
      .querySelectorAll<HTMLElement>(".side-nav-item.is-active")
      .forEach((node) => {
        node.classList.remove("is-active");
        node.removeAttribute("aria-current");
      });
    home.classList.add("is-active");
    home.setAttribute("aria-current", "page");
  }
  const status = document.querySelector<HTMLElement>("#my-tasks-status");
  if (status) status.textContent = "";
}

export function renderBoardFeatureFilters(): void {
  const container = $("#board-feature-filters");
  if (!container) return;

  const board = state.board;
  const labels = board?.labels ?? [];
  const members = board?.members ?? [];

  // Drop stale filter state before filter counts are derived from it.
  if (state.labelFilter && !labels.some((label) => label.id === state.labelFilter)) {
    state.labelFilter = null;
  }
  if (state.assignedToMe && members.length === 0) {
    state.assignedToMe = false;
    clearMyTasksNavFromFeatures();
  }

  const showLabels = labels.length > 0;
  const showAssigned = members.length > 0;
  const signature = showLabels
    ? labels.map((label) => tHTML`${label.id}\u0001${label.name}`).join("\u0002")
    : "no-labels";

  if (filterSignature !== signature) {
    const active = document.activeElement as HTMLElement | null;
    const focusId = active && container.contains(active) ? active.id : "";
    const options = labels
      .map(
        (label) =>
          tHTML`<option value="${esc(label.id)}">${esc(label.name)}</option>`
      )
      .join("");
    container.innerHTML = tHTML`
      <label class="sr-only" for="label-filter-select">Filter by label</label>
      <select id="label-filter-select" class="field-control feature-filter-select">
        <option value="">All labels</option>
        ${options}
      </select>
      <button id="assigned-filter-btn" class="btn-text feature-filter-btn" type="button" aria-pressed="false">Assigned to me</button>`;
    filterSignature = signature;
    if (focusId) document.getElementById(focusId)?.focus();
  }

  const select = container.querySelector<HTMLSelectElement>("#label-filter-select");
  if (select) {
    select.classList.toggle("hidden", !showLabels);
    select.disabled = !showLabels;
    const desired = state.labelFilter ?? "";
    if (select.value !== desired) select.value = desired;
    if (state.labelFilter && select.value !== state.labelFilter) {
      state.labelFilter = null;
      select.value = "";
    }
  }

  const assignedButton = container.querySelector<HTMLButtonElement>(
    "#assigned-filter-btn"
  );
  if (assignedButton) {
    assignedButton.classList.toggle("hidden", !showAssigned);
    assignedButton.disabled = !showAssigned;
    assignedButton.setAttribute("aria-pressed", String(state.assignedToMe));
  }

  container.classList.toggle("hidden", !showLabels && !showAssigned);
}

// ---------------------------------------------------------------------------
// Board visibility
// ---------------------------------------------------------------------------

export async function setBoardVisibility(
  visibility: BoardVisibility
): Promise<void> {
  const board = state.board;
  if (!board || !board.can_manage) return;
  if ((board.visibility ?? "private") === visibility) return;

  try {
    const { board: updated } = await api.updateBoard(board.id, { visibility });
    if (state.board?.id === board.id) {
      state.board.visibility = updated.visibility ?? visibility;
      if (updated.workspace !== undefined) {
        state.board.workspace = updated.workspace;
      }
      state.board.updated_at = updated.updated_at;
    }
    requestRender("board", "sidebar");
    await refresh();
    toast(
      visibility === "workspace"
        ? "Board shared with workspace"
        : "Board is private again"
    );
  } catch (error) {
    showError(error);
  }
}

// ---------------------------------------------------------------------------
// Board preset + review (Phase 2 §2.2; preset is owner-only, review needs
// can_manage and a team board - the server enforces both, UI mirrors the
// backend-supplied fields only)
// ---------------------------------------------------------------------------

export async function setBoardPreset(preset: BoardPreset): Promise<void> {
  const board = state.board;
  if (!board || !(board.is_board_owner || board.is_owner || board.role === "owner")) return;
  if ((board.preset_type ?? "team") === preset) return;

  try {
    const { board: updated } = await api.updateBoard(board.id, { preset_type: preset });
    if (state.board?.id === board.id) {
      state.board.preset_type = updated.preset_type ?? preset;
      state.board.review_enabled = updated.review_enabled ?? false;
      state.board.updated_at = updated.updated_at;
    }
    requestRender("board", "sidebar");
    await refresh();
    toast(
      preset === "personal"
        ? "Personal board: review is unavailable, approvals are kept"
        : "Team board: review can be turned on in board settings"
    );
  } catch (error) {
    showError(error, "the board settings change");
  }
}

export async function setBoardReview(enabled: boolean): Promise<void> {
  const board = state.board;
  if (!board || !board.can_manage) return;
  if (board.preset_type !== "team") return;
  if (Boolean(board.review_enabled) === enabled) return;

  try {
    const { board: updated } = await api.updateBoard(board.id, { review_enabled: enabled });
    if (state.board?.id === board.id) {
      state.board.review_enabled = updated.review_enabled ?? enabled;
      state.board.updated_at = updated.updated_at;
    }
    requestRender("board", "sidebar");
    await refresh();
    toast(
      enabled
        ? "Review on: cards can be marked awaiting approval"
        : "Review hidden: existing approval states are kept"
    );
  } catch (error) {
    showError(error, "the board settings change");
  }
}

// ---------------------------------------------------------------------------
// Label manager modal
// ---------------------------------------------------------------------------

function labelRowHTML(label: Label): string {
  const color = normalizeHexColor(label.color);
  return `
    <form class="label-edit-row" data-label-row="${esc(label.id)}">
      <input class="label-color-input" type="color" value="${color}" data-label-color="${esc(
        label.id
      )}" aria-label="Color for ${esc(label.name)}" />
      <input class="field-control label-name-input" type="text" maxlength="50" value="${esc(
        label.name
      )}" data-label-name-input="${esc(label.id)}" aria-label="Name for ${esc(
        label.name
      )}" required />
      <button class="btn btn-line btn-sm" type="submit">Save</button>
      <button class="btn-text danger-text label-delete-btn" type="button" data-label-delete="${esc(
        label.id
      )}" aria-label="Delete label ${esc(label.name)}" title="Delete label">${
        ICONS.trash
      }</button>
    </form>`;
}

function bindLabelManager(boardId: string): void {
  const body = $("#labels-modal-body");
  if (!body) return;
  const setError = (message: string): void =>
    setRegionError("labels-modal-error", message);

  const addForm = body.querySelector<HTMLFormElement>("#label-add-form");
  addForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (state.board?.id !== boardId) return;
    const nameInput = addForm.querySelector<HTMLInputElement>("#new-label-name");
    const colorInput = addForm.querySelector<HTMLInputElement>("#new-label-color");
    if (!nameInput || !colorInput) return;
    const name = nameInput.value.trim();
    if (!name) {
      setError("Label name cannot be empty.");
      nameInput.focus();
      return;
    }
    setError("");
    const submit = addForm.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    api
      .createLabel(boardId, name, normalizeHexColor(colorInput.value))
      .then(async ({ label }) => {
        await refresh();
        if (state.board?.id !== boardId || !canManageBoardLabels(state.board)) {
          closeModal("labels-modal");
          return;
        }
        renderLabelManager("#new-label-name");
        toast(tHTML`Added label “${label.name}”`);
      })
      .catch((error: unknown) => {
        setError(errorText(error));
        if (submit) submit.disabled = false;
      });
  });

  $$<HTMLFormElement>("[data-label-row]", body).forEach((form) => {
    const labelId = form.dataset.labelRow;
    if (!labelId) return;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (state.board?.id !== boardId) return;
      const nameInput = form.querySelector<HTMLInputElement>(
        tHTML`[data-label-name-input="${labelId}"]`
      );
      const colorInput = form.querySelector<HTMLInputElement>(
        tHTML`[data-label-color="${labelId}"]`
      );
      if (!nameInput || !colorInput) return;
      const name = nameInput.value.trim();
      if (!name) {
        setError("Label name cannot be empty.");
        nameInput.focus();
        return;
      }
      setError("");
      const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
      if (submit) submit.disabled = true;
      api
        .updateLabel(labelId, {
          name,
          color: normalizeHexColor(colorInput.value),
        })
        .then(async ({ label }) => {
          await refresh();
          if (state.board?.id !== boardId || !canManageBoardLabels(state.board)) {
            closeModal("labels-modal");
            return;
          }
          renderLabelManager(tHTML`[data-label-name-input="${labelId}"]`);
          toast(tHTML`Saved label “${label.name}”`);
        })
        .catch((error: unknown) => {
          setError(errorText(error));
          if (submit) submit.disabled = false;
        });
    });
  });

  $$<HTMLButtonElement>("[data-label-delete]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const labelId = button.dataset.labelDelete;
      if (!labelId || state.board?.id !== boardId) return;
      const labelName =
        state.board.labels?.find((entry) => entry.id === labelId)?.name || "this label";
      void (async () => {
        const ok = await confirmAction({
          title: tHTML`Delete “${labelName}”?`,
          message: "Cards keep their other labels. This cannot be undone.",
          confirmLabel: "Delete label",
        });
        if (!ok) return;
        setError("");
        button.disabled = true;
        try {
          await api.deleteLabel(labelId);
          await refresh();
          if (state.board?.id !== boardId || !canManageBoardLabels(state.board)) {
            closeModal("labels-modal");
            return;
          }
          renderLabelManager("#new-label-name");
          toast(tHTML`Deleted label “${labelName}”`);
        } catch (error) {
          button.disabled = false;
          setError(errorText(error));
        }
      })();
    });
  });
}

function renderLabelManager(focusSelector?: string): void {
  const body = $("#labels-modal-body");
  if (!body) return;
  const board = state.board;
  if (!board || !canManageBoardLabels(board)) {
    body.innerHTML = tHTML`<div class="empty-state"><strong>Labels are managed by the board owner or an admin.</strong></div>`;
    return;
  }

  const labels = board.labels ?? [];
  body.innerHTML = tHTML`
    <p class="modal-lead">Labels are shared across every card on this board. Pick any color and add as many as you need.</p>
    <p class="form-error hidden" id="labels-modal-error" role="alert" aria-live="assertive"></p>
    <form class="label-add-form" id="label-add-form">
      <label class="field-label" for="new-label-name">New label</label>
      <div class="label-add-row">
        <input id="new-label-name" class="field-control" type="text" maxlength="50" placeholder="Label name" autocomplete="off" required data-autofocus />
        <input id="new-label-color" class="label-color-input" type="color" value="${DEFAULT_LABEL_COLOR}" aria-label="New label color" />
        <button class="btn btn-primary" type="submit">Add label</button>
      </div>
    </form>
    <h3 class="modal-subhead">Labels on this board</h3>
    <div class="label-manager-list">
      ${
        labels.length
          ? labels.map(labelRowHTML).join("")
          : tHTML`<p class="modal-note">No labels yet. Add one above to start tagging cards.</p>`
      }
    </div>`;
  bindLabelManager(board.id);

  if (focusSelector) {
    const target = body.querySelector<HTMLElement>(focusSelector);
    target?.focus();
  }
}

export function openLabelManager(): void {
  const board = state.board;
  if (!board) return;
  if (!canManageBoardLabels(board)) {
    toast("Only the board owner or an admin can manage labels.", undefined, true);
    return;
  }
  renderLabelManager();
  openModal("labels-modal");
}

// ---------------------------------------------------------------------------
// Workspace modal
// ---------------------------------------------------------------------------

let workspaceModalRequest = 0;

function memberRowHTML(member: WorkspaceMember, canManage: boolean): string {
  const isOwnerRow = member.role === "owner";
  let controls: string;
  if (isOwnerRow) {
    controls = '<span class="role-tag owner">Owner</span>';
  } else if (canManage) {
    controls = tHTML`
      <select class="role-select" data-workspace-member-role="${member.user_id}" aria-label="Role for ${esc(
        member.email
      )}">
        <option value="admin" ${member.role === "admin" ? "selected" : ""}>Admin</option>
        <option value="member" ${member.role === "member" ? "selected" : ""}>Member</option>
      </select>
      <button class="icon-plain" type="button" data-workspace-member-remove="${
        member.user_id
      }" aria-label="Remove ${esc(member.email)}" title="Remove member">${ICONS.close}</button>`;
  } else {
    controls = tHTML`<span class="role-tag">${esc(member.role)}</span>`;
  }

  return `
    <div class="member-row">
      ${avatarHTML(member, { ariaHidden: true })}
      <div class="member-id">
        <strong>${esc(member.name || member.email)}</strong>
        <span>${esc(member.email)}</span>
      </div>
      ${controls}
    </div>`;
}

function renderWorkspaceModal(workspace: Workspace, focusSelector?: string): void {
  const body = $("#workspace-modal-body");
  if (!body) return;
  const canManage = canManageWorkspace(workspace);
  const members = workspace.members ?? [];
  const workspaceTools = [
    featureOn("audit") && canManageWorkspace(workspace)
      ? tHTML`<button class="btn btn-line btn-sm" id="workspace-audit-btn" type="button">View audit log</button>`
      : "",
    featureOn("templates")
      ? tHTML`<button class="btn btn-line btn-sm" id="workspace-templates-btn" type="button">Workspace templates</button>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  const identity = canManage
    ? tHTML`
      <form class="workspace-rename-form" id="workspace-rename-form">
        <label class="field-label" for="workspace-name-input">Workspace name</label>
        <div class="workspace-rename-row">
          <input id="workspace-name-input" class="field-control" type="text" maxlength="150" value="${esc(
            workspace.name
          )}" required />
          <button class="btn btn-line" type="submit">Save name</button>
        </div>
      </form>`
    : tHTML`
      <div class="field-group">
        <span class="field-label">Workspace name</span>
        <p class="workspace-name-readonly">${esc(workspace.name)}</p>
      </div>`;

  const addMember = canManage
    ? tHTML`
      <form class="invite-form workspace-member-form" id="workspace-add-member-form">
        <label class="sr-only" for="workspace-add-email">Email address</label>
        <input class="field-control" id="workspace-add-email" type="email" placeholder="teammate@example.com" autocomplete="off" required />
        <select class="field-control" id="workspace-add-role" aria-label="Workspace role">
          <option value="member" selected>Member</option>
          <option value="admin">Admin</option>
        </select>
        <button class="btn btn-primary" type="submit">Add member</button>
      </form>
      <p class="member-list-note">Admins manage this workspace, its members and boards. Members can view boards shared with the workspace. The email must belong to an existing Astute account.</p>`
    : tHTML`<p class="member-list-note">Only the workspace owner or an admin can manage members and settings.</p>`;

  body.innerHTML = tHTML`
    <p class="modal-lead">Manage “${esc(
      workspace.name
    )}” and who can collaborate inside it.</p>
    <p class="form-error hidden" id="workspace-modal-error" role="alert" aria-live="assertive"></p>
    ${identity}
    ${workspaceTools ? tHTML`<div class="workspace-tools">${workspaceTools}</div>` : ""}
    <h3 class="modal-subhead">Members</h3>
    <div class="member-list">
      ${
        members.length
          ? members.map((member) => memberRowHTML(member, canManage)).join("")
          : '<p class="modal-note">No members yet.</p>'
      }
    </div>
    ${addMember}
    ${
      workspace.is_owner
        ? tHTML`<div class="workspace-danger-zone">
             <h3 class="modal-subhead">Archive workspace</h3>
             <p class="modal-note">Archiving hides this workspace from everyone and archives its boards. You can restore archived boards from Trash.</p>
             <button class="btn btn-danger" id="workspace-archive-btn" type="button">Archive workspace</button>
           </div>`
        : ""
    }`;
  bindWorkspaceModal(workspace);

  if (focusSelector) {
    const target =
      body.querySelector<HTMLElement>(focusSelector) ||
      body.querySelector<HTMLElement>(
        "input:not([disabled]), select:not([disabled]), button:not([disabled])"
      );
    target?.focus();
  }
}

function bindWorkspaceModal(workspace: Workspace): void {
  const body = $("#workspace-modal-body");
  if (!body) return;
  const setError = (message: string): void =>
    setRegionError("workspace-modal-error", message);

  const modalOpen = (): boolean =>
    $("#workspace-modal")?.classList.contains("open") ?? false;

  body
    .querySelector<HTMLButtonElement>("#workspace-audit-btn")
    ?.addEventListener("click", () => {
      openWorkspaceAudit(workspace.id);
    });
  body
    .querySelector<HTMLButtonElement>("#workspace-templates-btn")
    ?.addEventListener("click", () => {
      document.dispatchEvent(
        new CustomEvent("astute:open-templates", {
          detail: { workspaceId: workspace.id },
        })
      );
    });

  const finish = async (
    updated: Workspace,
    focusSelector: string
  ): Promise<void> => {
    if (modalOpen()) renderWorkspaceModal(updated, focusSelector);
    await refresh();
  };

  const renameForm = body.querySelector<HTMLFormElement>("#workspace-rename-form");
  renameForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = renameForm.querySelector<HTMLInputElement>("#workspace-name-input");
    if (!input) return;
    const name = input.value.trim();
    if (!name) {
      setError("Workspace name cannot be empty.");
      input.focus();
      return;
    }
    setError("");
    const submit = renameForm.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    api
      .renameWorkspace(workspace.id, name)
      .then(async ({ workspace: updated }) => {
        await finish(updated, "#workspace-name-input");
        if (modalOpen()) toast("Workspace renamed");
      })
      .catch((error: unknown) => {
        setError(errorText(error));
        if (submit) submit.disabled = false;
      });
  });

  $$<HTMLSelectElement>("[data-workspace-member-role]", body).forEach((select) => {
    const previous = select.value;
    select.addEventListener("change", () => {
      const userId = Number(select.dataset.workspaceMemberRole);
      const role = select.value as Exclude<WorkspaceMember["role"], "owner">;
      if (!Number.isFinite(userId) || (role !== "admin" && role !== "member")) {
        select.value = previous;
        return;
      }
      select.disabled = true;
      setError("");
      api
        .updateWorkspaceMember(workspace.id, userId, role)
        .then(async ({ workspace: updated }) => {
          await finish(updated, tHTML`[data-workspace-member-role="${userId}"]`);
          if (modalOpen()) toast("Member role updated");
        })
        .catch((error: unknown) => {
          setError(errorText(error));
          select.value = previous;
          select.disabled = false;
        });
    });
  });

  $$<HTMLButtonElement>("[data-workspace-member-remove]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const userId = Number(button.dataset.workspaceMemberRemove);
      if (!Number.isFinite(userId)) return;
      const member = (workspace.members ?? []).find(
        (entry) => entry.user_id === userId
      );
      const label = member?.name || member?.email || "this member";
      void (async () => {
        const ok = await confirmAction({
          title: tHTML`Remove ${label}?`,
          message:
            "They will lose access to this workspace and the boards shared through it.",
          confirmLabel: "Remove member",
        });
        if (!ok) return;
        setError("");
        button.disabled = true;
        try {
          const { workspace: updated } = await api.removeWorkspaceMember(
            workspace.id,
            userId
          );
          await finish(updated, "#workspace-add-email");
          if (modalOpen()) toast("Member removed");
        } catch (error) {
          button.disabled = false;
          setError(errorText(error));
        }
      })();
    });
  });

  const addForm = body.querySelector<HTMLFormElement>("#workspace-add-member-form");
  addForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const emailInput = addForm.querySelector<HTMLInputElement>("#workspace-add-email");
    const roleSelect = addForm.querySelector<HTMLSelectElement>("#workspace-add-role");
    if (!emailInput || !roleSelect) return;
    const email = emailInput.value.trim();
    const role = roleSelect.value as Exclude<WorkspaceMember["role"], "owner">;
    if (!email) {
      setError("Enter an email address.");
      emailInput.focus();
      return;
    }
    if (role !== "admin" && role !== "member") return;
    setError("");
    const submit = addForm.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    api
      .addWorkspaceMember(workspace.id, email, role)
      .then(async ({ workspace: updated }) => {
        await finish(updated, "#workspace-add-email");
        if (modalOpen()) toast(tHTML`Added ${email} to workspace`);
      })
      .catch((error: unknown) => {
        setError(errorText(error));
        if (submit) submit.disabled = false;
      });
  });

  const archiveButton = body.querySelector<HTMLButtonElement>("#workspace-archive-btn");
  archiveButton?.addEventListener("click", () => {
    void (async () => {
      const ok = await confirmAction({
        title: tHTML`Archive “${workspace.name}”?`,
        message:
          "The workspace disappears from your sidebar and its boards are archived. You can restore boards from Trash.",
        confirmLabel: "Archive workspace",
      });
      if (!ok) return;
      setError("");
      archiveButton.disabled = true;
      try {
        await api.archiveWorkspace(workspace.id);
        closeModal("workspace-modal");
        await refresh();
        toast(tHTML`Archived workspace “${workspace.name}”`);
      } catch (error) {
        archiveButton.disabled = false;
        setError(errorText(error));
      }
    })();
  });
}

export async function openWorkspaceModal(workspaceId: string): Promise<void> {
  const body = $("#workspace-modal-body");
  if (!body) return;
  const request = ++workspaceModalRequest;
  body.innerHTML = tHTML`<p class="modal-lead">Loading workspace…</p>`;
  openModal("workspace-modal");

  try {
    const { workspace } = await api.getWorkspace(workspaceId);
    if (request !== workspaceModalRequest) return;
    if (!$("#workspace-modal")?.classList.contains("open")) return;
    renderWorkspaceModal(workspace);
    const target = body.querySelector<HTMLElement>(
      canManageWorkspace(workspace)
        ? "#workspace-name-input:not([disabled])"
        : "#workspace-modal-body button, #workspace-modal-body select"
    );
    (target || $("#workspace-modal .modal-head .icon-btn"))?.focus();
  } catch (error) {
    if (request !== workspaceModalRequest) return;
    if (!$("#workspace-modal")?.classList.contains("open")) return;
    body.innerHTML = tHTML`<div class="empty-state"><strong>Could not load this workspace</strong>${esc(
      errorText(error)
    )}</div>`;
    $("#workspace-modal .modal-head .icon-btn")?.focus();
  }
}

// ---------------------------------------------------------------------------
// Drawer label / assignee pickers
// ---------------------------------------------------------------------------

interface PickerSync {
  desiredLabels: Set<string>;
  desiredAssignees: Set<number>;
  dirtyLabels: boolean;
  dirtyAssignees: boolean;
  saving: boolean;
}

const pickerSync = new Map<string, PickerSync>();

function pickerIds(item: TodoItem | undefined): {
  labels: Set<string>;
  assignees: Set<number>;
} {
  return {
    labels: new Set((item?.labels ?? []).map((label) => label.id)),
    assignees: new Set((item?.assignees ?? []).map((assignee) => assignee.id)),
  };
}

function ensurePickerSync(itemId: string): PickerSync {
  let sync = pickerSync.get(itemId);
  if (!sync) {
    const ids = pickerIds(locateItem(itemId)?.item);
    sync = {
      desiredLabels: ids.labels,
      desiredAssignees: ids.assignees,
      dirtyLabels: false,
      dirtyAssignees: false,
      saving: false,
    };
    pickerSync.set(itemId, sync);
  }
  return sync;
}

function paintDrawerPickerInputs(
  itemId: string,
  labels?: Set<string>,
  assignees?: Set<number>
): void {
  if (state.openCardId !== itemId) return;
  const content = $("#drawer-content");
  if (!content) return;
  const current = locateItem(itemId)?.item;
  const labelIds = labels ?? new Set((current?.labels ?? []).map((label) => label.id));
  const assigneeIds =
    assignees ?? new Set((current?.assignees ?? []).map((assignee) => assignee.id));

  $$<HTMLInputElement>("[data-drawer-label]", content).forEach((input) => {
    const id = input.dataset.drawerLabel;
    if (id) input.checked = labelIds.has(id);
  });
  $$<HTMLInputElement>("[data-drawer-assignee]", content).forEach((input) => {
    const id = Number(input.dataset.drawerAssignee);
    if (Number.isFinite(id)) input.checked = assigneeIds.has(id);
  });

  // Keep the read-only summary pill in the main column in sync with the
  // sidebar picker (sidebar control stays authoritative).
  const metaAssignees = content.querySelector<HTMLElement>("#drawer-meta-assignees");
  if (metaAssignees) {
    const assigned = current?.assignees ?? [];
    metaAssignees.innerHTML = assigned.length
      ? assigned
          .slice(0, 3)
          .map((assignee) =>
            avatarHTML(assignee, {
              className: "avatar drawer-meta-avatar",
              ariaLabel: tHTML`Assigned to ${assignee.name || assignee.email}`,
            })
          )
          .join("") +
        (assigned.length > 3
          ? tHTML`<span class="avatar drawer-meta-avatar avatar-more" aria-hidden="true">+${assigned.length - 3}</span>`
          : "")
      : tHTML`<span class="drawer-meta-empty">Unassigned</span>`;
  }
}

async function flushPickerSync(itemId: string, sync: PickerSync): Promise<void> {
  sync.saving = true;
  while (sync.dirtyLabels || sync.dirtyAssignees) {
    const payload: UpdateItemPayload = {};
    const sendLabels = sync.dirtyLabels;
    const sendAssignees = sync.dirtyAssignees;
    if (sendLabels) {
      payload.label_ids = Array.from(sync.desiredLabels);
      sync.dirtyLabels = false;
    }
    if (sendAssignees) {
      payload.assignee_ids = Array.from(sync.desiredAssignees);
      sync.dirtyAssignees = false;
    }

    let result: { item: TodoItem };
    try {
      result = await api.updateItem(itemId, payload);
    } catch (error) {
      // Roll back the pending burst to the last confirmed item state.
      const ids = pickerIds(locateItem(itemId)?.item);
      sync.desiredLabels = ids.labels;
      sync.desiredAssignees = ids.assignees;
      sync.dirtyLabels = false;
      sync.dirtyAssignees = false;
      sync.saving = false;
      pickerSync.delete(itemId);
      showError(error);
      paintDrawerPickerInputs(itemId);
      return;
    }

    if (sendLabels && !sync.dirtyLabels) {
      sync.desiredLabels = new Set(
        (result.item.labels ?? []).map((label) => label.id)
      );
    }
    if (sendAssignees && !sync.dirtyAssignees) {
      sync.desiredAssignees = new Set(
        (result.item.assignees ?? []).map((assignee) => assignee.id)
      );
    }
    applyItemSnapshot(result.item);
    requestRender("board");
    paintDrawerPickerInputs(itemId, sync.desiredLabels, sync.desiredAssignees);
  }
  sync.saving = false;
  pickerSync.delete(itemId);
}

export function bindDrawerPickers(itemId: string, editable: boolean): void {
  const content = $("#drawer-content");
  if (!content) return;

  const pending = pickerSync.get(itemId);
  if (pending) {
    paintDrawerPickerInputs(itemId, pending.desiredLabels, pending.desiredAssignees);
  }
  if (!editable) return;

  const toggle = (
    kind: "labels" | "assignees",
    rawId: string | undefined,
    checked: boolean
  ): void => {
    if (!rawId) return;
    const sync = ensurePickerSync(itemId);
    if (kind === "labels") {
      if (checked) sync.desiredLabels.add(rawId);
      else sync.desiredLabels.delete(rawId);
      sync.dirtyLabels = true;
    } else {
      const userId = Number(rawId);
      if (!Number.isFinite(userId)) return;
      if (checked) sync.desiredAssignees.add(userId);
      else sync.desiredAssignees.delete(userId);
      sync.dirtyAssignees = true;
    }
    if (!sync.saving) void flushPickerSync(itemId, sync);
  };

  $$<HTMLInputElement>("[data-drawer-label]", content).forEach((input) => {
    input.addEventListener("change", () =>
      toggle("labels", input.dataset.drawerLabel, input.checked)
    );
  });
  $$<HTMLInputElement>("[data-drawer-assignee]", content).forEach((input) => {
    input.addEventListener("change", () =>
      toggle("assignees", input.dataset.drawerAssignee, input.checked)
    );
  });
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

export function initFeatures(): void {
  const filters = $("#board-feature-filters");
  filters?.addEventListener("change", (event) => {
    const select = (event.target as HTMLElement).closest<HTMLSelectElement>(
      "#label-filter-select"
    );
    if (!select) return;
    state.labelFilter = select.value || null;
    requestRender("board");
  });
  filters?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      "#assigned-filter-btn"
    );
    if (!button) return;
    state.assignedToMe = !state.assignedToMe;
    if (!state.assignedToMe) clearMyTasksNavFromFeatures();
    button.setAttribute("aria-pressed", String(state.assignedToMe));
    requestRender("board");
  });

  const newWorkspaceBtn = $("#new-workspace-btn");
  const newWorkspaceWrap = $("#new-workspace-wrap");
  const newWorkspaceForm = $("#new-workspace-form") as HTMLFormElement | null;
  const newWorkspaceInput = $("#new-workspace-input") as HTMLInputElement | null;

  const setWorkspaceFormOpen = (open: boolean): void => {
    newWorkspaceWrap?.classList.toggle("hidden", !open);
    newWorkspaceBtn?.setAttribute("aria-expanded", String(open));
    if (open) {
      window.requestAnimationFrame(() => newWorkspaceInput?.focus());
    }
  };

  newWorkspaceBtn?.addEventListener("click", () => {
    setWorkspaceFormOpen(newWorkspaceWrap?.classList.contains("hidden") ?? true);
  });
  $("#cancel-workspace")?.addEventListener("click", () => {
    setWorkspaceFormOpen(false);
    newWorkspaceForm?.reset();
  });
  newWorkspaceForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!newWorkspaceInput) return;
    const name = newWorkspaceInput.value.trim();
    if (!name) {
      newWorkspaceInput.focus();
      return;
    }
    const submit = newWorkspaceForm.querySelector<HTMLButtonElement>(
      'button[type="submit"]'
    );
    if (submit) submit.disabled = true;
    api
      .createWorkspace(name)
      .then(async ({ workspace }) => {
        newWorkspaceForm.reset();
        setWorkspaceFormOpen(false);
        await refresh();
        toast(tHTML`Created workspace “${workspace.name}”`);
      })
      .catch((error: unknown) => {
        showError(error);
        if (submit) submit.disabled = false;
      });
  });
}
