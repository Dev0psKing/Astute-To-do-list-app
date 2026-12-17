# Create your views here.

import hmac
import json
import uuid
from datetime import date, timedelta
from urllib.parse import urlencode

from allauth.account.models import EmailAddress
from django.conf import settings
from django.contrib import messages
from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.validators import validate_email
from django.db import connection, transaction
from django.db.models import F, Max, Q
from django.http import Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods

from .accounts import user_display_name
from .analytics import build_analytics, is_app_owner
from .forms import BugReportForm, FeedbackForm, NotificationPreferenceForm, ProfileNameForm
from .models import (
    ActivityLog,
    Board,
    BoardMember,
    BoardPresence,
    FeedbackReport,
    Invitation,
    ListShare,
    TodoItem,
    TodoList,
    invitation_token,
)
from .notifications import (
    UNSUBSCRIBE_KIND_LABELS,
    apply_unsubscribe,
    preferences_for,
    send_feedback_email,
    send_invitation_email,
    unsubscribe_already_applied,
    user_from_unsubscribe_token,
)
from .presence import clear_public_stats_cache, public_stats

User = get_user_model()

VALID_PRIORITIES = {TodoItem.PRIORITY_HIGH, TodoItem.PRIORITY_MEDIUM, TodoItem.PRIORITY_LOW}
VALID_RECURRENCES = {choice[0] for choice in TodoItem.RECURRENCE_CHOICES}
MAX_NOTES_LENGTH = 10000
VALID_BOARD_ROLES = {BoardMember.ROLE_EDITOR, BoardMember.ROLE_VIEWER}

# Roles are resolved per list because a user can reach a list in three ways:
# they own it, they are a board member, or it was shared with them directly.
ROLE_OWNER = "owner"
ROLE_EDITOR = BoardMember.ROLE_EDITOR
ROLE_VIEWER = BoardMember.ROLE_VIEWER
ROLE_GUEST = "guest"


def _parse_uuid(value):
    """Returns a UUID for well-formed ids, or None for anything invalid."""
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


def _board_role(user, board):
    """Returns owner/editor/viewer/guest for a board, or None without access.

    A guest is someone who only received a direct list share on the board; they
    may open the board shell but only ever see their shared list(s).
    """
    if board.owner_id == user.id:
        return ROLE_OWNER
    membership = board.members.filter(user=user).only("role").first()
    if membership:
        return membership.role
    if board.lists.filter(shares__user=user).exists():
        return ROLE_GUEST
    return None


def _board_roles_map(user, board_ids):
    """Resolves many boards in three queries instead of one per board."""
    roles = {
        board_id: ROLE_OWNER
        for board_id in Board.objects.filter(
            id__in=board_ids, owner=user
        ).values_list("id", flat=True)
    }
    for board_id, role in BoardMember.objects.filter(
        user=user, board_id__in=board_ids
    ).values_list("board_id", "role"):
        roles.setdefault(board_id, role)
    for board_id in TodoList.objects.filter(
        board_id__in=board_ids, shares__user=user
    ).values_list("board_id", flat=True):
        roles.setdefault(board_id, ROLE_GUEST)
    return roles


def _get_accessible_board(user, board_id, owner_only=False, include_archived=False):
    """Fetches a board the user owns, belongs to, or has a list share on."""
    queryset = Board.objects.select_related("owner")
    if owner_only:
        queryset = queryset.filter(owner=user)
    else:
        queryset = queryset.filter(
            Q(owner=user)
            | Q(members__user=user)
            | Q(lists__shares__user=user)
        ).distinct()
    if not include_archived:
        queryset = queryset.filter(archived_at__isnull=True)
    return get_object_or_404(queryset, id=board_id)


def _get_accessible_list(user, list_id, owner_only=False, include_deleted=False):
    """
    Fetches a TodoList only if the user owns it, is a board member, or it was
    shared with them directly. Soft-deleted lists and lists on archived boards
    are hidden unless include_deleted=True (trash/restore only).
    """
    queryset = TodoList.objects.select_related("board", "owner")
    if owner_only:
        queryset = queryset.filter(owner=user)
    else:
        queryset = queryset.filter(
            Q(owner=user)
            | Q(board__owner=user)
            | Q(shares__user=user)
            | Q(board__members__user=user)
        ).distinct()
    if not include_deleted:
        queryset = queryset.filter(
            deleted_at__isnull=True, board__archived_at__isnull=True
        )
    return get_object_or_404(queryset, id=list_id)


def _get_accessible_item(user, item_id, include_deleted=False):
    """
    Fetches a TodoItem only if its parent list is owned by, shared with, or on a
    board accessible to the user.
    """
    queryset = TodoItem.objects.filter(
        Q(todo_list__owner=user)
        | Q(todo_list__board__owner=user)
        | Q(todo_list__shares__user=user)
        | Q(todo_list__board__members__user=user),
        todo_list__deleted_at__isnull=True,
        todo_list__board__archived_at__isnull=True,
    ).distinct()
    if not include_deleted:
        queryset = queryset.filter(deleted_at__isnull=True)
    return get_object_or_404(queryset, id=item_id)


def _can_edit_list(user, todo_list, board_role=None):
    """Board owners/editors and list guests can change cards; viewers cannot.

    A direct list share always grants card editing on that single list, even
    when the person is a board viewer or not a board member at all.
    """
    if todo_list.board.owner_id == user.id:
        return True
    if todo_list.shares.filter(user=user).exists():
        return True
    if board_role is None:
        board_role = _board_role(user, todo_list.board)
    return board_role == ROLE_EDITOR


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
        .order_by("created_at")
        .first()
    )
    if board is None:
        board = Board.objects.create(name="My board", owner=user)
    return board


def _json_body(request):
    """Returns (data, error_response). error_response is None when parsing works."""
    try:
        data = json.loads(request.body or b"{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None, JsonResponse({"error": "Invalid JSON payload."}, status=400)
    if not isinstance(data, dict):
        return None, JsonResponse({"error": "Invalid JSON payload."}, status=400)
    return data, None


def _parse_priority(value, default=None):
    try:
        priority = int(value)
    except (TypeError, ValueError):
        return default
    return priority if priority in VALID_PRIORITIES else default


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
    Board.objects.filter(pk=board.pk).update(revision=F("revision") + 1)
    board.revision = (board.revision or 0) + 1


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
    user = User.objects.filter(email__iexact=email).first()
    if user is not None:
        return user
    address = (
        EmailAddress.objects.select_related("user")
        .filter(email__iexact=email, verified=True)
        .order_by("-primary", "id")
        .first()
    )
    return address.user if address is not None else None


def _user_has_email(user, email):
    """True when the signed-in account owns the address (User.email or allauth)."""
    target = (email or "").strip().lower()
    if not target or not getattr(user, "is_authenticated", False):
        return False
    if (user.email or "").strip().lower() == target:
        return True
    return EmailAddress.objects.filter(
        user=user, email__iexact=target, verified=True
    ).exists()


def _log(todo_list, actor, action, detail):
    ActivityLog.objects.create(
        todo_list=todo_list,
        actor=actor,
        action=action,
        detail=detail[:255],
    )


def _serialize_item(item, subtasks=None):
    return {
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
        "completed_at": item.completed_at.isoformat() if item.completed_at else None,
        "parent_id": str(item.parent_id) if item.parent_id else None,
        "subtasks": [_serialize_item(child) for child in (subtasks or [])],
    }


def _active_items(todo_list):
    items = list(
        todo_list.items.filter(deleted_at__isnull=True).order_by(
            "is_done", "position", "created_at"
        )
    )
    children = {}
    for item in items:
        if item.parent_id:
            children.setdefault(item.parent_id, []).append(item)
    return items, children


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


def _create_or_refresh_invitation(*, board, todo_list, email, role, invited_by):
    """Creates a pending invitation, or refreshes one already waiting on the same target."""
    kind = Invitation.KIND_LIST if todo_list is not None else Invitation.KIND_BOARD
    expires_at = timezone.now() + timedelta(days=settings.INVITATION_EXPIRY_DAYS)
    filters = {"board": board, "email": email, "kind": kind}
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


def _accept_invitation(invitation, user):
    """Turns a pending invitation into real membership or list access."""
    with transaction.atomic():
        if invitation.kind == Invitation.KIND_BOARD:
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
        _bump_board_revision(invitation.board)
        invitation.accepted_at = timezone.now()
        invitation.accepted_by = user
        invitation.save(update_fields=["accepted_at", "accepted_by"])
    return invitation


def _serialize_list(todo_list, current_user, board_role=None):
    items, children = _active_items(todo_list)
    open_count = sum(1 for item in items if not item.is_done)
    top_level = [item for item in items if item.parent_id is None]
    shares = list(todo_list.shares.select_related("user"))
    shared_user_ids = {share.user_id for share in shares}
    is_board_owner = todo_list.board.owner_id == current_user.id

    if is_board_owner:
        role = ROLE_OWNER
    elif board_role is not None:
        role = board_role
    elif current_user.id in shared_user_ids:
        role = ROLE_GUEST
    else:
        role = None
    can_edit = role in (ROLE_OWNER, ROLE_EDITOR) or current_user.id in shared_user_ids

    return {
        "id": str(todo_list.id),
        "title": todo_list.title,
        "board_id": str(todo_list.board_id),
        "board_name": todo_list.board.name,
        "is_owner": is_board_owner,
        "is_list_owner": todo_list.owner_id == current_user.id,
        "is_board_owner": is_board_owner,
        "can_manage": is_board_owner,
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
        "pending_invites": (
            _pending_list_invites(todo_list) if is_board_owner else []
        ),
        "open_count": open_count,
        "items": [
            _serialize_item(item, children.get(item.id)) for item in top_level
        ],
    }


def _user_payload(user, role):
    name = user.get_full_name().strip() or user.username or user.email
    return {
        "id": user.id,
        "user_id": user.id,
        "email": user.email,
        "name": name,
        "role": role,
    }


def _board_visible_lists(board, user, role):
    """Lists on a board that this role may see, in column order."""
    lists = (
        board.lists.filter(deleted_at__isnull=True)
        .select_related("board", "owner")
        .prefetch_related("items", "shares__user")
        .order_by("created_at", "id")
    )
    if role == ROLE_GUEST:
        lists = lists.filter(shares__user=user)
    return lists


def _serialize_board(board, current_user, role=None, include_lists=False):
    if role is None:
        role = _board_role(current_user, board)
    is_owner = board.owner_id == current_user.id
    visible_lists = _board_visible_lists(board, current_user, role)

    members = []
    if role and role != ROLE_GUEST:
        members.append(_user_payload(board.owner, ROLE_OWNER))
        members.extend(
            _user_payload(member.user, member.role)
            for member in board.members.select_related("user")
        )

    payload = {
        "id": str(board.id),
        "name": board.name,
        "owner_email": board.owner.email,
        "role": role,
        "is_owner": is_owner,
        "is_board_owner": is_owner,
        "can_manage": is_owner,
        "member_count": len(members),
        "members": members,
        "pending_invites": _pending_board_invites(board) if is_owner else [],
        "list_count": visible_lists.count(),
        "open_count": TodoItem.objects.filter(
            todo_list__in=visible_lists.values("id"),
            is_done=False,
            deleted_at__isnull=True,
            parent__isnull=True,
        ).count(),
        "created_at": board.created_at.isoformat(),
        "updated_at": board.updated_at.isoformat(),
        "archived_at": board.archived_at.isoformat() if board.archived_at else None,
        "revision": board.revision,
    }
    if include_lists:
        payload["lists"] = [
            _serialize_list(todo_list, current_user, board_role=role)
            for todo_list in visible_lists
        ]
    return payload


def _next_position(todo_list, parent=None):
    aggregate = TodoItem.objects.filter(
        todo_list=todo_list, deleted_at__isnull=True, parent=parent
    ).aggregate(max_position=Max("position"))
    return (aggregate["max_position"] if aggregate["max_position"] is not None else -1) + 1


@login_required
def dashboard(request):
    """Renders the main single-page To-Do workspace for authenticated users."""
    return render(
        request,
        "tasks/dashboard.html",
        {"show_owner_insights": is_app_owner(request.user)},
    )


@require_http_methods(["GET"])
def docs_hub(request):
    """Public help and FAQ hub; readable without signing in."""
    return render(request, "tasks/docs.html")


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
        success_message="Thanks — your bug report was sent to the Astute team.",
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
        success_message="Thanks — your feedback was sent to the Astute team.",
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


@login_required
@require_http_methods(["GET", "POST"])
def profile_settings(request):
    """Lets a signed-in user set the name shown on their invitations."""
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
        {"form": form},
    )


@login_required
@require_http_methods(["GET", "POST"])
def notification_settings(request):
    """Lets a signed-in user manage email preferences and digest timing."""
    preference = preferences_for(request.user)
    if request.method == "POST":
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
        boards = (
            Board.objects.filter(
                Q(owner=request.user)
                | Q(members__user=request.user)
                | Q(lists__shares__user=request.user)
            )
            .select_related("owner")
            .distinct()
        )
        archived = request.GET.get("archived") in ("1", "true", "yes")
        if archived:
            boards = boards.filter(
                owner=request.user, archived_at__isnull=False
            )
        else:
            boards = boards.filter(archived_at__isnull=True)
        roles = _board_roles_map(request.user, {board.id for board in boards})
        return JsonResponse(
            {
                "boards": [
                    _serialize_board(
                        board, request.user, roles.get(board.id)
                    )
                    for board in boards
                ]
            }
        )

    data, error = _json_body(request)
    if error:
        return error
    name = (data.get("name") or "").strip()
    if not name:
        return JsonResponse({"error": "Board name cannot be empty."}, status=400)

    with transaction.atomic():
        board = Board.objects.create(name=name[:150], owner=request.user)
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

    if board.owner_id != request.user.id:
        return _board_owner_only_response(
            "Only the board owner can change board settings."
        )

    if request.method == "DELETE":
        # Archive instead of deleting: every card and list stays recoverable.
        if board.archived_at is None:
            board.archived_at = timezone.now()
            board.save(update_fields=["archived_at", "updated_at"])
            _bump_board_revision(board)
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
    name = (data.get("name") or "").strip()
    if not name:
        return JsonResponse({"error": "Board name cannot be empty."}, status=400)
    board.name = name[:150]
    board.save(update_fields=["name", "updated_at"])
    _bump_board_revision(board)
    return JsonResponse(
        {"board": _serialize_board(board, request.user, role)}
    )


@login_required
@require_http_methods(["POST"])
def board_restore(request, board_id):
    """Brings an archived board and all of its lists back."""
    board = _get_accessible_board(
        request.user, board_id, owner_only=True, include_archived=True
    )
    if board.archived_at is not None:
        board.archived_at = None
        board.save(update_fields=["archived_at", "updated_at"])
        _bump_board_revision(board)
    return JsonResponse(
        {
            "board": _serialize_board(
                board, request.user, ROLE_OWNER, include_lists=True
            )
        }
    )


@login_required
@require_http_methods(["POST"])
def board_member_create(request, board_id):
    """Invites a registered user to a board as editor or viewer."""
    board = _get_accessible_board(request.user, board_id)
    if board.owner_id != request.user.id:
        return _board_owner_only_response(
            "Only the board owner can invite people."
        )

    data, error = _json_body(request)
    if error:
        return error
    email, error = _validate_invite_email(data.get("email"))
    if error:
        return error
    if _user_has_email(request.user, email):
        return JsonResponse({"error": "You already own this board."}, status=400)

    role = (data.get("role") or ROLE_EDITOR).strip().lower()
    if role not in VALID_BOARD_ROLES:
        return JsonResponse(
            {"error": "Role must be editor or viewer."}, status=400
        )

    target_user = _find_user_by_email(email)
    invitation = None
    email_sent = False
    if target_user is None:
        invitation = _create_or_refresh_invitation(
            board=board,
            todo_list=None,
            email=email,
            role=role,
            invited_by=request.user,
        )
        email_sent = send_invitation_email(invitation)
    else:
        Invitation.objects.filter(
            board=board,
            email__iexact=email,
            kind=Invitation.KIND_BOARD,
            accepted_at__isnull=True,
        ).delete()
        membership, created = BoardMember.objects.get_or_create(
            board=board, user=target_user, defaults={"role": role}
        )
        if not created and membership.role != role:
            membership.role = role
            membership.save(update_fields=["role"])
    _bump_board_revision(board)
    return JsonResponse(
        {
            "board": _serialize_board(board, request.user, ROLE_OWNER),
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
    if board.owner_id != request.user.id:
        return _board_owner_only_response(
            "Only the board owner can change access."
        )

    membership = get_object_or_404(
        BoardMember, board=board, user_id=user_id
    )

    if request.method == "DELETE":
        membership.delete()
        BoardPresence.objects.filter(board=board, user_id=user_id).delete()
        _bump_board_revision(board)
        return JsonResponse(
            {"board": _serialize_board(board, request.user, ROLE_OWNER)}
        )

    data, error = _json_body(request)
    if error:
        return error
    role = (data.get("role") or "").strip().lower()
    if role not in VALID_BOARD_ROLES:
        return JsonResponse(
            {"error": "Role must be editor or viewer."}, status=400
        )
    if membership.role != role:
        membership.role = role
        membership.save(update_fields=["role"])
        _bump_board_revision(board)
    return JsonResponse(
        {"board": _serialize_board(board, request.user, ROLE_OWNER)}
    )


@login_required
@require_http_methods(["GET"])
def board_activity(request, board_id):
    """Board-wide activity: list changes plus a synthetic board-created entry."""
    board = _get_accessible_board(request.user, board_id)
    role = _board_role(request.user, board)
    visible_lists = _board_visible_lists(board, request.user, role)
    entries = (
        ActivityLog.objects.filter(todo_list__in=visible_lists.values("id"))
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
    board = _get_accessible_board(request.user, board_id)
    role = _board_role(request.user, board)
    now = timezone.now()
    BoardPresence.objects.update_or_create(
        board=board,
        user=request.user,
        defaults={"last_seen_at": now},
    )
    ttl = max(1, int(settings.BOARD_PRESENCE_TTL_SECONDS))
    cutoff = now - timedelta(seconds=ttl)
    BoardPresence.objects.filter(board=board, last_seen_at__lt=cutoff).delete()
    presence_rows = (
        BoardPresence.objects.filter(board=board, last_seen_at__gte=cutoff)
        .select_related("user")
        .order_by("last_seen_at", "id")
    )
    presence = [
        {
            "id": row.user_id,
            "user_id": row.user_id,
            "name": user_display_name(row.user) or row.user.email,
            "email": row.user.email,
            "is_self": row.user_id == request.user.id,
        }
        for row in presence_rows
    ]

    boards = (
        Board.objects.filter(
            Q(owner=request.user)
            | Q(members__user=request.user)
            | Q(lists__shares__user=request.user),
            archived_at__isnull=True,
        )
        .select_related("owner")
        .distinct()
    )
    roles = _board_roles_map(request.user, {item.id for item in boards})
    payload = {
        "revision": board.revision,
        "changed": False,
        "boards": [
            _serialize_board(item, request.user, roles.get(item.id))
            for item in boards
        ],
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
            board, request.user, role, include_lists=True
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
                | Q(board__members__user=request.user),
                deleted_at__isnull=True,
                board__archived_at__isnull=True,
            )
            .prefetch_related("items", "shares__user")
            .select_related("owner", "board")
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

        board_ids = {todo_list.board_id for todo_list in lists}
        roles = _board_roles_map(request.user, board_ids)
        return JsonResponse(
            {
                "lists": [
                    _serialize_list(
                        todo_list, request.user, roles.get(todo_list.board_id)
                    )
                    for todo_list in lists
                ]
            }
        )

    # POST: Create a new list on a board. Old clients omit board_id and land on
    # the user's oldest active board, with "My board" created on demand.
    data, error = _json_body(request)
    if error:
        return error

    title = (data.get("title") or "").strip()
    if not title:
        return JsonResponse({"error": "List name cannot be empty."}, status=400)

    board_id = data.get("board_id")
    if board_id:
        board_uuid = _parse_uuid(board_id)
        if board_uuid is None:
            return JsonResponse({"error": "Invalid board id."}, status=400)
        board = _get_accessible_board(request.user, board_uuid)
        if board.owner_id != request.user.id:
            return _board_owner_only_response(
                "Only the board owner can add lists."
            )
    else:
        board = _default_board(request.user)

    todo_list = TodoList.objects.create(
        title=title[:150], board=board, owner=request.user
    )
    _log(todo_list, request.user, "list.create", f'created the list "{todo_list.title}"')
    _bump_board_revision(board)
    return JsonResponse({"list": _serialize_list(todo_list, request.user)}, status=201)


@login_required
@require_http_methods(["PATCH", "DELETE"])
def list_detail_update_delete(request, list_id):
    todo_list = _get_accessible_list(request.user, list_id)
    if todo_list.board.owner_id != request.user.id:
        return _board_owner_only_response(
            "Only the board owner can rename or delete lists."
        )

    if request.method == "DELETE":
        # Deleting is a soft delete so it can be undone from the toast or
        # restored from the trash.
        todo_list.deleted_at = timezone.now()
        todo_list.save(update_fields=["deleted_at"])
        _log(todo_list, request.user, "list.delete", f'deleted the list "{todo_list.title}"')
        _bump_board_revision(todo_list.board)
        return JsonResponse({"deleted": True, "type": "list", "id": str(todo_list.id)})

    # PATCH: Rename the list
    data, error = _json_body(request)
    if error:
        return error

    title = (data.get("title") or "").strip()
    if not title:
        return JsonResponse({"error": "List name cannot be empty."}, status=400)

    old_title = todo_list.title
    todo_list.title = title[:150]
    todo_list.save(update_fields=["title"])
    if old_title != todo_list.title:
        _log(
            todo_list,
            request.user,
            "list.rename",
            f'renamed the list from "{old_title}" to "{todo_list.title}"',
        )
        _bump_board_revision(todo_list.board)
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["POST"])
def list_share(request, list_id):
    """Shares a list with another registered user by email (board owner only)."""
    todo_list = _get_accessible_list(request.user, list_id)
    if todo_list.board.owner_id != request.user.id:
        return _board_owner_only_response(
            "Only the board owner can share lists."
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
    if target_user is None:
        invitation = _create_or_refresh_invitation(
            board=todo_list.board,
            todo_list=todo_list,
            email=email,
            role=BoardMember.ROLE_EDITOR,
            invited_by=request.user,
        )
        email_sent = send_invitation_email(invitation)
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
    if todo_list.board.owner_id != request.user.id:
        return _board_owner_only_response(
            "Only the board owner can revoke list access."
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
        Invitation.objects.select_related("board"),
        id=invitation_id,
        accepted_at__isnull=True,
    )
    if invitation.board.owner_id != request.user.id:
        return _board_owner_only_response(
            "Only the board owner can revoke invitations."
        )
    board = invitation.board
    invitation.delete()
    _bump_board_revision(board)
    return JsonResponse({"revoked": True})


@require_http_methods(["GET", "POST"])
def invitation_detail(request, token):
    """Landing page for an emailed invite; accepts it for the matching account."""
    invitation = get_object_or_404(
        Invitation.objects.select_related("board", "todo_list", "invited_by"),
        token=token,
    )
    user = request.user
    email_matches = user.is_authenticated and _user_has_email(
        user, invitation.email
    )
    is_accepted = invitation.accepted_at is not None
    is_expired = not is_accepted and invitation.expires_at <= timezone.now()
    is_unavailable = invitation.board.archived_at is not None or (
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
            _accept_invitation(invitation, user)
            if invitation.kind == Invitation.KIND_BOARD:
                messages.success(
                    request,
                    f"Invitation accepted. You joined {invitation.board.name}.",
                )
            else:
                messages.success(
                    request,
                    f"Invitation accepted. You can now edit {invitation.todo_list.title}.",
                )
            return redirect(f"{reverse('dashboard')}?board={invitation.board_id}")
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
        "signup_url": f"{reverse('account_signup')}?{signup_query}",
        "login_url": f"{reverse('account_login')}?{login_query}",
        "board_url": f"{reverse('dashboard')}?board={invitation.board_id}",
        "expires_on": timezone.localtime(invitation.expires_at).strftime(
            "%d %b %Y"
        ),
    }
    return render(request, "tasks/invitation.html", context)


@login_required
@require_http_methods(["POST"])
def list_restore(request, list_id):
    """Brings a soft-deleted list back from the trash (board owner only)."""
    todo_list = _get_accessible_list(
        request.user, list_id, include_deleted=True
    )
    if todo_list.board.owner_id != request.user.id:
        return _board_owner_only_response(
            "Only the board owner can restore lists."
        )
    if todo_list.deleted_at is not None:
        todo_list.deleted_at = None
        todo_list.save(update_fields=["deleted_at"])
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

    item = TodoItem.objects.create(
        todo_list=todo_list,
        text=text[:500],
        notes=notes,
        due_date=due_date_val,
        priority=priority,
        recurrence=recurrence,
        parent=parent,
        position=_next_position(todo_list, parent),
    )
    if parent:
        detail = f'added the subtask "{item.text}" under "{parent.text}"'
    else:
        detail = f'added "{item.text}"'
    _log(todo_list, request.user, "item.create", detail)
    _bump_board_revision(todo_list.board)
    return JsonResponse(
        {
            "item": _serialize_item(item),
            "open_count": todo_list.open_items_count,
        },
        status=201,
    )


@login_required
@require_http_methods(["PATCH", "DELETE"])
def item_update_delete(request, item_id):
    item = _get_accessible_item(request.user, item_id)
    todo_list = item.todo_list
    if not _can_edit_list(request.user, todo_list):
        return _read_only_response()

    if request.method == "DELETE":
        now = timezone.now()
        item.deleted_at = now
        item.save(update_fields=["deleted_at"])
        # Deleting a parent hides its subtasks too; restoring the parent restores them.
        item.subtasks.filter(deleted_at__isnull=True).update(deleted_at=now)
        _log(todo_list, request.user, "item.delete", f'deleted "{item.text}"')
        _bump_board_revision(todo_list.board)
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

    item.save()

    if became_done and item.recurrence != "none" and item.parent_id is None:
        # Only a fresh completion creates the next occurrence, never a later edit.
        next_item = TodoItem.objects.create(
            todo_list=todo_list,
            text=item.text,
            notes=item.notes,
            due_date=item.next_due_date(),
            priority=item.priority,
            recurrence=item.recurrence,
            position=_next_position(todo_list),
        )
        _log(
            todo_list,
            request.user,
            "item.recur",
            f'completed "{item.text}" and scheduled the next occurrence for '
            f"{next_item.due_date.isoformat()}",
        )

    if not changes and "recurrence" in data:
        changes.append(f'changed the repeat setting of "{item.text}"')

    if changes:
        _log(todo_list, request.user, "item.update", "; ".join(changes))

    _bump_board_revision(todo_list.board)
    payload = {
        "item": _serialize_item(item, item.subtasks.filter(deleted_at__isnull=True)),
        "open_count": todo_list.open_items_count,
    }
    if next_item is not None:
        payload["next_item"] = _serialize_item(next_item)
    return JsonResponse(payload)


@login_required
@require_http_methods(["POST"])
def item_move(request, item_id):
    """Moves a top-level card to another list on the same board.

    The drag handle, the column selector in the drawer and the keyboard
    fallback all call this endpoint. Subtasks travel with their parent.
    """
    item = _get_accessible_item(request.user, item_id)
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

        for index, sibling_id in enumerate(sibling_ids):
            TodoItem.objects.filter(id=sibling_id).update(position=index)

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
            for index, source_id in enumerate(source_ids):
                TodoItem.objects.filter(id=source_id).update(position=index)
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
            "item": _serialize_item(
                item, item.subtasks.filter(deleted_at__isnull=True)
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
    item = _get_accessible_item(request.user, item_id, include_deleted=True)
    if not _can_edit_list(request.user, item.todo_list):
        return _read_only_response()
    if item.deleted_at is not None:
        item.deleted_at = None
        item.save(update_fields=["deleted_at"])
        item.subtasks.filter(deleted_at__isnull=False).update(deleted_at=None)
        _log(item.todo_list, request.user, "item.restore", f'restored "{item.text}"')
        _bump_board_revision(item.todo_list.board)
    return JsonResponse(
        {
            "item": _serialize_item(
                item, item.subtasks.filter(deleted_at__isnull=True)
            ),
            "open_count": item.todo_list.open_items_count,
        }
    )


@login_required
@require_http_methods(["POST"])
def clear_completed(request, list_id):
    """Moves all completed items to the trash (undoable, never hard-deleted)."""
    todo_list = _get_accessible_list(request.user, list_id)
    if not _can_edit_list(request.user, todo_list):
        return _read_only_response()
    now = timezone.now()
    completed = todo_list.items.filter(is_done=True, deleted_at__isnull=True)
    deleted_ids = [str(item_id) for item_id in completed.values_list("id", flat=True)]
    # Include completed subtasks whose parent is already completed.
    todo_list.items.filter(
        is_done=True, deleted_at__isnull=True, parent__isnull=False
    ).update(deleted_at=now)
    completed.update(deleted_at=now)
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

    with transaction.atomic():
        for index, item_id in enumerate(ordered_ids):
            TodoItem.objects.filter(
                id=item_id,
                todo_list=todo_list,
                deleted_at__isnull=True,
                parent__isnull=True,
            ).update(position=index)

    _bump_board_revision(todo_list.board)
    return JsonResponse({"reordered": True})


@login_required
@require_http_methods(["GET"])
def list_activity(request, list_id):
    """Recent human-readable changes to a list, newest first."""
    todo_list = _get_accessible_list(request.user, list_id)
    entries = todo_list.activity.select_related("actor")[:100]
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


@login_required
@require_http_methods(["GET"])
def trash(request):
    """Lists everything the user can restore: deleted lists, items and boards."""
    deleted_lists = (
        TodoList.objects.filter(
            board__owner=request.user,
            deleted_at__isnull=False,
            board__archived_at__isnull=True,
        )
        .select_related("board")
        .order_by("-deleted_at")
    )
    editable_board_ids = Board.objects.filter(
        members__user=request.user, members__role=ROLE_EDITOR
    ).values("id")
    deleted_items = (
        TodoItem.objects.filter(
            deleted_at__isnull=False,
            todo_list__deleted_at__isnull=True,
            todo_list__board__archived_at__isnull=True,
        )
        .filter(
            Q(todo_list__owner=request.user)
            | Q(todo_list__board__owner=request.user)
            | Q(todo_list__shares__user=request.user)
            | Q(todo_list__board_id__in=editable_board_ids)
        )
        .select_related("todo_list", "todo_list__board")
        .distinct()
        .order_by("-deleted_at")[:200]
    )
    archived_boards = Board.objects.filter(
        owner=request.user, archived_at__isnull=False
    ).order_by("-archived_at")

    return JsonResponse(
        {
            "lists": [
                {
                    "id": str(lst.id),
                    "title": lst.title,
                    "board_id": str(lst.board_id),
                    "board_name": lst.board.name,
                    "deleted_at": lst.deleted_at.isoformat(),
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
                }
                for item in deleted_items
            ],
            "boards": [
                {
                    "id": str(board.id),
                    "name": board.name,
                    "archived_at": board.archived_at.isoformat(),
                    "list_count": board.lists.filter(
                        deleted_at__isnull=True
                    ).count(),
                }
                for board in archived_boards
            ],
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
            | Q(todo_list__board__members__user=request.user),
            todo_list__deleted_at__isnull=True,
            todo_list__board__archived_at__isnull=True,
            deleted_at__isnull=True,
        )
        .filter(Q(text__icontains=query) | Q(notes__icontains=query))
        .select_related("todo_list", "todo_list__board")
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


def _export_item(item, subtasks):
    return {
        "text": item.text,
        "notes": item.notes or "",
        "is_done": item.is_done,
        "due_date": item.due_date.isoformat() if item.due_date else None,
        "priority": item.priority,
        "recurrence": item.recurrence,
        "subtasks": [
            {
                "text": child.text,
                "notes": child.notes or "",
                "is_done": child.is_done,
                "due_date": child.due_date.isoformat() if child.due_date else None,
                "priority": child.priority,
            }
            for child in subtasks
        ],
    }


@login_required
@require_http_methods(["GET"])
def export_data(request):
    """Downloads every board and list the user owns as portable JSON.

    Version 1 stays the wire format: the flat ``lists`` array is preserved for
    older importers and ``boards`` adds the grouping for board-aware clients.
    """
    boards = (
        Board.objects.filter(owner=request.user, archived_at__isnull=True)
        .prefetch_related("lists__items")
        .order_by("created_at")
    )

    def list_payload(todo_list):
        items, children = _active_items(todo_list)
        return {
            "title": todo_list.title,
            "items": [
                _export_item(item, children.get(item.id, []))
                for item in items
                if item.parent_id is None
            ],
        }

    payload = {
        "version": 1,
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
        payload["boards"].append(
            {"id": str(board.id), "name": board.name, "lists": serialized_lists}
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
    """Imports boards/lists from JSON produced by export_data.

    Board-aware exports are imported as real boards. Legacy files with only a
    flat ``lists`` array keep working and land on the user's default board.
    """
    data, error = _json_body(request)
    if error:
        return error

    # (board name or None for legacy default, raw lists)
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
            raw_lists = raw_board.get("lists")
            if not isinstance(raw_lists, list):
                raw_lists = []
            sources.append((board_name, raw_lists))

    total_lists = sum(len(raw_lists) for _, raw_lists in sources)
    if total_lists == 0:
        # Legacy v1 files (or a board export with no lists) fall back to the
        # flat array so old clients never lose their data.
        raw_lists = data.get("lists")
        if isinstance(raw_lists, list) and raw_lists:
            sources = [(None, raw_lists)]
            total_lists = len(raw_lists)

    if total_lists == 0:
        return JsonResponse({"error": "No lists found in that file."}, status=400)
    if total_lists > 200:
        return JsonResponse({"error": "Too many lists (maximum 200)."}, status=400)

    imported_lists = 0
    imported_items = 0

    with transaction.atomic():
        for board_name, raw_lists in sources:
            if board_name is None:
                board = _default_board(request.user)
            else:
                board = Board.objects.create(name=board_name, owner=request.user)

            for raw_list in raw_lists:
                if not isinstance(raw_list, dict):
                    continue
                title = (
                    str(raw_list.get("title") or "").strip()[:150]
                    or "Imported list"
                )
                todo_list = TodoList.objects.create(
                    title=title, board=board, owner=request.user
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
                        text=text[:500],
                        notes=_normalize_notes_text(
                            raw_item.get("notes"), truncate=True
                        ),
                        is_done=is_done,
                        due_date=due_date_val,
                        priority=priority,
                        recurrence=recurrence,
                        position=position,
                        completed_at=timezone.now() if is_done else None,
                    )
                    imported_items += 1
                    position += 1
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
                        TodoItem.objects.create(
                            todo_list=todo_list,
                            parent=parent,
                            text=sub_text[:500],
                            notes=_normalize_notes_text(
                                raw_sub.get("notes"), truncate=True
                            ),
                            is_done=sub_done,
                            priority=_parse_priority(
                                raw_sub.get("priority"), TodoItem.PRIORITY_MEDIUM
                            ),
                            position=sub_index,
                            completed_at=timezone.now() if sub_done else None,
                        )
                        imported_items += 1
                _log(
                    todo_list,
                    request.user,
                    "list.import",
                    f"imported {position} task(s)",
                )

            _bump_board_revision(board)

    return JsonResponse(
        {"imported_lists": imported_lists, "imported_items": imported_items}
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


@require_http_methods(["GET"])
def cron_reminders(request):
    """
    Vercel Cron target: sends the daily due-date digest.

    Vercel attaches `Authorization: Bearer $CRON_SECRET`; a request without the
    matching secret is rejected, and an unset secret disables the endpoint.
    """
    secret = settings.CRON_SECRET
    authorization = request.headers.get("Authorization", "")
    if not secret or not hmac.compare_digest(authorization, f"Bearer {secret}"):
        return JsonResponse({"error": "Not found."}, status=401)
    # No --days override: each user's saved lead days and timezone apply.
    call_command("send_due_reminders")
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

    icon = asset("icons/icon.svg")
    maskable = asset("icons/icon-maskable.svg")
    data = {
        "name": "Todo-List",
        "short_name": "Todo-List",
        "description": "A focused, multi-user to-do list with subtasks, priorities and sharing.",
        "id": "/",
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "orientation": "any",
        "background_color": "#012a40",
        "theme_color": "#012a40",
        "icons": [
            {"src": icon, "sizes": "any", "type": "image/svg+xml", "purpose": "any"},
            {
                "src": maskable,
                "sizes": "any",
                "type": "image/svg+xml",
                "purpose": "maskable",
            },
        ],
    }
    return JsonResponse(data, json_dumps_params={"indent": 2})


def service_worker(request):
    """Service worker at /sw.js with scope allowed from the site root."""
    path = settings.BASE_DIR / "static" / "js" / "sw.js"
    response = HttpResponse(path.read_bytes(), content_type="application/javascript")
    response["Service-Worker-Allowed"] = "/"
    response["Cache-Control"] = "no-cache"
    return response
