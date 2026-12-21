"""Per-user pin slice endpoints (Phase 2 Layer 1).

Pins are personal view state: they live outside the shared board payload,
never bump Board.revision, and are keyed by user (board owners have no
BoardMember row). Access reuses the frozen permission helpers on every
request; a revoked user gets 404 and must purge local markers.
"""

import json
import uuid

from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from . import permissions
from .models import BoardPinVersion, ItemPin, TodoItem


def pin_version_for(user, board):
    """The caller's pin version for a board (0 when never pinned). Read-only:
    never creates a row on the sync hot path."""
    if user is None or not getattr(user, "id", None):
        return 0
    row = BoardPinVersion.objects.filter(user=user, board=board).first()
    return row.version if row else 0


def _visible_lists(user, board):
    """Lists whose items the user may see, honouring guest list-scoping."""
    role = permissions.resolve_board_role(user, board)
    lists = board.lists.filter(deleted_at__isnull=True)
    if role == permissions.ROLE_GUEST:
        lists = lists.filter(shares__user=user)
    return lists


def _visible_items(user, board):
    return TodoItem.objects.filter(
        todo_list__in=_visible_lists(user, board),
        deleted_at__isnull=True,
    )


def _pin_ids_for(user, board):
    ids = (
        ItemPin.objects.filter(user=user, board=board)
        .exclude(item__deleted_at__isnull=False)
        .filter(item__in=_visible_items(user, board))
        .values_list("item_id", flat=True)
    )
    return [str(item_id) for item_id in ids]


@login_required
@require_http_methods(["GET", "POST"])
def pin_slice(request, board_id):
    board = permissions.get_accessible_board(request.user, board_id)

    if request.method == "GET":
        return JsonResponse(
            {
                "pins": _pin_ids_for(request.user, board),
                "pin_version": pin_version_for(request.user, board),
            }
        )

    try:
        payload = json.loads(request.body.decode("utf-8") or "{}")
    except ValueError:
        return JsonResponse({"error": "Invalid JSON."}, status=400)
    if not isinstance(payload, dict) or "pinned" not in payload:
        return JsonResponse({"error": "pinned is required."}, status=400)
    pinned = payload["pinned"]
    if not isinstance(pinned, bool):
        return JsonResponse({"error": "pinned must be true or false."}, status=400)
    try:
        item_id = uuid.UUID(str(payload.get("item_id", "")))
    except (TypeError, ValueError):
        return JsonResponse({"error": "Invalid item id."}, status=400)

    item = _visible_items(request.user, board).filter(id=item_id).first()
    if item is None:
        return JsonResponse({"error": "Item is not on this board."}, status=404)

    with transaction.atomic():
        counter, _created = BoardPinVersion.objects.select_for_update().get_or_create(
            user=request.user, board=board
        )
        existing = ItemPin.objects.filter(user=request.user, item=item).first()
        changed = (existing is not None) != pinned
        if changed:
            if pinned:
                ItemPin.objects.create(user=request.user, item=item, board=board)
            else:
                existing.delete()
            counter.version += 1
            counter.save(update_fields=["version", "updated_at"])
        version = counter.version

    return JsonResponse(
        {
            "pins": _pin_ids_for(request.user, board),
            "pin_version": version,
            "changed": changed,
        }
    )
