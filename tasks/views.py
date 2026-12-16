# Create your views here.

import hmac
import json
from datetime import date

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.core.management import call_command
from django.db import connection, transaction
from django.db.models import Max, Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from .models import ActivityLog, ListShare, TodoItem, TodoList

User = get_user_model()

VALID_PRIORITIES = {TodoItem.PRIORITY_HIGH, TodoItem.PRIORITY_MEDIUM, TodoItem.PRIORITY_LOW}
VALID_RECURRENCES = {choice[0] for choice in TodoItem.RECURRENCE_CHOICES}


def _get_accessible_list(user, list_id, owner_only=False, include_deleted=False):
    """
    Fetches a TodoList only if the user owns it or it was shared with them.
    If owner_only=True, restricts access strictly to the creator of the list.
    Soft-deleted lists are hidden unless include_deleted=True (trash/restore only).
    """
    queryset = TodoList.objects.all()
    if owner_only:
        queryset = queryset.filter(owner=user)
    else:
        queryset = queryset.filter(Q(owner=user) | Q(shares__user=user)).distinct()
    if not include_deleted:
        queryset = queryset.filter(deleted_at__isnull=True)
    return get_object_or_404(queryset, id=list_id)


def _get_accessible_item(user, item_id, include_deleted=False):
    """
    Fetches a TodoItem only if its parent list is owned by or shared with the user.
    """
    queryset = TodoItem.objects.filter(
        Q(todo_list__owner=user) | Q(todo_list__shares__user=user),
        todo_list__deleted_at__isnull=True,
    ).distinct()
    if not include_deleted:
        queryset = queryset.filter(deleted_at__isnull=True)
    return get_object_or_404(queryset, id=item_id)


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


def _serialize_list(todo_list, current_user):
    items, children = _active_items(todo_list)
    open_count = sum(1 for item in items if not item.is_done)
    top_level = [item for item in items if item.parent_id is None]
    return {
        "id": str(todo_list.id),
        "title": todo_list.title,
        "is_owner": todo_list.owner_id == current_user.id,
        "owner_email": todo_list.owner.email,
        "shared_with": [
            share.user.email for share in todo_list.shares.select_related("user")
        ],
        "shared_users": [
            {"id": share.user_id, "email": share.user.email}
            for share in todo_list.shares.select_related("user")
        ],
        "open_count": open_count,
        "items": [
            _serialize_item(item, children.get(item.id)) for item in top_level
        ],
    }


def _next_position(todo_list, parent=None):
    aggregate = TodoItem.objects.filter(
        todo_list=todo_list, deleted_at__isnull=True, parent=parent
    ).aggregate(max_position=Max("position"))
    return (aggregate["max_position"] if aggregate["max_position"] is not None else -1) + 1


@login_required
def dashboard(request):
    """Renders the main single-page To-Do workspace for authenticated users."""
    return render(request, "tasks/dashboard.html")


@login_required
@require_http_methods(["GET", "POST"])
def list_create_or_get(request):
    if request.method == "GET":
        lists = (
            TodoList.objects.filter(
                Q(owner=request.user) | Q(shares__user=request.user),
                deleted_at__isnull=True,
            )
            .prefetch_related("items", "shares__user")
            .select_related("owner")
            .distinct()
        )

        # Optional server-side search: ?q=milk narrows by list title or item text.
        query = (request.GET.get("q") or "").strip()
        if query:
            lists = lists.filter(
                Q(title__icontains=query)
                | (
                    Q(items__text__icontains=query)
                    & Q(items__deleted_at__isnull=True)
                )
            ).distinct()

        return JsonResponse({"lists": [_serialize_list(lst, request.user) for lst in lists]})

    # POST: Create a new list
    data, error = _json_body(request)
    if error:
        return error

    title = (data.get("title") or "").strip()
    if not title:
        return JsonResponse({"error": "List name cannot be empty."}, status=400)

    todo_list = TodoList.objects.create(title=title[:150], owner=request.user)
    _log(todo_list, request.user, "list.create", f'created the list "{todo_list.title}"')
    return JsonResponse({"list": _serialize_list(todo_list, request.user)}, status=201)


@login_required
@require_http_methods(["PATCH", "DELETE"])
def list_detail_update_delete(request, list_id):
    if request.method == "DELETE":
        # Only the list owner can delete the list. Deleting is a soft delete so it
        # can be undone from the toast or restored from the trash.
        todo_list = _get_accessible_list(request.user, list_id, owner_only=True)
        todo_list.deleted_at = timezone.now()
        todo_list.save(update_fields=["deleted_at"])
        _log(todo_list, request.user, "list.delete", f'deleted the list "{todo_list.title}"')
        return JsonResponse({"deleted": True, "type": "list", "id": str(todo_list.id)})

    # PATCH: Rename the list
    todo_list = _get_accessible_list(request.user, list_id)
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
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["POST"])
def list_share(request, list_id):
    """Shares a list with another registered user by email (owner only)."""
    todo_list = _get_accessible_list(request.user, list_id, owner_only=True)
    data, error = _json_body(request)
    if error:
        return error

    email = (data.get("email") or "").strip().lower()
    if not email:
        return JsonResponse({"error": "Please enter an email address."}, status=400)
    if email == request.user.email.lower():
        return JsonResponse({"error": "You already own this list."}, status=400)

    target_user = User.objects.filter(email__iexact=email).first()
    if not target_user:
        return JsonResponse({"error": "No user found with that email address."}, status=404)

    _, created = ListShare.objects.get_or_create(todo_list=todo_list, user=target_user)
    if created:
        _log(
            todo_list,
            request.user,
            "list.share",
            f"shared the list with {target_user.email}",
        )
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["DELETE"])
def list_unshare(request, list_id, user_id):
    """Revokes a previously granted share. Restores owner-only access instantly."""
    todo_list = _get_accessible_list(request.user, list_id, owner_only=True)
    share = get_object_or_404(ListShare, todo_list=todo_list, user_id=user_id)
    email = share.user.email
    share.delete()
    _log(todo_list, request.user, "list.unshare", f"revoked access for {email}")
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["POST"])
def list_restore(request, list_id):
    """Brings a soft-deleted list back from the trash (owner only)."""
    todo_list = _get_accessible_list(
        request.user, list_id, owner_only=True, include_deleted=True
    )
    if todo_list.deleted_at is not None:
        todo_list.deleted_at = None
        todo_list.save(update_fields=["deleted_at"])
        _log(todo_list, request.user, "list.restore", f'restored the list "{todo_list.title}"')
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["POST"])
def item_create(request, list_id):
    todo_list = _get_accessible_list(request.user, list_id)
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

    if request.method == "DELETE":
        now = timezone.now()
        item.deleted_at = now
        item.save(update_fields=["deleted_at"])
        # Deleting a parent hides its subtasks too; restoring the parent restores them.
        item.subtasks.filter(deleted_at__isnull=True).update(deleted_at=now)
        _log(todo_list, request.user, "item.delete", f'deleted "{item.text}"')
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

    payload = {
        "item": _serialize_item(item, item.subtasks.filter(deleted_at__isnull=True)),
        "open_count": todo_list.open_items_count,
    }
    if next_item is not None:
        payload["next_item"] = _serialize_item(next_item)
    return JsonResponse(payload)


@login_required
@require_http_methods(["POST"])
def item_restore(request, item_id):
    """Restores a soft-deleted item (and any subtasks removed with it)."""
    item = _get_accessible_item(request.user, item_id, include_deleted=True)
    if item.deleted_at is not None:
        item.deleted_at = None
        item.save(update_fields=["deleted_at"])
        item.subtasks.filter(deleted_at__isnull=False).update(deleted_at=None)
        _log(item.todo_list, request.user, "item.restore", f'restored "{item.text}"')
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
    """Lists everything the user can restore: deleted lists and deleted items."""
    deleted_lists = TodoList.objects.filter(
        owner=request.user, deleted_at__isnull=False
    ).order_by("-deleted_at")
    deleted_items = (
        TodoItem.objects.filter(
            deleted_at__isnull=False, todo_list__deleted_at__isnull=True
        )
        .filter(
            Q(todo_list__owner=request.user) | Q(todo_list__shares__user=request.user)
        )
        .select_related("todo_list")
        .distinct()
        .order_by("-deleted_at")[:200]
    )

    return JsonResponse(
        {
            "lists": [
                {
                    "id": str(lst.id),
                    "title": lst.title,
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
                    "deleted_at": item.deleted_at.isoformat(),
                }
                for item in deleted_items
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
            Q(todo_list__owner=request.user) | Q(todo_list__shares__user=request.user),
            todo_list__deleted_at__isnull=True,
            deleted_at__isnull=True,
            text__icontains=query,
        )
        .select_related("todo_list")
        .distinct()
        .order_by("is_done", "priority", "-created_at")[:50]
    )

    results = []
    for item in items:
        results.append(
            {
                "list_id": str(item.todo_list_id),
                "list_title": item.todo_list.title,
                "item": _serialize_item(item),
            }
        )
    return JsonResponse({"results": results, "query": query})


def _export_item(item, subtasks):
    return {
        "text": item.text,
        "is_done": item.is_done,
        "due_date": item.due_date.isoformat() if item.due_date else None,
        "priority": item.priority,
        "recurrence": item.recurrence,
        "subtasks": [
            {
                "text": child.text,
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
    """Downloads every list the user owns as portable JSON."""
    lists = (
        TodoList.objects.filter(owner=request.user, deleted_at__isnull=True)
        .prefetch_related("items")
        .order_by("created_at")
    )
    payload = {
        "version": 1,
        "application": "Astute Todo-List",
        "exported_at": timezone.now().isoformat(),
        "lists": [],
    }
    for todo_list in lists:
        items, children = _active_items(todo_list)
        payload["lists"].append(
            {
                "title": todo_list.title,
                "items": [
                    _export_item(item, children.get(item.id, []))
                    for item in items
                    if item.parent_id is None
                ],
            }
        )
    response = JsonResponse(payload, json_dumps_params={"indent": 2})
    filename = f"todo-export-{timezone.localdate().isoformat()}.json"
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


@login_required
@require_http_methods(["POST"])
def import_data(request):
    """Imports lists/items from the JSON produced by export_data."""
    data, error = _json_body(request)
    if error:
        return error

    incoming_lists = data.get("lists")
    if not isinstance(incoming_lists, list) or not incoming_lists:
        return JsonResponse({"error": "No lists found in that file."}, status=400)
    if len(incoming_lists) > 200:
        return JsonResponse({"error": "Too many lists (maximum 200)."}, status=400)

    imported_lists = 0
    imported_items = 0

    with transaction.atomic():
        for raw_list in incoming_lists:
            if not isinstance(raw_list, dict):
                continue
            title = str(raw_list.get("title") or "").strip()[:150] or "Imported list"
            todo_list = TodoList.objects.create(title=title, owner=request.user)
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
                        due_date_val = date.fromisoformat(str(raw_item["due_date"]))
                    except ValueError:
                        due_date_val = None
                is_done = bool(raw_item.get("is_done"))
                parent = TodoItem.objects.create(
                    todo_list=todo_list,
                    text=text[:500],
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

    return JsonResponse(
        {"imported_lists": imported_lists, "imported_items": imported_items}
    )


@require_http_methods(["GET"])
def health(request):
    """
    Public liveness/readiness probe for Render and uptime monitors.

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
    call_command("send_due_reminders", days=1)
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
        "orientation": "portrait-primary",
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
