# Create your views here.

import json
from datetime import date
from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.db.models import Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, render
from django.views.decorators.http import require_http_methods

from .models import ListShare, TodoItem, TodoList

User = get_user_model()


def _get_accessible_list(user, list_id, owner_only=False):
    """
    Fetches a TodoList only if the user owns it or it was shared with them.
    If owner_only=True, restricts access strictly to the creator of the list.
    """
    if owner_only:
        return get_object_or_404(TodoList, id=list_id, owner=user)
    return get_object_or_404(
        TodoList.objects.filter(Q(owner=user) | Q(shares__user=user)).distinct(),
        id=list_id,
    )


def _get_accessible_item(user, item_id):
    """
    Fetches a TodoItem only if its parent list is owned by or shared with the user.
    """
    return get_object_or_404(
        TodoItem.objects.filter(
            Q(todo_list__owner=user) | Q(todo_list__shares__user=user)
        ).distinct(),
        id=item_id,
    )


def _serialize_item(item):
    return {
        "id": str(item.id),
        "text": item.text,
        "is_done": item.is_done,
        "due_date": item.due_date.isoformat() if item.due_date else None,
        "is_overdue": item.is_overdue,
        "position": item.position,
    }


def _serialize_list(todo_list, current_user):
    items = list(todo_list.items.all())
    open_count = sum(1 for i in items if not i.is_done)
    return {
        "id": str(todo_list.id),
        "title": todo_list.title,
        "is_owner": todo_list.owner_id == current_user.id,
        "owner_email": todo_list.owner.email,
        "shared_with": [share.user.email for share in todo_list.shares.select_related("user")],
        "open_count": open_count,
        "items": [_serialize_item(i) for i in items],
    }


@login_required
def dashboard(request):
    """Renders the main single-page To-Do workspace for authenticated users."""
    return render(request, "tasks/dashboard.html")


@login_required
@require_http_methods(["GET", "POST"])
def list_create_or_get(request):
    if request.method == "GET":
        lists = (
            TodoList.objects.filter(Q(owner=request.user) | Q(shares__user=request.user))
            .prefetch_related("items", "shares__user")
            .select_related("owner")
            .distinct()
        )
        return JsonResponse({"lists": [_serialize_list(lst, request.user) for lst in lists]})

    # POST: Create a new list
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload."}, status=400)

    title = (data.get("title") or "").strip()
    if not title:
        return JsonResponse({"error": "List name cannot be empty."}, status=400)

    todo_list = TodoList.objects.create(title=title[:150], owner=request.user)
    return JsonResponse({"list": _serialize_list(todo_list, request.user)}, status=201)


@login_required
@require_http_methods(["PATCH", "DELETE"])
def list_detail_update_delete(request, list_id):
    if request.method == "DELETE":
        # Only the list owner can delete the list
        todo_list = _get_accessible_list(request.user, list_id, owner_only=True)
        todo_list.delete()
        return JsonResponse({"deleted": True})

    # PATCH: Rename the list
    todo_list = _get_accessible_list(request.user, list_id)
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload."}, status=400)

    title = (data.get("title") or "").strip()
    if not title:
        return JsonResponse({"error": "List name cannot be empty."}, status=400)

    todo_list.title = title[:150]
    todo_list.save(update_fields=["title"])
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["POST"])
def list_share(request, list_id):
    """Shares a list with another registered user by email (owner only)."""
    todo_list = _get_accessible_list(request.user, list_id, owner_only=True)
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload."}, status=400)

    email = (data.get("email") or "").strip().lower()
    if not email:
        return JsonResponse({"error": "Please enter an email address."}, status=400)
    if email == request.user.email.lower():
        return JsonResponse({"error": "You already own this list."}, status=400)

    target_user = User.objects.filter(email__iexact=email).first()
    if not target_user:
        return JsonResponse({"error": "No user found with that email address."}, status=404)

    ListShare.objects.get_or_create(todo_list=todo_list, user=target_user)
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["POST"])
def item_create(request, list_id):
    todo_list = _get_accessible_list(request.user, list_id)
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload."}, status=400)

    text = (data.get("text") or "").strip()
    if not text:
        return JsonResponse({"error": "Task text cannot be empty."}, status=400)

    due_date_str = data.get("due_date")
    due_date_val = None
    if due_date_str:
        try:
            due_date_val = date.fromisoformat(due_date_str)
        except ValueError:
            return JsonResponse({"error": "Invalid due date format."}, status=400)

    next_pos = todo_list.items.filter(is_done=False).count()
    item = TodoItem.objects.create(
        todo_list=todo_list,
        text=text[:500],
        due_date=due_date_val,
        position=next_pos,
    )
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
        item.delete()
        return JsonResponse({"deleted": True, "open_count": todo_list.open_items_count})

    # PATCH: Edit text, toggle is_done, or update due_date
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload."}, status=400)

    if "text" in data:
        new_text = (data["text"] or "").strip()
        if not new_text:
            return JsonResponse({"error": "Task text cannot be empty."}, status=400)
        item.text = new_text[:500]

    if "is_done" in data:
        item.is_done = bool(data["is_done"])

    if "due_date" in data:
        if data["due_date"] in (None, ""):
            item.due_date = None
        else:
            try:
                item.due_date = date.fromisoformat(data["due_date"])
            except ValueError:
                return JsonResponse({"error": "Invalid due date format."}, status=400)

    item.save()
    return JsonResponse(
        {
            "item": _serialize_item(item),
            "open_count": todo_list.open_items_count,
        }
    )


@login_required
@require_http_methods(["POST"])
def clear_completed(request, list_id):
    """Deletes all completed (is_done=True) items in the specified list."""
    todo_list = _get_accessible_list(request.user, list_id)
    todo_list.items.filter(is_done=True).delete()
    return JsonResponse({"list": _serialize_list(todo_list, request.user)})


@login_required
@require_http_methods(["POST"])
def reorder_items(request, list_id):
    """Persists drag-and-drop item order via an ordered array of item UUIDs."""
    todo_list = _get_accessible_list(request.user, list_id)
    try:
        data = json.loads(request.body)
        ordered_ids = data.get("ordered_ids", [])
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload."}, status=400)

    with transaction.atomic():
        for index, item_id in enumerate(ordered_ids):
            TodoItem.objects.filter(id=item_id, todo_list=todo_list).update(position=index)

    return JsonResponse({"reordered": True})