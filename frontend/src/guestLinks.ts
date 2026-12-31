// ---------------------------------------------------------------------------
// Guest links: create viewer/editor links, copy URLs and revoke access.
// ---------------------------------------------------------------------------

import { api } from "./api";
import { canManageBoardLists } from "./chips";
import {
  $,
  $$,
  confirmAction,
  esc,
  openModal,
  toast,
} from "./dom";
import { featureOn } from "./flags";
import { state } from "./state";
import { GuestLinkEntry } from "./types";

let links: GuestLinkEntry[] = [];
let loading = false;
let loadError = "";
let requestToken = 0;
let initialized = false;
let lastCreatedId: string | null = null;

function setGuestLinksError(message: string): void {
  const region = $("#guest-links-error");
  if (!region) return;
  region.textContent = message;
  region.classList.toggle("hidden", !message);
}

function formatExpiry(iso: string | null): string {
  if (!iso) return "Never expires";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `Expires ${date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
}

function linkRowHTML(link: GuestLinkEntry): string {
  const scope = link.list ? link.list.title : "All lists";
  const status = link.revoked_at
    ? "Revoked"
    : link.is_expired
    ? "Expired"
    : link.is_active
    ? "Active"
    : "Inactive";
  const statusClass = link.revoked_at
    ? "is-revoked"
    : link.is_expired
    ? "is-expired"
    : "is-active";
  const canRevoke = !link.revoked_at;
  return `
    <li class="guest-link-row ${
      link.id === lastCreatedId ? "is-new" : ""
    }" data-guest-link-id="${esc(link.id)}">
      <div class="guest-link-head">
        <span class="guest-link-role">${esc(link.role)}</span>
        <span class="guest-link-scope">${esc(scope)}</span>
        <span class="guest-link-status ${statusClass}">${esc(status)}</span>
      </div>
      <div class="guest-link-url-row">
        <label class="sr-only" for="guest-link-url-${esc(link.id)}">Guest link URL</label>
        <input class="field-control guest-link-url" id="guest-link-url-${esc(
          link.id
        )}" type="text" readonly value="${esc(link.url)}" />
        <button type="button" class="btn btn-line btn-sm" data-copy-guest-link="${esc(
          link.id
        )}" ${
          link.revoked_at || link.is_expired ? "disabled" : ""
        }>Copy</button>
        ${
          canRevoke
            ? tHTML`<button type="button" class="btn btn-danger btn-sm" data-revoke-guest-link="${esc(
                link.id
              )}">Revoke</button>`
            : ""
        }
      </div>
      <p class="guest-link-meta">
        ${esc(formatExpiry(link.expires_at))}
        ${link.has_password ? ' · <span class="guest-link-lock">Password protected</span>' : ""}
      </p>
    </li>`;
}

function renderGuestLinksModal(): void {
  const body = $("#guest-links-modal-body");
  if (!body) return;
  const board = state.board;
  if (!board) {
    body.innerHTML = tHTML`<div class="empty-state"><strong>No board selected</strong>Open a board first to manage guest links.</div>`;
    return;
  }
  const lists = board.lists;
  const listOptions = lists
    .map(
      (list) =>
        tHTML`<option value="${esc(list.id)}">${esc(list.title)}</option>`
    )
    .join("");
  body.innerHTML = tHTML`
    <p class="modal-lead">Share “${esc(
      board.name
    )}” with someone outside the workspace using a link. Viewer links are read-only; editor links let a guest add and edit cards in one list.</p>
    <p class="form-error hidden" id="guest-links-error" role="alert" aria-live="assertive"></p>
    <form class="guest-link-form" id="guest-link-form">
      <div class="field-grid">
        <div class="field-group">
          <label class="field-label" for="guest-link-role">Access</label>
          <select class="field-control" id="guest-link-role">
            <option value="viewer" selected>Viewer · read only</option>
            <option value="editor">Editor · add and edit cards</option>
          </select>
        </div>
        <div class="field-group">
          <label class="field-label" for="guest-link-list">List</label>
          <select class="field-control" id="guest-link-list">
            <option value="">All lists</option>
            ${listOptions}
          </select>
        </div>
        <div class="field-group">
          <label class="field-label" for="guest-link-expiry">Expires after (days)</label>
          <input class="field-control" id="guest-link-expiry" type="number" min="1" max="3650" step="1" placeholder="e.g. 7" />
        </div>
        <div class="field-group">
          <label class="field-label" for="guest-link-password">Password (optional)</label>
          <input class="field-control" id="guest-link-password" type="password" maxlength="128" autocomplete="new-password" placeholder="Leave blank for no password" />
        </div>
      </div>
      <p class="modal-note">Editor links must target one list. Leave expiry blank to keep the link until you revoke it.</p>
      <div class="dialog-actions">
        <button type="button" class="btn btn-line" data-close-modal>Close</button>
        <button type="submit" class="btn btn-primary">Create guest link</button>
      </div>
    </form>
    <div class="guest-link-list-wrap">
      <h3 class="modal-subhead">Existing links</h3>
      ${
        loading && !links.length
          ? tHTML`<p class="modal-note">Loading guest links…</p>`
          : loadError && !links.length
          ? tHTML`<p class="modal-note" role="alert">${esc(loadError)}</p>`
          : links.length
          ? tHTML`<ul class="guest-link-list">${links.map(linkRowHTML).join("")}</ul>`
          : tHTML`<p class="modal-note">No guest links yet.</p>`
      }
    </div>`;
  bindGuestLinksModal();
}

function updateRoleHint(): void {
  const role = $("#guest-link-role") as HTMLSelectElement | null;
  const list = $("#guest-link-list") as HTMLSelectElement | null;
  if (!role || !list) return;
  const editor = role.value === "editor";
  if (editor && !list.value) {
    list.value = state.board?.lists[0]?.id ?? "";
  }
  list.required = editor;
  const allOption = list.querySelector<HTMLOptionElement>('option[value=""]');
  if (allOption) allOption.disabled = editor;
}

async function copyGuestLink(link: GuestLinkEntry): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(link.url);
    } else {
      const input = document.createElement("textarea");
      input.value = link.url;
      input.setAttribute("readonly", "");
      input.style.position = "absolute";
      input.style.left = "-9999px";
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    toast("Guest link copied");
  } catch {
    toast("Could not copy the link. Select it and copy manually.", undefined, true);
  }
}

function bindGuestLinksModal(): void {
  const body = $("#guest-links-modal-body");
  if (!body) return;

  const roleSelect = body.querySelector<HTMLSelectElement>("#guest-link-role");
  roleSelect?.addEventListener("change", updateRoleHint);
  updateRoleHint();

  const form = body.querySelector<HTMLFormElement>("#guest-link-form");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const board = state.board;
    if (!board) return;
    const role = (roleSelect?.value === "editor" ? "editor" : "viewer") as
      | "viewer"
      | "editor";
    const listId =
      form.querySelector<HTMLSelectElement>("#guest-link-list")?.value || "";
    const expiryRaw =
      form.querySelector<HTMLInputElement>("#guest-link-expiry")?.value.trim() ||
      "";
    const password =
      form.querySelector<HTMLInputElement>("#guest-link-password")?.value || "";

    if (role === "editor" && !listId) {
      setGuestLinksError("Editor links must target a single list.");
      form.querySelector<HTMLSelectElement>("#guest-link-list")?.focus();
      return;
    }
    let expiresInDays: number | undefined;
    if (expiryRaw) {
      const days = Number(expiryRaw);
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        setGuestLinksError("Expiry days must be between 1 and 3650.");
        form.querySelector<HTMLInputElement>("#guest-link-expiry")?.focus();
        return;
      }
      expiresInDays = days;
    }
    if (password.length > 128) {
      setGuestLinksError("Password can be at most 128 characters.");
      return;
    }
    setGuestLinksError("");
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    api
      .createGuestLink(board.id, {
        role,
        ...(listId ? { list_id: listId } : {}),
        ...(expiresInDays !== undefined ? { expires_in_days: expiresInDays } : {}),
        ...(password.trim() ? { password: password.trim() } : {}),
      })
      .then(({ guest_link }) => {
        links = [guest_link, ...links];
        lastCreatedId = guest_link.id;
        renderGuestLinksModal();
        toast("Guest link created");
      })
      .catch((error: unknown) => {
        if (submit) submit.disabled = false;
        setGuestLinksError(
          error instanceof Error && error.message
            ? error.message
            : "Could not create the guest link."
        );
      });
  });

  $$<HTMLButtonElement>("[data-copy-guest-link]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const link = links.find((entry) => entry.id === button.dataset.copyGuestLink);
      if (link) void copyGuestLink(link);
    });
  });

  $$<HTMLButtonElement>("[data-revoke-guest-link]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const link = links.find(
        (entry) => entry.id === button.dataset.revokeGuestLink
      );
      if (!link) return;
      void (async () => {
        const ok = await confirmAction({
          title: "Revoke this guest link?",
          message:
            "Anyone using this link will lose access immediately. You can create a new link later.",
          confirmLabel: "Revoke link",
        });
        if (!ok) return;
        button.disabled = true;
        try {
          await api.revokeGuestLink(link.id);
          links = links.map((entry) =>
            entry.id === link.id
              ? { ...entry, revoked_at: new Date().toISOString(), is_active: false }
              : entry
          );
          renderGuestLinksModal();
          toast("Guest link revoked");
        } catch (error) {
          button.disabled = false;
          setGuestLinksError(
            error instanceof Error && error.message
              ? error.message
              : "Could not revoke the guest link."
          );
        }
      })();
    });
  });
}

async function loadGuestLinks(boardId: string): Promise<void> {
  const token = ++requestToken;
  loading = true;
  loadError = "";
  renderGuestLinksModal();
  try {
    const data = await api.getGuestLinks(boardId);
    if (token !== requestToken) return;
    links = Array.isArray(data.guest_links) ? data.guest_links : [];
  } catch (error) {
    if (token !== requestToken) return;
    links = [];
    loadError =
      error instanceof Error && error.message
        ? error.message
        : "Could not load guest links.";
  } finally {
    if (token === requestToken) {
      loading = false;
      renderGuestLinksModal();
    }
  }
}

export function openGuestLinksModal(): void {
  if (!featureOn("guest_links")) return;
  const board = state.board;
  if (!board || !canManageBoardLists(board)) return;
  const body = $("#guest-links-modal-body");
  if (!body) return;
  links = [];
  loadError = "";
  loading = true;
  lastCreatedId = null;
  body.innerHTML = tHTML`<p class="modal-lead">Loading guest links…</p>`;
  openModal("guest-links-modal");
  void loadGuestLinks(board.id);
}

export function initGuestLinks(): void {
  if (initialized) return;
  initialized = true;
  document.addEventListener("astute:open-guest-links", () => openGuestLinksModal());
}
