"""Central permission rules for workspaces, boards, lists and items.

Every role question in the API goes through this module so the workspace
hybrid-access matrix has one source of truth.
"""

from django.db.models import Exists, OuterRef, Q
from django.shortcuts import get_object_or_404

from .models import (
    Board,
    BoardMember,
    CardAssignee,
    CardLabel,
    TodoItem,
    TodoList,
    Workspace,
    WorkspaceMember,
)

ROLE_OWNER = "owner"
ROLE_ADMIN = BoardMember.ROLE_ADMIN
ROLE_EDITOR = BoardMember.ROLE_EDITOR
ROLE_VIEWER = BoardMember.ROLE_VIEWER
ROLE_GUEST = "guest"
ROLE_WORKSPACE_VIEWER = "workspace_viewer"

WORKSPACE_ROLE_ADMIN = WorkspaceMember.ROLE_ADMIN
WORKSPACE_ROLE_MEMBER = WorkspaceMember.ROLE_MEMBER

BOARD_ROLES = {ROLE_OWNER, ROLE_ADMIN, ROLE_EDITOR, ROLE_VIEWER}
CONTENT_EDITOR_ROLES = {ROLE_OWNER, ROLE_ADMIN, ROLE_EDITOR}
BOARD_MANAGER_ROLES = {ROLE_OWNER, ROLE_ADMIN}


def workspace_visible_board_q(user, prefix=""):
    """Q matching boards a user may read purely through workspace membership.

    Only ``workspace``-visible boards on a non-archived workspace qualify while
    the workspace is owned by or shared with the user.
    """
    p = prefix
    return (
        Q(**{f"{p}visibility": Board.VISIBILITY_WORKSPACE})
        & Q(**{f"{p}workspace__archived_at__isnull": True})
        & (
            Q(**{f"{p}workspace__members__user": user})
            | Q(**{f"{p}workspace__owner": user})
        )
    )


def is_workspace_admin(user, workspace_id):
    """True for the workspace owner or a workspace member with admin role."""
    if not workspace_id or not getattr(user, "is_authenticated", False):
        return False
    workspace = Workspace.objects.filter(pk=workspace_id).only("owner_id").first()
    if workspace is None:
        return False
    if workspace.owner_id == user.id:
        return True
    return WorkspaceMember.objects.filter(
        workspace_id=workspace_id,
        user=user,
        role=WORKSPACE_ROLE_ADMIN,
        workspace__archived_at__isnull=True,
    ).exists()


def workspace_role(user, workspace):
    """Returns owner/admin/member for a workspace, or None for outsiders."""
    if not getattr(user, "is_authenticated", False):
        return None
    if workspace.owner_id == user.id:
        return ROLE_OWNER
    membership = WorkspaceMember.objects.filter(
        workspace=workspace, user=user
    ).only("role").first()
    return membership.role if membership else None


def can_manage_workspace(user, workspace):
    """Workspace owner or workspace admin may edit members and settings."""
    if not getattr(user, "is_authenticated", False):
        return False
    if workspace.owner_id == user.id:
        return True
    return WorkspaceMember.objects.filter(
        workspace=workspace, user=user, role=WORKSPACE_ROLE_ADMIN
    ).exists()


def resolve_board_role(user, board):
    """Resolves a user's strongest role on a board.

    Owner > board member (admin/editor/viewer) > list-share guest >
    workspace viewer. Workspace membership only grants view access on
    workspace-visible boards.
    """
    if not getattr(user, "is_authenticated", False):
        return None
    if board.owner_id == user.id:
        return ROLE_OWNER
    membership = board.members.filter(user=user).only("role").first()
    if membership:
        return membership.role
    if board.lists.filter(shares__user=user).exists():
        return ROLE_GUEST
    if (
        board.visibility == Board.VISIBILITY_WORKSPACE
        and board.workspace_id
        and board.archived_at is None
        and board.workspace is not None
        and board.workspace.archived_at is None
        and (
            board.workspace.owner_id == user.id
            or WorkspaceMember.objects.filter(
                workspace_id=board.workspace_id, user=user
            ).exists()
        )
    ):
        return ROLE_WORKSPACE_VIEWER
    return None


def board_roles_map(user, board_ids):
    """Resolves roles for many boards in a handful of queries."""
    board_ids = list(board_ids)
    if not board_ids:
        return {}
    roles = {
        board_id: ROLE_OWNER
        for board_id in Board.objects.filter(
            id__in=board_ids, owner=user
        ).values_list("id", flat=True)
    }
    for board_id, role in BoardMember.objects.filter(
        user=user, board_id__in=board_ids
    ).values_list("board_id", "role"):
        if board_id not in roles:
            roles[board_id] = role
    for board_id in TodoList.objects.filter(
        board_id__in=board_ids, shares__user=user
    ).values_list("board_id", flat=True):
        if board_id not in roles:
            roles[board_id] = ROLE_GUEST
    workspace_board_ids = Board.objects.filter(
        workspace_visible_board_q(user),
        id__in=[board_id for board_id in board_ids if board_id not in roles],
    ).values_list("id", flat=True)
    for board_id in workspace_board_ids:
        roles.setdefault(board_id, ROLE_WORKSPACE_VIEWER)
    return roles


def board_roles_for_boards(user, boards):
    """Works like ``board_roles_map`` for already-fetched board objects.

    Owner roles are read from the objects themselves and checks stop as soon
    as every board has a role, so a board list owned by the caller costs zero
    extra queries.
    """
    boards = list(boards)
    if not boards:
        return {}
    roles = {}
    remaining = []
    for board in boards:
        if board.owner_id == user.id:
            roles[board.id] = ROLE_OWNER
        else:
            remaining.append(board)
    if not remaining:
        return roles

    remaining_ids = [board.id for board in remaining]
    for board_id, role in BoardMember.objects.filter(
        user=user, board_id__in=remaining_ids
    ).values_list("board_id", "role"):
        roles.setdefault(board_id, role)
    remaining = [board for board in remaining if board.id not in roles]
    if not remaining:
        return roles

    shared_ids = set(
        TodoList.objects.filter(
            board_id__in=[board.id for board in remaining], shares__user=user
        )
        .values_list("board_id", flat=True)
        .distinct()
    )
    for board in remaining:
        if board.id in shared_ids:
            roles[board.id] = ROLE_GUEST
    remaining = [board for board in remaining if board.id not in roles]
    if not remaining:
        return roles

    workspace_candidates = [
        board
        for board in remaining
        if board.visibility == Board.VISIBILITY_WORKSPACE
        and board.workspace_id
        and board.archived_at is None
    ]
    if workspace_candidates:
        workspace_ids = {board.workspace_id for board in workspace_candidates}
        member_workspace_ids = set(
            WorkspaceMember.objects.filter(
                user=user,
                workspace_id__in=workspace_ids,
                workspace__archived_at__isnull=True,
            ).values_list("workspace_id", flat=True)
        )
        owned_workspace_ids = set(
            Workspace.objects.filter(
                id__in=workspace_ids, owner=user, archived_at__isnull=True
            ).values_list("id", flat=True)
        )
        for board in workspace_candidates:
            if (
                board.workspace_id in member_workspace_ids
                or board.workspace_id in owned_workspace_ids
            ):
                roles[board.id] = ROLE_WORKSPACE_VIEWER
    return roles


def can_manage_board(user, board, role=None):
    """Board settings: board owner, board admin, or workspace admin/owner."""
    if not getattr(user, "is_authenticated", False):
        return False
    if board.owner_id == user.id:
        return True
    if role is None:
        membership = BoardMember.objects.filter(
            board=board, user=user
        ).only("role").first()
        role = membership.role if membership else None
    if role == ROLE_ADMIN:
        return True
    return is_workspace_admin(user, board.workspace_id)


def can_manage_board_lists(user, board, role=None):
    """Board structure (lists/shares): board owner or board admin only.

    A workspace admin who is not a board member must not gain content rights
    merely through workspace management.
    """
    if not getattr(user, "is_authenticated", False):
        return False
    if board.owner_id == user.id:
        return True
    if role is None:
        membership = BoardMember.objects.filter(
            board=board, user=user
        ).only("role").first()
        role = membership.role if membership else None
    return role == ROLE_ADMIN


def can_manage_board_labels(user, board, role=None):
    """Labels are managed by the board owner or a board admin."""
    return can_manage_board_lists(user, board, role)


def can_edit_board_content(user, board, role=None):
    """Board owners, board admins and editors can change content.

    Workspace viewers (including workspace admins who are not board members)
    cannot edit board content.
    """
    if not getattr(user, "is_authenticated", False):
        return False
    if role is None:
        role = resolve_board_role(user, board)
    return role in CONTENT_EDITOR_ROLES


# Short alias kept for callers that prefer the noun form.
board_role = resolve_board_role


def can_edit_list(user, todo_list, board_role=None):
    """Board owners/editors/admins and list guests can change cards."""
    if todo_list.board.owner_id == user.id:
        return True
    if todo_list.shares.filter(user=user).exists():
        return True
    if board_role is None:
        board_role = resolve_board_role(user, todo_list.board)
    return board_role in CONTENT_EDITOR_ROLES


def can_comment_on_item(user, item, role=None):
    """Board members, list guests and board viewers can comment; workspace
    viewers cannot until they are given a real board role."""
    if not getattr(user, "is_authenticated", False):
        return False
    board = item.todo_list.board
    if role is None:
        role = resolve_board_role(user, board)
    if role == ROLE_GUEST:
        # A guest may only comment on cards in the shared list.
        return item.todo_list.shares.filter(user=user).exists()
    return role in BOARD_ROLES


def can_moderate_comments(user, board, role=None):
    """Board owner or board admin may delete any comment on a board."""
    if not getattr(user, "is_authenticated", False):
        return False
    if board.owner_id == user.id:
        return True
    if role is None:
        role = resolve_board_role(user, board)
    return role == ROLE_ADMIN


def can_edit_comment(user, comment):
    """Only the author may edit a live comment."""
    return (
        comment.deleted_at is None
        and comment.author_id is not None
        and comment.author_id == getattr(user, "id", None)
    )


def can_delete_comment(user, comment):
    """Author or a board owner/admin may soft-delete a comment."""
    if comment.deleted_at is not None:
        return False
    if comment.author_id is not None and comment.author_id == getattr(user, "id", None):
        return True
    return can_moderate_comments(user, comment.item.todo_list.board)


def can_manage_guest_links(user, board, role=None):
    """Guest links are managed by the board owner or a board admin."""
    return can_manage_board_lists(user, board, role)


def can_transfer_board(user, board):
    """Only the current board owner may hand the board to someone else."""
    return (
        getattr(user, "is_authenticated", False)
        and board.owner_id == user.id
    )


def can_view_board_audit(user, board, role=None):
    """Board owner/admin or a workspace owner/admin may read board audit."""
    if not getattr(user, "is_authenticated", False):
        return False
    if board.owner_id == user.id:
        return True
    if role is None:
        role = resolve_board_role(user, board)
    if role == ROLE_ADMIN:
        return True
    return is_workspace_admin(user, board.workspace_id)


def can_view_workspace_audit(user, workspace):
    """Workspace owners/admins can read the workspace audit feed."""
    return can_manage_workspace(user, workspace)


def can_manage_template(user, template):
    """System templates are read-only; owned templates require workspace admin
    (workspace templates) or the creator (personal templates)."""
    if template.is_system or not getattr(user, "is_authenticated", False):
        return False
    if template.workspace_id:
        return can_manage_workspace(user, template.workspace)
    return template.created_by_id == user.id


def can_be_assigned(user, board):
    """Assignees need a real board role; workspace viewers are excluded."""
    return resolve_board_role(user, board) not in (None, ROLE_WORKSPACE_VIEWER)


def accessible_board_queryset(user, owner_only=False, include_archived=False):
    queryset = Board.objects.select_related("owner__profile_image", "workspace")
    if owner_only:
        queryset = queryset.filter(owner=user)
    else:
        queryset = queryset.filter(
            Q(owner=user)
            | Q(members__user=user)
            | Q(lists__shares__user=user)
            | workspace_visible_board_q(user)
        ).distinct()
    if not include_archived:
        queryset = queryset.filter(archived_at__isnull=True)
    return queryset


def get_accessible_board(user, board_id, owner_only=False, include_archived=False):
    return get_object_or_404(
        accessible_board_queryset(
            user, owner_only=owner_only, include_archived=include_archived
        ),
        id=board_id,
    )


def accessible_list_queryset(user, owner_only=False, include_deleted=False):
    queryset = TodoList.objects.select_related("board", "owner", "board__workspace")
    if owner_only:
        queryset = queryset.filter(owner=user)
    else:
        queryset = queryset.filter(
            Q(owner=user)
            | Q(board__owner=user)
            | Q(shares__user=user)
            | Q(board__members__user=user)
            | workspace_visible_board_q(user, "board__")
        ).distinct()
    if not include_deleted:
        queryset = queryset.filter(
            deleted_at__isnull=True, board__archived_at__isnull=True
        )
    return queryset


def get_accessible_list(user, list_id, owner_only=False, include_deleted=False):
    return get_object_or_404(
        accessible_list_queryset(
            user, owner_only=owner_only, include_deleted=include_deleted
        ),
        id=list_id,
    )


def get_accessible_item(
    user, item_id, include_deleted=False, with_card_state=False
):
    queryset = TodoItem.objects.filter(
        Q(todo_list__owner=user)
        | Q(todo_list__board__owner=user)
        | Q(todo_list__shares__user=user)
        | Q(todo_list__board__members__user=user)
        | workspace_visible_board_q(user, "todo_list__board__"),
        todo_list__deleted_at__isnull=True,
        todo_list__board__archived_at__isnull=True,
    ).select_related(
        "todo_list",
        "todo_list__board",
        "todo_list__board__workspace",
        "created_by__profile_image",
        "approval_by__profile_image",
    ).distinct()
    if with_card_state:
        queryset = queryset.annotate(
            has_labels=Exists(
                CardLabel.objects.filter(item_id=OuterRef("pk"))
            ),
            has_assignees=Exists(
                CardAssignee.objects.filter(item_id=OuterRef("pk"))
            ),
            has_subtasks=Exists(
                TodoItem.objects.filter(
                    parent_id=OuterRef("pk"), deleted_at__isnull=True
                )
            ),
        )
    if not include_deleted:
        queryset = queryset.filter(deleted_at__isnull=True)
    return get_object_or_404(queryset, id=item_id)
