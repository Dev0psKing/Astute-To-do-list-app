"""Gate 4 endpoints: preferences, guest links and public guest access."""

import logging
import uuid
from datetime import date, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods

from .accounts import user_full_name
from .audit import record_audit
from .avatars import avatar_url_for
from .covers import cover_url_for
from .community_views import bump_board_revision, display_name, json_body
from .events import notify_comment
from .features import feature_enabled, feature_required
from .middleware import LANGUAGE_SESSION_KEY, trusted_client_ip
from .gate2_views import MAX_COMMENT_LENGTH, _serialize_comment
from .models import (
    Board,
    Comment,
    GuestLink,
    Notification,
    PlanEntitlement,
    TodoItem,
    TodoList,
    UserPreference,
)
from .permissions import (
    ROLE_WORKSPACE_VIEWER,
    can_comment_on_item,
    can_manage_guest_links,
    get_accessible_board,
    resolve_board_role,
)
from .plans import (
    PRO_TRASH_RETENTION_DAYS,
    limit_reached,
    lock_plan_owner,
    plan_for,
    plan_summary,
    pro_required,
)

User = get_user_model()
logger = logging.getLogger(__name__)

VALID_LANGUAGES = {"en", "fr", "es", "pt", "sw"}
VALID_PRIORITIES = {1, 2, 3}
VALID_RECURRENCES = {"none", "daily", "weekly", "monthly"}
MAX_NOTES_LENGTH = 10000
GUEST_SESSION_PREFIX = "guest_link_unlocked:"


# ---------------------------------------------------------------------------
# Preferences
# ---------------------------------------------------------------------------


def _preferences_gate_enabled():
    return any(
        feature_enabled(key)
        for key in ("low_data", "i18n", "offline")
    )


def _serialize_preferences(preference):
    return {
        "data_saver": preference.data_saver,
        "shared_device": preference.shared_device,
        "language": preference.language,
        "plan": plan_summary(preference.user, preference),
        "languages": [
            {"code": code, "name": name} for code, name in settings.LANGUAGES
        ],
    }


@login_required
@require_http_methods(["GET", "PATCH"])
def my_preferences(request):
    if not _preferences_gate_enabled():
        return JsonResponse({"error": "Not found."}, status=404)
    preference, _ = UserPreference.objects.get_or_create(user=request.user)
    if request.method == "GET":
        request.session[LANGUAGE_SESSION_KEY] = preference.language
        return JsonResponse({"preferences": _serialize_preferences(preference)})

    data, error = json_body(request)
    if error:
        return error
    if not any(
        key in data
        for key in (
            "data_saver",
            "shared_device",
            "language",
            "trash_retention_days",
        )
    ):
        return JsonResponse({"error": "Nothing to update."}, status=400)
    update_fields = ["updated_at"]
    for field in ("data_saver", "shared_device"):
        if field in data:
            if not isinstance(data[field], bool):
                return JsonResponse(
                    {"error": f"{field} must be true or false."}, status=400
                )
            setattr(preference, field, data[field])
            update_fields.append(field)
    if "language" in data:
        language = data["language"]
        if not isinstance(language, str) or language.strip().lower() not in VALID_LANGUAGES:
            return JsonResponse(
                {"error": "Language must be one of: en, fr, es, pt, sw."},
                status=400,
            )
        preference.language = language.strip().lower()
        update_fields.append("language")
    if "trash_retention_days" in data:
        if plan_for(request.user) != PlanEntitlement.PLAN_PRO:
            return pro_required(
                "Custom Trash retention is available on Pro."
            )
        days = data["trash_retention_days"]
        if (
            isinstance(days, bool)
            or not isinstance(days, int)
            or days not in PRO_TRASH_RETENTION_DAYS
        ):
            return JsonResponse(
                {"error": "Trash retention must be 30, 60, 90 or 180 days."},
                status=400,
            )
        preference.trash_retention_days = days
        update_fields.append("trash_retention_days")
    preference.save(update_fields=update_fields)
    request.session[LANGUAGE_SESSION_KEY] = preference.language
    return JsonResponse({"preferences": _serialize_preferences(preference)})


# ---------------------------------------------------------------------------
# Guest link management (signed-in board owner/admin)
# ---------------------------------------------------------------------------


def _serialize_guest_link(link, request):
    return {
        "id": str(link.id),
        "token": link.token,
        "url": request.build_absolute_uri(
            reverse("guest_link_page", args=[link.token])
        ),
        "board_id": str(link.board_id),
        "list": (
            {"id": str(link.todo_list_id), "title": link.todo_list.title}
            if link.todo_list_id and link.todo_list is not None
            else None
        ),
        "role": link.role,
        "expires_at": link.expires_at.isoformat() if link.expires_at else None,
        "has_password": bool(link.password_hash),
        "revoked_at": link.revoked_at.isoformat() if link.revoked_at else None,
        "created_at": link.created_at.isoformat(),
        "is_expired": link.is_expired,
        "is_active": link.is_active,
    }


def _parse_expiry(data):
    raw = data.get("expires_at")
    if raw not in (None, ""):
        if not isinstance(raw, str):
            return None, "Expiry must be an ISO date and time."
        try:
            expires_at = parse_datetime(raw)
        except ValueError:
            expires_at = None
        if expires_at is None:
            return None, "Expiry must be an ISO date and time."
        if timezone.is_naive(expires_at):
            expires_at = timezone.make_aware(expires_at, timezone.get_current_timezone())
        if expires_at <= timezone.now():
            return None, "Expiry must be in the future."
        return expires_at, None
    days = data.get("expires_in_days")
    if days not in (None, ""):
        try:
            days = int(days)
        except (TypeError, ValueError):
            return None, "Expiry days must be a whole number."
        if days < 1 or days > 3650:
            return None, "Expiry days must be between 1 and 3650."
        return timezone.now() + timedelta(days=days), None
    return None, None


@feature_required("FEATURE_GUEST_LINKS")
@login_required
@require_http_methods(["GET", "POST"])
def board_guest_links(request, board_id):
    board = get_accessible_board(request.user, board_id)
    role = resolve_board_role(request.user, board)
    if not can_manage_guest_links(request.user, board, role):
        return JsonResponse(
            {"error": "Only the board owner or an admin can manage guest links."},
            status=403,
        )
    if request.method == "GET":
        links = board.guest_links.select_related("board", "todo_list").order_by(
            "-created_at"
        )
        return JsonResponse(
            {"guest_links": [_serialize_guest_link(link, request) for link in links]}
        )

    data, error = json_body(request)
    if error:
        return error
    link_role = data.get("role") or GuestLink.ROLE_VIEWER
    if not isinstance(link_role, str) or link_role.strip().lower() not in {
        GuestLink.ROLE_VIEWER,
        GuestLink.ROLE_EDITOR,
    }:
        return JsonResponse(
            {"error": "Role must be viewer or editor."}, status=400
        )
    link_role = link_role.strip().lower()
    todo_list = None
    list_id = data.get("list_id")
    if list_id not in (None, ""):
        try:
            list_uuid = uuid.UUID(str(list_id))
        except (ValueError, TypeError, AttributeError):
            return JsonResponse({"error": "Invalid list id."}, status=400)
        todo_list = TodoList.objects.filter(
            id=list_uuid, board=board, deleted_at__isnull=True
        ).first()
        if todo_list is None:
            return JsonResponse(
                {"error": "That list does not belong to this board."}, status=400
            )
    if link_role == GuestLink.ROLE_EDITOR and todo_list is None:
        return JsonResponse(
            {"error": "Editor links must target a single list."}, status=400
        )

    has_custom_expiry = (
        data.get("expires_at") not in (None, "")
        or data.get("expires_in_days") not in (None, "")
    )

    expires_at, expiry_error = _parse_expiry(data)
    if expiry_error:
        return JsonResponse({"error": expiry_error}, status=400)

    password = data.get("password")
    if password is not None and not isinstance(password, str):
        return JsonResponse({"error": "Password must be text."}, status=400)
    password = (password or "").strip()
    if len(password) > 128:
        return JsonResponse(
            {"error": "Password can be at most 128 characters."}, status=400
        )
    password_hash = make_password(password) if password else ""

    with transaction.atomic():
        lock_plan_owner(board.owner)
        pro = plan_for(board.owner) == PlanEntitlement.PLAN_PRO
        if not pro and link_role == GuestLink.ROLE_EDITOR:
            return pro_required("Editor guest links are available on Pro.")
        if not pro and has_custom_expiry:
            return pro_required("Custom guest-link expiry is available on Pro.")
        if not pro and password:
            return pro_required("Password-protected guest links are available on Pro.")
        if not pro and link_role == GuestLink.ROLE_VIEWER:
            active_links = board.guest_links.filter(
                role=GuestLink.ROLE_VIEWER,
                revoked_at__isnull=True,
            ).filter(
                Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())
            )
            if active_links.count() >= 2:
                return limit_reached(
                    "viewer_guest_links_per_board",
                    "Standard includes two active viewer guest links per board.",
                )
        link = GuestLink.objects.create(
            board=board,
            todo_list=todo_list,
            role=link_role,
            expires_at=expires_at,
            password_hash=password_hash,
            created_by=request.user,
        )
    record_audit(
        "guest_link.create",
        actor=request.user,
        board=board,
        target_type="guest_link",
        target_id=str(link.id),
        detail={"role": link_role, "list_id": str(todo_list.id) if todo_list else None},
    )
    link = GuestLink.objects.select_related("board", "todo_list").get(pk=link.pk)
    return JsonResponse(
        {"guest_link": _serialize_guest_link(link, request)}, status=201
    )


@feature_required("FEATURE_GUEST_LINKS")
@login_required
@require_http_methods(["DELETE"])
def guest_link_detail(request, guest_link_id):
    link = get_object_or_404(
        GuestLink.objects.select_related("board", "todo_list"), id=guest_link_id
    )
    board = get_accessible_board(request.user, link.board_id)
    role = resolve_board_role(request.user, board)
    if not can_manage_guest_links(request.user, board, role):
        return JsonResponse(
            {"error": "Only the board owner or an admin can manage guest links."},
            status=403,
        )
    if link.revoked_at is None:
        link.revoked_at = timezone.now()
        link.save(update_fields=["revoked_at"])
        record_audit(
            "guest_link.revoke",
            actor=request.user,
            board=board,
            target_type="guest_link",
            target_id=str(link.id),
        )
    return JsonResponse(
        {"revoked": True, "type": "guest_link", "id": str(link.id)}
    )


# ---------------------------------------------------------------------------
# Public guest access
# ---------------------------------------------------------------------------


def _resolve_guest_link(token):
    """Returns (link, None) or (None, (status, code))."""
    link = (
        GuestLink.objects.select_related("board", "todo_list", "todo_list__board")
        .filter(token=token)
        .first()
    )
    if link is None:
        return None, (404, "This guest link does not exist.")
    if link.revoked_at is not None:
        return None, (410, "This guest link has been revoked.")
    if link.is_expired:
        return None, (410, "This guest link has expired.")
    if link.board.archived_at is not None:
        return None, (410, "This board is no longer available.")
    if link.todo_list_id and (
        link.todo_list is None or link.todo_list.deleted_at is not None
    ):
        return None, (410, "The shared list is no longer available.")
    if link.todo_list_id and link.todo_list.board_id != link.board_id:
        return None, (410, "The shared list is no longer available.")
    return link, None


def _guest_session_key(link):
    return f"{GUEST_SESSION_PREFIX}{link.id}"


def _is_unlocked(request, link):
    if not link.password_hash:
        return True
    return request.session.get(_guest_session_key(link)) == link.token


def _rate_key(link, request):
    return f"guest-link-unlock:{link.id}:{trusted_client_ip(request)}"


def _rate_limited(link, request):
    limit = max(1, int(getattr(settings, "GUEST_LINK_RATE_LIMIT", 8)))
    return cache.get(_rate_key(link, request), 0) >= limit


def _record_failed_unlock(link, request):
    key = _rate_key(link, request)
    window = max(1, int(getattr(settings, "GUEST_LINK_RATE_WINDOW", 300)))
    cache.set(key, cache.get(key, 0) + 1, window)


def _clear_failed_unlocks(link, request):
    cache.delete(_rate_key(link, request))


def _guest_serialize_item(item):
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
        "color": item.color or "",
        "parent_id": str(item.parent_id) if item.parent_id else None,
        "labels": [
            {"id": str(link.label.id), "name": link.label.name, "color": link.label.color}
            for link in item.label_links.all()
        ],
        "assignees": [
            {
                "id": link.user_id,
                "name": user_full_name(link.user) or "Member",
                "avatar_url": avatar_url_for(link.user),
            }
            for link in item.assignee_links.all()
        ],
        "creator": (
            {
                "id": item.created_by_id,
                "name": user_full_name(item.created_by) or "Member",
                "avatar_url": avatar_url_for(item.created_by),
            }
            if item.created_by_id
            else None
        ),
        "created_at": item.created_at.isoformat() if item.created_at else None,
        "cover_url": cover_url_for(item),
    }


def _guest_payload(link, request):
    board = link.board
    lists = (
        TodoList.objects.filter(board=board, deleted_at__isnull=True)
        .order_by("created_at")
    )
    if link.todo_list_id:
        lists = lists.filter(id=link.todo_list_id)
    payload_lists = []
    for todo_list in lists:
        items = list(
            TodoItem.objects.filter(
                todo_list=todo_list, deleted_at__isnull=True
            )
            .prefetch_related(
                "label_links__label", "assignee_links__user"
            )
            .order_by("is_done", "position", "created_at")
        )
        children = {}
        for item in items:
            if item.parent_id:
                children.setdefault(item.parent_id, []).append(item)
        top_level = []
        for item in items:
            if item.parent_id:
                continue
            data = _guest_serialize_item(item)
            data["subtasks"] = [
                _guest_serialize_item(child)
                for child in children.get(item.id, [])
            ]
            top_level.append(data)
        payload_lists.append({"id": str(todo_list.id), "title": todo_list.title, "color": todo_list.color or "", "items": top_level})
    return {
        "link": {
            "role": link.role,
            "has_password": bool(link.password_hash),
            "expires_at": link.expires_at.isoformat() if link.expires_at else None,
        },
        "board": {"id": str(board.id), "name": board.name, "color": board.color or ""},
        "lists": payload_lists,
        "can_edit": link.role == GuestLink.ROLE_EDITOR and link.todo_list_id is not None,
        "target_list_id": str(link.todo_list_id) if link.todo_list_id else None,
    }


def _guest_error(status, message, extra=None):
    payload = {"error": message}
    if extra:
        payload.update(extra)
    return JsonResponse(payload, status=status)


def _guest_scope_items(link):
    queryset = TodoItem.objects.filter(
        todo_list__board=link.board,
        todo_list__deleted_at__isnull=True,
        deleted_at__isnull=True,
    )
    if link.todo_list_id:
        queryset = queryset.filter(todo_list_id=link.todo_list_id)
    return queryset


def _guest_item(link, item_id):
    try:
        item_uuid = uuid.UUID(str(item_id))
    except (ValueError, TypeError, AttributeError):
        return None
    return (
        _guest_scope_items(link)
        .filter(id=item_uuid)
        .select_related("todo_list", "todo_list__board")
        .prefetch_related("label_links__label", "assignee_links__user")
        .first()
    )


def _guest_item_payload(item):
    data = _guest_serialize_item(item)
    data["subtasks"] = []
    return data


@feature_required("FEATURE_GUEST_LINKS")
@require_http_methods(["GET", "POST"])
def guest_link_page(request, token):
    link, error = _resolve_guest_link(token)
    if error is not None:
        status, message = error
        return render(
            request,
            "tasks/guest_link.html",
            {"error_message": message, "locked": False, "token": token},
            status=status,
        )
    locked = not _is_unlocked(request, link)
    error_message = ""
    status = 200
    if request.method == "POST":
        if not locked:
            return redirect(request.path)
        if _rate_limited(link, request):
            error_message = "Too many attempts. Please wait and try again."
            status = 429
        else:
            password = request.POST.get("password") or ""
            if check_password(password, link.password_hash):
                _clear_failed_unlocks(link, request)
                request.session[_guest_session_key(link)] = link.token
                return redirect(request.path)
            _record_failed_unlock(link, request)
            error_message = "That password is not correct."
            status = 403
    context = {
        "token": token,
        "locked": locked,
        "error_message": error_message,
        "link": link,
        "board": link.board,
        "todo_list": link.todo_list,
        "role": link.role,
    }
    return render(request, "tasks/guest_link.html", context, status=status)


@feature_required("FEATURE_GUEST_LINKS")
@csrf_exempt
@require_http_methods(["GET", "POST"])
def guest_link_api(request, token):
    link, error = _resolve_guest_link(token)
    if error is not None:
        status, message = error
        return _guest_error(status, message)

    if request.method == "POST":
        data, body_error = json_body(request)
        if body_error:
            return body_error
        if not link.password_hash:
            return _guest_error(400, "This link does not require a password.")
        if _rate_limited(link, request):
            return _guest_error(
                429, "Too many attempts. Please try again later.", {"password_required": True}
            )
        password = data.get("password")
        if isinstance(password, str) and check_password(password, link.password_hash):
            _clear_failed_unlocks(link, request)
            request.session[_guest_session_key(link)] = link.token
            return JsonResponse(_guest_payload(link, request))
        _record_failed_unlock(link, request)
        return _guest_error(
            403, "That password is not correct.", {"password_required": True}
        )

    if not _is_unlocked(request, link):
        return _guest_error(
            401, "This link requires a password.", {"password_required": True}
        )
    return JsonResponse(_guest_payload(link, request))


@feature_required("FEATURE_GUEST_LINKS")
@csrf_exempt
@require_http_methods(["POST"])
def guest_item_create(request, token):
    link, error = _resolve_guest_link(token)
    if error is not None:
        return _guest_error(*error)
    if not _is_unlocked(request, link):
        return _guest_error(401, "This link requires a password.", {"password_required": True})
    if link.role != GuestLink.ROLE_EDITOR or link.todo_list_id is None:
        return _guest_error(403, "This guest link is read-only.")
    data, body_error = json_body(request)
    if body_error:
        return body_error
    text = data.get("text")
    if not isinstance(text, str) or not text.strip():
        return _guest_error(400, "Task text cannot be empty.")
    notes = data.get("notes") or ""
    if not isinstance(notes, str):
        return _guest_error(400, "Notes must be plain text.")
    if len(notes) > MAX_NOTES_LENGTH:
        return _guest_error(400, "Notes are too long.")
    due_date = None
    if data.get("due_date") not in (None, ""):
        try:
            due_date = date.fromisoformat(str(data["due_date"]))
        except (ValueError, TypeError):
            return _guest_error(400, "Invalid due date format.")
    try:
        priority = int(data.get("priority", 2))
    except (TypeError, ValueError):
        return _guest_error(400, "Invalid priority value.")
    if priority not in VALID_PRIORITIES:
        return _guest_error(400, "Invalid priority value.")
    recurrence = data.get("recurrence") or "none"
    if recurrence not in VALID_RECURRENCES:
        return _guest_error(400, "Invalid recurrence value.")
    todo_list = link.todo_list
    parent = None
    parent_id = data.get("parent_id")
    if parent_id:
        try:
            parent_uuid = uuid.UUID(str(parent_id))
        except (ValueError, TypeError, AttributeError):
            return _guest_error(400, "Invalid parent task id.")
        parent = TodoItem.objects.filter(
            id=parent_uuid,
            todo_list=todo_list,
            deleted_at__isnull=True,
        ).first()
        if parent is None:
            return _guest_error(400, "Parent task not found in this list.")
        if parent.parent_id is not None:
            return _guest_error(400, "Subtasks can only be one level deep.")
        if recurrence != "none":
            return _guest_error(400, "Recurring tasks must be top-level tasks.")
    max_position = (
        TodoItem.objects.filter(
            todo_list=todo_list, parent=parent, deleted_at__isnull=True
        ).count()
    )
    item = TodoItem.objects.create(
        todo_list=todo_list,
        text=text.strip()[:500],
        notes=notes[:MAX_NOTES_LENGTH],
        due_date=due_date,
        priority=priority,
        recurrence=recurrence,
        parent=parent,
        position=max_position,
    )
    bump_board_revision(link.board)
    item = _guest_item(link, item.id)
    return JsonResponse({"item": _guest_item_payload(item)}, status=201)


@feature_required("FEATURE_GUEST_LINKS")
@csrf_exempt
@require_http_methods(["PATCH"])
def guest_item_update(request, token, item_id):
    link, error = _resolve_guest_link(token)
    if error is not None:
        return _guest_error(*error)
    if not _is_unlocked(request, link):
        return _guest_error(401, "This link requires a password.", {"password_required": True})
    if link.role != GuestLink.ROLE_EDITOR or link.todo_list_id is None:
        return _guest_error(403, "This guest link is read-only.")
    item = _guest_item(link, item_id)
    if item is None:
        return _guest_error(404, "Task not found.")
    data, body_error = json_body(request)
    if body_error:
        return body_error
    if "text" in data:
        if not isinstance(data["text"], str) or not data["text"].strip():
            return _guest_error(400, "Task text cannot be empty.")
        item.text = data["text"].strip()[:500]
    if "notes" in data:
        if not isinstance(data["notes"], str):
            return _guest_error(400, "Notes must be plain text.")
        if len(data["notes"]) > MAX_NOTES_LENGTH:
            return _guest_error(400, "Notes are too long.")
        item.notes = data["notes"]
    if "due_date" in data:
        if data["due_date"] in (None, ""):
            item.due_date = None
        else:
            try:
                item.due_date = date.fromisoformat(str(data["due_date"]))
            except (ValueError, TypeError):
                return _guest_error(400, "Invalid due date format.")
    if "priority" in data:
        try:
            priority = int(data["priority"])
        except (TypeError, ValueError):
            return _guest_error(400, "Invalid priority value.")
        if priority not in VALID_PRIORITIES:
            return _guest_error(400, "Invalid priority value.")
        item.priority = priority
    if "recurrence" in data:
        if data["recurrence"] not in VALID_RECURRENCES:
            return _guest_error(400, "Invalid recurrence value.")
        item.recurrence = data["recurrence"]
    if "is_done" in data:
        if not isinstance(data["is_done"], bool):
            return _guest_error(400, "is_done must be true or false.")
        became_done = data["is_done"] and not item.is_done
        item.is_done = data["is_done"]
        item.completed_at = timezone.now() if became_done else (None if not item.is_done else item.completed_at)
    item.save()
    bump_board_revision(link.board)
    item = _guest_item(link, item.id)
    return JsonResponse({"item": _guest_item_payload(item)})


@feature_required("FEATURE_GUEST_LINKS")
@csrf_exempt
@require_http_methods(["GET", "POST"])
def guest_item_comments(request, token, item_id):
    link, error = _resolve_guest_link(token)
    if error is not None:
        return _guest_error(*error)
    if not _is_unlocked(request, link):
        return _guest_error(401, "This link requires a password.", {"password_required": True})
    item = _guest_item(link, item_id)
    if item is None:
        return _guest_error(404, "Task not found.")
    if request.method == "GET":
        comments = item.comments.filter(deleted_at__isnull=True).order_by("created_at")
        return JsonResponse(
            {
                "comments": [
                    {
                        "id": str(comment.id),
                        "author_name": comment.author_name
                        or (display_name(comment.author) if comment.author else "Guest"),
                        "body": comment.body,
                        "created_at": comment.created_at.isoformat(),
                        "edited_at": comment.edited_at.isoformat()
                        if comment.edited_at
                        else None,
                    }
                    for comment in comments
                ],
                "can_comment": link.role == GuestLink.ROLE_EDITOR,
            }
        )
    if link.role != GuestLink.ROLE_EDITOR or link.todo_list_id is None:
        return _guest_error(403, "This guest link cannot post comments.")
    data, body_error = json_body(request)
    if body_error:
        return body_error
    body = data.get("body")
    if not isinstance(body, str) or not body.strip():
        return _guest_error(400, "Comment cannot be empty.")
    body = body.strip()
    if len(body) > MAX_COMMENT_LENGTH:
        return _guest_error(400, "Comment is too long.")
    comment = Comment.objects.create(
        item=item,
        author=None,
        author_email="",
        author_name="Guest",
        body=body,
    )
    assignees = [
        link_row.user
        for link_row in item.assignee_links.select_related("user")
    ]
    notify_comment(comment, assignees, actor=None, mentioned_ids=set())
    bump_board_revision(link.board)
    return JsonResponse(
        {
            "comment": {
                "id": str(comment.id),
                "author_name": "Guest",
                "body": comment.body,
                "created_at": comment.created_at.isoformat(),
                "edited_at": None,
            }
        },
        status=201,
    )
