# Create your views here.

import base64
import hmac
import io
import json
import logging
import uuid
from datetime import date, timedelta
from urllib.parse import urlencode

from allauth.account.internal import flows
from allauth.account.internal.decorators import login_not_required
from allauth.account.internal.flows.email_verification_by_code import (
    EMAIL_VERIFICATION_CODE_SESSION_KEY,
)
from allauth.account.models import EmailAddress
from allauth.account.views import (
    ConfirmEmailVerificationCodeView,
    EmailView as AllauthEmailView,
)
from allauth.core.exceptions import ReauthenticationRequired
from allauth.mfa.utils import is_mfa_enabled
from django.conf import settings
from django.contrib import messages
from django.contrib.auth import get_user_model
from django.contrib.auth import login as auth_login
from django.contrib.auth.decorators import login_required
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.validators import validate_email
from django.db import IntegrityError, connection, transaction
from django.db.models import (
    Case,
    Count,
    F,
    IntegerField,
    Max,
    Prefetch,
    Q,
    Value,
    When,
    prefetch_related_objects,
)
from django.http import (
    Http404,
    HttpResponse,
    HttpResponseBadRequest,
    HttpResponseRedirect,
    JsonResponse,
)
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods

from . import permissions
from .accounts import user_display_name
from .analytics import build_analytics, is_app_owner
from .audit import record_audit
from .events import notify_assignment
from .features import feature_flags
from .community_views import (
    DEFAULT_IMPORTED_WORKSPACE,
    LABEL_COLOR_RE,
    MAX_LABEL_NAME,
    bump_board_revision,
    default_workspace_for,
    find_user_by_email,
    get_accessible_workspace,
    get_or_create_workspace_by_name,
    json_body,
    parse_uuid,
    serialize_label,
)
from .forms import (
    AccountDeletionForm,
    BugReportForm,
    FeedbackForm,
    NotificationPreferenceForm,
    ProfileNameForm,
)
from .models import (
    ActivityLog,
    Board,
    BoardMember,
    BoardPresence,
    CardAssignee,
    CardLabel,
    FeedbackReport,
    Invitation,
    Label,
    ListShare,
    TodoItem,
    TodoList,
    UserPreference,
    UserProfile,
    Workspace,
    WorkspaceMember,
    invitation_token,
    normalize_accent_color,
)
from .languages import (
    LANGUAGE_SESSION_KEY,
    SIGNUP_LANGUAGE_SESSION_KEY,
    allowed_language_codes,
    normalize_language_code,
)
from .avatars import AvatarError, avatar_url_for, get_profile_image, process_avatar_upload
from .covers import CoverError, cover_url_for, process_cover_upload
from .notifications import (
    UNSUBSCRIBE_KIND_LABELS,
    apply_unsubscribe,
    preferences_for,
    send_feedback_email,
    send_invitation_email,
    unsubscribe_already_applied,
    user_from_unsubscribe_token,
)
from .presence import LOGIN_STATS_REFRESH_SESSION_KEY, clear_public_stats_cache, public_stats
from .plans import (
    PRO_TRASH_RETENTION_DAYS,
    activity_purge_after,
    exceeds_limit,
    limit_reached,
    lock_plan_owner,
    plan_for,
    plan_summary,
    pro_required,
    trash_purge_after,
)

User = get_user_model()

logger = logging.getLogger(__name__)

VALID_PRIORITIES = {TodoItem.PRIORITY_HIGH, TodoItem.PRIORITY_MEDIUM, TodoItem.PRIORITY_LOW}
VALID_RECURRENCES = {choice[0] for choice in TodoItem.RECURRENCE_CHOICES}
VALID_VISIBILITIES = {Board.VISIBILITY_PRIVATE, Board.VISIBILITY_WORKSPACE}
VALID_PRESETS = {Board.PRESET_PERSONAL, Board.PRESET_TEAM}
MAX_NOTES_LENGTH = 10000
VALID_BOARD_ROLES = {
    BoardMember.ROLE_ADMIN,
    BoardMember.ROLE_EDITOR,
    BoardMember.ROLE_VIEWER,
}

# Roles are resolved centrally in tasks/permissions.py; these aliases keep the
# existing view code readable.
ROLE_OWNER = permissions.ROLE_OWNER
ROLE_ADMIN = permissions.ROLE_ADMIN
ROLE_EDITOR = permissions.ROLE_EDITOR
ROLE_VIEWER = permissions.ROLE_VIEWER
ROLE_GUEST = permissions.ROLE_GUEST
ROLE_WORKSPACE_VIEWER = permissions.ROLE_WORKSPACE_VIEWER


def _parse_uuid(value):
    """Returns a UUID for well-formed ids, or None for anything invalid."""
    return parse_uuid(value)


def _board_role(user, board):
    """Delegates to the central permission rules."""
    return permissions.resolve_board_role(user, board)


def _board_roles_map(user, board_ids):
    """Delegates to the central permission rules."""
    return permissions.board_roles_map(user, board_ids)


def _get_accessible_board(user, board_id, owner_only=False, include_archived=False):
    """Fetches a board the user owns, belongs to, or can view via workspace."""
    return permissions.get_accessible_board(
        user, board_id, owner_only=owner_only, include_archived=include_archived
    )


def _get_accessible_list(user, list_id, owner_only=False, include_deleted=False):
    """Fetches a list the user can access through ownership, board or share."""
    return permissions.get_accessible_list(
        user, list_id, owner_only=owner_only, include_deleted=include_deleted
    )


def _get_accessible_item(
    user, item_id, include_deleted=False, with_card_state=False
):
    """Fetches a card on any list or board accessible to the user."""
    return permissions.get_accessible_item(
        user,
        item_id,
        include_deleted=include_deleted,
        with_card_state=with_card_state,
    )


def _can_edit_list(user, todo_list, board_role=None):
    """Delegates card-editing checks to the central permission rules."""
    return permissions.can_edit_list(user, todo_list, board_role=board_role)


def _can_manage_board(user, board, role=None):
    return permissions.can_manage_board(user, board, role=role)


def _can_manage_board_lists(user, board, role=None):
    return permissions.can_manage_board_lists(user, board, role=role)


def _can_manage_board_labels(user, board, role=None):
    return permissions.can_manage_board_labels(user, board, role=role)


def _read_only_response():
    return JsonResponse(
        {"error": "You have view-only access to this board."}, status=403
    )


def _board_owner_only_response(message="Only the board owner can do that."):
    return JsonResponse({"error": message}, status=403)


def _default_board(user):
    """Old clients create lists without a board: file them on the oldest board.

    A brand-new account gets a "My board" on demand, so the legacy API keeps
    working while every list still lives on a real board.
    """
    board = (
        Board.objects.filter(owner=user, archived_at__isnull=True)
        .select_related("workspace")
        .order_by("created_at")
        .first()
    )
    if board is None:
        board = Board.objects.create(
            name="My board", owner=user, workspace=default_workspace_for(user)
        )
    return board


def _json_body(request):
    """Returns (data, error_response). error_response is None when parsing works."""
    return json_body(request)


def _parse_priority(value, default=None):
    try:
        priority = int(value)
    except (TypeError, ValueError):
        return default
    return priority if priority in VALID_PRIORITIES else default


def _validate_accent_color(value, label="Color"):
    """Returns (color, error_response) for an API-supplied accent colour.

    The empty string (no accent) or any ``#RRGGBB`` hex - preset or custom -
    is accepted and normalized to uppercase; anything else (non-strings,
    arbitrary CSS/markup) is rejected outright.
    """
    normalized = normalize_accent_color(value)
    if normalized is None:
        return None, JsonResponse(
            {"error": f"{label} must be a hex color like #E45858."}, status=400
        )
    return normalized, None


def _validate_column_color(value):
    return _validate_accent_color(value, label="Column color")


def _safe_imported_column_color(value):
    """Best-effort colour for imports: invalid values fall back to default."""
    normalized = normalize_accent_color(value)
    return normalized if normalized is not None else ""


_safe_imported_accent_color = _safe_imported_column_color


def _imported_cover(raw_value):
    """Decodes and re-validates an exported cover; ``(None, None)`` if unusable."""
    if not isinstance(raw_value, str) or not raw_value:
        return None, None
    try:
        decoded = base64.b64decode(raw_value, validate=True)
        return process_cover_upload(io.BytesIO(decoded))
    except Exception:
        return None, None


def _normalize_notes_text(raw, *, truncate=False):
    """Normalizes line endings and treats whitespace-only notes as empty."""
    if not isinstance(raw, str):
        return ""
    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    if not text.strip():
        return ""
    if truncate and len(text) > MAX_NOTES_LENGTH:
        text = text[:MAX_NOTES_LENGTH]
    return text


def _parse_notes_payload(data):
    """Returns (notes, error_response) for create/update payloads."""
    raw = data.get("notes")
    if raw is None:
        return "", None
    if not isinstance(raw, str):
        return None, JsonResponse(
            {"error": "Notes must be plain text."}, status=400
        )
    notes = _normalize_notes_text(raw)
    if len(notes) > MAX_NOTES_LENGTH:
        return None, JsonResponse(
            {"error": f"Notes can be at most {MAX_NOTES_LENGTH:,} characters."},
            status=400,
        )
    return notes, None


def _bump_board_revision(board):
    """Marks a board as changed so live-sync clients fetch the new snapshot."""
    bump_board_revision(board)


def _validate_invite_email(raw):
    """Normalizes and validates an invitation email; returns (email, error)."""
    email = (raw or "").strip().lower()
    if not email:
        return None, JsonResponse(
            {"error": "Please enter an email address."}, status=400
        )
    try:
        validate_email(email)
    except ValidationError:
        return None, JsonResponse(
            {"error": "Enter a valid email address."}, status=400
        )
    return email, None


def _find_user_by_email(email):
    """Finds an account by its login email or any verified allauth email."""
    return find_user_by_email(email)


def _user_has_email(user, email):
    """True when the signed-in account has verified the address."""
    target = (email or "").strip().lower()
    if not target or not getattr(user, "is_authenticated", False):
        return False
    return EmailAddress.objects.filter(
        user=user, email__iexact=target, verified=True
    ).exists()


def _log(todo_list, actor, action, detail):
    ActivityLog.objects.create(
        todo_list=todo_list,
        actor=actor,
        action=action,
        detail=detail[:255],
        purge_after=activity_purge_after(todo_list.board.owner),
    )


def _item_label_links(item):
    """Uses the prefetch cache when present, otherwise one joined query.

    Always sorted by label position/name so payloads and exports are stable
    regardless of database row order.
    """
    cache = getattr(item, "_prefetched_objects_cache", {})
    if "label_links" in cache:
        links = list(item.label_links.all())
    else:
        links = list(item.label_links.select_related("label"))
    return sorted(
        links,
        key=lambda link: (
            link.label.position,
            link.label.name.lower(),
            str(link.label_id),
        ),
    )


def _item_assignee_links(item):
    cache = getattr(item, "_prefetched_objects_cache", {})
    if "assignee_links" in cache:
        links = list(item.assignee_links.all())
    else:
        links = list(
            item.assignee_links.select_related("user__profile_image")
        )
    return sorted(
        links,
        key=lambda link: (
            (
                link.user.get_full_name().strip()
                or link.user.username
                or link.user.email
            ).lower(),
            link.user_id,
        ),
    )


def _serialize_assignee(user):
    name = user.get_full_name().strip() or user.username or user.email
    return {
        "id": user.id,
        "name": name,
        "email": user.email,
        "avatar_url": avatar_url_for(user),
    }


def _serialize_creator(item):
    if not item.created_by_id:
        return None
    user = item.created_by
    name = user.get_full_name().strip() or user.username or user.email
    return {
        "id": user.id,
        "name": name,
        "email": user.email,
        "avatar_url": avatar_url_for(user),
    }


def _review_active(board):
    """Review is available only on team boards that opted in."""
    return board.preset_type == Board.PRESET_TEAM and board.review_enabled


def _serialize_item(item, subtasks=None, include_approval=False):
    payload = {
        "id": str(item.id),
        "text": item.text,
        "notes": item.notes or "",
        "is_done": item.is_done,
        "due_date": item.due_date.isoformat() if item.due_date else None,
        "is_overdue": item.is_overdue,
        "position": item.position,
        "priority": item.priority,
        "priority_label": item.priority_label,
        "recurrence": item.recurrence,
        "recurrence_label": item.recurrence_label,
        "color": item.color or "",
        "completed_at": item.completed_at.isoformat() if item.completed_at else None,
        "parent_id": str(item.parent_id) if item.parent_id else None,
        "created_at": item.created_at.isoformat() if item.created_at else None,
        "creator": _serialize_creator(item),
        "cover_url": cover_url_for(item),
        "labels": [
            serialize_label(link.label) for link in _item_label_links(item)
        ],
        "assignees": [
            _serialize_assignee(link.user) for link in _item_assignee_links(item)
        ],
        "subtasks": [_serialize_item(child) for child in (subtasks or [])],
    }
    if include_approval:
        payload["approval_status"] = item.approval_status
        payload["approval_by"] = (
            _serialize_assignee(item.approval_by) if item.approval_by_id else None
        )
        payload["approval_at"] = (
            item.approval_at.isoformat() if item.approval_at else None
        )
    return payload


def _active_item_prefetches():
    return (
        Prefetch("label_links", queryset=CardLabel.objects.select_related("label")),
        Prefetch(
            "assignee_links",
            queryset=CardAssignee.objects.select_related("user__profile_image"),
        ),
    )


def _prefetched_link_queryset(model, objects):
    queryset = model.objects.all()
    queryset._result_cache = list(objects)
    queryset._prefetch_done = True
    return queryset


def _prime_item_links(item, *, labels=None, assignees=None):
    """Populates prefetch caches for cards whose links were just written."""
    cache = getattr(item, "_prefetched_objects_cache", None)
    if cache is None:
        cache = {}
        item._prefetched_objects_cache = cache
    if labels is not None:
        links = []
        for label in labels:
            link = CardLabel(item=item, label=label)
            link.label = label
            links.append(link)
        cache["label_links"] = _prefetched_link_queryset(CardLabel, links)
    if assignees is not None:
        links = []
        for user in assignees:
            link = CardAssignee(item=item, user=user)
            link.user = user
            links.append(link)
        cache["assignee_links"] = _prefetched_link_queryset(CardAssignee, links)


def _active_items(todo_list):
    items = list(
        TodoItem.objects.filter(todo_list=todo_list, deleted_at__isnull=True)
        .select_related("created_by__profile_image", "approval_by__profile_image")
        .prefetch_related(*_active_item_prefetches())
        .order_by("is_done", "position", "created_at")
    )
    children = {}
    for item in items:
        if item.parent_id:
            children.setdefault(item.parent_id, []).append(item)
    return items, children


def _active_items_by_list(todo_lists):
    """Fetches active cards for many lists in one set of queries."""
    todo_lists = list(todo_lists)
    if not todo_lists:
        return {}
    list_ids = [todo_list.id for todo_list in todo_lists]
    items = list(
        TodoItem.objects.filter(todo_list_id__in=list_ids, deleted_at__isnull=True)
        .select_related("created_by__profile_image", "approval_by__profile_image")
        .prefetch_related(*_active_item_prefetches())
        .order_by("todo_list_id", "is_done", "position", "created_at")
    )
    grouped = {list_id: [] for list_id in list_ids}
    for item in items:
        grouped.setdefault(item.todo_list_id, []).append(item)
    result = {}
    for list_id, rows in grouped.items():
        children = {}
        for item in rows:
            if item.parent_id:
                children.setdefault(item.parent_id, []).append(item)
        result[list_id] = (rows, children)
    return result


def _prefetch_item_links(item):
    """Loads label/assignee links only when they are not already cached."""
    cache = getattr(item, "_prefetched_objects_cache", {})
    missing = []
    label_prefetch, assignee_prefetch = _active_item_prefetches()
    if "label_links" not in cache:
        missing.append(label_prefetch)
    if "assignee_links" not in cache:
        missing.append(assignee_prefetch)
    if missing:
        prefetch_related_objects([item], *missing)


def _serialize_item_with_subtasks(item, include_approval=False):
    """Prefetches relations in bulk and serializes an item with its subtasks."""
    cache = getattr(item, "_prefetched_objects_cache", None)
    if cache is None:
        cache = {}
    if getattr(item, "has_labels", None) is False and "label_links" not in cache:
        cache["label_links"] = _prefetched_link_queryset(CardLabel, [])
    if (
        getattr(item, "has_assignees", None) is False
        and "assignee_links" not in cache
    ):
        cache["assignee_links"] = _prefetched_link_queryset(CardAssignee, [])
    item._prefetched_objects_cache = cache
    _prefetch_item_links(item)
    if getattr(item, "has_subtasks", None) is False:
        subtasks = []
    else:
        subtasks = list(
            TodoItem.objects.filter(parent_id=item.id, deleted_at__isnull=True)
            .select_related(
                "created_by__profile_image", "approval_by__profile_image"
            )
            .prefetch_related(*_active_item_prefetches())
        )
    return _serialize_item(item, subtasks, include_approval=include_approval)


def _apply_position_entries(queryset, entries, chunk_size=250):
    """Applies (item_id, position) pairs with a handful of CASE updates."""
    entries = list(entries)
    for start in range(0, len(entries), chunk_size):
        chunk = entries[start : start + chunk_size]
        queryset.filter(
            id__in=[item_id for item_id, _position in chunk]
        ).update(
            position=Case(
                *(
                    When(id=item_id, then=Value(position))
                    for item_id, position in chunk
                ),
                output_field=IntegerField(),
            )
        )


def _apply_item_positions(ordered_ids, chunk_size=250):
    """Writes a list of 0-based positions in a handful of CASE updates."""
    entries = [
        (item_id, position)
        for position, item_id in enumerate(list(ordered_ids))
    ]
    _apply_position_entries(TodoItem.objects.all(), entries, chunk_size)


def _resolve_label_ids(raw_ids, board):
    """Validates label_ids against the item's board; returns (labels, error)."""
    if not isinstance(raw_ids, list):
        return None, JsonResponse({"error": "label_ids must be a list."}, status=400)
    if not raw_ids:
        return [], None
    ordered_ids = []
    seen = set()
    for raw_id in raw_ids:
        label_uuid = _parse_uuid(raw_id)
        if label_uuid is None:
            return None, JsonResponse({"error": "Invalid label id."}, status=400)
        if label_uuid in seen:
            continue
        seen.add(label_uuid)
        ordered_ids.append(label_uuid)
    labels_by_id = {
        label.id: label
        for label in Label.objects.filter(id__in=ordered_ids, board=board)
    }
    labels = []
    for label_uuid in ordered_ids:
        label = labels_by_id.get(label_uuid)
        if label is None:
            return None, JsonResponse(
                {"error": "One or more labels do not belong to this board."},
                status=400,
            )
        labels.append(label)
    return labels, None


def _resolve_assignee_ids(raw_ids, board):
    """Validates assignee_ids exist and have non-viewer board access."""
    if not isinstance(raw_ids, list):
        return None, JsonResponse(
            {"error": "assignee_ids must be a list."}, status=400
        )
    if not raw_ids:
        return [], None
    ordered_ids = []
    seen = set()
    for raw_id in raw_ids:
        if isinstance(raw_id, bool):
            return None, JsonResponse({"error": "Invalid assignee id."}, status=400)
        try:
            user_id = int(raw_id)
        except (TypeError, ValueError):
            return None, JsonResponse({"error": "Invalid assignee id."}, status=400)
        if user_id in seen:
            continue
        seen.add(user_id)
        ordered_ids.append(user_id)
    users_by_id = {
        account.id: account
        for account in User.objects.filter(pk__in=ordered_ids).select_related(
            "profile_image"
        )
    }
    allowed_ids = {board.owner_id}
    other_ids = [user_id for user_id in ordered_ids if user_id != board.owner_id]
    if other_ids:
        allowed_ids.update(
            BoardMember.objects.filter(
                board=board, user_id__in=other_ids
            ).values_list("user_id", flat=True)
        )
        allowed_ids.update(
            ListShare.objects.filter(
                todo_list__board=board, user_id__in=other_ids
            ).values_list("user_id", flat=True)
        )
    users = []
    for user_id in ordered_ids:
        account = users_by_id.get(user_id)
        if account is None:
            return None, JsonResponse(
                {"error": "One or more assignees do not exist."}, status=400
            )
        if user_id not in allowed_ids:
            return None, JsonResponse(
                {"error": "One or more assignees do not have access to this board."},
                status=400,
            )
        users.append(account)
    return users, None


def _sync_item_labels(item, labels):
    desired = {label.id for label in labels}
    existing = set(item.label_links.values_list("label_id", flat=True))
    if existing == desired:
        return False
    stale = existing - desired
    if stale:
        item.label_links.filter(label_id__in=stale).delete()
    new_links = [
        CardLabel(item=item, label=label)
        for label in labels
        if label.id not in existing
    ]
    if new_links:
        CardLabel.objects.bulk_create(new_links, ignore_conflicts=True)
    return True


def _sync_item_assignees(item, users, assigned_by):
    desired = {user.id for user in users}
    existing = set(item.assignee_links.values_list("user_id", flat=True))
    if existing == desired:
        return False
    stale = existing - desired
    if stale:
        item.assignee_links.filter(user_id__in=stale).delete()
    new_users = [user for user in users if user.id not in existing]
    if new_users:
        CardAssignee.objects.bulk_create(
            [
                CardAssignee(item=item, user=user, assigned_by=assigned_by)
                for user in new_users
            ],
            ignore_conflicts=True,
        )
        for user in new_users:
            notify_assignment(item, user, assigned_by)
    return True


def _serialize_invitation(invitation):
    return {
        "id": str(invitation.id),
        "email": invitation.email,
        "role": invitation.role,
        "kind": invitation.kind,
        "created_at": invitation.created_at.isoformat(),
        "expires_at": invitation.expires_at.isoformat(),
    }


def _pending_invitations(queryset):
    return [
        _serialize_invitation(invitation)
        for invitation in queryset.filter(
            accepted_at__isnull=True, expires_at__gt=timezone.now()
        ).order_by("created_at")
    ]


def _pending_board_invites(board):
    return _pending_invitations(
        board.invitations.filter(kind=Invitation.KIND_BOARD)
    )


def _pending_list_invites(todo_list):
    return _pending_invitations(
        todo_list.invitations.filter(kind=Invitation.KIND_LIST)
    )


def _create_or_refresh_invitation(
    *, todo_list=None, email, role, invited_by, board=None, workspace=None
):
    """Creates a pending invitation, or refreshes one already waiting on the same target."""
    if workspace is not None and todo_list is None and board is None:
        kind = Invitation.KIND_WORKSPACE
    else:
        kind = Invitation.KIND_LIST if todo_list is not None else Invitation.KIND_BOARD
    expires_at = timezone.now() + timedelta(days=settings.INVITATION_EXPIRY_DAYS)
    filters = {"email": email, "kind": kind}
    if kind == Invitation.KIND_WORKSPACE:
        filters["workspace"] = workspace
    else:
        filters["board"] = board
        if todo_list is not None:
            filters["todo_list"] = todo_list
    invitation = (
        Invitation.objects.filter(accepted_at__isnull=True, **filters)
        .order_by("-created_at")
        .first()
    )
    if invitation is None:
        invitation = Invitation(
            board=board,
            workspace=workspace,
            todo_list=todo_list,
            email=email,
            kind=kind,
            role=role,
            invited_by=invited_by,
            token=invitation_token(),
            expires_at=expires_at,
        )
    else:
        invitation.role = role
        invitation.invited_by = invited_by
        invitation.expires_at = expires_at
        invitation.token = invitation_token()
    invitation.save()
    return invitation


def _invitation_plan_error(invitation, user):
    if invitation.kind == Invitation.KIND_WORKSPACE:
        if plan_for(invitation.workspace.owner) != "pro" and not (
            WorkspaceMember.objects.filter(
                workspace=invitation.workspace, user=user
            ).exists()
        ):
            return "Workspace members and roles are available on Pro."
    elif invitation.kind == Invitation.KIND_BOARD:
        other_pending = Invitation.objects.filter(
            board=invitation.board,
            kind=Invitation.KIND_BOARD,
            accepted_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).exclude(pk=invitation.pk).count()
        if (
            not BoardMember.objects.filter(
                board=invitation.board, user=user
            ).exists()
            and exceeds_limit(
                invitation.board.owner,
                "collaborators_per_board",
                invitation.board.members.count() + other_pending,
            )
        ):
            return "Standard allows three collaborators per board."
    else:
        other_pending = Invitation.objects.filter(
            todo_list=invitation.todo_list,
            kind=Invitation.KIND_LIST,
            accepted_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).exclude(pk=invitation.pk).count()
        if (
            not ListShare.objects.filter(
                todo_list=invitation.todo_list, user=user
            ).exists()
            and exceeds_limit(
                invitation.todo_list.board.owner,
                "single_list_shares",
                invitation.todo_list.shares.count() + other_pending,
            )
        ):
            return "Standard allows three active shares per list."
    return None


def _accept_invitation(invitation, user):
    """Turns a pending invitation into real membership or list access."""
    with transaction.atomic():
        if invitation.kind == Invitation.KIND_WORKSPACE:
            role = (
                WorkspaceMember.ROLE_ADMIN
                if invitation.role == BoardMember.ROLE_ADMIN
                else WorkspaceMember.ROLE_MEMBER
            )
            WorkspaceMember.objects.get_or_create(
                workspace=invitation.workspace,
                user=user,
                defaults={"role": role},
            )
        elif invitation.kind == Invitation.KIND_BOARD:
            BoardMember.objects.get_or_create(
                board=invitation.board,
                user=user,
                defaults={"role": invitation.role},
            )
        else:
            _, created = ListShare.objects.get_or_create(
                todo_list=invitation.todo_list, user=user
            )
            if created:
                _log(
                    invitation.todo_list,
                    user,
                    "list.share",
                    "joined the list via email invitation",
                )
        if invitation.board_id:
            _bump_board_revision(invitation.board)
        invitation.accepted_at = timezone.now()
        invitation.accepted_by = user
        invitation.save(update_fields=["accepted_at", "accepted_by"])
    return invitation


def _serialize_list(
    todo_list,
    current_user,
    board_role=None,
    *,
    active=None,
    shares=None,
    pending_invites=None,
    can_manage=None,
):
    if active is None:
        items, children = _active_items(todo_list)
    else:
        items, children = active
    open_count = sum(1 for item in items if not item.is_done)
    top_level = [item for item in items if item.parent_id is None]
    if shares is None:
        shares = list(todo_list.shares.select_related("user"))
    shared_user_ids = {share.user_id for share in shares}
    board = todo_list.board
    is_board_owner = board.owner_id == current_user.id

    if is_board_owner:
        role = ROLE_OWNER
    else:
        if board_role is None:
            board_role = _board_role(current_user, board)
        if board_role is not None:
            role = board_role
        elif current_user.id in shared_user_ids:
            role = ROLE_GUEST
        else:
            role = None
    can_edit = (
        role in (ROLE_OWNER, ROLE_ADMIN, ROLE_EDITOR)
        or current_user.id in shared_user_ids
    )
    if can_manage is None:
        can_manage = _can_manage_board(current_user, board, board_role)
    if pending_invites is None:
        pending_invites = _pending_list_invites(todo_list) if is_board_owner else []
    review_on = _review_active(board)

    return {
        "id": str(todo_list.id),
        "title": todo_list.title,
        "color": todo_list.color or "",
        "board_id": str(todo_list.board_id),
        "board_name": board.name,
        "is_owner": is_board_owner,
        "is_list_owner": todo_list.owner_id == current_user.id,
        "is_board_owner": is_board_owner,
        "can_manage": can_manage,
        "can_edit": can_edit,
        "read_only": not can_edit,
        "role": role,
        "owner_email": todo_list.owner.email,
        "shared_with": (
            [share.user.email for share in shares] if is_board_owner else []
        ),
        "shared_users": (
            [
                {"id": share.user_id, "email": share.user.email}
                for share in shares
            ]
            if is_board_owner
            else []
        ),
        "pending_invites": pending_invites if is_board_owner else [],
        "open_count": open_count,
        "items": [
            _serialize_item(
                item,
                children.get(item.id),
                include_approval=review_on,
            )
            for item in top_level
        ],
    }


def _shares_by_list(todo_lists):
    list_ids = [todo_list.id for todo_list in todo_lists]
    if not list_ids:
        return {}
    shares = {}
    for share in ListShare.objects.filter(
        todo_list_id__in=list_ids
    ).select_related("user"):
        shares.setdefault(share.todo_list_id, []).append(share)
    return shares


def _pending_list_invites_by_list(todo_lists):
    list_ids = [todo_list.id for todo_list in todo_lists]
    if not list_ids:
        return {}
    result = {}
    invitations = (
        Invitation.objects.filter(
            todo_list_id__in=list_ids,
            kind=Invitation.KIND_LIST,
            accepted_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).order_by("created_at")
    )
    for invitation in invitations:
        result.setdefault(invitation.todo_list_id, []).append(
            _serialize_invitation(invitation)
        )
    return result


def _board_can_manage_map(user, boards, role_by_id):
    flags = {}
    workspace_board_ids = {}
    for board in boards:
        role = role_by_id.get(board.id)
        if board.owner_id == user.id or role in (ROLE_OWNER, ROLE_ADMIN):
            flags[board.id] = True
        elif not board.workspace_id:
            flags[board.id] = False
        else:
            workspace_board_ids[board.id] = board.workspace_id
    if workspace_board_ids:
        workspace_ids = set(workspace_board_ids.values())
        owned_workspace_ids = set(
            Workspace.objects.filter(
                id__in=workspace_ids, owner=user
            ).values_list("id", flat=True)
        )
        admin_workspace_ids = set(
            WorkspaceMember.objects.filter(
                user=user,
                role=WorkspaceMember.ROLE_ADMIN,
                workspace_id__in=workspace_ids,
                workspace__archived_at__isnull=True,
            ).values_list("workspace_id", flat=True)
        )
        for board_id, workspace_id in workspace_board_ids.items():
            flags[board_id] = (
                workspace_id in owned_workspace_ids
                or workspace_id in admin_workspace_ids
            )
    return flags


def _visible_list_filter(current_user, non_guest_board_ids, guest_board_ids):
    if non_guest_board_ids and guest_board_ids:
        return Q(board_id__in=non_guest_board_ids) | Q(
            board_id__in=list(guest_board_ids), shares__user=current_user
        )
    if guest_board_ids:
        return Q(
            board_id__in=list(guest_board_ids), shares__user=current_user
        )
    return Q(board_id__in=non_guest_board_ids)


def _serialize_boards(boards, current_user, roles=None, include_lists=False):
    boards = list(boards)
    if not boards:
        return []
    if roles is None:
        roles = permissions.board_roles_for_boards(current_user, boards)
    role_by_id = {board.id: roles.get(board.id) for board in boards}
    board_ids = [board.id for board in boards]
    guest_board_ids = {
        board_id
        for board_id in board_ids
        if role_by_id.get(board_id) == ROLE_GUEST
    }
    non_guest_board_ids = [
        board_id for board_id in board_ids if board_id not in guest_board_ids
    ]

    visible_lists_by_board = {}
    list_counts_by_board = {}
    open_by_board = {board_id: 0 for board_id in board_ids}
    all_visible_lists = []
    active_map = {}
    if include_lists:
        list_queryset = (
            TodoList.objects.filter(
                _visible_list_filter(
                    current_user, non_guest_board_ids, guest_board_ids
                ),
                deleted_at__isnull=True,
            )
            .select_related("board", "owner")
            .order_by("created_at", "id")
        )
        if guest_board_ids:
            list_queryset = list_queryset.distinct()
        all_visible_lists = list(list_queryset)
        for todo_list in all_visible_lists:
            visible_lists_by_board.setdefault(todo_list.board_id, []).append(
                todo_list
            )
        active_map = _active_items_by_list(all_visible_lists)
        for todo_list in all_visible_lists:
            items, _children = active_map.get(todo_list.id, ([], {}))
            open_by_board[todo_list.board_id] += sum(
                1
                for item in items
                if not item.is_done and item.parent_id is None
            )
    else:
        aggregates = (
            TodoList.objects.filter(
                _visible_list_filter(
                    current_user, non_guest_board_ids, guest_board_ids
                ),
                deleted_at__isnull=True,
            )
            .values("board_id")
            .annotate(
                list_count=Count("id", distinct=True),
                open_count=Count(
                    "items",
                    filter=Q(
                        items__is_done=False,
                        items__deleted_at__isnull=True,
                        items__parent__isnull=True,
                    ),
                    distinct=True,
                ),
            )
            .order_by()
        )
        for row in aggregates:
            list_counts_by_board[row["board_id"]] = row["list_count"]
            open_by_board[row["board_id"]] = row["open_count"]

    members_by_board = {}
    member_board_ids = [
        board_id
        for board_id in board_ids
        if role_by_id.get(board_id) not in (None, ROLE_GUEST)
    ]
    if member_board_ids:
        for membership in (
            BoardMember.objects.filter(board_id__in=member_board_ids)
            .select_related("user__profile_image")
            .order_by("created_at")
        ):
            members_by_board.setdefault(membership.board_id, []).append(
                membership
            )

    pending_by_board = {}
    invites_by_list = {}
    owner_board_ids = [
        board.id for board in boards if board.owner_id == current_user.id
    ]
    if owner_board_ids:
        owner_board_id_set = set(owner_board_ids)
        invitation_filter = Q(
            kind=Invitation.KIND_BOARD, board_id__in=owner_board_ids
        )
        if include_lists:
            owner_list_ids = [
                todo_list.id
                for todo_list in all_visible_lists
                if todo_list.board_id in owner_board_id_set
            ]
            if owner_list_ids:
                invitation_filter |= Q(
                    kind=Invitation.KIND_LIST, todo_list_id__in=owner_list_ids
                )
        for invitation in Invitation.objects.filter(
            invitation_filter,
            accepted_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).order_by("created_at"):
            serialized = _serialize_invitation(invitation)
            if invitation.kind == Invitation.KIND_BOARD:
                pending_by_board.setdefault(invitation.board_id, []).append(
                    serialized
                )
            else:
                invites_by_list.setdefault(invitation.todo_list_id, []).append(
                    serialized
                )

    can_manage_map = _board_can_manage_map(
        current_user, boards, role_by_id
    )

    labels_by_board = {}
    shares_by_list = {}
    if include_lists:
        for label in Label.objects.filter(board_id__in=board_ids).order_by(
            "board_id", "position", "created_at"
        ):
            labels_by_board.setdefault(label.board_id, []).append(
                serialize_label(label, include_position=True)
            )
        shares_by_list = _shares_by_list(all_visible_lists)

    payloads = []
    for board in boards:
        role = role_by_id.get(board.id)
        is_owner = board.owner_id == current_user.id
        workspace = None
        if board.workspace_id:
            workspace = {
                "id": str(board.workspace_id),
                "name": board.workspace.name,
            }
        members = []
        if role and role != ROLE_GUEST:
            members.append(_user_payload(board.owner, ROLE_OWNER))
            members.extend(
                _user_payload(member.user, member.role)
                for member in members_by_board.get(board.id, [])
            )
        payload = {
            "id": str(board.id),
            "name": board.name,
            "owner_email": board.owner.email,
            "role": role,
            "is_owner": is_owner,
            "is_board_owner": is_owner,
            "can_manage": can_manage_map.get(board.id, False),
            "workspace": workspace,
            "visibility": board.visibility,
            "preset_type": board.preset_type,
            "review_enabled": board.review_enabled,
            "color": board.color or "",
            "member_count": len(members),
            "members": members,
            "pending_invites": (
                pending_by_board.get(board.id, []) if is_owner else []
            ),
            "list_count": (
                len(visible_lists_by_board.get(board.id, []))
                if include_lists
                else list_counts_by_board.get(board.id, 0)
            ),
            "open_count": open_by_board.get(board.id, 0),
            "created_at": board.created_at.isoformat(),
            "updated_at": board.updated_at.isoformat(),
            "archived_at": (
                board.archived_at.isoformat() if board.archived_at else None
            ),
            "revision": board.revision,
        }
        if include_lists:
            payload["lists"] = [
                _serialize_list(
                    todo_list,
                    current_user,
                    board_role=role,
                    active=active_map[todo_list.id],
                    shares=shares_by_list.get(todo_list.id, []),
                    pending_invites=invites_by_list.get(todo_list.id, []),
                    can_manage=can_manage_map.get(board.id, False),
                )
                for todo_list in visible_lists_by_board.get(board.id, [])
            ]
            payload["labels"] = labels_by_board.get(board.id, [])
        payloads.append(payload)
    return payloads


def _serialize_lists(todo_lists, current_user, roles=None):
    todo_lists = list(todo_lists)
    if not todo_lists:
        return []
    boards_by_id = {}
    for todo_list in todo_lists:
        boards_by_id.setdefault(todo_list.board_id, todo_list.board)
    unique_boards = list(boards_by_id.values())
    if roles is None:
        roles = permissions.board_roles_for_boards(current_user, unique_boards)
    role_by_id = {
        board.id: roles.get(board.id) for board in unique_boards
    }
    active_map = _active_items_by_list(todo_lists)
    shares_map = _shares_by_list(todo_lists)
    owner_lists = [
        todo_list
        for todo_list in todo_lists
        if todo_list.board.owner_id == current_user.id
    ]
    invites_map = _pending_list_invites_by_list(owner_lists)
    can_manage_map = _board_can_manage_map(
        current_user, unique_boards, role_by_id
    )
    return [
        _serialize_list(
            todo_list,
            current_user,
            board_role=role_by_id.get(todo_list.board_id),
            active=active_map.get(todo_list.id),
            shares=shares_map.get(todo_list.id, []),
            pending_invites=invites_map.get(todo_list.id, []),
            can_manage=can_manage_map.get(todo_list.board_id, False),
        )
        for todo_list in todo_lists
    ]


def _user_payload(user, role):
    name = user.get_full_name().strip() or user.username or user.email
    return {
        "id": user.id,
        "user_id": user.id,
        "email": user.email,
        "name": name,
        "role": role,
        "avatar_url": avatar_url_for(user),
    }


def _board_visible_lists(board, user, role):
    """Lists on a board that this role may see, in column order."""
    lists = (
        board.lists.filter(deleted_at__isnull=True)
        .select_related("board", "owner")
        .order_by("created_at", "id")
    )
    if role == ROLE_GUEST:
        lists = lists.filter(shares__user=user)
    return lists


def _serialize_board(board, current_user, role=None, include_lists=False):
    roles = None if role is None else {board.id: role}
    return _serialize_boards(
        [board], current_user, roles=roles, include_lists=include_lists
    )[0]


def _next_position(todo_list, parent=None):
    aggregate = TodoItem.objects.filter(
        todo_list=todo_list, deleted_at__isnull=True, parent=parent
    ).aggregate(max_position=Max("position"))
    return (aggregate["max_position"] if aggregate["max_position"] is not None else -1) + 1


def dashboard(request):
    """Anonymous visitors get the public landing page at the root;
    signed-in users get the main single-page To-Do workspace."""
    if not request.user.is_authenticated:
        try:
            landing_stats = public_stats()
        except Exception:
            logger.exception("Could not load public stats for the landing page")
            landing_stats = {"members": 0, "active_now": 0}
        return render(request, "tasks/landing.html", {"stats": landing_stats})
    from .onboarding import onboarding_state_for

    context = {
        "show_owner_insights": is_app_owner(request.user),
        "features": feature_flags(),
        "onboarding": onboarding_state_for(request.user),
    }
    if request.session.pop(LOGIN_STATS_REFRESH_SESSION_KEY, False):
        clear_public_stats_cache()
    return render(request, "tasks/dashboard.html", context)


@require_http_methods(["POST"])
def demo_login(request):
    """One-click sign-in to the shared public demo sandbox from the landing
    page. POST-only (with CSRF) so the shared session cannot be created by a
    bare link; throttled per client IP like password login. Refuses when the
    demo account is missing, disabled, has a different password, or has
    two-factor authentication enabled, so this never bypasses a real login
    challenge."""
    if request.user.is_authenticated:
        return redirect("dashboard")

    client_ip = request.META.get("REMOTE_ADDR") or "unknown"
    throttle_key = f"demo-login:{client_ip}"
    limit = max(1, int(getattr(settings, "LOGIN_RATE_LIMIT", 10)))
    window = max(1, int(getattr(settings, "LOGIN_RATE_WINDOW", 300)))
    if int(cache.get(throttle_key, 0)) >= limit:
        messages.error(request, "The live demo is busy right now. Please try again shortly, or create a free account.")
        return redirect("dashboard")
    cache.set(throttle_key, int(cache.get(throttle_key, 0)) + 1, window)

    demo_email = (getattr(settings, "DEMO_LOGIN_EMAIL", "") or "").strip()
    demo_password = getattr(settings, "DEMO_LOGIN_PASSWORD", "") or ""
    user = (
        User.objects.filter(email__iexact=demo_email, is_active=True)
        .order_by("pk")
        .first()
    )
    if (
        user is None
        or not demo_password
        or not user.check_password(demo_password)
        or is_mfa_enabled(user)
    ):
        messages.error(request, "The live demo is unavailable right now. Create a free account to explore Astute.")
        return redirect("dashboard")

    auth_login(request, user, backend="allauth.account.auth_backends.AuthenticationBackend")
    return redirect("dashboard")


@require_http_methods(["GET"])
def docs_hub(request):
    """Public help and FAQ hub; readable without signing in."""
    return render(request, "tasks/docs.html")


@require_http_methods(["GET"])
def plans_page(request):
    """Public preview of Astute plans and future support options."""
    return render(request, "tasks/plans.html")


def _feedback_view(
    request,
    *,
    kind,
    form_class,
    template_name,
    redirect_name,
    success_message,
):
    """Shared GET/POST flow for bug reports and feedback messages.

    Submissions are stored as FeedbackReport rows and emailed to
    settings.FEEDBACK_EMAIL. A per-user cache counter throttles both flows.
    """
    throttle_key = f"feedback-throttle:{request.user.pk}"
    throttled = False
    if request.method == "POST":
        limit = max(1, int(settings.FEEDBACK_RATE_LIMIT))
        window = max(1, int(settings.FEEDBACK_RATE_WINDOW))
        used = cache.get(throttle_key, 0)
        if used >= limit:
            throttled = True
            form = form_class(request.POST)
            response_status = 429
        else:
            form = form_class(request.POST)
            if form.is_valid():
                report = FeedbackReport.objects.create(
                    kind=kind,
                    user=request.user,
                    email=request.user.email or "",
                    subject=form.cleaned_data["subject"],
                    message=form.cleaned_data["message"],
                    page_url=form.cleaned_data.get("page_url", ""),
                )
                send_feedback_email(report)
                cache.set(throttle_key, used + 1, window)
                messages.success(request, success_message)
                return redirect(redirect_name)
            response_status = 200
    else:
        form = form_class()
        response_status = 200

    return render(
        request,
        template_name,
        {"form": form, "kind": kind, "throttled": throttled},
        status=response_status,
    )


@login_required
@require_http_methods(["GET", "POST"])
def report_bug(request):
    """Authenticated bug report form, emailed to the team inbox."""
    return _feedback_view(
        request,
        kind=FeedbackReport.KIND_BUG,
        form_class=BugReportForm,
        template_name="tasks/report_bug.html",
        redirect_name="report_bug",
        success_message="Thanks, your bug report was sent to the Astute team.",
    )


@login_required
@require_http_methods(["GET", "POST"])
def send_feedback(request):
    """Authenticated feedback form, kept separate from bug reports."""
    return _feedback_view(
        request,
        kind=FeedbackReport.KIND_FEEDBACK,
        form_class=FeedbackForm,
        template_name="tasks/send_feedback.html",
        redirect_name="send_feedback",
        success_message="Thanks, your feedback was sent to the Astute team.",
    )


@login_required
@require_http_methods(["GET"])
def stats(request):
    """Aggregate community counts for the sidebar; never returns identities."""
    return JsonResponse(public_stats())


@login_required
@require_http_methods(["GET", "POST"])
@never_cache
def owner_insights(request):
    """Private analytics for the app owner and staff accounts.

    Everyone else signed in gets a 404 so the page's existence is not
    advertised. POST clears the public counter cache and redirects back.
    """
    if not is_app_owner(request.user):
        raise Http404("Not found.")
    if request.method == "POST":
        clear_public_stats_cache()
        messages.success(
            request,
            "Public member counter cache cleared. The next visitor sees fresh numbers.",
        )
        return redirect("owner_insights")
    return render(
        request,
        "tasks/insights.html",
        {"analytics": build_analytics()},
    )


@require_http_methods(["POST"])
def set_auth_language(request):
    """Persists a language choice from the auth pages and returns there."""
    if not getattr(settings, "FEATURE_I18N", True):
        raise Http404
    language = normalize_language_code(request.POST.get("language"))
    if not language or language not in allowed_language_codes():
        return HttpResponseBadRequest("Unsupported language.")

    next_url = request.POST.get("next") or ""
    host = request.get_host()
    if not url_has_allowed_host_and_scheme(
        url=next_url,
        allowed_hosts={host},
        require_https=request.is_secure(),
    ):
        next_url = request.META.get("HTTP_REFERER") or ""
        if not url_has_allowed_host_and_scheme(
            url=next_url,
            allowed_hosts={host},
            require_https=request.is_secure(),
        ):
            next_url = (
                reverse("dashboard")
                if request.user.is_authenticated
                else reverse("account_login")
            )

    if request.user.is_authenticated:
        UserPreference.objects.update_or_create(
            user=request.user, defaults={"language": language}
        )
        request.session[LANGUAGE_SESSION_KEY] = language
    else:
        request.session[SIGNUP_LANGUAGE_SESSION_KEY] = language

    response = HttpResponseRedirect(next_url)
    response.set_cookie(
        settings.LANGUAGE_COOKIE_NAME,
        language,
        max_age=settings.LANGUAGE_COOKIE_AGE,
        path=settings.LANGUAGE_COOKIE_PATH,
        domain=settings.LANGUAGE_COOKIE_DOMAIN,
        secure=settings.LANGUAGE_COOKIE_SECURE,
        httponly=settings.LANGUAGE_COOKIE_HTTPONLY,
        samesite=settings.LANGUAGE_COOKIE_SAMESITE,
    )
    return response


class AccountEmailView(AllauthEmailView):
    """Allauth email management, plus the real MFA state for the security panel."""

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context["mfa_enabled"] = is_mfa_enabled(self.request.user)
        return context


@method_decorator(login_not_required, name="dispatch")
@method_decorator(never_cache, name="dispatch")
class EmailVerificationCodeView(ConfirmEmailVerificationCodeView):
    """Code verification page with cache safety and change-email validation."""

    def dispatch(self, request, *args, **kwargs):
        state = request.session.get(EMAIL_VERIFICATION_CODE_SESSION_KEY)
        if request.user.is_authenticated and state:
            user_id = state.get("user_id")
            if user_id is None or str(user_id) != str(request.user.pk):
                request.session.pop(EMAIL_VERIFICATION_CODE_SESSION_KEY, None)
        return super().dispatch(request, *args, **kwargs)

    def post(self, request, *args, **kwargs):
        if request.POST.get("action") == "cancel":
            request.session.pop(EMAIL_VERIFICATION_CODE_SESSION_KEY, None)
            if request.user.is_authenticated:
                return redirect("account_email")
            flows.logout.logout(request)
            return redirect("account_login")
        return super().post(request, *args, **kwargs)

    def get_form_kwargs(self):
        kwargs = super().get_form_kwargs()
        if self._action == "change":
            kwargs["email"] = self._process.email
        return kwargs

    def _change_form_invalid(self, form):
        # allauth 65.23 calls this hook but only defines it for phone flows.
        return self.render_to_response(self.get_context_data(form=form))


@login_required
@require_http_methods(["GET", "POST"])
def profile_settings(request):
    """Lets a signed-in user set the name shown on their invitations."""
    if request.method == "POST" and request.FILES.get("avatar"):
        try:
            image_data, content_type = process_avatar_upload(request.FILES["avatar"])
        except AvatarError as exc:
            messages.error(request, str(exc))
        else:
            UserProfile.objects.update_or_create(
                user=request.user,
                defaults={"image_data": image_data, "content_type": content_type},
            )
            messages.success(request, "Profile picture saved.")
        return redirect("profile_settings")
    if request.method == "POST" and "remove_avatar" in request.POST:
        UserProfile.objects.filter(user=request.user).delete()
        messages.success(request, "Profile picture removed.")
        return redirect("profile_settings")
    if request.method == "POST":
        form = ProfileNameForm(request.POST, user=request.user)
        if form.is_valid():
            form.save()
            messages.success(request, "Name saved.")
            return redirect("profile_settings")
    else:
        form = ProfileNameForm(user=request.user)
    return render(
        request,
        "tasks/profile_settings.html",
        {
            "form": form,
            "avatar_profile": get_profile_image(request.user),
            # Real allauth-verified state, used only to word the security panel.
            "mfa_enabled": is_mfa_enabled(request.user),
        },
    )


@login_required
@require_http_methods(["GET", "POST"])
@never_cache
def account_delete(request):
    """Permanently deletes the signed-in user's account and owned app data."""
    form = AccountDeletionForm(
        request.POST if request.method == "POST" else None,
        user=request.user,
    )
    if request.method == "POST" and form.is_valid():
        if not flows.reauthentication.did_recently_reauthenticate(request):
            raise ReauthenticationRequired
        user = request.user
        with transaction.atomic():
            user.delete()
        flows.logout.logout(request)
        messages.success(request, "Your Astute account has been deleted.")
        return redirect("account_login")
    return render(request, "tasks/account_delete.html", {"form": form})


@login_required
@require_http_methods(["GET"])
def avatar_image(request, user_id):
    """Serves a user's processed profile picture to signed-in users."""
    profile = get_object_or_404(UserProfile, user_id=user_id)
    if not profile.image_data:
        raise Http404("No profile picture.")
    response = HttpResponse(bytes(profile.image_data), content_type=profile.content_type)
    response["Cache-Control"] = "private, max-age=86400"
    response["X-Content-Type-Options"] = "nosniff"
    return response


@login_required
@require_http_methods(["GET", "POST"])
def notification_settings(request):
    """Lets a signed-in user manage email preferences and digest timing."""
    preference = preferences_for(request.user)
    if request.method == "POST":
        if request.POST.get("reset_defaults"):
            preference.deadline_reminders = True
            preference.login_alerts = True
            preference.comment_emails = True
            preference.assignment_emails = True
            preference.mention_emails = True
            preference.reminder_lead_days = 1
            preference.timezone = "UTC"
            preference.save()
            messages.success(request, "Notification preferences reset to defaults.")
            return redirect("notification_settings")
        form = NotificationPreferenceForm(request.POST, instance=preference)
        if form.is_valid():
            form.save()
            messages.success(request, "Notification preferences saved.")
            return redirect("notification_settings")
    else:
        form = NotificationPreferenceForm(instance=preference)
    return render(
        request,
        "tasks/notification_settings.html",
        {"form": form, "preference": preference},
    )


@require_http_methods(["GET", "POST"])
def notification_unsubscribe(request):
    """Applies a signed-token unsubscribe without requiring a login session."""
    token = request.POST.get("token") or request.GET.get("token") or ""
    user, kind = user_from_unsubscribe_token(token)
    if user is None:
        return render(
            request,
            "tasks/notification_unsubscribe.html",
            {"invalid": True},
            status=400,
        )

    preference = preferences_for(user)
    already_off = unsubscribe_already_applied(preference, kind)
    done = False
    if request.method == "POST":
        apply_unsubscribe(user, kind)
        done = True

    return render(
        request,
        "tasks/notification_unsubscribe.html",
        {
            "invalid": False,
            "user": user,
            "kind": kind,
            "kind_label": UNSUBSCRIBE_KIND_LABELS[kind],
            "token": token,
            "done": done,
            "already_off": already_off,
        },
    )


# ---------------------------------------------------------------------------
# Boards: the permission boundary above lists
# ---------------------------------------------------------------------------


@login_required
@require_http_methods(["GET", "POST"])
def board_create_or_get(request):
    if request.method == "GET":
        boards_queryset = (
            Board.objects.filter(
                Q(owner=request.user)
                | Q(members__user=request.user)
                | Q(lists__shares__user=request.user)
                | permissions.workspace_visible_board_q(request.user)
            )
            .select_related("owner__profile_image", "workspace")
            .distinct()
        )
        if request.GET.get("archived") in ("1", "true", "yes"):
            boards_queryset = boards_queryset.filter(
                owner=request.user, archived_at__isnull=False
            )
        else:
            boards_queryset = boards_queryset.filter(archived_at__isnull=True)
        return JsonResponse(
            {"boards": _serialize_boards(list(boards_queryset), request.user)}
        )

    data, error = _json_body(request)
    if error:
        return error
    name = (data.get("name") or "").strip()
    if not name:
        return JsonResponse({"error": "Board name cannot be empty."}, status=400)

    visibility = data.get("visibility")
    if visibility in (None, ""):
        visibility = Board.VISIBILITY_PRIVATE
    elif isinstance(visibility, str):
        visibility = visibility.strip().lower()
    if visibility not in VALID_VISIBILITIES:
        return JsonResponse(
            {"error": "Visibility must be private or workspace."}, status=400
        )

    preset_type = data.get("preset_type")
    if preset_type in (None, ""):
        preset_type = Board.PRESET_TEAM
    elif isinstance(preset_type, str):
        preset_type = preset_type.strip().lower()
    if preset_type not in VALID_PRESETS:
        return JsonResponse(
            {"error": "Preset must be personal or team."}, status=400
        )

    board_color = ""
    if "color" in data:
        board_color, error = _validate_accent_color(data.get("color"), label="Board color")
        if error:
            return error

    workspace_id = data.get("workspace")
    if workspace_id in (None, ""):
        workspace = default_workspace_for(request.user)
    else:
        workspace_uuid = _parse_uuid(workspace_id)
        if workspace_uuid is None:
            return JsonResponse({"error": "Invalid workspace id."}, status=400)
        workspace = get_accessible_workspace(request.user, workspace_uuid)

    with transaction.atomic():
        User.objects.select_for_update().get(pk=request.user.pk)
        active_board_count = Board.objects.filter(
            owner=request.user, archived_at__isnull=True
        ).count()
        if exceeds_limit(request.user, "boards", active_board_count):
            return limit_reached(
                "boards",
                "Standard includes up to 10 active boards. Upgrade to Pro or archive a board first.",
            )
        board = Board.objects.create(
            name=name[:150],
            owner=request.user,
            workspace=workspace,
            visibility=visibility,
            preset_type=preset_type,
            color=board_color,
        )
        for title in ("To do", "Doing", "Done"):
            todo_list = TodoList.objects.create(
                title=title, board=board, owner=request.user
            )
            _log(
                todo_list,
                request.user,
                "list.create",
                f'created the list "{title}"',
            )
    record_audit(
        "board.create",
        actor=request.user,
        board=board,
        target_type="board",
        target_id=str(board.id),
        detail={"name": board.name, "visibility": visibility},
    )
    return JsonResponse(
        {"board": _serialize_board(board, request.user, ROLE_OWNER, include_lists=True)},
        status=201,
    )


@login_required
@require_http_methods(["GET", "PATCH", "DELETE"])
def board_detail(request, board_id):
    board = _get_accessible_board(request.user, board_id)
    role = _board_role(request.user, board)

    if request.method == "GET":
        return JsonResponse(
            {
                "board": _serialize_board(
                    board, request.user, role, include_lists=True
                )
            }
        )

    if not _can_manage_board(request.user, board, role):
        return _board_owner_only_response(
            "Only the board owner or an admin can change board settings."
        )

    if request.method == "DELETE":
        # Archive instead of deleting: every card and list stays recoverable.
        if board.archived_at is None:
            board.archived_at = timezone.now()
            board.save(update_fields=["archived_at", "updated_at"])
            _bump_board_revision(board)
            record_audit(
                "board.archive",
                actor=request.user,
                board=board,
                target_type="board",
                target_id=str(board.id),
            )
        return JsonResponse(
            {
                "archived": True,
                "type": "board",
                "id": str(board.id),
                "name": board.name,
            }
        )

    data, error = _json_body(request)
    if error:
        return error
    if (
        "name" not in data
        and "visibility" not in data
        and "color" not in data
        and "preset_type" not in data
        and "review_enabled" not in data
    ):
        return JsonResponse(
            {"error": "Board name cannot be empty."}, status=400
        )
    update_fields = []
    if "name" in data:
        name = (data.get("name") or "").strip()
        if not name:
            return JsonResponse(
                {"error": "Board name cannot be empty."}, status=400
            )
        board.name = name[:150]
        update_fields.append("name")
    if "visibility" in data:
        visibility = data.get("visibility")
        if isinstance(visibility, str):
            visibility = visibility.strip().lower()
        if visibility not in VALID_VISIBILITIES:
            return JsonResponse(
                {"error": "Visibility must be private or workspace."}, status=400
            )
        board.visibility = visibility
        update_fields.append("visibility")
    if "color" in data:
        new_color, color_error = _validate_accent_color(
            data.get("color"), label="Board color"
        )
        if color_error:
            return color_error
        board.color = new_color
        update_fields.append("color")
    effective_preset = board.preset_type
    if "preset_type" in data:
        if board.owner_id != request.user.id:
            return _board_owner_only_response(
                "Only the board owner can change the board preset."
            )
        preset_value = data.get("preset_type")
        if isinstance(preset_value, str):
            preset_value = preset_value.strip().lower()
        if preset_value not in VALID_PRESETS:
            return JsonResponse(
                {"error": "Preset must be personal or team."}, status=400
            )
        effective_preset = preset_value
        board.preset_type = preset_value
        update_fields.append("preset_type")
        if preset_value == Board.PRESET_PERSONAL:
            # Review is team-only: switching to Personal makes review
            # unavailable (stored approval states are preserved, inert).
            board.review_enabled = False
            update_fields.append("review_enabled")
    if "review_enabled" in data:
        review_value = data.get("review_enabled")
        if not isinstance(review_value, bool):
            return JsonResponse(
                {"error": "review_enabled must be true or false."}, status=400
            )
        if review_value and effective_preset != Board.PRESET_TEAM:
            return JsonResponse(
                {"error": "Review is only available on team boards."}, status=400
            )
        board.review_enabled = review_value
        update_fields.append("review_enabled")
    update_fields.append("updated_at")
    board.save(update_fields=update_fields)
    _bump_board_revision(board)
    record_audit(
        "board.update",
        actor=request.user,
        board=board,
        target_type="board",
        target_id=str(board.id),
        detail={
            "name": board.name,
            "visibility": board.visibility,
            "color": board.color or "",
            "preset_type": board.preset_type,
            "review_enabled": board.review_enabled,
        },
    )
    return JsonResponse(
        {"board": _serialize_board(board, request.user, role)}
    )


@login_required
@require_http_methods(["POST"])
def board_restore(request, board_id):
    """Brings an archived board and all of its lists back."""
    board = _get_accessible_board(
        request.user, board_id, include_archived=True
    )
    role = _board_role(request.user, board)
    if not _can_manage_board(request.user, board, role):
        return _board_owner_only_response(
            "Only the board owner or an admin can restore boards."
        )
    if board.archived_at is not None:
        board.archived_at = None
        board.save(update_fields=["archived_at", "updated_at"])
        _bump_board_revision(board)
        record_audit(
            "board.restore",
            actor=request.user,
            board=board,
            target_type="board",
            target_id=str(board.id),
        )
    return JsonResponse(
        {
            "board": _serialize_board(
                board, request.user, role, include_lists=True
            )
        }
    )


@login_required
@require_http_methods(["POST"])
def board_member_create(request, board_id):
    """Invites a registered user to a board as admin, editor or viewer."""
    board = _get_accessible_board(request.user, board_id)
    caller_role = _board_role(request.user, board)
    if not _can_manage_board(request.user, board, caller_role):
        return _board_owner_only_response(
            "Only the board owner or an admin can invite people."
        )

    data, error = _json_body(request)
    if error:
        return error
    email, error = _validate_invite_email(data.get("email"))
    if error:
        return error
    if _user_has_email(request.user, email):
        return JsonResponse({"error": "You already own this board."}, status=400)

    member_role = (data.get("role") or ROLE_EDITOR).strip().lower()
    if member_role not in VALID_BOARD_ROLES:
        return JsonResponse(
            {"error": "Role must be admin, editor or viewer."}, status=400
        )

    target_user = _find_user_by_email(email)
    invitation = None
    email_sent = False
    with transaction.atomic():
        lock_plan_owner(board.owner)
        existing_member = (
            target_user is not None
            and BoardMember.objects.filter(board=board, user=target_user).exists()
        )
        pending_invite = board.invitations.filter(
            kind=Invitation.KIND_BOARD,
            accepted_at__isnull=True,
            expires_at__gt=timezone.now(),
        )
        existing_pending = pending_invite.filter(email__iexact=email).exists()
        if not existing_member and not existing_pending:
            collaborator_count = board.members.count() + pending_invite.count()
            if exceeds_limit(
                board.owner, "collaborators_per_board", collaborator_count
            ):
                return limit_reached(
                    "collaborators_per_board",
                    "Standard allows three collaborators per board.",
                )

        if target_user is None:
            invitation = _create_or_refresh_invitation(
                board=board,
                todo_list=None,
                email=email,
                role=member_role,
                invited_by=request.user,
            )
        else:
            Invitation.objects.filter(
                board=board,
                email__iexact=email,
                kind=Invitation.KIND_BOARD,
                accepted_at__isnull=True,
            ).delete()
            membership, created = BoardMember.objects.get_or_create(
                board=board, user=target_user, defaults={"role": member_role}
            )
            if not created and membership.role != member_role:
                membership.role = member_role
                membership.save(update_fields=["role"])
    if invitation is not None:
        email_sent = send_invitation_email(invitation)
    _bump_board_revision(board)
    record_audit(
        "board.member.add",
        actor=request.user,
        board=board,
        target_type="user",
        target_id=str(target_user.id) if target_user else email,
        detail={"email": email, "role": member_role},
    )
    return JsonResponse(
        {
            "board": _serialize_board(board, request.user, caller_role),
            "invitation_sent": bool(invitation is not None and email_sent),
            "email_sent": bool(email_sent),
            "pending_invite": invitation is not None,
        }
    )


@login_required
@require_http_methods(["PATCH", "DELETE"])
def board_member_detail(request, board_id, user_id):
    """Changes a board member's role, or removes their access entirely."""
    board = _get_accessible_board(request.user, board_id)
    caller_role = _board_role(request.user, board)
    if not _can_manage_board(request.user, board, caller_role):
        return _board_owner_only_response(
            "Only the board owner or an admin can change access."
        )

    membership = get_object_or_404(
        BoardMember, board=board, user_id=user_id
    )

    if request.method == "DELETE":
        member_email = membership.user.email
        membership.delete()
        BoardPresence.objects.filter(board=board, user_id=user_id).delete()
        _bump_board_revision(board)
        record_audit(
            "board.member.remove",
            actor=request.user,
            board=board,
            target_type="user",
            target_id=str(user_id),
            detail={"email": member_email},
        )
        return JsonResponse(
            {"board": _serialize_board(board, request.user, caller_role)}
        )

    data, error = _json_body(request)
    if error:
        return error
    role = (data.get("role") or "").strip().lower()
    if role not in VALID_BOARD_ROLES:
        return JsonResponse(
            {"error": "Role must be admin, editor or viewer."}, status=400
        )
    if membership.role != role:
        membership.role = role
        membership.save(update_fields=["role"])
        _bump_board_revision(board)
        record_audit(
            "board.member.role",
            actor=request.user,
            board=board,
            target_type="user",
            target_id=str(user_id),
            detail={"email": membership.user.email, "role": role},
        )
    return JsonResponse(
        {"board": _serialize_board(board, request.user, caller_role)}
    )


@login_required
@require_http_methods(["GET"])
def board_activity(request, board_id):
    """Board-wide activity: list changes plus a synthetic board-created entry."""
    board = _get_accessible_board(request.user, board_id)
    role = _board_role(request.user, board)
    visible_lists = _board_visible_lists(board, request.user, role)
    entries = (
        ActivityLog.objects.filter(
            todo_list__in=visible_lists.values("id"),
            purge_after__gt=timezone.now(),
        )
        .select_related("todo_list", "actor")
        .order_by("-created_at")[:100]
    )

    activity = [
        {
            "id": str(entry.id),
            "list_id": str(entry.todo_list_id),
            "list_title": entry.todo_list.title,
            "actor_email": entry.actor_email,
            "action": entry.action,
            "detail": entry.detail,
            "created_at": entry.created_at.isoformat(),
        }
        for entry in entries
    ]
    if activity_purge_after(board.owner, board.created_at) > timezone.now():
        activity.append(
            {
                "id": f"board-{board.id}",
                "list_id": None,
                "list_title": None,
                "actor_email": board.owner.email,
                "action": "board.create",
                "detail": f'created the board "{board.name}"',
                "created_at": board.created_at.isoformat(),
            }
        )
    activity.sort(key=lambda entry: entry["created_at"], reverse=True)
    return JsonResponse({"activity": activity[:100]})


@login_required
@require_http_methods(["GET"])
def board_sync(request, board_id):
    """Poll target for live collaboration: revision, board snapshot, presence.

    Every successful poll also heartbeats the caller's presence on the board.
    Clients send ?rev=<last seen revision> and only receive a full board
    snapshot when it changed (or when no revision was supplied).
    """
    now = timezone.now()
    boards = list(
        Board.objects.filter(
            Q(owner=request.user)
            | Q(members__user=request.user)
            | Q(lists__shares__user=request.user)
            | permissions.workspace_visible_board_q(request.user),
            archived_at__isnull=True,
        )
        .select_related("owner__profile_image", "workspace")
        .distinct()
    )
    board = next((entry for entry in boards if entry.id == board_id), None)
    if board is None:
        raise Http404
    roles = permissions.board_roles_for_boards(request.user, boards)
    updated = BoardPresence.objects.filter(
        board=board, user=request.user
    ).update(last_seen_at=now)
    if not updated:
        BoardPresence.objects.get_or_create(
            board=board, user=request.user, defaults={"last_seen_at": now}
        )
    ttl = max(1, int(settings.BOARD_PRESENCE_TTL_SECONDS))
    cutoff = now - timedelta(seconds=ttl)
    rows = list(
        BoardPresence.objects.filter(board=board).select_related("user")
    )
    stale_ids = [row.id for row in rows if row.last_seen_at < cutoff]
    if stale_ids:
        BoardPresence.objects.filter(id__in=stale_ids).delete()
    active_rows = [row for row in rows if row.last_seen_at >= cutoff]
    active_rows.sort(key=lambda row: (row.last_seen_at, row.id))
    presence = [
        {
            "id": row.user_id,
            "user_id": row.user_id,
            "name": user_display_name(row.user) or row.user.email,
            "email": row.user.email,
            "is_self": row.user_id == request.user.id,
        }
        for row in active_rows
    ]

    from .pin_views import pin_version_for

    payload = {
        "revision": board.revision,
        # Self-scoped pin version: only ever the caller's own, so pin changes
        # propagate to their other sessions without a shared revision bump.
        "pin_version": pin_version_for(request.user, board),
        "changed": False,
        "boards": _serialize_boards(boards, request.user, roles=roles),
        "presence": presence,
        "self_id": request.user.id,
    }
    raw_rev = request.GET.get("rev")
    try:
        client_rev = int(raw_rev) if raw_rev not in (None, "") else None
    except (TypeError, ValueError):
        client_rev = None
    if client_rev != board.revision:
        payload["changed"] = True
        payload["board"] = _serialize_board(
            board, request.user, roles.get(board.id), include_lists=True
        )
    return JsonResponse(payload)


@login_required
@require_http_methods(["GET", "POST"])
def list_create_or_get(request):
    if request.method == "GET":
        lists = (
            TodoList.objects.filter(
                Q(owner=request.user)
                | Q(board__owner=request.user)
                | Q(shares__user=request.user)
                | Q(board__members__user=request.user)
                | permissions.workspace_visible_board_q(request.user, "board__"),
                deleted_at__isnull=True,
                board__archived_at__isnull=True,
            )
            .select_related("owner", "board", "board__workspace")
            .distinct()
        )

        # Optional board filter keeps the old endpoint usable by the board UI.
        board_filter = (
            request.GET.get("board") or request.GET.get("board_id") or ""
        ).strip()
        if board_filter:
            board_uuid = _parse_uuid(board_filter)
            if board_uuid is None:
                return JsonResponse({"error": "Invalid board id."}, status=400)
            lists = lists.filter(board_id=board_uuid)

        # Optional server-side search: ?q=milk narrows by list title or item text.
        query = (request.GET.get("q") or "").strip()
        if query:
            lists = lists.filter(
                Q(title__icontains=query)
                | (
                    (
                        Q(items__text__icontains=query)
                        | Q(items__notes__icontains=query)
                    )
                    & Q(items__deleted_at__isnull=True)
                )
            ).distinct()

        return JsonResponse(
            {
                "lists": _serialize_lists(
                    list(lists), request.user
                )
            }
        )

    # POST: Create a new list on a board. Old clients omit board_id and land on
    # the user's oldest active board, with "My board" created on demand.
    data, error = _json_body(request)
    if error:
        return error

    title = (data.get("title") or "").strip() if isinstance(data.get("title"), str) else ""
    if not title:
        return JsonResponse({"error": "List name cannot be empty."}, status=400)

    color = ""
    if "color" in data:
        color, error = _validate_column_color(data.get("color"))
        if error:
            return error

    board_id = data.get("board_id")
    if board_id:
        board_uuid = _parse_uuid(board_id)
        if board_uuid is None:
            return JsonResponse({"error": "Invalid board id."}, status=400)
        board = _get_accessible_board(request.user, board_uuid)
        if not _can_manage_board_lists(request.user, board):
            return _board_owner_only_response(
                "Only the board owner or an admin can add lists."
            )
    else:
        board = _default_board(request.user)

    todo_list = TodoList.objects.create(
        title=title[:150], board=board, owner=request.user, color=color
    )
    _log(todo_list, request.user, "list.create", f'created the list "{todo_list.title}"')
    _bump_board_revision(board)
    return JsonResponse(
        {"list": _serialize_list(todo_list, request.user, _board_role(request.user, board))},
        status=201,
    )


@login_required
@require_http_methods(["GET", "PATCH", "DELETE"])
def list_detail_update_delete(request, list_id):
    todo_list = _get_accessible_list(request.user, list_id)
    if request.method == "GET":
        return JsonResponse({"list": _serialize_list(todo_list, request.user)})
    if not _can_manage_board_lists(request.user, todo_list.board):
        return _board_owner_only_response(
            "Only the board owner or an admin can rename or delete lists."
        )

    if request.method == "DELETE":
        # Deleting is a soft delete so it can be undone from the toast or
        # restored from the trash.
        todo_list.deleted_at = timezone.now()
        todo_list.purge_after = trash_purge_after(
            todo_list.board.owner, todo_list.deleted_at
        )
        todo_list.save(update_fields=["deleted_at", "purge_after"])
        _log(todo_list, request.user, "list.delete", f'deleted the list "{todo_list.title}"')
        _bump_board_revision(todo_list.board)
        return JsonResponse({"deleted": True, "type": "list", "id": str(todo_list.id)})

    # PATCH: rename the list and/or change its column colour. Title stays
    # required-when-present so colour-only updates keep working.
    data, error = _json_body(request)
    if error:
        return error

    if "title" not in data and "color" not in data:
        return JsonResponse({"error": "List name cannot be empty."}, status=400)

    update_fields = []
    old_title = todo_list.title
    new_title = old_title
    if "title" in data:
        raw_title = data.get("title")
        title = raw_title.strip() if isinstance(raw_title, str) else ""
        if not title:
            return JsonResponse({"error": "List name cannot be empty."}, status=400)
        new_title = title[:150]

    old_color = todo_list.color or ""
    new_color = old_color
    if "color" in data:
        new_color, error = _validate_column_color(data.get("color"))
        if error:
            return error

    if new_title != old_title:
        todo_list.title = new_title
        update_fields.append("title")
    if new_color != old_color:
        todo_list.color = new_color
        update_fields.append("color")

    if update_fields:
        todo_list.save(update_fields=update_fields)
    if "title" in update_fields:
        _log(
            todo_list,
            request.user,
            "list.rename",
            f'renamed the list from "{old_title}" to "{todo_list.title}"',
        )
    if "color" in update_fields:
        _log(
            todo_list,
            request.user,
            "list.color",
            f'set the list colour to {new_color or "none"}',
        )
    if update_fields:
        _bump_board_revision(todo_list.board)
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["POST"])
def list_share(request, list_id):
    """Shares a list with another registered user by email (owner/admin only)."""
    todo_list = _get_accessible_list(request.user, list_id)
    if not _can_manage_board_lists(request.user, todo_list.board):
        return _board_owner_only_response(
            "Only the board owner or an admin can share lists."
        )
    data, error = _json_body(request)
    if error:
        return error

    email, error = _validate_invite_email(data.get("email"))
    if error:
        return error
    if _user_has_email(request.user, email):
        return JsonResponse({"error": "You already own this list."}, status=400)

    target_user = _find_user_by_email(email)
    invitation = None
    email_sent = False
    with transaction.atomic():
        lock_plan_owner(todo_list.board.owner)
        existing_share = (
            target_user is not None
            and ListShare.objects.filter(
                todo_list=todo_list, user=target_user
            ).exists()
        )
        pending_invite = todo_list.invitations.filter(
            kind=Invitation.KIND_LIST,
            accepted_at__isnull=True,
            expires_at__gt=timezone.now(),
        )
        existing_pending = pending_invite.filter(email__iexact=email).exists()
        if not existing_share and not existing_pending and exceeds_limit(
            todo_list.board.owner,
            "single_list_shares",
            todo_list.shares.count() + pending_invite.count(),
        ):
            return limit_reached(
                "single_list_shares",
                "Standard allows three active shares per list.",
            )
        if target_user is None:
            invitation = _create_or_refresh_invitation(
                board=todo_list.board,
                todo_list=todo_list,
                email=email,
                role=BoardMember.ROLE_EDITOR,
                invited_by=request.user,
            )
        else:
            Invitation.objects.filter(
                todo_list=todo_list,
                email__iexact=email,
                kind=Invitation.KIND_LIST,
                accepted_at__isnull=True,
            ).delete()
            _, created = ListShare.objects.get_or_create(
                todo_list=todo_list, user=target_user
            )
            if created:
                _log(
                    todo_list,
                    request.user,
                    "list.share",
                    f"shared the list with {target_user.email}",
                )
    if invitation is not None:
        email_sent = send_invitation_email(invitation)
    _bump_board_revision(todo_list.board)
    return JsonResponse(
        {
            "list": _serialize_list(todo_list, request.user),
            "invitation_sent": bool(invitation is not None and email_sent),
            "email_sent": bool(email_sent),
            "pending_invite": invitation is not None,
        }
    )


@login_required
@require_http_methods(["DELETE"])
def list_unshare(request, list_id, user_id):
    """Revokes a previously granted share. Restores owner-only access instantly."""
    todo_list = _get_accessible_list(request.user, list_id)
    if not _can_manage_board_lists(request.user, todo_list.board):
        return _board_owner_only_response(
            "Only the board owner or an admin can revoke list access."
        )
    share = get_object_or_404(ListShare, todo_list=todo_list, user_id=user_id)
    email = share.user.email
    share.delete()
    _log(todo_list, request.user, "list.unshare", f"revoked access for {email}")
    _bump_board_revision(todo_list.board)
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["DELETE"])
def invitation_revoke(request, invitation_id):
    """Cancels a pending email invitation before it is accepted."""
    invitation = get_object_or_404(
        Invitation.objects.select_related("board", "workspace"),
        id=invitation_id,
        accepted_at__isnull=True,
    )
    # The invitation lookup above already reveals that the invitation exists;
    # keep the established 403 response for signed-in non-managers instead of
    # hiding it as a 404.
    if invitation.kind == Invitation.KIND_WORKSPACE:
        allowed = permissions.can_manage_workspace(request.user, invitation.workspace)
    else:
        board = invitation.board
        if invitation.todo_list_id:
            allowed = _can_manage_board_lists(request.user, board)
        else:
            allowed = _can_manage_board(request.user, board)
    if not allowed:
        return _board_owner_only_response(
            "Only the owner or an admin can revoke invitations."
        )
    invitation.delete()
    if invitation.board_id:
        _bump_board_revision(invitation.board)
    return JsonResponse({"revoked": True})


@require_http_methods(["GET", "POST"])
def invitation_detail(request, token):
    """Landing page for an emailed invite; accepts it for the matching account."""
    invitation = get_object_or_404(
        Invitation.objects.select_related("board", "workspace", "todo_list", "invited_by"),
        token=token,
    )
    user = request.user
    email_matches = user.is_authenticated and _user_has_email(
        user, invitation.email
    )
    is_accepted = invitation.accepted_at is not None
    is_expired = not is_accepted and invitation.expires_at <= timezone.now()
    target_archived = False
    if invitation.board_id:
        target_archived = invitation.board.archived_at is not None
    elif invitation.workspace_id:
        target_archived = invitation.workspace.archived_at is not None
    is_unavailable = target_archived or (
        invitation.todo_list_id is not None
        and invitation.todo_list.deleted_at is not None
    )
    is_pending = not is_accepted and not is_expired and not is_unavailable

    if request.method == "POST":
        if not is_pending:
            messages.error(request, "This invitation is no longer available.")
        elif not user.is_authenticated:
            query = urlencode({"next": request.path})
            return redirect(f"{reverse('account_login')}?{query}")
        elif not email_matches:
            messages.error(
                request,
                f"This invitation was sent to {invitation.email}. "
                "Sign in with that email address to accept it.",
            )
        else:
            if invitation.board_id:
                plan_owner = invitation.board.owner
            elif invitation.workspace_id:
                plan_owner = invitation.workspace.owner
            else:
                plan_owner = invitation.todo_list.board.owner
            with transaction.atomic():
                lock_plan_owner(plan_owner)
                plan_error = _invitation_plan_error(invitation, user)
                if not plan_error:
                    _accept_invitation(invitation, user)
            if plan_error:
                messages.error(request, plan_error)
            else:
                if invitation.kind == Invitation.KIND_BOARD:
                    messages.success(
                        request,
                        f"Invitation accepted. You joined {invitation.board.name}.",
                    )
                elif invitation.kind == Invitation.KIND_WORKSPACE:
                    messages.success(
                        request,
                        f"Invitation accepted. You joined {invitation.workspace.name}.",
                    )
                else:
                    messages.success(
                        request,
                        f"Invitation accepted. You can now edit {invitation.todo_list.title}.",
                    )
                if invitation.board_id:
                    return redirect(f"{reverse('dashboard')}?board={invitation.board_id}")
                return redirect(reverse("dashboard"))
        return redirect(request.path)

    next_url = request.get_full_path()
    signup_query = urlencode({"email": invitation.email, "next": next_url})
    login_query = urlencode({"next": next_url})
    context = {
        "invitation": invitation,
        "inviter_name": user_display_name(invitation.invited_by),
        "is_pending": is_pending,
        "is_accepted": is_accepted,
        "is_expired": is_expired,
        "is_unavailable": is_unavailable,
        "email_matches": email_matches,
        "is_board_invite": invitation.kind == Invitation.KIND_BOARD,
        "is_workspace_invite": invitation.kind == Invitation.KIND_WORKSPACE,
        "signup_url": f"{reverse('account_signup')}?{signup_query}",
        "login_url": f"{reverse('account_login')}?{login_query}",
        "board_url": (
            f"{reverse('dashboard')}?board={invitation.board_id}"
            if invitation.board_id
            else reverse("dashboard")
        ),
        "expires_on": timezone.localtime(invitation.expires_at).strftime(
            "%d %b %Y"
        ),
    }
    return render(request, "tasks/invitation.html", context)


@login_required
@require_http_methods(["POST"])
def list_restore(request, list_id):
    """Brings a soft-deleted list back from the trash (owner/admin only)."""
    todo_list = _get_accessible_list(
        request.user, list_id, include_deleted=True
    )
    if not _can_manage_board_lists(request.user, todo_list.board):
        return _board_owner_only_response(
            "Only the board owner or an admin can restore lists."
        )
    if todo_list.deleted_at is not None:
        if todo_list.purge_after and todo_list.purge_after <= timezone.now():
            return JsonResponse(
                {
                    "error": "This list has expired from Trash and can no longer be restored."
                },
                status=410,
            )
        todo_list.deleted_at = None
        todo_list.purge_after = None
        todo_list.save(update_fields=["deleted_at", "purge_after"])
        _log(todo_list, request.user, "list.restore", f'restored the list "{todo_list.title}"')
        _bump_board_revision(todo_list.board)
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["POST"])
def item_create(request, list_id):
    todo_list = _get_accessible_list(request.user, list_id)
    if not _can_edit_list(request.user, todo_list):
        return _read_only_response()
    data, error = _json_body(request)
    if error:
        return error

    client_item_id = None
    if "id" in data:
        try:
            client_item_id = uuid.UUID(str(data["id"]))
        except (ValueError, TypeError, AttributeError):
            return JsonResponse({"error": "Invalid task id."}, status=400)
        existing = TodoItem.objects.filter(id=client_item_id).first()
        if existing:
            if (
                existing.todo_list_id != todo_list.id
                or existing.created_by_id != request.user.id
                or existing.deleted_at is not None
            ):
                return JsonResponse(
                    {"error": "This offline task cannot be synced."}, status=409
                )
            open_count = TodoItem.objects.filter(
                todo_list=todo_list, deleted_at__isnull=True, is_done=False
            ).count()
            return JsonResponse(
                {
                    "item": _serialize_item(
                        existing, include_approval=_review_active(todo_list.board)
                    ),
                    "open_count": open_count,
                }
            )

    text = (data.get("text") or "").strip()
    if not text:
        return JsonResponse({"error": "Task text cannot be empty."}, status=400)

    due_date_val = None
    due_date_str = data.get("due_date")
    if due_date_str:
        try:
            due_date_val = date.fromisoformat(due_date_str)
        except (ValueError, TypeError):
            return JsonResponse({"error": "Invalid due date format."}, status=400)

    priority = _parse_priority(data.get("priority"), TodoItem.PRIORITY_MEDIUM)
    recurrence = data.get("recurrence") or "none"
    if recurrence not in VALID_RECURRENCES:
        recurrence = "none"
    color, color_error = _validate_accent_color(
        data.get("color", ""), label="Task color"
    )
    if color_error:
        return color_error

    notes, notes_error = _parse_notes_payload(data)
    if notes_error:
        return notes_error

    parent = None
    parent_id = data.get("parent_id")
    if parent_id:
        parent = TodoItem.objects.filter(
            id=parent_id, todo_list=todo_list, deleted_at__isnull=True
        ).first()
        if parent is None:
            return JsonResponse({"error": "Parent task not found in this list."}, status=404)
        if parent.parent_id is not None:
            return JsonResponse(
                {"error": "Subtasks can only be one level deep."}, status=400
            )
        if recurrence != "none":
            return JsonResponse(
                {"error": "Recurring tasks must be top-level tasks."}, status=400
            )

    labels = []
    if "label_ids" in data:
        labels, label_error = _resolve_label_ids(data.get("label_ids"), todo_list.board)
        if label_error:
            return label_error
    assignees = []
    if "assignee_ids" in data:
        assignees, assignee_error = _resolve_assignee_ids(
            data.get("assignee_ids"), todo_list.board
        )
        if assignee_error:
            return assignee_error
    elif permissions.can_be_assigned(request.user, todo_list.board):
        # Creators start assigned to their own cards so their avatar shows
        # on the card face immediately; they can uncheck themselves in the
        # drawer assignee picker afterwards. Explicit assignee_ids (even
        # empty) always win.
        assignees = [request.user]

    aggregates = TodoItem.objects.filter(
        todo_list=todo_list, deleted_at__isnull=True
    ).aggregate(
        max_position=Max("position", filter=Q(parent=parent)),
        open_count=Count("id", filter=Q(is_done=False)),
    )
    position = (
        aggregates["max_position"]
        if aggregates["max_position"] is not None
        else -1
    ) + 1
    open_count = (aggregates["open_count"] or 0) + 1

    try:
        with transaction.atomic():
            item_fields = {
                "todo_list": todo_list,
                "created_by": request.user,
                "text": text[:500],
                "notes": notes,
                "due_date": due_date_val,
                "priority": priority,
                "recurrence": recurrence,
                "color": color,
                "parent": parent,
                "position": position,
            }
            if client_item_id is not None:
                item_fields["id"] = client_item_id
            item = TodoItem.objects.create(**item_fields)
            if labels:
                CardLabel.objects.bulk_create(
                    [CardLabel(item=item, label=label) for label in labels]
                )
            if assignees:
                CardAssignee.objects.bulk_create(
                    [
                        CardAssignee(
                            item=item, user=user, assigned_by=request.user
                        )
                        for user in assignees
                    ]
                )
    except IntegrityError:
        if client_item_id is None:
            raise
        existing = TodoItem.objects.filter(id=client_item_id).first()
        if existing is None:
            raise
        if (
            existing.todo_list_id != todo_list.id
            or existing.created_by_id != request.user.id
            or existing.deleted_at is not None
        ):
            return JsonResponse(
                {"error": "This offline task cannot be synced."}, status=409
            )
        return JsonResponse(
            {
                "item": _serialize_item(
                    existing, include_approval=_review_active(todo_list.board)
                ),
                "open_count": TodoItem.objects.filter(
                    todo_list=todo_list, deleted_at__isnull=True, is_done=False
                ).count(),
            }
        )
    if parent:
        detail = f'added the subtask "{item.text}" under "{parent.text}"'
    else:
        detail = f'added "{item.text}"'
    _log(todo_list, request.user, "item.create", detail)
    for assignee in assignees:
        notify_assignment(item, assignee, request.user)
    _bump_board_revision(todo_list.board)
    record_audit(
        "item.create",
        actor=request.user,
        board=todo_list.board,
        target_type="item",
        target_id=str(item.id),
        detail={"list_id": str(todo_list.id), "text": item.text},
    )
    _prime_item_links(item, labels=labels, assignees=assignees)
    return JsonResponse(
        {
            "item": _serialize_item(
                item, include_approval=_review_active(todo_list.board)
            ),
            "open_count": open_count,
        },
        status=201,
    )


@login_required
@require_http_methods(["PATCH", "DELETE"])
def item_update_delete(request, item_id):
    item = _get_accessible_item(
        request.user, item_id, with_card_state=True
    )
    todo_list = item.todo_list
    if not _can_edit_list(request.user, todo_list):
        return _read_only_response()

    if request.method == "DELETE":
        now = timezone.now()
        purge_after = trash_purge_after(todo_list.board.owner, now)
        item.deleted_at = now
        item.purge_after = purge_after
        item.save(update_fields=["deleted_at", "purge_after"])
        # Deleting a parent hides its subtasks too; restoring the parent restores them.
        item.subtasks.filter(deleted_at__isnull=True).update(
            deleted_at=now, purge_after=purge_after
        )
        _log(todo_list, request.user, "item.delete", f'deleted "{item.text}"')
        _bump_board_revision(todo_list.board)
        record_audit(
            "item.delete",
            actor=request.user,
            board=todo_list.board,
            target_type="item",
            target_id=str(item.id),
            detail={"list_id": str(todo_list.id)},
        )
        return JsonResponse(
            {
                "deleted": True,
                "type": "item",
                "id": str(item.id),
                "open_count": todo_list.open_items_count,
            }
        )

    # PATCH: Edit text, toggle is_done, or update due_date/priority/recurrence
    data, error = _json_body(request)
    if error:
        return error

    new_labels = None
    if "label_ids" in data:
        new_labels, label_error = _resolve_label_ids(
            data.get("label_ids"), todo_list.board
        )
        if label_error:
            return label_error
    new_assignees = None
    if "assignee_ids" in data:
        new_assignees, assignee_error = _resolve_assignee_ids(
            data.get("assignee_ids"), todo_list.board
        )
        if assignee_error:
            return assignee_error

    changes = []
    old_text = item.text

    if "text" in data:
        new_text = (data["text"] or "").strip()
        if not new_text:
            return JsonResponse({"error": "Task text cannot be empty."}, status=400)
        if new_text != old_text:
            changes.append(f'edited "{old_text}" to "{new_text}"')
        item.text = new_text[:500]

    if "due_date" in data:
        if data["due_date"] in (None, ""):
            item.due_date = None
        else:
            try:
                item.due_date = date.fromisoformat(data["due_date"])
            except (ValueError, TypeError):
                return JsonResponse({"error": "Invalid due date format."}, status=400)

    if "color" in data:
        color, color_error = _validate_accent_color(
            data["color"], label="Task color"
        )
        if color_error:
            return color_error
        if color != item.color:
            item.color = color
            changes.append(f'changed the color of "{item.text}"')

    if "priority" in data:
        priority = _parse_priority(data["priority"], None)
        if priority is None:
            return JsonResponse({"error": "Invalid priority value."}, status=400)
        if priority != item.priority:
            item.priority = priority
            changes.append(f"set the priority of \"{item.text}\" to {item.priority_label}")

    if "recurrence" in data:
        recurrence = data["recurrence"] or "none"
        if recurrence not in VALID_RECURRENCES:
            return JsonResponse({"error": "Invalid recurrence value."}, status=400)
        if item.parent_id and recurrence != "none":
            return JsonResponse(
                {"error": "Recurring tasks must be top-level tasks."}, status=400
            )
        item.recurrence = recurrence

    # Notes are intentionally silent in the activity log: they are private-ish
    # working context, not task-history events, so notes-only edits add no entry.
    if "notes" in data:
        notes, notes_error = _parse_notes_payload(data)
        if notes_error:
            return notes_error
        item.notes = notes

    next_item = None
    became_done = False
    if "is_done" in data:
        became_done = bool(data["is_done"]) and not item.is_done
        became_open = not bool(data["is_done"]) and item.is_done
        item.is_done = bool(data["is_done"])

        if became_done:
            item.completed_at = timezone.now()
            # Completing a parent completes any still-open subtasks.
            if item.parent_id is None:
                item.subtasks.filter(is_done=False, deleted_at__isnull=True).update(
                    is_done=True, completed_at=item.completed_at
                )
            if item.recurrence == "none":
                changes.append(f'completed "{item.text}"')
        elif became_open:
            item.completed_at = None
            changes.append(f'reopened "{item.text}"')

    if "approval_status" in data:
        approval_value = data.get("approval_status")
        if approval_value not in (
            TodoItem.APPROVAL_NONE,
            TodoItem.APPROVAL_PENDING,
            TodoItem.APPROVAL_APPROVED,
        ):
            return JsonResponse({"error": "Invalid approval status."}, status=400)
        if item.parent_id is not None:
            return JsonResponse(
                {"error": "Subtasks cannot be approved."}, status=400
            )
        if not _review_active(todo_list.board):
            return JsonResponse(
                {"error": "Review is not enabled on this board."}, status=400
            )
        if approval_value != item.approval_status:
            item.approval_status = approval_value
            if approval_value == TodoItem.APPROVAL_APPROVED:
                item.approval_by = request.user
                item.approval_at = timezone.now()
            else:
                item.approval_by = None
                item.approval_at = None
            changes.append(
                f'set approval to "{approval_value}" on "{item.text}"'
            )

    item.save()

    if became_done and item.recurrence != "none" and item.parent_id is None:
        # Only a fresh completion creates the next occurrence, never a later edit.
        next_item = TodoItem.objects.create(
            todo_list=todo_list,
            created_by=item.created_by,
            cover_image=item.cover_image,
            cover_content_type=item.cover_content_type,
            cover_updated_at=item.cover_updated_at,
            text=item.text,
            notes=item.notes,
            due_date=item.next_due_date(),
            priority=item.priority,
            recurrence=item.recurrence,
            color=item.color,
            position=_next_position(todo_list),
        )
        _log(
            todo_list,
            request.user,
            "item.recur",
            f'completed "{item.text}" and scheduled the next occurrence for '
            f"{next_item.due_date.isoformat()}",
        )

    if new_labels is not None and _sync_item_labels(item, new_labels):
        changes.append(f'updated labels on "{item.text}"')
    if new_assignees is not None and _sync_item_assignees(
        item, new_assignees, request.user
    ):
        changes.append(f'updated assignees on "{item.text}"')

    if not changes and "recurrence" in data:
        changes.append(f'changed the repeat setting of "{item.text}"')

    if changes:
        _log(todo_list, request.user, "item.update", "; ".join(changes))

    if changes:
        record_audit(
            "item.update",
            actor=request.user,
            board=todo_list.board,
            target_type="item",
            target_id=str(item.id),
            detail={"list_id": str(todo_list.id), "changes": changes},
        )
    _bump_board_revision(todo_list.board)
    if new_labels is not None:
        _prime_item_links(item, labels=new_labels)
    if new_assignees is not None:
        _prime_item_links(item, assignees=new_assignees)
    review_on = _review_active(todo_list.board)
    payload = {
        "item": _serialize_item_with_subtasks(
            item, include_approval=review_on
        ),
        "open_count": todo_list.open_items_count,
    }
    if next_item is not None:
        _prime_item_links(next_item, labels=[], assignees=[])
        payload["next_item"] = _serialize_item(next_item, include_approval=review_on)
    return JsonResponse(payload)


@login_required
@require_http_methods(["GET", "POST", "DELETE"])
def item_cover(request, item_id):
    """Serves, sets or removes a card's cover photo (editors only to change)."""
    item = _get_accessible_item(request.user, item_id, include_deleted=True)
    if request.method == "GET":
        if not item.cover_image:
            raise Http404("No cover image.")
        response = HttpResponse(
            bytes(item.cover_image),
            content_type=item.cover_content_type or "image/jpeg",
        )
        response["Cache-Control"] = "private, max-age=86400"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    todo_list = item.todo_list
    if not _can_edit_list(request.user, todo_list):
        return _read_only_response()

    if request.method == "DELETE":
        if item.cover_image:
            item.cover_image = None
            item.cover_updated_at = None
            item.save(update_fields=["cover_image", "cover_updated_at"])
            _log(todo_list, request.user, "item.cover", f'removed the cover from "{item.text}"')
            _bump_board_revision(todo_list.board)
        return JsonResponse({"removed": True})

    uploaded = request.FILES.get("cover")
    if not uploaded:
        return JsonResponse({"error": "Choose an image file to upload."}, status=400)
    try:
        image_data, content_type = process_cover_upload(uploaded)
    except CoverError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    had_cover = bool(item.cover_image)
    item.cover_image = image_data
    item.cover_content_type = content_type
    item.cover_updated_at = timezone.now()
    item.save(update_fields=["cover_image", "cover_content_type", "cover_updated_at"])
    _log(
        todo_list,
        request.user,
        "item.cover",
        f'{"replaced" if had_cover else "added"} the cover on "{item.text}"',
    )
    _bump_board_revision(todo_list.board)
    return JsonResponse({"cover_url": cover_url_for(item)})


@login_required
@require_http_methods(["POST"])
def item_move(request, item_id):
    """Moves a top-level card to another list on the same board.

    The drag handle, the column selector in the drawer and the keyboard
    fallback all call this endpoint. Subtasks travel with their parent.
    """
    item = _get_accessible_item(
        request.user, item_id, with_card_state=True
    )
    if item.parent_id is not None:
        return JsonResponse(
            {"error": "Only top-level cards can move between lists."}, status=400
        )
    source_list = item.todo_list
    if not _can_edit_list(request.user, source_list):
        return _read_only_response()

    data, error = _json_body(request)
    if error:
        return error

    target_uuid = _parse_uuid(data.get("list_id"))
    if target_uuid is None:
        return JsonResponse({"error": "Invalid target list id."}, status=400)
    target_list = _get_accessible_list(request.user, target_uuid)
    if target_list.board_id != source_list.board_id:
        return JsonResponse(
            {"error": "Cards can only move within the same board."}, status=400
        )
    if not _can_edit_list(request.user, target_list):
        return _read_only_response()

    raw_position = data.get("position")
    if raw_position is None:
        position = None
    else:
        try:
            position = int(raw_position)
        except (TypeError, ValueError):
            return JsonResponse({"error": "Position must be a number."}, status=400)
        if position < 0:
            position = 0

    with transaction.atomic():
        if source_list.id == target_list.id:
            sibling_ids = list(
                TodoItem.objects.filter(
                    todo_list=target_list,
                    deleted_at__isnull=True,
                    parent__isnull=True,
                )
                .exclude(id=item.id)
                .order_by("position", "created_at")
                .values_list("id", flat=True)
            )
        else:
            sibling_ids = list(
                TodoItem.objects.filter(
                    todo_list=target_list,
                    deleted_at__isnull=True,
                    parent__isnull=True,
                )
                .order_by("position", "created_at")
                .values_list("id", flat=True)
            )

        insert_at = len(sibling_ids) if position is None else position
        insert_at = max(0, min(insert_at, len(sibling_ids)))
        sibling_ids.insert(insert_at, item.id)

        if source_list.id != target_list.id:
            item.todo_list = target_list
            item.save(update_fields=["todo_list"])
            item.subtasks.filter(deleted_at__isnull=True).update(
                todo_list=target_list
            )

        _apply_item_positions(sibling_ids)
        item.position = insert_at

        if source_list.id != target_list.id:
            source_ids = list(
                TodoItem.objects.filter(
                    todo_list=source_list,
                    deleted_at__isnull=True,
                    parent__isnull=True,
                )
                .order_by("position", "created_at")
                .values_list("id", flat=True)
            )
            _apply_item_positions(source_ids)
            _log(
                target_list,
                request.user,
                "item.move",
                f'moved "{item.text}" from "{source_list.title}" '
                f'to "{target_list.title}"',
            )

    _bump_board_revision(source_list.board)
    return JsonResponse(
        {
            "moved": True,
            "item": _serialize_item_with_subtasks(
                item,
                include_approval=_review_active(target_list.board),
            ),
            "from_list_id": str(source_list.id),
            "to_list_id": str(target_list.id),
            "open_count": target_list.open_items_count,
        }
    )


@login_required
@require_http_methods(["POST"])
def item_restore(request, item_id):
    """Restores a soft-deleted item (and any subtasks removed with it)."""
    item = _get_accessible_item(
        request.user, item_id, include_deleted=True, with_card_state=True
    )
    if not _can_edit_list(request.user, item.todo_list):
        return _read_only_response()
    if item.deleted_at is not None:
        if item.purge_after and item.purge_after <= timezone.now():
            return JsonResponse(
                {
                    "error": "This card has expired from Trash and can no longer be restored."
                },
                status=410,
            )
        item.deleted_at = None
        item.purge_after = None
        item.save(update_fields=["deleted_at", "purge_after"])
        item.subtasks.filter(deleted_at__isnull=False).update(
            deleted_at=None, purge_after=None
        )
        item.has_subtasks = None
        _log(item.todo_list, request.user, "item.restore", f'restored "{item.text}"')
        _bump_board_revision(item.todo_list.board)
    return JsonResponse(
        {
            "item": _serialize_item_with_subtasks(
                item,
                include_approval=_review_active(item.todo_list.board),
            ),
            "open_count": item.todo_list.open_items_count,
        }
    )


@login_required
@require_http_methods(["DELETE"])
def item_delete_forever(request, item_id):
    """Permanently deletes a trashed card the user is allowed to edit."""
    item = _get_accessible_item(
        request.user, item_id, include_deleted=True
    )
    if item.deleted_at is None:
        return JsonResponse(
            {"error": "Only cards in Trash can be deleted forever."}, status=400
        )
    if not _can_edit_list(request.user, item.todo_list):
        return _read_only_response()
    board = item.todo_list.board
    with transaction.atomic():
        item.delete()
        _bump_board_revision(board)
    return JsonResponse({"deleted": True, "id": str(item_id)})


@login_required
@require_http_methods(["DELETE"])
def list_delete_forever(request, list_id):
    """Permanently deletes a trashed list and its cards."""
    todo_list = _get_accessible_list(
        request.user, list_id, include_deleted=True
    )
    if not _can_manage_board_lists(request.user, todo_list.board):
        return _board_owner_only_response(
            "Only the board owner or an admin can delete lists forever."
        )
    if todo_list.deleted_at is None or todo_list.board.archived_at is not None:
        return JsonResponse(
            {"error": "Only lists in Trash can be deleted forever."}, status=400
        )
    board = todo_list.board
    with transaction.atomic():
        todo_list.delete()
        _bump_board_revision(board)
    return JsonResponse({"deleted": True, "id": str(list_id)})


@login_required
@require_http_methods(["POST"])
def clear_completed(request, list_id):
    """Moves all completed items to the trash (undoable, never hard-deleted)."""
    todo_list = _get_accessible_list(request.user, list_id)
    if not _can_edit_list(request.user, todo_list):
        return _read_only_response()
    now = timezone.now()
    purge_after = trash_purge_after(todo_list.board.owner, now)
    completed = todo_list.items.filter(is_done=True, deleted_at__isnull=True)
    deleted_ids = [str(item_id) for item_id in completed.values_list("id", flat=True)]
    # Include completed subtasks whose parent is already completed.
    todo_list.items.filter(
        is_done=True, deleted_at__isnull=True, parent__isnull=False
    ).update(deleted_at=now, purge_after=purge_after)
    completed.update(deleted_at=now, purge_after=purge_after)
    if deleted_ids:
        _log(
            todo_list,
            request.user,
            "items.clear",
            f"cleared {len(deleted_ids)} completed task(s)",
        )
        _bump_board_revision(todo_list.board)
    return JsonResponse(
        {
            "list": _serialize_list(todo_list, request.user),
            "deleted_ids": deleted_ids,
        }
    )


@login_required
@require_http_methods(["POST"])
def reorder_items(request, list_id):
    """Persists drag-and-drop item order via an ordered array of item UUIDs."""
    todo_list = _get_accessible_list(request.user, list_id)
    if not _can_edit_list(request.user, todo_list):
        return _read_only_response()
    data, error = _json_body(request)
    if error:
        return error

    ordered_ids = data.get("ordered_ids", [])
    if not isinstance(ordered_ids, list):
        return JsonResponse({"error": "ordered_ids must be a list."}, status=400)

    positions = {}
    for index, raw_id in enumerate(ordered_ids):
        item_uuid = _parse_uuid(raw_id)
        if item_uuid is None:
            return JsonResponse({"error": "Invalid item id."}, status=400)
        positions[item_uuid] = index

    with transaction.atomic():
        _apply_position_entries(
            TodoItem.objects.filter(
                todo_list=todo_list,
                deleted_at__isnull=True,
                parent__isnull=True,
            ),
            positions.items(),
        )

    _bump_board_revision(todo_list.board)
    return JsonResponse({"reordered": True})


@login_required
@require_http_methods(["GET"])
def list_activity(request, list_id):
    """Recent human-readable changes to a list, newest first."""
    todo_list = _get_accessible_list(request.user, list_id)
    entries = todo_list.activity.filter(
        purge_after__gt=timezone.now()
    ).select_related("actor")[:100]
    return JsonResponse(
        {
            "activity": [
                {
                    "id": str(entry.id),
                    "actor_email": entry.actor_email,
                    "action": entry.action,
                    "detail": entry.detail,
                    "created_at": entry.created_at.isoformat(),
                }
                for entry in entries
            ]
        }
    )


def _trash_deleted_lists(user):
    return (
        TodoList.objects.filter(
            Q(board__owner=user)
            | Q(
                board__members__user=user,
                board__members__role=BoardMember.ROLE_ADMIN,
            ),
            deleted_at__isnull=False,
            board__archived_at__isnull=True,
        )
        .filter(
            Q(purge_after__isnull=True) | Q(purge_after__gt=timezone.now())
        )
        .select_related("board")
        .distinct()
        .order_by("-deleted_at")
    )


def _trash_visible_items(user):
    editable_board_ids = Board.objects.filter(
        members__user=user,
        members__role__in=[BoardMember.ROLE_EDITOR, BoardMember.ROLE_ADMIN],
    ).values("id")
    return (
        TodoItem.objects.filter(
            deleted_at__isnull=False,
            todo_list__deleted_at__isnull=True,
            todo_list__board__archived_at__isnull=True,
        )
        .filter(
            Q(todo_list__owner=user)
            | Q(todo_list__board__owner=user)
            | Q(todo_list__shares__user=user)
            | Q(todo_list__board_id__in=editable_board_ids)
        )
        .filter(
            Q(purge_after__isnull=True) | Q(purge_after__gt=timezone.now())
        )
        .select_related("todo_list", "todo_list__board")
        .distinct()
    )


def _trash_deletable_items(user):
    return (
        TodoItem.objects.filter(
            deleted_at__isnull=False,
            todo_list__deleted_at__isnull=True,
            todo_list__board__archived_at__isnull=True,
        )
        .filter(
            Q(todo_list__board__owner=user)
            | Q(todo_list__shares__user=user)
            | Q(
                todo_list__board__members__user=user,
                todo_list__board__members__role__in=[
                    BoardMember.ROLE_EDITOR,
                    BoardMember.ROLE_ADMIN,
                ],
            )
        )
        .distinct()
    )


@login_required
@require_http_methods(["POST"])
def empty_trash(request):
    """Permanently deletes trashed cards and lists the user can manage."""
    with transaction.atomic():
        lists = list(
            _trash_deleted_lists(request.user).values_list("pk", "board_id")
        )
        items = list(
            _trash_deletable_items(request.user).values_list(
                "pk", "todo_list__board_id"
            )
        )
        list_ids = [list_id for list_id, _ in lists]
        item_ids = [item_id for item_id, _ in items]
        board_ids = {board_id for _, board_id in lists}
        board_ids.update(board_id for _, board_id in items)
        if item_ids:
            TodoItem.objects.filter(
                pk__in=item_ids,
                deleted_at__isnull=False,
                todo_list__deleted_at__isnull=True,
                todo_list__board__archived_at__isnull=True,
            ).delete()
        if list_ids:
            TodoList.objects.filter(
                pk__in=list_ids,
                deleted_at__isnull=False,
                board__archived_at__isnull=True,
            ).delete()
        if board_ids:
            Board.objects.filter(pk__in=board_ids).update(
                revision=F("revision") + 1
            )
    return JsonResponse({"emptied": True})


@login_required
@require_http_methods(["GET"])
def trash(request):
    """Lists deleted lists and cards plus archived boards the user can restore."""
    deleted_lists = list(_trash_deleted_lists(request.user))
    deleted_items = list(
        _trash_visible_items(request.user).order_by("-deleted_at")[:200]
    )
    deletable_items = _trash_deletable_items(request.user)
    deletable_item_ids = set(
        deletable_items.filter(
            pk__in=[item.pk for item in deleted_items]
        ).values_list("pk", flat=True)
    )

    archived_boards = (
        Board.objects.filter(archived_at__isnull=False)
        .filter(
            Q(owner=request.user)
            | Q(
                members__user=request.user,
                members__role=BoardMember.ROLE_ADMIN,
            )
            | Q(
                workspace__owner=request.user,
                workspace__archived_at__isnull=True,
            )
            | Q(
                workspace__members__user=request.user,
                workspace__members__role=WorkspaceMember.ROLE_ADMIN,
                workspace__archived_at__isnull=True,
            )
        )
        .distinct()
        .annotate(
            list_count=Count(
                "lists",
                filter=Q(lists__deleted_at__isnull=True),
                distinct=True,
            )
        )
        .order_by("-archived_at")
    )

    return JsonResponse(
        {
            "lists": [
                {
                    "id": str(lst.id),
                    "title": lst.title,
                    "board_id": str(lst.board_id),
                    "board_name": lst.board.name,
                    "deleted_at": lst.deleted_at.isoformat(),
                    "purge_after": (
                        lst.purge_after.isoformat() if lst.purge_after else None
                    ),
                }
                for lst in deleted_lists
            ],
            "items": [
                {
                    "id": str(item.id),
                    "text": item.text,
                    "list_id": str(item.todo_list_id),
                    "list_title": item.todo_list.title,
                    "board_id": str(item.todo_list.board_id),
                    "board_name": item.todo_list.board.name,
                    "deleted_at": item.deleted_at.isoformat(),
                    "purge_after": (
                        item.purge_after.isoformat() if item.purge_after else None
                    ),
                    "can_delete": item.pk in deletable_item_ids,
                }
                for item in deleted_items
            ],
            "boards": [
                {
                    "id": str(board.id),
                    "name": board.name,
                    "archived_at": board.archived_at.isoformat(),
                    "list_count": board.list_count,
                }
                for board in archived_boards
            ],
            "can_empty": bool(deleted_lists) or deletable_items.exists(),
        }
    )


@login_required
@require_http_methods(["GET"])
def search_items(request):
    """Global text search across every list the user can access."""
    query = (request.GET.get("q") or "").strip()
    if not query:
        return JsonResponse({"results": [], "query": ""})

    items = (
        TodoItem.objects.filter(
            Q(todo_list__owner=request.user)
            | Q(todo_list__board__owner=request.user)
            | Q(todo_list__shares__user=request.user)
            | Q(todo_list__board__members__user=request.user)
            | permissions.workspace_visible_board_q(
                request.user, "todo_list__board__"
            ),
            todo_list__deleted_at__isnull=True,
            todo_list__board__archived_at__isnull=True,
            deleted_at__isnull=True,
        )
        .filter(Q(text__icontains=query) | Q(notes__icontains=query))
        .select_related(
            "todo_list",
            "todo_list__board",
            "created_by__profile_image",
            "approval_by__profile_image",
        )
        .prefetch_related(*_active_item_prefetches())
        .distinct()
        .order_by("is_done", "priority", "-created_at")[:50]
    )

    results = []
    for item in items:
        results.append(
            {
                "list_id": str(item.todo_list_id),
                "list_title": item.todo_list.title,
                "board_id": str(item.todo_list.board_id),
                "board_name": item.todo_list.board.name,
                "item": _serialize_item(item),
            }
        )
    return JsonResponse({"results": results, "query": query})


def _export_card_links(item):
    labels = [
        {"name": link.label.name, "color": link.label.color}
        for link in sorted(
            _item_label_links(item),
            key=lambda link: (link.label.position, link.label.name.lower()),
        )
    ]
    assignees = [
        link.user.email
        for link in _item_assignee_links(item)
        if link.user.email
    ]
    return labels, assignees


def _export_item(item, subtasks):
    labels, assignees = _export_card_links(item)
    payload = {
        "text": item.text,
        "notes": item.notes or "",
        "is_done": item.is_done,
        "due_date": item.due_date.isoformat() if item.due_date else None,
        "priority": item.priority,
        "recurrence": item.recurrence,
        "color": item.color or "",
        "labels": labels,
        "assignees": assignees,
        "creator_email": item.created_by.email if item.created_by_id else None,
        "cover_base64": (
            base64.b64encode(bytes(item.cover_image)).decode("ascii")
            if item.cover_image
            else None
        ),
        "subtasks": [],
    }
    for child in subtasks:
        child_labels, child_assignees = _export_card_links(child)
        payload["subtasks"].append(
            {
                "text": child.text,
                "notes": child.notes or "",
                "is_done": child.is_done,
                "due_date": child.due_date.isoformat() if child.due_date else None,
                "priority": child.priority,
                "color": child.color or "",
                "labels": child_labels,
                "assignees": child_assignees,
                "creator_email": child.created_by.email if child.created_by_id else None,
                "cover_base64": (
                    base64.b64encode(bytes(child.cover_image)).decode("ascii")
                    if child.cover_image
                    else None
                ),
            }
        )
    return payload


@login_required
@require_http_methods(["GET"])
def export_data(request):
    """Downloads every board and list the user owns as portable JSON.

    Version 2 adds workspace name, board visibility, board labels, card labels
    and assignee emails while keeping the v1 flat ``lists`` array intact for
    older importers.
    """
    boards = (
        Board.objects.filter(owner=request.user, archived_at__isnull=True)
        .select_related("workspace")
        .prefetch_related("lists__items")
        .order_by("created_at")
    )

    def list_payload(todo_list):
        items, children = _active_items(todo_list)
        return {
            "title": todo_list.title,
            "color": todo_list.color or "",
            "items": [
                _export_item(item, children.get(item.id, []))
                for item in items
                if item.parent_id is None
            ],
        }

    payload = {
        "version": 2,
        "application": "Astute Todo-List",
        "exported_at": timezone.now().isoformat(),
        "boards": [],
        "lists": [],
    }
    for board in boards:
        board_lists = [
            todo_list
            for todo_list in board.lists.order_by("created_at", "id")
            if todo_list.deleted_at is None
        ]
        serialized_lists = [list_payload(todo_list) for todo_list in board_lists]
        board_labels = [
            {"name": label.name, "color": label.color}
            for label in board.labels.order_by("position", "created_at")
        ]
        payload["boards"].append(
            {
                "id": str(board.id),
                "name": board.name,
                "workspace": board.workspace.name if board.workspace_id else "",
                "visibility": board.visibility,
                "color": board.color or "",
                "labels": board_labels,
                "lists": serialized_lists,
            }
        )
        # The same lists also stay at the top level: the flat array is the
        # stable v1 contract used by external importers and the live audit.
        payload["lists"].extend(serialized_lists)

    response = JsonResponse(payload, json_dumps_params={"indent": 2})
    filename = f"todo-export-{timezone.localdate().isoformat()}.json"
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


@login_required
@require_http_methods(["POST"])
def import_data(request):
    """Imports boards/lists from JSON produced by export_data (v1 or v2).

    Board-aware v2 exports restore their workspace, visibility, labels and
    assignees. Board-aware v1 files land in an "Imported" workspace. Legacy
    files with only a flat ``lists`` array keep working and land on the user's
    default board.
    """
    data, error = _json_body(request)
    if error:
        return error

    try:
        version = int(data.get("version", 1))
    except (TypeError, ValueError):
        version = 1

    # (board name or None for legacy default, workspace name, visibility,
    #  board labels, raw lists)
    sources = []
    raw_boards = data.get("boards")
    if isinstance(raw_boards, list) and raw_boards:
        for raw_board in raw_boards[:100]:
            if not isinstance(raw_board, dict):
                continue
            board_name = (
                str(raw_board.get("name") or "").strip()[:150]
                or "Imported board"
            )
            raw_workspace = raw_board.get("workspace") if version >= 2 else None
            workspace_name = (
                raw_workspace.strip()[:150]
                if isinstance(raw_workspace, str) and raw_workspace.strip()
                else DEFAULT_IMPORTED_WORKSPACE
            )
            raw_visibility = (
                raw_board.get("visibility") if version >= 2 else None
            )
            visibility = (
                raw_visibility
                if raw_visibility in VALID_VISIBILITIES
                else Board.VISIBILITY_PRIVATE
            )
            raw_board_labels = raw_board.get("labels")
            if not isinstance(raw_board_labels, list):
                raw_board_labels = []
            raw_lists = raw_board.get("lists")
            if not isinstance(raw_lists, list):
                raw_lists = []
            board_color = _safe_imported_accent_color(raw_board.get("color"))
            sources.append(
                (
                    board_name,
                    workspace_name,
                    visibility,
                    raw_board_labels,
                    raw_lists,
                    board_color,
                )
            )

    total_lists = sum(len(source[4]) for source in sources)
    if total_lists == 0:
        # Legacy v1 files (or a board export with no lists) fall back to the
        # flat array so old clients never lose their data.
        raw_lists = data.get("lists")
        if isinstance(raw_lists, list) and raw_lists:
            sources = [(None, None, None, [], raw_lists, "")]
            total_lists = len(raw_lists)

    if total_lists == 0:
        return JsonResponse({"error": "No lists found in that file."}, status=400)
    if total_lists > 200:
        return JsonResponse({"error": "Too many lists (maximum 200)."}, status=400)

    imported_board_count = sum(1 for source in sources if source[0] is not None)
    active_board_count = Board.objects.filter(
        owner=request.user, archived_at__isnull=True
    ).count()
    if exceeds_limit(
        request.user, "boards", active_board_count, imported_board_count
    ):
        return limit_reached(
            "boards",
            "Importing these boards would exceed Standard's 10 active-board limit.",
        )

    existing_workspace_names = {
        name.lower()
        for name in Workspace.objects.filter(
            owner=request.user, archived_at__isnull=True
        ).values_list("name", flat=True)
    }
    imported_workspace_names = {
        source[1].lower()
        for source in sources
        if source[0] is not None and source[1]
    } - existing_workspace_names
    workspace_count = Workspace.objects.filter(
        owner=request.user, archived_at__isnull=True
    ).count()
    if exceeds_limit(
        request.user, "workspaces", workspace_count, len(imported_workspace_names)
    ):
        return limit_reached(
            "workspaces",
            "Importing these boards would exceed Standard's one-workspace limit.",
        )

    imported_lists = 0
    imported_items = 0
    imported_labels = 0

    with transaction.atomic():
        User.objects.select_for_update().get(pk=request.user.pk)
        active_board_count = Board.objects.filter(
            owner=request.user, archived_at__isnull=True
        ).count()
        if exceeds_limit(
            request.user, "boards", active_board_count, imported_board_count
        ):
            return limit_reached(
                "boards",
                "Importing these boards would exceed Standard's 10 active-board limit.",
            )
        existing_workspace_names = {
            name.lower()
            for name in Workspace.objects.filter(
                owner=request.user, archived_at__isnull=True
            ).values_list("name", flat=True)
        }
        imported_workspace_names = {
            source[1].lower()
            for source in sources
            if source[0] is not None and source[1]
        } - existing_workspace_names
        workspace_count = Workspace.objects.filter(
            owner=request.user, archived_at__isnull=True
        ).count()
        if exceeds_limit(
            request.user,
            "workspaces",
            workspace_count,
            len(imported_workspace_names),
        ):
            return limit_reached(
                "workspaces",
                "Importing these boards would exceed Standard's one-workspace limit.",
            )
        for (
            board_name,
            workspace_name,
            visibility,
            raw_board_labels,
            raw_lists,
            board_color,
        ) in sources:
            if board_name is None:
                board = _default_board(request.user)
            else:
                workspace = get_or_create_workspace_by_name(
                    request.user, workspace_name
                )
                board = Board.objects.create(
                    name=board_name,
                    owner=request.user,
                    workspace=workspace,
                    visibility=visibility or Board.VISIBILITY_PRIVATE,
                    color=board_color,
                )

            labels_by_name = {
                label.name.lower(): label
                for label in board.labels.order_by("position", "created_at")
            }
            max_position = board.labels.aggregate(max_position=Max("position"))[
                "max_position"
            ]
            label_position = 0 if max_position is None else max_position + 1

            def ensure_label(raw_label):
                nonlocal imported_labels, label_position
                if not isinstance(raw_label, dict):
                    return None
                raw_name = raw_label.get("name")
                raw_color = raw_label.get("color")
                name = raw_name.strip() if isinstance(raw_name, str) else ""
                color = raw_color.strip() if isinstance(raw_color, str) else ""
                if (
                    not name
                    or len(name) > MAX_LABEL_NAME
                    or not LABEL_COLOR_RE.match(color)
                ):
                    return None
                existing = labels_by_name.get(name.lower())
                if existing is not None:
                    return existing
                label = Label.objects.create(
                    board=board,
                    name=name,
                    color=color,
                    position=label_position,
                    created_by=request.user,
                )
                label_position += 1
                labels_by_name[name.lower()] = label
                imported_labels += 1
                return label

            for raw_label in raw_board_labels:
                ensure_label(raw_label)

            def attach_card_links(item, raw_card):
                raw_label_entries = raw_card.get("labels")
                if isinstance(raw_label_entries, list):
                    seen_labels = set()
                    for raw_label in raw_label_entries:
                        label = ensure_label(raw_label)
                        if label is None or label.id in seen_labels:
                            continue
                        seen_labels.add(label.id)
                        CardLabel.objects.create(item=item, label=label)
                raw_assignee_emails = raw_card.get("assignees")
                if isinstance(raw_assignee_emails, list):
                    seen_users = set()
                    for raw_email in raw_assignee_emails:
                        if not isinstance(raw_email, str):
                            continue
                        email = raw_email.strip()
                        if not email:
                            continue
                        assignee = find_user_by_email(email)
                        if assignee is None or assignee.id in seen_users:
                            continue
                        seen_users.add(assignee.id)
                        CardAssignee.objects.create(
                            item=item,
                            user=assignee,
                            assigned_by=request.user,
                        )

            for raw_list in raw_lists:
                if not isinstance(raw_list, dict):
                    continue
                title = (
                    str(raw_list.get("title") or "").strip()[:150]
                    or "Imported list"
                )
                todo_list = TodoList.objects.create(
                    title=title,
                    board=board,
                    owner=request.user,
                    color=_safe_imported_column_color(raw_list.get("color")),
                )
                imported_lists += 1
                raw_items = raw_list.get("items")
                if not isinstance(raw_items, list):
                    raw_items = []
                position = 0
                for raw_item in raw_items[:1000]:
                    if not isinstance(raw_item, dict):
                        continue
                    text = str(raw_item.get("text") or "").strip()
                    if not text:
                        continue
                    priority = _parse_priority(
                        raw_item.get("priority"), TodoItem.PRIORITY_MEDIUM
                    )
                    recurrence = raw_item.get("recurrence") or "none"
                    if recurrence not in VALID_RECURRENCES:
                        recurrence = "none"
                    due_date_val = None
                    if raw_item.get("due_date"):
                        try:
                            due_date_val = date.fromisoformat(
                                str(raw_item["due_date"])
                            )
                        except ValueError:
                            due_date_val = None
                    is_done = bool(raw_item.get("is_done"))
                    parent = TodoItem.objects.create(
                        todo_list=todo_list,
                        created_by=request.user,
                        text=text[:500],
                        notes=_normalize_notes_text(
                            raw_item.get("notes"), truncate=True
                        ),
                        is_done=is_done,
                        due_date=due_date_val,
                        priority=priority,
                        recurrence=recurrence,
                        color=_safe_imported_accent_color(raw_item.get("color")),
                        position=position,
                        completed_at=timezone.now() if is_done else None,
                    )
                    imported_items += 1
                    position += 1
                    cover_data, cover_type = _imported_cover(raw_item.get("cover_base64"))
                    if cover_data:
                        parent.cover_image = cover_data
                        parent.cover_content_type = cover_type
                        parent.cover_updated_at = timezone.now()
                        parent.save(
                            update_fields=[
                                "cover_image",
                                "cover_content_type",
                                "cover_updated_at",
                            ]
                        )
                    attach_card_links(parent, raw_item)
                    raw_subtasks = raw_item.get("subtasks")
                    if not isinstance(raw_subtasks, list):
                        continue
                    for sub_index, raw_sub in enumerate(raw_subtasks[:100]):
                        if not isinstance(raw_sub, dict):
                            continue
                        sub_text = str(raw_sub.get("text") or "").strip()
                        if not sub_text:
                            continue
                        sub_done = bool(raw_sub.get("is_done"))
                        sub_due_date_val = None
                        if raw_sub.get("due_date"):
                            try:
                                sub_due_date_val = date.fromisoformat(
                                    str(raw_sub["due_date"])
                                )
                            except ValueError:
                                sub_due_date_val = None
                        child = TodoItem.objects.create(
                            todo_list=todo_list,
                            created_by=request.user,
                            parent=parent,
                            text=sub_text[:500],
                            notes=_normalize_notes_text(
                                raw_sub.get("notes"), truncate=True
                            ),
                            is_done=sub_done,
                            due_date=sub_due_date_val,
                            priority=_parse_priority(
                                raw_sub.get("priority"), TodoItem.PRIORITY_MEDIUM
                            ),
                            color=_safe_imported_accent_color(raw_sub.get("color")),
                            position=sub_index,
                            completed_at=timezone.now() if sub_done else None,
                        )
                        imported_items += 1
                        sub_cover_data, sub_cover_type = _imported_cover(
                            raw_sub.get("cover_base64")
                        )
                        if sub_cover_data:
                            child.cover_image = sub_cover_data
                            child.cover_content_type = sub_cover_type
                            child.cover_updated_at = timezone.now()
                            child.save(
                                update_fields=[
                                    "cover_image",
                                    "cover_content_type",
                                    "cover_updated_at",
                                ]
                            )
                        attach_card_links(child, raw_sub)
                _log(
                    todo_list,
                    request.user,
                    "list.import",
                    f"imported {position} task(s)",
                )

            _bump_board_revision(board)

    return JsonResponse(
        {
            "imported_lists": imported_lists,
            "imported_items": imported_items,
            "imported_labels": imported_labels,
        }
    )


@require_http_methods(["GET"])
def health(request):
    """
    Public liveness/readiness probe for uptime monitors.

    Touches the database so a deploy with a broken DATABASE_URL is reported as
    unhealthy instead of pretending everything is fine.
    """
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    except Exception:
        return JsonResponse({"status": "error", "database": "unavailable"}, status=503)
    return JsonResponse({"status": "ok", "database": "ok"})


def _cron_authorized(request):
    secret = settings.CRON_SECRET
    authorization = request.headers.get("Authorization", "")
    return bool(secret and hmac.compare_digest(authorization, f"Bearer {secret}"))


@require_http_methods(["GET"])
def cron_reminders(request):
    """
    Vercel Cron target: sends the daily due-date digest.

    Vercel attaches `Authorization: Bearer $CRON_SECRET`; a request without the
    matching secret is rejected, and an unset secret disables the endpoint.
    """
    if not _cron_authorized(request):
        return JsonResponse({"error": "Not found."}, status=401)
    # No --days override: each user's saved lead days and timezone apply.
    call_command("send_due_reminders")
    return JsonResponse({"status": "ok"})


@require_http_methods(["GET"])
def cron_maintenance(request):
    """Vercel Cron target for scheduled retention cleanup."""
    if not _cron_authorized(request):
        return JsonResponse({"error": "Not found."}, status=401)
    call_command("purge_expired_data")
    return JsonResponse({"status": "ok"})


# ---------------------------------------------------------------------------
# Progressive Web App endpoints (served from the site root so their scope is /)
# ---------------------------------------------------------------------------


def manifest(request):
    """Web app manifest at /manifest.webmanifest."""
    from django.contrib.staticfiles.storage import staticfiles_storage

    def asset(path):
        try:
            return staticfiles_storage.url(path)
        except ValueError:
            # collectstatic has not run yet (fresh clone, test runner): use the
            # stable URL; production always has the manifest by build time.
            return f"{settings.STATIC_URL}{path}"

    icon_192 = asset("icons/icon-192.png")
    icon_512 = asset("icons/icon-512.png")
    maskable_png = asset("icons/icon-maskable-512.png")
    icon_svg = asset("icons/icon.svg")
    maskable = asset("icons/icon-maskable.svg")
    data = {
        "name": "Astute",
        "short_name": "Astute",
        "description": "A focused workspace for tasks, boards, and team collaboration.",
        "id": "/",
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "orientation": "any",
        "background_color": "#091727",
        "theme_color": "#091727",
        "icons": [
            {"src": icon_192, "sizes": "192x192", "type": "image/png", "purpose": "any"},
            {"src": icon_512, "sizes": "512x512", "type": "image/png", "purpose": "any"},
            {"src": icon_svg, "sizes": "any", "type": "image/svg+xml", "purpose": "any"},
            {
                "src": maskable_png,
                "sizes": "512x512",
                "type": "image/png",
                "purpose": "maskable",
            },
            {
                "src": maskable,
                "sizes": "any",
                "type": "image/svg+xml",
                "purpose": "maskable",
            },
        ],
    }
    response = JsonResponse(data, json_dumps_params={"indent": 2})
    response["Cache-Control"] = "public, max-age=300"
    return response


def service_worker(request):
    """Service worker at /sw.js with scope allowed from the site root."""
    path = settings.BASE_DIR / "static" / "js" / "sw.js"
    response = HttpResponse(path.read_bytes(), content_type="application/javascript")
    response["Service-Worker-Allowed"] = "/"
    response["Cache-Control"] = "no-cache"
    return response
