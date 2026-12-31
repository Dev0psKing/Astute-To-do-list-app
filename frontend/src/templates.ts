// ---------------------------------------------------------------------------
// Board templates: browse, save a board, apply to a board or use for a new one.
// ---------------------------------------------------------------------------

import { api } from "./api";
import { canManageBoardLists } from "./chips";
import { refresh, selectBoard } from "./controller";
import {
  $,
  $$,
  closeModal,
  confirmAction,
  esc,
  openModal,
  toast,
} from "./dom";
import { featureOn } from "./flags";
import { state } from "./state";
import { BoardTemplate, TemplateStructure } from "./types";

let templates: BoardTemplate[] = [];
let scopeWorkspaceId: string | undefined;
let loadingTemplates = false;
let templatesError = "";
let templatesRequest = 0;
let expandedNewBoardId: string | null = null;
let initialized = false;

function setTemplatesError(message: string): void {
  const region = $("#templates-error");
  if (!region) return;
  region.textContent = message;
  region.classList.toggle("hidden", !message);
}

function structureCounts(structure: TemplateStructure | undefined): {
  labels: number;
  lists: number;
  items: number;
} {
  const labels = structure?.labels?.length ?? 0;
  const lists = structure?.lists ?? [];
  const items = lists.reduce(
    (total, list) => total + (Array.isArray(list.items) ? list.items.length : 0),
    0
  );
  return { labels, lists: lists.length, items };
}

function newBoardFormHTML(template: BoardTemplate): string {
  const workspaces = state.workspaces;
  return `
    <form class="template-new-board-form" data-template-new-board-form="${esc(
      template.id
    )}">
      <div class="field-grid">
        <div class="field-group full">
          <label class="field-label" for="template-board-name-${esc(template.id)}">Board name</label>
          <input class="field-control" id="template-board-name-${esc(
            template.id
          )}" data-template-board-name type="text" maxlength="150" value="${esc(
            template.name
          )}" required />
        </div>
        <div class="field-group">
          <label class="field-label" for="template-board-workspace-${esc(
            template.id
          )}">Workspace</label>
          <select class="field-control" id="template-board-workspace-${esc(
            template.id
          )}" data-template-board-workspace>
            <option value="">Personal board</option>
            ${workspaces
              .map(
                (workspace) =>
                  tHTML`<option value="${esc(workspace.id)}" ${
                    scopeWorkspaceId === workspace.id ? "selected" : ""
                  }>${esc(workspace.name)}</option>`
              )
              .join("")}
          </select>
        </div>
        <div class="field-group">
          <label class="field-label" for="template-board-visibility-${esc(
            template.id
          )}">Visibility</label>
          <select class="field-control" id="template-board-visibility-${esc(
            template.id
          )}" data-template-board-visibility>
            <option value="private">Private</option>
            <option value="workspace">Share with workspace</option>
          </select>
        </div>
      </div>
      <div class="dialog-actions">
        <button type="button" class="btn btn-line btn-sm" data-template-new-board-cancel>Cancel</button>
        <button type="submit" class="btn btn-primary btn-sm">Create board</button>
      </div>
    </form>`;
}

function templateRowHTML(template: BoardTemplate): string {
  const counts = structureCounts(template.structure);
  const board = state.board;
  const canApplyToBoard = Boolean(board && canManageBoardLists(board));
  const badge = template.is_system
    ? tHTML`<span class="template-badge is-system">Built-in</span>`
    : template.workspace
    ? tHTML`<span class="template-badge">${esc(template.workspace.name)}</span>`
    : tHTML`<span class="template-badge">Personal</span>`;
  const summary = [
    tHTML`${counts.labels} ${counts.labels === 1 ? "label" : "labels"}`,
    tHTML`${counts.lists} ${counts.lists === 1 ? "list" : "lists"}`,
    tHTML`${counts.items} ${counts.items === 1 ? "card" : "cards"}`,
  ].join(" · ");
  return `
    <li class="template-row" data-template-id="${esc(template.id)}">
      <div class="template-row-head">
        <div class="template-row-title">
          <strong>${esc(template.name)}</strong>
          ${badge}
        </div>
        <span class="template-counts">${esc(summary)}</span>
      </div>
      ${
        template.description
          ? tHTML`<p class="template-desc">${esc(template.description)}</p>`
          : ""
      }
      <div class="template-actions">
        ${
          canApplyToBoard
            ? tHTML`<button type="button" class="btn btn-line btn-sm" data-template-apply-board="${esc(
                template.id
              )}">Apply to this board</button>`
            : ""
        }
        <button type="button" class="btn btn-line btn-sm" data-template-new-board="${esc(
          template.id
        )}">Use as new board</button>
        ${
          template.can_delete
            ? tHTML`<button type="button" class="btn-text danger-text template-delete-btn" data-template-delete="${esc(
                template.id
              )}">Delete</button>`
            : ""
        }
      </div>
      ${
        expandedNewBoardId === template.id
          ? newBoardFormHTML(template)
          : ""
      }
    </li>`;
}

function renderTemplatesModal(): void {
  const body = $("#templates-modal-body");
  if (!body) return;
  const board = state.board;
  const canSaveBoard = Boolean(
    board && canManageBoardLists(board) && featureOn("templates")
  );

  const saveSection = canSaveBoard
    ? tHTML`<details class="template-save-board">
         <summary>Save “${esc(board?.name ?? "this board")}” as a template</summary>
         <form id="template-save-form" class="template-save-form">
           <label class="sr-only" for="template-save-name">Template name</label>
           <input class="field-control" id="template-save-name" type="text" maxlength="150" placeholder="Template name" value="${esc(
             board?.name ?? ""
           )}" required />
           <label class="sr-only" for="template-save-description">Description</label>
           <input class="field-control" id="template-save-description" type="text" maxlength="300" placeholder="Short description (optional)" />
           <button type="submit" class="btn btn-primary btn-sm">Save template</button>
         </form>
       </details>`
    : "";

  body.innerHTML = tHTML`
    <p class="modal-lead">Start from a reusable set of lists, labels and cards, or save this board for later.</p>
    <p class="form-error hidden" id="templates-error" role="alert" aria-live="assertive"></p>
    ${saveSection}
    ${
      loadingTemplates && !templates.length
        ? tHTML`<p class="modal-note">Loading templates…</p>`
        : templatesError && !templates.length
        ? tHTML`<div class="empty-state"><strong>Could not load templates</strong>${esc(
            templatesError
          )}</div>`
        : templates.length
        ? tHTML`<ul class="template-list">${templates
            .map(templateRowHTML)
            .join("")}</ul>`
        : tHTML`<p class="modal-note">No templates yet.</p>`
    }`;

  bindTemplatesModal();
}

function findTemplate(id: string): BoardTemplate | undefined {
  return templates.find((template) => template.id === id);
}

function bindTemplatesModal(): void {
  const body = $("#templates-modal-body");
  if (!body) return;

  const saveForm = body.querySelector<HTMLFormElement>("#template-save-form");
  saveForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const board = state.board;
    if (!board) return;
    const nameInput = saveForm.querySelector<HTMLInputElement>("#template-save-name");
    const descInput = saveForm.querySelector<HTMLInputElement>(
      "#template-save-description"
    );
    const name = nameInput?.value.trim() || "";
    if (!name) {
      setTemplatesError("Template name cannot be empty.");
      nameInput?.focus();
      return;
    }
    const submit = saveForm.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    setTemplatesError("");
    api
      .createTemplate({
        name,
        description: descInput?.value.trim() || "",
        board_id: board.id,
      })
      .then(async ({ template }) => {
        templates = [template, ...templates];
        toast(tHTML`Saved “${template.name}” as a template`);
        await loadTemplates(scopeWorkspaceId);
      })
      .catch((error: unknown) => {
        if (submit) submit.disabled = false;
        const message =
          error instanceof Error && error.message
            ? error.message
            : "Could not save the template.";
        setTemplatesError(message);
      });
  });

  $$<HTMLButtonElement>("[data-template-apply-board]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const template = findTemplate(button.dataset.templateApplyBoard || "");
      const board = state.board;
      if (!template || !board) return;
      void (async () => {
        const ok = await confirmAction({
          title: tHTML`Apply “${template.name}” to “${board.name}”?`,
          message:
            "The template's labels, lists and cards will be added to this board. Existing cards stay as they are.",
          confirmLabel: "Apply template",
          danger: false,
        });
        if (!ok) return;
        button.disabled = true;
        try {
          const result = await api.applyTemplate(template.id, { board_id: board.id });
          closeModal("templates-modal");
          await refresh();
          toast(
            tHTML`Applied “${template.name}” · ${result.applied.lists_created} lists and ${result.applied.items_created} cards added`
          );
        } catch (error) {
          button.disabled = false;
          setTemplatesError(
            error instanceof Error && error.message
              ? error.message
              : "Could not apply the template."
          );
        }
      })();
    });
  });

  $$<HTMLButtonElement>("[data-template-new-board]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.dataset.templateNewBoard;
      if (!id) return;
      expandedNewBoardId = expandedNewBoardId === id ? null : id;
      renderTemplatesModal();
      const input = document.querySelector<HTMLInputElement>(
        tHTML`[data-template-new-board-form="${CSS.escape(id)}"] [data-template-board-name]`
      );
      input?.focus();
      input?.select();
    });
  });

  $$<HTMLButtonElement>("[data-template-new-board-cancel]", body).forEach((button) => {
    button.addEventListener("click", () => {
      expandedNewBoardId = null;
      renderTemplatesModal();
    });
  });

  $$<HTMLFormElement>("[data-template-new-board-form]", body).forEach((form) => {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const id = form.dataset.templateNewBoardForm;
      const template = id ? findTemplate(id) : undefined;
      if (!template) return;
      const nameInput = form.querySelector<HTMLInputElement>("[data-template-board-name]");
      const workspaceSelect = form.querySelector<HTMLSelectElement>(
        "[data-template-board-workspace]"
      );
      const visibilitySelect = form.querySelector<HTMLSelectElement>(
        "[data-template-board-visibility]"
      );
      const name = nameInput?.value.trim() || "";
      if (!name) {
        setTemplatesError("Board name cannot be empty.");
        nameInput?.focus();
        return;
      }
      const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
      if (submit) submit.disabled = true;
      setTemplatesError("");
      api
        .applyTemplate(template.id, {
          name,
          workspace: workspaceSelect?.value || undefined,
          visibility:
            visibilitySelect?.value === "workspace" ? "workspace" : "private",
        })
        .then(async (result) => {
          expandedNewBoardId = null;
          closeModal("templates-modal");
          await refresh();
          await selectBoard(result.board.id);
          toast(tHTML`Created “${result.board.name}” from “${template.name}”`);
        })
        .catch((error: unknown) => {
          if (submit) submit.disabled = false;
          setTemplatesError(
            error instanceof Error && error.message
              ? error.message
              : "Could not create the board."
          );
        });
    });
  });

  $$<HTMLButtonElement>("[data-template-delete]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const template = findTemplate(button.dataset.templateDelete || "");
      if (!template) return;
      void (async () => {
        const ok = await confirmAction({
          title: tHTML`Delete template “${template.name}”?`,
          message: "Boards already created from this template are not affected.",
          confirmLabel: "Delete template",
        });
        if (!ok) return;
        button.disabled = true;
        try {
          await api.deleteTemplate(template.id);
          templates = templates.filter((entry) => entry.id !== template.id);
          if (expandedNewBoardId === template.id) expandedNewBoardId = null;
          renderTemplatesModal();
          toast(tHTML`Deleted template “${template.name}”`);
        } catch (error) {
          button.disabled = false;
          setTemplatesError(
            error instanceof Error && error.message
              ? error.message
              : "Could not delete the template."
          );
        }
      })();
    });
  });
}

async function loadTemplates(workspaceId?: string): Promise<void> {
  const token = ++templatesRequest;
  loadingTemplates = true;
  templatesError = "";
  renderTemplatesModal();
  try {
    const data = await api.getTemplates(workspaceId);
    if (token !== templatesRequest) return;
    templates = Array.isArray(data.templates) ? data.templates : [];
  } catch (error) {
    if (token !== templatesRequest) return;
    templatesError =
      error instanceof Error && error.message
        ? error.message
        : "Could not load templates.";
  } finally {
    if (token === templatesRequest) {
      loadingTemplates = false;
      renderTemplatesModal();
    }
  }
}

export function openTemplatesModal(workspaceId?: string): void {
  if (!featureOn("templates")) return;
  const body = $("#templates-modal-body");
  if (!body) return;
  scopeWorkspaceId = workspaceId;
  expandedNewBoardId = null;
  templates = [];
  templatesError = "";
  body.innerHTML = tHTML`<p class="modal-lead">Loading templates…</p>`;
  openModal("templates-modal");
  void loadTemplates(workspaceId);
}

export function initTemplates(): void {
  if (initialized) return;
  initialized = true;
  document.addEventListener("astute:open-templates", (event) => {
    const workspaceId = (event as CustomEvent<{ workspaceId?: string }>).detail
      ?.workspaceId;
    openTemplatesModal(workspaceId);
  });
}
