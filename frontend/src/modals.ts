import { api } from "./api";
import { optimisticCreateCard } from "./boardView";
import { refresh } from "./controller";
import {
  $,
  $$,
  ICONS,
  avatarHTML,
  closeModal,
  confirmAction,
  esc,
  initials,
  openModal,
  showError,
  timeAgo,
  toast,
} from "./dom";
import { state } from "./state";
import { BoardMember, MemberRole, PendingInvite, Priority, Recurrence } from "./types";

let lastComposerListId: string | null = null;

function emptyHTML(title: string, body: string): string {
  return `<div class="empty-state"><strong>${esc(title)}</strong>${esc(body)}</div>`;
}

function memberAvatarHTML(member: BoardMember): string {
  const label = tHTML`${member.name || member.email}${member.role ? tHTML` · ${member.role}` : ""}`;
  return avatarHTML(member, { title: label, ariaLabel: label });
}

// ---------------------------------------------------------------------------
// Sharing: board members and single-list guests
// ---------------------------------------------------------------------------

function memberRowHTML(member: BoardMember, canManage: boolean): string {
  const owner = member.role === "owner";
  let control = tHTML`<span class="role-tag">${esc(member.role)}</span>`;
  if (owner) {
    control = '<span class="role-tag owner">Owner</span>';
  } else if (canManage) {
    control = tHTML`
      <select class="role-select" data-member-role="${member.user_id}" aria-label="Role for ${esc(
        member.email
      )}">
        <option value="editor" ${member.role === "editor" ? "selected" : ""}>Editor</option>
        <option value="viewer" ${member.role === "viewer" ? "selected" : ""}>Viewer</option>
      </select>
      <button class="icon-plain" type="button" data-remove-member="${member.user_id}" aria-label="Remove ${esc(
        member.email
      )}">${ICONS.close}</button>`;
  }

  return `
    <div class="member-row">
      ${memberAvatarHTML(member)}
      <div class="member-id">
        <strong>${esc(member.name || member.email)}</strong>
        <span>${esc(member.email)}</span>
      </div>
      ${control}
    </div>`;
}

function pendingInviteRowHTML(invite: PendingInvite, detailParts: string[]): string {
  return `
    <div class="member-row pending-invite">
      ${avatarHTML({ email: invite.email }, { ariaHidden: true })}
      <div class="member-id">
        <strong>${esc(invite.email)}</strong>
        ${detailParts.map((part) => tHTML`<span>${esc(part)}</span>`).join("")}
      </div>
      <span class="role-tag">Pending</span>
      <button class="icon-plain" type="button" data-revoke-invite="${esc(
        invite.id
      )}" aria-label="Revoke invitation for ${esc(invite.email)}">${ICONS.close}</button>
    </div>`;
}

function boardPanelHTML(): string {
  const board = state.board;
  if (!board) return emptyHTML("No board selected", "Pick a board from the sidebar first.");
  const canManage = board.can_manage;
  const members = board.members.length
    ? board.members
    : [
        {
          id: 0,
          user_id: 0,
          email: board.owner_email,
          name: board.owner_email,
          role: "owner" as const,
        },
      ];

  const memberRows = [
    ...members.map((member) => memberRowHTML(member, canManage)),
    ...(canManage ? board.pending_invites || [] : []).map((invite) =>
      pendingInviteRowHTML(invite, [tHTML`Invited as ${invite.role}`, "Awaiting acceptance"])
    ),
  ].join("");

  const invite = canManage
    ? tHTML`<form class="invite-form" id="board-invite-form">
         <label class="sr-only" for="board-invite-email">Email address</label>
         <input class="field-control" id="board-invite-email" type="email" placeholder="teammate@example.com" required />
         <select class="field-control" id="board-invite-role" aria-label="Role">
           <option value="editor">Editor</option>
           <option value="viewer">Viewer</option>
         </select>
         <button class="btn btn-primary" type="submit">Invite</button>
       </form>
       <p class="form-error hidden" id="board-invite-error"></p>
       <p class="member-list-note">Editors add and edit cards. Viewers can read everything but cannot change it. People without an account get an email invitation they can accept after signing up.</p>`
    : tHTML`<p class="member-list-note">${
        board.role === "viewer"
          ? "You have view-only access to this board."
          : "You have editor access to this board."
      } Only the board owner can change who has access.</p>`;

  const listRows = canManage
    ? board.lists
        .map((list) => {
          const shared = list.shared_users.length;
          const pending = (list.pending_invites || []).length;
          const metaParts = [
            shared ? tHTML`${shared} ${shared === 1 ? "person" : "people"}` : "",
            pending ? tHTML`${pending} pending` : "",
          ].filter(Boolean);
          const meta = (metaParts.length ? metaParts : ["Board only"])
            .map((part) => tHTML`<span>${esc(part)}</span>`)
            .join("");
          return `<div class="list-share-row">
            <span class="list-share-name">${esc(list.title)}</span>
            <span class="list-share-meta">${meta}</span>
            <button class="btn-text" type="button" data-manage-list="${esc(list.id)}">Manage</button>
          </div>`;
        })
        .join("")
    : "";

  const pendingListRows = canManage
    ? board.lists
        .flatMap((list) =>
          (list.pending_invites || []).map((invite) =>
            pendingInviteRowHTML(invite, [tHTML`Invited to edit ${list.title}`, "Awaiting acceptance"])
          )
        )
        .join("")
    : "";

  const listSection = canManage
    ? tHTML`<div class="share-block">
         <h3>Single-list access</h3>
         <p class="modal-note">A list share lets someone edit that one list without seeing the rest of the board.</p>
         <div class="list-share-grid">${listRows}</div>
         ${
           pendingListRows
             ? tHTML`<h4 class="modal-subhead">Pending list invitations</h4>
                <div class="member-list">${pendingListRows}</div>`
             : ""
         }
       </div>`
    : "";

  return `
    <p class="modal-lead">${canManage
      ? "Invite people to the whole board, or give someone access to a single list. If they don't have an account yet, they'll get an email invitation and join when they accept it."
      : "People with access to this board."}</p>
    <h3 class="modal-subhead">Board members</h3>
    <div class="member-list">${memberRows}</div>
    ${invite}
    ${listSection}`;
}

function listPanelHTML(listId: string): string {
  const board = state.board;
  const list = board?.lists.find((entry) => entry.id === listId);
  if (!board || !list) {
    return emptyHTML("List not found", "It may have been deleted.");
  }

  const sharedRows = list.shared_users
    .map(
      (user) => tHTML`<div class="member-row">
        ${avatarHTML(user, { ariaHidden: true })}
        <div class="member-id">
          <strong>${esc(user.email)}</strong>
          <span>Can edit cards in this list</span>
        </div>
        <button class="icon-plain" type="button" data-unshare-user="${user.id}" aria-label="Remove access for ${esc(
          user.email
        )}">${ICONS.close}</button>
      </div>`
    )
    .join("");
  const pendingRows = (list.pending_invites || [])
    .map((invite) => pendingInviteRowHTML(invite, ["Invited to edit this list", "Awaiting acceptance"]))
    .join("");
  const rows =
    sharedRows || pendingRows
      ? tHTML`${sharedRows}${pendingRows}`
      : '<p class="modal-note">Only board members can see this list right now.</p>';

  return `
    <button class="btn-text" type="button" data-share-back>${ICONS.arrowLeft}Back to board access</button>
    <h3 class="modal-subhead">${esc(list.title)}</h3>
    <p class="modal-lead">People here can add and edit cards on this list. They cannot see the rest of the board. If they don't have an account yet, they'll get an email invitation.</p>
    <div class="member-list" style="margin-top:12px">${rows}</div>
    <form class="invite-form" id="list-invite-form">
      <label class="sr-only" for="list-invite-email">Email address</label>
      <input class="field-control" id="list-invite-email" type="email" placeholder="teammate@example.com" required />
      <button class="btn btn-primary" type="submit">Share list</button>
    </form>
    <p class="form-error hidden" id="list-invite-error"></p>`;
}

function guestPanelHTML(): string {
  const board = state.board;
  if (!board) return emptyHTML("No board selected", "Pick a board from the sidebar first.");
  const names = board.lists.map((list) => list.title).join(", ");
  return `
    <p class="modal-lead">You were invited to <strong>${esc(names || "one list")}</strong> on “${esc(
      board.name
    )}”. You can edit the cards on that list, but the rest of the board stays private.</p>
    <p class="member-list-note">Ask the board owner if you need access to more lists.</p>`;
}

function bindSharePanel(listId?: string): void {
  const body = $("#share-modal-body");
  if (!body) return;
  const board = state.board;
  if (!board) return;

  const errorFor = (id: string, message: string): void => {
    const target = document.getElementById(id);
    if (!target) {
      toast(message, undefined, true);
      return;
    }
    target.textContent = message;
    target.classList.remove("hidden");
  };

  const invite = body.querySelector<HTMLFormElement>("#board-invite-form");
  invite?.addEventListener("submit", (event) => {
    event.preventDefault();
    const email = (invite.querySelector<HTMLInputElement>("#board-invite-email")?.value || "").trim();
    const role = (invite.querySelector<HTMLSelectElement>("#board-invite-role")?.value ||
      "editor") as MemberRole;
    if (!email) {
      errorFor("board-invite-error", "Enter an email address.");
      return;
    }
    const submit = invite.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    api
      .addBoardMember(board.id, email, role)
      .then(async (result) => {
        await refresh();
        openShareModal();
        if (result.email_sent) {
          toast(tHTML`Invitation sent to ${email}`);
        } else if (result.pending_invite) {
          toast(
            tHTML`Invitation created for ${email}, but the email could not be sent.`,
            undefined,
            true
          );
        } else {
          toast(tHTML`Invited ${email} as ${role}`);
        }
      })
      .catch((error: unknown) => {
        showError(error);
        if (submit) submit.disabled = false;
      });
  });

  const listInvite = body.querySelector<HTMLFormElement>("#list-invite-form");
  listInvite?.addEventListener("submit", (event) => {
    event.preventDefault();
    const email = (listInvite.querySelector<HTMLInputElement>("#list-invite-email")?.value || "").trim();
    if (!email) {
      errorFor("list-invite-error", "Enter an email address.");
      return;
    }
    const submit = listInvite.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    api
      .shareList(listId as string, email)
      .then(async (result) => {
        await refresh();
        openShareModal(listId);
        if (result.email_sent) {
          toast(tHTML`Invitation sent to ${email}`);
        } else if (result.pending_invite) {
          toast(
            tHTML`Invitation created for ${email}, but the email could not be sent.`,
            undefined,
            true
          );
        } else {
          toast(tHTML`Shared with ${email}`);
        }
      })
      .catch((error: unknown) => {
        showError(error);
        if (submit) submit.disabled = false;
      });
  });

  $$<HTMLSelectElement>("[data-member-role]", body).forEach((select) => {
    select.addEventListener("change", () => {
      const userId = Number(select.dataset.memberRole);
      if (!userId) return;
      select.disabled = true;
      api
        .updateBoardMember(board.id, userId, select.value as MemberRole)
        .then(async () => {
          await refresh();
          openShareModal();
          toast("Access updated");
        })
        .catch((error: unknown) => {
          showError(error);
          select.disabled = false;
        });
    });
  });

  $$<HTMLButtonElement>("[data-remove-member]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const userId = Number(button.dataset.removeMember);
      if (!userId) return;
      confirmAction({
        title: "Remove access?",
        message: "They will lose access to this board and its lists immediately.",
        confirmLabel: "Remove",
      }).then(async (ok) => {
        if (!ok) return;
        try {
          await api.removeBoardMember(board.id, userId);
          await refresh();
          openShareModal();
          toast("Access removed");
        } catch (error) {
          showError(error);
        }
      });
    });
  });

  $$<HTMLButtonElement>("[data-manage-list]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.dataset.manageList;
      if (id) openShareModal(id);
    });
  });

  body.querySelector<HTMLButtonElement>("[data-share-back]")?.addEventListener("click", () => {
    openShareModal();
  });

  $$<HTMLButtonElement>("[data-unshare-user]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const userId = Number(button.dataset.unshareUser);
      if (!listId || !userId) return;
      confirmAction({
        title: "Revoke list access?",
        message: "They will lose access to this list and its cards immediately.",
        confirmLabel: "Revoke",
      }).then(async (ok) => {
        if (!ok) return;
        try {
          await api.unshareList(listId, userId);
          await refresh();
          openShareModal(listId);
          toast("List access revoked");
        } catch (error) {
          showError(error);
        }
      });
    });
  });

  $$<HTMLButtonElement>("[data-revoke-invite]", body).forEach((button) => {
    button.addEventListener("click", () => {
      const invitationId = button.dataset.revokeInvite;
      if (!invitationId) return;
      confirmAction({
        title: "Revoke invitation?",
        message: "The invitation link will stop working immediately.",
        confirmLabel: "Revoke",
      }).then(async (ok) => {
        if (!ok) return;
        try {
          await api.revokeInvitation(invitationId);
          await refresh();
          openShareModal(listId);
          toast("Invitation revoked");
        } catch (error) {
          showError(error);
        }
      });
    });
  });
}

export function openShareModal(listId?: string): void {
  const board = state.board;
  if (!board) {
    toast("Pick a board first.", undefined, true);
    return;
  }
  const title = $("#share-modal-title");
  const body = $("#share-modal-body");
  if (!title || !body) return;

  const canManage = board.can_manage;
  if (listId) {
    const list = board.lists.find((entry) => entry.id === listId);
    if (!list) {
      toast("That list no longer exists.", undefined, true);
      return;
    }
    title.textContent = "List access";
    body.innerHTML = canManage
      ? listPanelHTML(listId)
      : emptyHTML("List access", "Only the board owner can manage who sees this list.");
  } else if (board.role === "guest") {
    title.textContent = "List access";
    body.innerHTML = guestPanelHTML();
  } else {
    title.textContent = "Share";
    body.innerHTML = boardPanelHTML();
  }

  openModal("share-modal");
  bindSharePanel(listId);
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

export async function openBoardActivity(): Promise<void> {
  const board = state.board;
  if (!board) return;
  const list = $("#activity-list");
  if (list) list.innerHTML = '<p class="modal-note">Loading activity…</p>';
  openModal("activity-modal");

  try {
    const { activity } = await api.getBoardActivity(board.id);
    if (state.board?.id !== board.id) return;
    const feed = $("#activity-list");
    if (!feed) return;
    if (!activity.length) {
      feed.innerHTML = emptyHTML("No activity yet", "Create a card or invite someone to get started.");
      return;
    }
    feed.innerHTML = activity
      .map(
        (entry) => tHTML`<div class="activity-row">
          <span class="activity-dot" aria-hidden="true"></span>
          <div class="activity-body">
            <strong>${esc(entry.actor_email)}</strong> ${esc(entry.detail)}
            <span class="activity-when">${esc(timeAgo(entry.created_at))}</span>${
              entry.list_title ? tHTML`<span class="activity-when">in ${esc(entry.list_title)}</span>` : ""
            }
          </div>
        </div>`
      )
      .join("");
  } catch (error) {
    showError(error);
    const feed = $("#activity-list");
    if (feed) feed.innerHTML = emptyHTML("Could not load activity", "Close this dialog and try again.");
  }
}

// ---------------------------------------------------------------------------
// Trash
// ---------------------------------------------------------------------------

function trashExpiryLabel(purgeAfter: string | null): string {
  if (!purgeAfter) return "";
  const remaining = Date.parse(purgeAfter) - Date.now();
  if (!Number.isFinite(remaining)) return "";
  if (remaining <= 24 * 60 * 60 * 1000) return t("Expires today");
  const days = Math.ceil(remaining / (24 * 60 * 60 * 1000));
  return days === 1
    ? t("Expires in {count} day", { count: days })
    : t("Expires in {count} days", { count: days });
}

async function renderTrash(): Promise<void> {
  try {
    const trash = await api.getTrash();
    const boards = $("#trash-boards");
    const lists = $("#trash-lists");
    const items = $("#trash-items");
    const emptyButton = $("#empty-trash-btn") as HTMLButtonElement | null;
    if (!boards || !lists || !items) return;
    if (emptyButton) {
      emptyButton.hidden = !trash.can_empty;
      emptyButton.disabled = false;
      emptyButton.onclick = async () => {
        const ok = await confirmAction({
          title: "Empty trash?",
          message:
            "All trashed cards and lists you can manage will be permanently deleted. Archived boards are not included. This cannot be undone.",
          confirmLabel: "Empty trash",
        });
        if (!ok) return;
        emptyButton.disabled = true;
        try {
          await api.emptyTrash();
          await refresh();
          await renderTrash();
          toast("Trash emptied");
        } catch (error) {
          showError(error);
          emptyButton.disabled = false;
        }
      };
    }

    boards.innerHTML = trash.boards.length
      ? trash.boards
          .map(
            (board) => tHTML`<div class="trash-row">
              <div class="trash-id">
                <strong>${esc(board.name)}</strong>
                <span>${board.list_count} ${board.list_count === 1 ? "list" : "lists"}</span>
                <span>Archived ${esc(timeAgo(board.archived_at))}</span>
              </div>
              <button class="btn-text" type="button" data-restore-board="${esc(board.id)}">Restore</button>
            </div>`
          )
          .join("")
      : '<p class="modal-note">No archived boards.</p>';

    lists.innerHTML = trash.lists.length
      ? trash.lists
          .map(
            (entry) => tHTML`<div class="trash-row">
              <div class="trash-id">
                <strong>${esc(entry.title)}</strong>
                <span>Board: ${esc(entry.board_name)}</span>
                <span>Deleted ${esc(timeAgo(entry.deleted_at))}</span>
                <span>${esc(trashExpiryLabel(entry.purge_after))}</span>
              </div>
              <div class="trash-row-actions">
                <button class="btn-text" type="button" data-restore-list="${esc(entry.id)}">Restore</button>
                <button class="btn-text danger-text" type="button" data-delete-forever-list="${esc(entry.id)}" aria-label="Permanently delete list: ${esc(entry.title)}">Delete forever</button>
              </div>
            </div>`
          )
          .join("")
      : '<p class="modal-note">No deleted lists.</p>';

    items.innerHTML = trash.items.length
      ? trash.items
          .map(
            (entry) => tHTML`<div class="trash-row">
              <div class="trash-id">
                <strong>${esc(entry.text)}</strong>
                <span class="trash-meta-board">Board: ${esc(entry.board_name)}</span>
                <span>List: ${esc(entry.list_title)}</span>
                <span>Deleted ${esc(timeAgo(entry.deleted_at))}</span>
                <span>${esc(trashExpiryLabel(entry.purge_after))}</span>
              </div>
              <div class="trash-row-actions">
                <button class="btn-text" type="button" data-restore-item="${esc(entry.id)}">Restore</button>
                ${
                  entry.can_delete
                    ? tHTML`<button class="btn-text danger-text" type="button" data-delete-forever-item="${esc(entry.id)}" aria-label="Permanently delete card: ${esc(entry.text)}">Delete forever</button>`
                    : ""
                }
              </div>
            </div>`
          )
          .join("")
      : '<p class="modal-note">No deleted cards.</p>';

    boards.onclick = (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-restore-board]");
      if (!button?.dataset.restoreBoard) return;
      button.disabled = true;
      api
        .restoreBoard(button.dataset.restoreBoard)
        .then(async () => {
          await refresh();
          await renderTrash();
          toast("Board restored");
        })
        .catch((error: unknown) => {
          showError(error);
          button.disabled = false;
        });
    };

    lists.onclick = (event) => {
      const target = event.target as HTMLElement;
      const deleteButton = target.closest<HTMLButtonElement>("[data-delete-forever-list]");
      if (deleteButton?.dataset.deleteForeverList) {
        const entry = trash.lists.find((list) => list.id === deleteButton.dataset.deleteForeverList);
        if (!entry) return;
        void confirmAction({
          title: "Delete list forever?",
          message: tHTML`“${entry.title}” and its cards will be permanently deleted. This cannot be undone.`,
          confirmLabel: "Delete forever",
        }).then(async (ok) => {
          if (!ok) return;
          deleteButton.disabled = true;
          try {
            await api.deleteListForever(entry.id);
            await refresh();
            await renderTrash();
            toast("List permanently deleted");
          } catch (error) {
            showError(error);
            deleteButton.disabled = false;
          }
        });
        return;
      }
      const button = target.closest<HTMLButtonElement>("[data-restore-list]");
      if (!button?.dataset.restoreList) return;
      button.disabled = true;
      api
        .restoreList(button.dataset.restoreList)
        .then(async () => {
          await refresh();
          await renderTrash();
          toast("List restored");
        })
        .catch((error: unknown) => {
          showError(error);
          button.disabled = false;
        });
    };

    items.onclick = (event) => {
      const target = event.target as HTMLElement;
      const deleteButton = target.closest<HTMLButtonElement>("[data-delete-forever-item]");
      if (deleteButton?.dataset.deleteForeverItem) {
        const entry = trash.items.find((item) => item.id === deleteButton.dataset.deleteForeverItem);
        if (!entry) return;
        void confirmAction({
          title: "Delete card forever?",
          message: tHTML`“${entry.text}” will be permanently deleted. This cannot be undone.`,
          confirmLabel: "Delete forever",
        }).then(async (ok) => {
          if (!ok) return;
          deleteButton.disabled = true;
          try {
            await api.deleteItemForever(entry.id);
            await refresh();
            await renderTrash();
            toast("Card permanently deleted");
          } catch (error) {
            showError(error);
            deleteButton.disabled = false;
          }
        });
        return;
      }
      const button = target.closest<HTMLButtonElement>("[data-restore-item]");
      if (!button?.dataset.restoreItem) return;
      button.disabled = true;
      api
        .restoreItem(button.dataset.restoreItem)
        .then(async () => {
          await refresh();
          await renderTrash();
          toast("Card restored");
        })
        .catch((error: unknown) => {
          showError(error);
          button.disabled = false;
        });
    };
  } catch (error) {
    showError(error);
  }
}

export function openTrash(): void {
  openModal("trash-modal");
  const emptyButton = $("#empty-trash-btn") as HTMLButtonElement | null;
  if (emptyButton) {
    emptyButton.hidden = true;
    emptyButton.disabled = true;
  }
  const groups = ["#trash-boards", "#trash-lists", "#trash-items"];
  groups.forEach((selector) => {
    const group = $(selector);
    if (group) group.innerHTML = '<p class="modal-note">Loading…</p>';
  });
  void renderTrash();
}

// ---------------------------------------------------------------------------
// Full card composer
// ---------------------------------------------------------------------------

export function openCardModal(listId?: string): void {
  const board = state.board;
  if (!board) {
    toast("Pick a board first.", undefined, true);
    return;
  }
  const lists = board.lists.filter((list) => list.can_edit);
  if (!lists.length) {
    toast("You have view-only access to this board.", undefined, true);
    return;
  }

  const select = $("#card-list-select") as HTMLSelectElement | null;
  const title = $("#card-modal-title");
  if (!select) return;

  const chosen = lists.find((list) => list.id === listId) ?? lists.find((list) => list.id === lastComposerListId) ?? lists[0];
  select.innerHTML = lists
    .map(
      (list) =>
        tHTML`<option value="${esc(list.id)}" ${list.id === chosen.id ? "selected" : ""}>${esc(
          list.title
        )}</option>`
    )
    .join("");

  const input = $("#new-item-input") as HTMLInputElement | null;
  const due = $("#new-item-due") as HTMLInputElement | null;
  const priority = $("#new-item-priority") as HTMLSelectElement | null;
  const recurrence = $("#new-item-recurrence") as HTMLSelectElement | null;
  if (input) input.value = "";
  if (due) due.value = "";
  if (priority) priority.value = "2";
  if (recurrence) recurrence.value = "none";
  if (title) title.textContent = "New Task";

  lastComposerListId = chosen.id;
  openModal("card-modal");
}

function initCardComposer(): void {
  const form = $("#new-card-form") as HTMLFormElement | null;
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const listId = ($("#card-list-select") as HTMLSelectElement | null)?.value;
    const text = ($("#new-item-input") as HTMLInputElement | null)?.value.trim() || "";
    const due = ($("#new-item-due") as HTMLInputElement | null)?.value || "";
    const priority = Number(
      ($("#new-item-priority") as HTMLSelectElement | null)?.value || 2
    ) as Priority;
    const recurrence = (($("#new-item-recurrence") as HTMLSelectElement | null)?.value ||
      "none") as Recurrence;

    if (!listId) {
      toast("Pick a list for this card.", undefined, true);
      return;
    }
    if (!text) {
      toast("Give the card a title.", undefined, true);
      const input = $("#new-item-input");
      input?.focus();
      return;
    }

    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    // Optimistic composer (Phase 2): close now, temp card appears on the
    // board immediately, server item reconciles on ack (no refresh). On
    // failure the composer reopens with the submitted values restored.
    lastComposerListId = listId;
    closeModal("card-modal");
    optimisticCreateCard(listId, {
      text,
      due_date: due || null,
      priority,
      recurrence,
    })
      .then(() => {
        toast(tHTML`Added “${text}”`);
      })
      .catch((error: unknown) => {
        openCardModal(listId);
        const restoreInput = $("#new-item-input") as HTMLInputElement | null;
        const restoreDue = $("#new-item-due") as HTMLInputElement | null;
        const restorePriority = $("#new-item-priority") as HTMLSelectElement | null;
        const restoreRecurrence = $("#new-item-recurrence") as HTMLSelectElement | null;
        if (restoreInput) restoreInput.value = text;
        if (restoreDue) restoreDue.value = due;
        if (restorePriority) restorePriority.value = String(priority);
        if (restoreRecurrence) restoreRecurrence.value = recurrence;
        const retry = form.querySelector<HTMLButtonElement>('button[type="submit"]');
        if (retry) retry.disabled = false;
        showError(error);
        restoreInput?.focus();
      });
  });
}

export function openNewCardForCurrentList(): void {
  const first = state.board?.lists.find((list) => list.can_edit);
  openCardModal(first?.id);
}

export function initModals(): void {
  $("#trash-btn")?.addEventListener("click", () => openTrash());
  $("#close-share-btn")?.addEventListener("click", () => closeModal("share-modal"));
  $("#close-activity-btn")?.addEventListener("click", () => closeModal("activity-modal"));
  $("#close-trash-btn")?.addEventListener("click", () => closeModal("trash-modal"));

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLElement>("[data-close-modal]");
    if (!button) return;
    const modal = button.closest<HTMLElement>(".modal");
    if (modal) closeModal(modal);
  });

  initCardComposer();
}
