"""Gate 2 endpoints: comments, @mentions, notifications and audit feeds."""

import re

from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.db.models import Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from .accounts import user_display_name
from .audit import record_audit
from .avatars import avatar_url_for
from .community_views import bump_board_revision, display_name, json_body
from .events import notify_comment
from .features import feature_required
from .models import (
    Board,
    BoardMember,
    Comment,
    ListShare,
    Notification,
    WorkspaceMember,
)
from .permissions import (
    ROLE_WORKSPACE_VIEWER,
    board_role,
    can_comment_on_item,
    can_delete_comment,
    can_edit_comment,
    can_view_board_audit,
    can_view_workspace_audit,
    get_accessible_board,
    get_accessible_item,
)

User = get_user_model()

MAX_COMMENT_LENGTH = 4000
EMAIL_MENTION_RE = re.compile(
    r"(?<![\w@])@([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})"
)


def _user_payload(user):
    if user is None:
        return None
    return {
        "id": user.id,
        "name": display_name(user),
        "email": user.email,
        "avatar_url": avatar_url_for(user),
    }


def _serialize_comment(comment, user):
    return {
        "id": str(comment.id),
        "item_id": str(comment.item_id),
        "author": _user_payload(comment.author),
        "author_name": (
            comment.author_name
            or (display_name(comment.author) if comment.author else "Guest")
        ),
        "author_email": comment.author_email,
        "body": comment.body if comment.deleted_at is None else "",
        "created_at": comment.created_at.isoformat(),
        "edited_at": comment.edited_at.isoformat() if comment.edited_at else None,
        "deleted_at": comment.deleted_at.isoformat() if comment.deleted_at else None,
        "is_deleted": comment.deleted_at is not None,
        "can_edit": can_edit_comment(user, comment),
        "can_delete": can_delete_comment(user, comment),
    }


def _serialize_notification(notification):
    return {
        "id": notification.id,
        "kind": notification.kind,
        "message": notification.message,
        "read_at": notification.read_at.isoformat() if notification.read_at else None,
        "is_read": notification.read_at is not None,
        "created_at": notification.created_at.isoformat(),
        "actor": _user_payload(notification.actor),
        "board_id": str(notification.board_id) if notification.board_id else None,
        "list_id": str(notification.todo_list_id) if notification.todo_list_id else None,
        "item_id": str(notification.item_id) if notification.item_id else None,
        "comment_id": str(notification.comment_id) if notification.comment_id else None,
    }


def _serialize_audit_event(event):
    return {
        "id": event.id,
        "action": event.action,
        "actor": _user_payload(event.actor),
        "workspace_id": str(event.workspace_id) if event.workspace_id else None,
        "board": (
            {"id": str(event.board.id), "name": event.board.name}
            if event.board_id and event.board is not None
            else None
        ),
        "target_type": event.target_type,
        "target_id": event.target_id,
        "detail": event.detail or {},
        "created_at": event.created_at.isoformat(),
    }


def _comment_target_users(item):
    """Users with a real role on the card's board, list or workspace."""
    todo_list = item.todo_list
    board = todo_list.board
    user_ids = set()
    if board.owner_id:
        user_ids.add(board.owner_id)
    user_ids.update(
        BoardMember.objects.filter(board=board).values_list("user_id", flat=True)
    )
    user_ids.update(
        ListShare.objects.filter(todo_list=todo_list).values_list("user_id", flat=True)
    )
    if (
        board.visibility == Board.VISIBILITY_WORKSPACE
        and board.workspace_id
        and board.workspace.archived_at is None
    ):
        user_ids.add(board.workspace.owner_id)
        user_ids.update(
            WorkspaceMember.objects.filter(workspace=board.workspace).values_list(
                "user_id", flat=True
            )
        )
    return User.objects.filter(id__in=user_ids, is_active=True).select_related()


def _mentioned_users(item, body, author):
    """Returns users mentioned with @email or @Display Name on this board."""
    candidates = list(_comment_target_users(item))
    mentioned = {}
    lower_body = body.lower()

    for match in EMAIL_MENTION_RE.finditer(body):
        email = match.group(1).lower()
        for candidate in candidates:
            if candidate.id == getattr(author, "id", None):
                continue
            if (candidate.email or "").lower() == email:
                mentioned[candidate.id] = candidate

    # Longest names first so "@Alice Admin" is not also matched as "@Alice".
    for candidate in sorted(
        candidates, key=lambda u: len(display_name(u) or ""), reverse=True
    ):
        if candidate.id == getattr(author, "id", None):
            continue
        name = (display_name(candidate) or "").strip()
        if not name or len(name) < 2:
            continue
        pattern = r"(?<![\w@])@" + re.escape(name.lower()) + r"(?![A-Za-z0-9_])"
        if re.search(pattern, lower_body, flags=re.IGNORECASE):
            mentioned[candidate.id] = candidate
    return list(mentioned.values())


def _comments_denied():
    return JsonResponse(
        {"error": "You do not have permission to comment on this card."}, status=403
    )


@feature_required("FEATURE_COMMENTS")
@login_required
@require_http_methods(["GET", "POST"])
def item_comments(request, item_id):
    item = get_accessible_item(request.user, item_id)
    todo_list = item.todo_list

    if request.method == "GET":
        comments = (
            item.comments.filter(deleted_at__isnull=True)
            .select_related("author", "item", "item__todo_list", "item__todo_list__board")
            .order_by("created_at")
        )
        return JsonResponse(
            {
                "comments": [
                    _serialize_comment(comment, request.user) for comment in comments
                ],
                "can_comment": can_comment_on_item(request.user, item),
            }
        )

    if not can_comment_on_item(request.user, item):
        return _comments_denied()
    data, error = json_body(request)
    if error:
        return error
    body = data.get("body")
    if not isinstance(body, str) or not body.strip():
        return JsonResponse({"error": "Comment cannot be empty."}, status=400)
    body = body.strip()
    if len(body) > MAX_COMMENT_LENGTH:
        return JsonResponse(
            {"error": f"Comment can be at most {MAX_COMMENT_LENGTH} characters."},
            status=400,
        )

    comment = Comment.objects.create(
        item=item,
        author=request.user,
        author_email=request.user.email or "",
        author_name=display_name(request.user),
        body=body,
    )
    mentioned = _mentioned_users(item, body, request.user)
    mentioned_ids = {user.id for user in mentioned}
    assignee_users = list(
        User.objects.filter(
            assigned_items__item=item, is_active=True
        ).select_related()
    )
    # Assignees who were mentioned already get the mention notification.
    comment_recipients = [
        user for user in assignee_users if user.id not in mentioned_ids
    ]
    notify_comment(
        comment,
        mentioned + comment_recipients,
        actor=request.user,
        mentioned_ids=mentioned_ids,
    )
    bump_board_revision(todo_list.board)
    record_audit(
        "comment.create",
        actor=request.user,
        board=todo_list.board,
        target_type="item",
        target_id=str(item.id),
        detail={
            "comment_id": str(comment.id),
            "list_id": str(todo_list.id),
            "mentioned_ids": sorted(mentioned_ids),
        },
    )
    return JsonResponse(
        {"comment": _serialize_comment(comment, request.user)}, status=201
    )


@feature_required("FEATURE_COMMENTS")
@login_required
@require_http_methods(["PATCH", "DELETE"])
def comment_detail(request, comment_id):
    comment = get_object_or_404(
        Comment.objects.select_related(
            "author", "item", "item__todo_list", "item__todo_list__board"
        ),
        id=comment_id,
    )
    item = get_accessible_item(request.user, comment.item_id)
    board = item.todo_list.board

    if comment.deleted_at is not None:
        return JsonResponse({"error": "Comment not found."}, status=404)

    if request.method == "DELETE":
        if not can_delete_comment(request.user, comment):
            return JsonResponse(
                {"error": "Only the author or a board admin can delete this comment."},
                status=403,
            )
        comment.deleted_at = timezone.now()
        comment.save(update_fields=["deleted_at"])
        bump_board_revision(board)
        record_audit(
            "comment.delete",
            actor=request.user,
            board=board,
            target_type="comment",
            target_id=str(comment.id),
            detail={"item_id": str(comment.item_id)},
        )
        return JsonResponse(
            {"deleted": True, "type": "comment", "id": str(comment.id)}
        )

    if not can_edit_comment(request.user, comment):
        return JsonResponse(
            {"error": "Only the author can edit this comment."}, status=403
        )
    data, error = json_body(request)
    if error:
        return error
    body = data.get("body")
    if not isinstance(body, str) or not body.strip():
        return JsonResponse({"error": "Comment cannot be empty."}, status=400)
    body = body.strip()
    if len(body) > MAX_COMMENT_LENGTH:
        return JsonResponse(
            {"error": f"Comment can be at most {MAX_COMMENT_LENGTH} characters."},
            status=400,
        )
    if body != comment.body:
        comment.body = body
        comment.edited_at = timezone.now()
        comment.save(update_fields=["body", "edited_at"])
        bump_board_revision(board)
        record_audit(
            "comment.update",
            actor=request.user,
            board=board,
            target_type="comment",
            target_id=str(comment.id),
            detail={"item_id": str(comment.item_id)},
        )
    return JsonResponse({"comment": _serialize_comment(comment, request.user)})


@feature_required("FEATURE_NOTIFICATIONS")
@login_required
@require_http_methods(["GET"])
def notifications_list(request):
    queryset = request.user.notifications.select_related(
        "actor", "board", "todo_list", "item", "comment"
    )
    if request.GET.get("unread") in {"1", "true", "yes"}:
        queryset = queryset.filter(read_at__isnull=True)
    try:
        limit = int(request.GET.get("limit", "50"))
    except (TypeError, ValueError):
        limit = 50
    limit = max(1, min(limit, 100))
    unread_count = request.user.notifications.filter(read_at__isnull=True).count()
    return JsonResponse(
        {
            "notifications": [
                _serialize_notification(notification)
                for notification in queryset[:limit]
            ],
            "unread_count": unread_count,
        }
    )


@feature_required("FEATURE_NOTIFICATIONS")
@login_required
@require_http_methods(["POST"])
def notification_read(request, notification_id):
    notification = get_object_or_404(
        Notification.objects.select_related(
            "actor", "board", "todo_list", "item", "comment"
        ),
        id=notification_id,
        recipient=request.user,
    )
    if notification.read_at is None:
        notification.read_at = timezone.now()
        notification.save(update_fields=["read_at"])
    unread_count = request.user.notifications.filter(read_at__isnull=True).count()
    return JsonResponse(
        {
            "notification": _serialize_notification(notification),
            "unread_count": unread_count,
        }
    )


@feature_required("FEATURE_NOTIFICATIONS")
@login_required
@require_http_methods(["POST"])
def notifications_read_all(request):
    now = timezone.now()
    updated = request.user.notifications.filter(read_at__isnull=True).update(
        read_at=now
    )
    return JsonResponse({"updated": updated, "unread_count": 0})


def serialize_audit_event(event):
    """Public serializer reused by tests and callers."""
    return _serialize_audit_event(event)


@feature_required("FEATURE_AUDIT")
@login_required
@require_http_methods(["GET"])
def workspace_audit(request, workspace_id):
    from .community_views import get_accessible_workspace
    from .models import AuditEvent

    workspace = get_accessible_workspace(request.user, workspace_id)
    if not can_view_workspace_audit(request.user, workspace):
        return JsonResponse(
            {"error": "Only the workspace owner or an admin can view the audit log."},
            status=403,
        )
    queryset = (
        AuditEvent.objects.filter(
            Q(workspace=workspace) | Q(board__workspace=workspace),
            purge_after__gt=timezone.now(),
        )
        .select_related("actor", "board")
        .distinct()
    )
    return JsonResponse(
        {
            "events": [
                _serialize_audit_event(event)
                for event in queryset[:200]
            ]
        }
    )


@feature_required("FEATURE_AUDIT")
@login_required
@require_http_methods(["GET"])
def board_audit(request, board_id):
    from .models import AuditEvent

    board = get_accessible_board(request.user, board_id)
    role = board_role(request.user, board)
    if not can_view_board_audit(request.user, board, role):
        return JsonResponse(
            {"error": "Only the board owner or an admin can view the audit log."},
            status=403,
        )
    events = (
        AuditEvent.objects.filter(
            board=board, purge_after__gt=timezone.now()
        )
        .select_related("actor", "board")
        .order_by("-created_at")[:200]
    )
    return JsonResponse(
        {"events": [_serialize_audit_event(event) for event in events]}
    )
