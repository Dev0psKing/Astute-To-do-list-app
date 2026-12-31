// ---------------------------------------------------------------------------
// Card comments: list, composer with preserved drafts, edit and delete.
// ---------------------------------------------------------------------------

import { api } from "./api";
import {
  $,
  $$,
  ICONS,
  avatarHTML,
  confirmAction,
  esc,
  initials,
  timeAgo,
} from "./dom";
import { featureOn } from "./flags";
import { state } from "./state";
import { CommentEntry, CommentListResponse } from "./types";

const MAX_COMMENT_LENGTH = 4000;

interface ItemCommentsState {
  data: CommentListResponse | null;
  loading: boolean;
  error: string;
  fetchedAt: number;
}

const COMMENTS_CACHE_MS = 20000;

const commentsByItem = new Map<string, ItemCommentsState>();
const composerDrafts = new Map<string, string>();
const editDrafts = new Map<string, string>();
const editingByItem = new Map<string, string>();
const requestTokens = new Map<string, number>();

function getItemState(itemId: string): ItemCommentsState {
  let entry = commentsByItem.get(itemId);
  if (!entry) {
    entry = { data: null, loading: false, error: "", fetchedAt: 0 };
    commentsByItem.set(itemId, entry);
  }
  return entry;
}

export function hasCommentDraft(itemId: string): boolean {
  if ((composerDrafts.get(itemId) ?? "").trim() !== "") return true;
  const editing = editingByItem.get(itemId);
  if (editing && (editDrafts.get(editing) ?? "").trim() !== "") return true;
  return false;
}

function highlightMentions(raw: string): string {
  const escaped = esc(raw);
  const withBreaks = escaped.replace(/\r?\n/g, "<br />");
  return withBreaks.replace(
    /(@(?:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|[A-Z][\w.-]*(?:\s+[A-Z][\w.-]*)?))/g,
    '<span class="comment-mention">$1</span>'
  );
}

function commentRowHTML(comment: CommentEntry, editing: boolean): string {
  const draft = editing ? editDrafts.get(comment.id) ?? comment.body : "";
  const edited = comment.edited_at
    ? tHTML` · <span class="comment-edited">edited ${esc(timeAgo(comment.edited_at))}</span>`
    : "";
  const actions: string[] = [];
  if (!editing) {
    if (comment.can_edit) {
      actions.push(
        tHTML`<button type="button" class="comment-action" data-comment-edit="${esc(
          comment.id
        )}" aria-label="Edit comment by ${esc(comment.author_name)}">Edit</button>`
      );
    }
    if (comment.can_delete) {
      actions.push(
        tHTML`<button type="button" class="comment-action danger-text" data-comment-delete="${esc(
          comment.id
        )}" aria-label="Delete comment by ${esc(comment.author_name)}">Delete</button>`
      );
    }
  }

  const body = editing
    ? tHTML`<form class="comment-edit-form" data-comment-edit-form="${esc(comment.id)}">
         <label class="sr-only" for="comment-edit-${esc(comment.id)}">Edit comment</label>
         <textarea class="field-control comment-edit-input" id="comment-edit-${esc(
           comment.id
         )}" data-comment-edit-input maxlength="${MAX_COMMENT_LENGTH}" rows="3" required>${esc(
           draft
         )}</textarea>
         <div class="comment-edit-actions">
           <span class="comment-hint">${draft.length.toLocaleString()}/${MAX_COMMENT_LENGTH.toLocaleString()}</span>
           <button type="button" class="btn btn-line btn-sm" data-comment-edit-cancel="${esc(
             comment.id
           )}">Cancel</button>
           <button type="submit" class="btn btn-primary btn-sm">Save</button>
         </div>
       </form>`
    : tHTML`<p class="comment-body">${highlightMentions(comment.body)}</p>
       ${actions.length ? tHTML`<div class="comment-actions">${actions.join("")}</div>` : ""}`;

  return `
    <li class="comment-row" data-comment-id="${esc(comment.id)}">
      ${avatarHTML(
        comment.author ?? {
          name: comment.author_name,
          email: comment.author_email,
        },
        { className: "avatar comment-avatar", ariaHidden: true }
      )}
      <div class="comment-main">
        <div class="comment-meta">
          <strong>${esc(comment.author_name)}</strong>
          <span>${esc(timeAgo(comment.created_at))}${edited}</span>
        </div>
        ${body}
      </div>
    </li>`;
}

function renderCommentsSection(itemId: string): void {
  const section = $("#comments-section");
  if (!section) return;
  const listEl = $("#comments-list");
  const countEl = $("#comments-count");
  const composerSlot = $("#comments-composer-slot");
  if (!listEl || !composerSlot) return;

  const entry = getItemState(itemId);
  const comments = entry.data?.comments ?? [];
  const canComment = entry.data?.can_comment ?? false;
  if (countEl) countEl.textContent = entry.data ? String(comments.length) : "";

  const editingId = editingByItem.get(itemId) ?? null;
  if (!entry.data && entry.loading) {
    listEl.innerHTML = tHTML`<li class="comment-empty">Loading comments…</li>`;
  } else if (entry.error && !entry.data) {
    listEl.innerHTML = tHTML`<li class="comment-empty comment-error" role="alert">${esc(
      entry.error
    )}</li>`;
  } else if (!comments.length) {
    listEl.innerHTML = tHTML`<li class="comment-empty">No comments yet. Start the conversation.</li>`;
  } else {
    listEl.innerHTML = comments
      .map((comment) => commentRowHTML(comment, comment.id === editingId))
      .join("");
  }

  if (entry.data && !canComment) {
    composerSlot.innerHTML = tHTML`<p class="comment-readonly-note">You have view-only access to comments on this card.</p>`;
  } else if (!composerSlot.querySelector("#comments-form")) {
    const draft = composerDrafts.get(itemId) ?? "";
    composerSlot.innerHTML = tHTML`
      <form class="comments-form" id="comments-form">
        <label class="sr-only" for="comment-input">Add a comment</label>
        <textarea class="field-control comment-input" id="comment-input" rows="2" maxlength="${MAX_COMMENT_LENGTH}" placeholder="Write a comment… Use @name or @email to mention someone" aria-describedby="comment-hint">${esc(
          draft
        )}</textarea>
        <div class="comments-form-foot">
          <span class="comment-hint" id="comment-hint">${draft.length.toLocaleString()}/${MAX_COMMENT_LENGTH.toLocaleString()}</span>
          <button type="submit" class="btn btn-primary btn-sm" id="comment-submit-btn">Post comment</button>
        </div>
        <p class="form-error hidden" id="comment-error" role="alert" aria-live="assertive"></p>
      </form>`;
    bindComposer(itemId);
  }
  bindCommentList(itemId);
}

function setCommentError(message: string): void {
  const region = $("#comment-error");
  if (!region) return;
  region.textContent = message;
  region.classList.toggle("hidden", !message);
}

function bindComposer(itemId: string): void {
  const form = $("#comments-form");
  const input = $("#comment-input") as HTMLTextAreaElement | null;
  const counter = $("#comment-hint");
  const submit = $("#comment-submit-btn") as HTMLButtonElement | null;
  if (!form || !input) return;

  const updateCounter = (): void => {
    if (counter) {
      counter.textContent = tHTML`${input.value.length.toLocaleString()}/${MAX_COMMENT_LENGTH.toLocaleString()}`;
    }
  };

  input.addEventListener("input", () => {
    composerDrafts.set(itemId, input.value);
    updateCounter();
    setCommentError("");
  });
  input.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    }
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const body = input.value.trim();
    if (!body) {
      setCommentError("Comment cannot be empty.");
      input.focus();
      return;
    }
    if (body.length > MAX_COMMENT_LENGTH) {
      setCommentError(tHTML`Comment can be at most ${MAX_COMMENT_LENGTH} characters.`);
      input.focus();
      return;
    }
    setCommentError("");
    if (submit) submit.disabled = true;
    api
      .createComment(itemId, body)
      .then(({ comment }) => {
        const entry = getItemState(itemId);
        const current = entry.data ?? { comments: [], can_comment: true };
        entry.data = {
          comments: [...current.comments, comment],
          can_comment: current.can_comment,
        };
        entry.fetchedAt = Date.now();
        composerDrafts.delete(itemId);
        input.value = "";
        updateCounter();
        setCommentError("");
        if (submit) submit.disabled = false;
        if (state.openCardId === itemId) renderCommentsSection(itemId);
      })
      .catch((error: unknown) => {
        if (submit) submit.disabled = false;
        setCommentError(
          error instanceof Error && error.message
            ? error.message
            : "Could not post the comment."
        );
      });
  });
}

function bindCommentList(itemId: string): void {
  const listEl = $("#comments-list");
  if (!listEl) return;

  $$<HTMLButtonElement>("[data-comment-edit]", listEl).forEach((button) => {
    button.addEventListener("click", () => {
      const commentId = button.dataset.commentEdit;
      if (!commentId) return;
      const entry = getItemState(itemId);
      const comment = entry.data?.comments.find((item) => item.id === commentId);
      if (!comment) return;
      editingByItem.set(itemId, commentId);
      if (!editDrafts.has(commentId)) editDrafts.set(commentId, comment.body);
      renderCommentsSection(itemId);
      const editInput = document.querySelector<HTMLTextAreaElement>(
        tHTML`[data-comment-edit-input]`
      );
      editInput?.focus();
      if (editInput) editInput.setSelectionRange(editInput.value.length, editInput.value.length);
    });
  });

  $$<HTMLButtonElement>("[data-comment-delete]", listEl).forEach((button) => {
    button.addEventListener("click", () => {
      const commentId = button.dataset.commentDelete;
      if (!commentId) return;
      void (async () => {
        const ok = await confirmAction({
          title: "Delete this comment?",
          message: "The comment will be removed from the card for everyone.",
          confirmLabel: "Delete comment",
        });
        if (!ok) return;
        button.disabled = true;
        try {
          await api.deleteComment(commentId);
          const entry = getItemState(itemId);
          if (entry.data) {
            entry.data = {
              ...entry.data,
              comments: entry.data.comments.filter((item) => item.id !== commentId),
            };
          }
          editDrafts.delete(commentId);
          if (editingByItem.get(itemId) === commentId) editingByItem.delete(itemId);
          if (state.openCardId === itemId) renderCommentsSection(itemId);
        } catch (error) {
          button.disabled = false;
          const message =
            error instanceof Error && error.message
              ? error.message
              : "Could not delete the comment.";
          const region = document.createElement("p");
          region.className = "comment-error";
          region.setAttribute("role", "alert");
          region.textContent = message;
          listEl.prepend(region);
        }
      })();
    });
  });

  $$<HTMLFormElement>("[data-comment-edit-form]", listEl).forEach((form) => {
    const commentId = form.dataset.commentEditForm;
    if (!commentId) return;
    const input = form.querySelector<HTMLTextAreaElement>("[data-comment-edit-input]");
    const save = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const cancel = form.querySelector<HTMLButtonElement>("[data-comment-edit-cancel]");
    const hint = form.querySelector<HTMLElement>(".comment-hint");

    input?.addEventListener("input", () => {
      if (!input) return;
      editDrafts.set(commentId, input.value);
      if (hint) {
        hint.textContent = tHTML`${input.value.length.toLocaleString()}/${MAX_COMMENT_LENGTH.toLocaleString()}`;
      }
    });

    cancel?.addEventListener("click", () => {
      editDrafts.delete(commentId);
      if (editingByItem.get(itemId) === commentId) editingByItem.delete(itemId);
      renderCommentsSection(itemId);
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!input) return;
      const body = input.value.trim();
      if (!body) {
        toastInlineError(form, "Comment cannot be empty.");
        input.focus();
        return;
      }
      if (body.length > MAX_COMMENT_LENGTH) {
        toastInlineError(
          form,
          tHTML`Comment can be at most ${MAX_COMMENT_LENGTH} characters.`
        );
        input.focus();
        return;
      }
      if (save) save.disabled = true;
      api
        .updateComment(commentId, body)
        .then(({ comment }) => {
          const entry = getItemState(itemId);
          if (entry.data) {
            entry.data = {
              ...entry.data,
              comments: entry.data.comments.map((item) =>
                item.id === commentId ? comment : item
              ),
            };
          }
          editDrafts.delete(commentId);
          if (editingByItem.get(itemId) === commentId) editingByItem.delete(itemId);
          if (state.openCardId === itemId) renderCommentsSection(itemId);
        })
        .catch((error: unknown) => {
          if (save) save.disabled = false;
          toastInlineError(
            form,
            error instanceof Error && error.message
              ? error.message
              : "Could not save the comment."
          );
        });
    });
  });
}

function toastInlineError(form: HTMLElement, message: string): void {
  let region = form.querySelector<HTMLElement>(".comment-inline-error");
  if (!region) {
    region = document.createElement("p");
    region.className = "form-error comment-inline-error";
    region.setAttribute("role", "alert");
    form.appendChild(region);
  }
  region.textContent = message;
  region.classList.remove("hidden");
}

function fetchComments(itemId: string, force = false): void {
  const entry = getItemState(itemId);
  if (!featureOn("comments")) return;
  if (entry.loading) return;
  if (editingByItem.has(itemId)) return;
  if (entry.data && !force && Date.now() - entry.fetchedAt < COMMENTS_CACHE_MS) {
    return;
  }
  entry.loading = true;
  if (!entry.data) entry.error = "";
  renderCommentsSection(itemId);
  const token = (requestTokens.get(itemId) ?? 0) + 1;
  requestTokens.set(itemId, token);
  api
    .getItemComments(itemId)
    .then((data) => {
      if (requestTokens.get(itemId) !== token) return;
      entry.data = data;
      entry.loading = false;
      entry.error = "";
      entry.fetchedAt = Date.now();
      if (
        state.openCardId === itemId &&
        $("#comments-section") &&
        !editingByItem.has(itemId)
      ) {
        renderCommentsSection(itemId);
      }
    })
    .catch((error: unknown) => {
      if (requestTokens.get(itemId) !== token) return;
      entry.loading = false;
      entry.error =
        error instanceof Error && error.message
          ? error.message
          : "Could not load comments.";
      if (
        state.openCardId === itemId &&
        $("#comments-section") &&
        !editingByItem.has(itemId)
      ) {
        renderCommentsSection(itemId);
      }
    });
}

export function mountComments(itemId: string): void {
  if (!featureOn("comments")) return;
  const section = $("#comments-section");
  if (!section) return;
  renderCommentsSection(itemId);
  fetchComments(itemId, false);
}

export function invalidateCommentsCache(itemId?: string): void {
  if (itemId) {
    commentsByItem.delete(itemId);
    requestTokens.delete(itemId);
  } else {
    commentsByItem.clear();
    requestTokens.clear();
  }
}
