// ---------------------------------------------------------------------------
// Board ownership transfer (current owner only).
// ---------------------------------------------------------------------------

import { api } from "./api";
import { refresh } from "./controller";
import {
  $,
  closeModal,
  confirmAction,
  esc,
  openModal,
  toast,
} from "./dom";
import { featureOn } from "./flags";
import { state } from "./state";

let initialized = false;
let submitting = false;

function setTransferError(message: string): void {
  const region = $("#transfer-error");
  if (!region) return;
  region.textContent = message;
  region.classList.toggle("hidden", !message);
}

function renderTransferModal(): void {
  const body = $("#transfer-modal-body");
  if (!body) return;
  const board = state.board;
  if (!board) {
    body.innerHTML = tHTML`<div class="empty-state"><strong>No board selected</strong>Open a board first to transfer it.</div>`;
    return;
  }
  body.innerHTML = tHTML`
    <p class="modal-lead">Hand over “${esc(
      board.name
    )}” to another Astute account. They become the board owner; you stay on the board as an admin.</p>
    <p class="form-error hidden" id="transfer-error" role="alert" aria-live="assertive"></p>
    <form id="transfer-form" class="transfer-form">
      <div class="field-group full">
        <label class="field-label" for="transfer-email">New owner's email</label>
        <input class="field-control" id="transfer-email" type="email" maxlength="254" autocomplete="off" placeholder="new-owner@example.com" required />
      </div>
      <p class="modal-note">The new owner must already have an Astute account. This cannot be undone from this screen.</p>
      <div class="dialog-actions">
        <button type="button" class="btn btn-line" data-close-modal>Cancel</button>
        <button type="submit" class="btn btn-danger" id="transfer-submit-btn" ${
          submitting ? "disabled" : ""
        }>Transfer ownership</button>
      </div>
    </form>`;
  bindTransferModal();
}

function bindTransferModal(): void {
  const body = $("#transfer-modal-body");
  if (!body) return;
  const form = body.querySelector<HTMLFormElement>("#transfer-form");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const board = state.board;
    if (!board) return;
    const input = form.querySelector<HTMLInputElement>("#transfer-email");
    const email = input?.value.trim().toLowerCase() || "";
    if (!email) {
      setTransferError("Please enter an email address.");
      input?.focus();
      return;
    }
    void (async () => {
      const ok = await confirmAction({
        title: tHTML`Transfer “${board.name}”?`,
        message: tHTML`${email} will become the owner and can manage members, sharing and deletion. You will remain as a board admin.`,
        confirmLabel: "Transfer ownership",
      });
      if (!ok) return;
      setTransferError("");
      submitting = true;
      const submit = form.querySelector<HTMLButtonElement>("#transfer-submit-btn");
      if (submit) submit.disabled = true;
      try {
        const result = await api.transferBoard(board.id, email);
        submitting = false;
        closeModal("transfer-modal");
        await refresh();
        toast(
          tHTML`Transferred “${result.board.name}” to ${result.new_owner.name || result.new_owner.email}`
        );
      } catch (error) {
        submitting = false;
        if (submit) submit.disabled = false;
        setTransferError(
          error instanceof Error && error.message
            ? error.message
            : "Could not transfer the board."
        );
      }
    })();
  });
}

export function openTransferModal(): void {
  if (!featureOn("transfer")) return;
  const board = state.board;
  if (!board || !(board.is_owner || board.role === "owner")) return;
  const body = $("#transfer-modal-body");
  if (!body) return;
  body.innerHTML = tHTML`<p class="modal-lead">Loading transfer options…</p>`;
  openModal("transfer-modal");
  renderTransferModal();
}

export function initOwnership(): void {
  if (initialized) return;
  initialized = true;
  document.addEventListener("astute:open-transfer", () => openTransferModal());
}
