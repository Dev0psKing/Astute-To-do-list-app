"""Gate 3 endpoints: board templates, calendar agenda, ownership transfer."""

import re
import uuid
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.db.models import Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from .audit import record_audit
from .community_views import (
    bump_board_revision,
    display_name,
    find_user_by_email,
    get_accessible_workspace,
    json_body,
)
from .events import notify_transfer
from .features import feature_required
from .models import (
    Board,
    BoardMember,
    BoardTemplate,
    CardLabel,
    Label,
    TodoItem,
    TodoList,
    Workspace,
    normalize_accent_color,
)
from .plans import (
    exceeds_limit,
    is_pro,
    limit_reached,
    lock_plan_owner,
    pro_required,
)
from .permissions import (
    BOARD_MANAGER_ROLES,
    ROLE_ADMIN,
    ROLE_OWNER,
    WORKSPACE_ROLE_ADMIN,
    can_manage_board_lists,
    can_manage_template,
    can_manage_workspace,
    can_transfer_board,
    can_view_board_audit,
    get_accessible_board,
    get_accessible_item,
    resolve_board_role,
    workspace_visible_board_q,
)

User = get_user_model()

MAX_TEMPLATE_LISTS = 100
MAX_TEMPLATE_ITEMS_PER_LIST = 500
MAX_CALENDAR_RANGE_DAYS = 366
HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
VALID_PRIORITIES = {1, 2, 3}
VALID_RECURRENCES = {"none", "daily", "weekly", "monthly"}

SYSTEM_TEMPLATES = [
    {
        "name": "Simple project",
        "description": "A light three-column board for small projects and personal tasks.",
        "structure": {
            "labels": [
                {"name": "Priority", "color": "#e14b4f"},
                {"name": "Waiting", "color": "#f2b50d"},
            ],
            "lists": [
                {"title": "To do", "items": []},
                {"title": "Doing", "items": []},
                {"title": "Done", "items": []},
            ],
        },
    },
    {
        "name": "Weekly team check-in",
        "description": "Plan the week, track blockers and close out action items together.",
        "structure": {
            "labels": [
                {"name": "This week", "color": "#2f80ed"},
                {"name": "Blocked", "color": "#e14b4f"},
            ],
            "lists": [
                {
                    "title": "To do",
                    "items": [
                        {
                            "text": "Review last week's action items",
                            "priority": 2,
                            "due_offset_days": 0,
                            "labels": ["This week"],
                        },
                        {
                            "text": "Add this week's priorities",
                            "priority": 1,
                            "due_offset_days": 0,
                            "labels": ["This week"],
                        },
                    ],
                },
                {
                    "title": "In progress",
                    "items": [
                        {
                            "text": "Follow up on open decisions",
                            "priority": 2,
                            "labels": [],
                        }
                    ],
                },
                {"title": "Done", "items": []},
            ],
        },
    },
    {
        "name": "Community event planning",
        "description": "Organise an event from first idea through volunteer tasks and wrap-up.",
        "structure": {
            "labels": [
                {"name": "Logistics", "color": "#27ae60"},
                {"name": "People", "color": "#9b51e0"},
                {"name": "Urgent", "color": "#e14b4f"},
            ],
            "lists": [
                {"title": "Ideas", "items": []},
                {
                    "title": "Planning",
                    "items": [
                        {
                            "text": "Confirm date, venue and budget",
                            "priority": 1,
                            "due_offset_days": 7,
                            "labels": ["Logistics", "Urgent"],
                        },
                        {
                            "text": "Recruit volunteers",
                            "priority": 2,
                            "due_offset_days": 14,
                            "labels": ["People"],
                        },
                    ],
                },
                {"title": "Day of event", "items": []},
                {"title": "Wrap-up", "items": []},
            ],
        },
    },
]


def _template_accessible_q(user):
    return (
        Q(is_system=True)
        | Q(created_by=user)
        | Q(workspace__owner=user)
        | Q(workspace__members__user=user)
    )


def ensure_system_templates():
    """Lazily seeds read-only built-in templates so migrations stay schema-only."""
    existing_names = set(
        BoardTemplate.objects.filter(is_system=True).values_list("name", flat=True)
    )
    for item in SYSTEM_TEMPLATES:
        if item["name"] in existing_names:
            continue
        BoardTemplate.objects.get_or_create(
            is_system=True,
            name=item["name"],
            defaults={
                "description": item["description"],
                "structure": item["structure"],
                "workspace": None,
                "created_by": None,
            },
        )


def _serialize_template(template, user=None):
    return {
        "id": str(template.id),
        "name": template.name,
        "description": template.description,
        "structure": template.structure or {},
        "is_system": template.is_system,
        "workspace": (
            {"id": str(template.workspace.id), "name": template.workspace.name}
            if template.workspace_id and template.workspace is not None
            else None
        ),
        "created_at": template.created_at.isoformat(),
        "can_delete": can_manage_template(user, template) if user is not None else False,
    }


def _clean_structure(raw):
    """Validates and normalizes a template structure payload."""
    if not isinstance(raw, dict):
        return None, "Template structure must be an object."
    raw_labels = raw.get("labels", [])
    raw_lists = raw.get("lists", [])
    if not isinstance(raw_labels, list) or not isinstance(raw_lists, list):
        return None, "Template labels and lists must be arrays."
    if len(raw_labels) > 100:
        return None, "A template can define at most 100 labels."
    if len(raw_lists) > MAX_TEMPLATE_LISTS:
        return None, f"A template can define at most {MAX_TEMPLATE_LISTS} lists."
    board_color = normalize_accent_color(raw.get("color", ""))
    if board_color is None:
        return None, "Board colors must be hex values like #E45858."

    labels = []
    label_names = set()
    for raw_label in raw_labels:
        if not isinstance(raw_label, dict):
            return None, "Each label must be an object."
        name = raw_label.get("name")
        if not isinstance(name, str) or not name.strip():
            return None, "Label names cannot be empty."
        name = name.strip()[:50]
        color = raw_label.get("color") or "#f2b50d"
        if not isinstance(color, str) or not HEX_COLOR_RE.match(color.strip()):
            return None, "Label colors must be hex values like #e14b4f."
        color = color.strip()
        key = name.lower()
        if key in label_names:
            continue
        label_names.add(key)
        labels.append({"name": name, "color": color})

    lists = []
    for raw_list in raw_lists:
        if not isinstance(raw_list, dict):
            return None, "Each list must be an object."
        title = raw_list.get("title")
        if not isinstance(title, str) or not title.strip():
            return None, "List titles cannot be empty."
        title = title.strip()[:150]
        list_color = normalize_accent_color(raw_list.get("color", ""))
        if list_color is None:
            return None, "List colors must be hex values like #E45858."
        raw_items = raw_list.get("items", [])
        if not isinstance(raw_items, list):
            return None, "List items must be an array."
        if len(raw_items) > MAX_TEMPLATE_ITEMS_PER_LIST:
            return None, "A template list has too many items."
        items = []
        for raw_item in raw_items:
            if not isinstance(raw_item, dict):
                return None, "Each item must be an object."
            text = raw_item.get("text")
            if not isinstance(text, str) or not text.strip():
                return None, "Item text cannot be empty."
            notes = raw_item.get("notes") or ""
            if not isinstance(notes, str):
                return None, "Item notes must be plain text."
            try:
                priority = int(raw_item.get("priority", 2))
            except (TypeError, ValueError):
                priority = 2
            if priority not in VALID_PRIORITIES:
                priority = 2
            recurrence = raw_item.get("recurrence") or "none"
            if recurrence not in VALID_RECURRENCES:
                recurrence = "none"
            item_color = normalize_accent_color(raw_item.get("color", ""))
            if item_color is None:
                return None, "Task colors must be hex values like #E45858."
            offset = raw_item.get("due_offset_days")
            if offset is not None:
                try:
                    offset = int(offset)
                except (TypeError, ValueError):
                    return None, "Due offsets must be whole days."
                if offset < -365 or offset > 3650:
                    return None, "Due offsets must be between -365 and 3650 days."
            item_labels = raw_item.get("labels") or []
            if not isinstance(item_labels, list):
                return None, "Item labels must be an array."
            clean_item_labels = []
            for label_name in item_labels:
                if isinstance(label_name, str) and label_name.strip().lower() in label_names:
                    clean_item_labels.append(label_name.strip()[:50])
            items.append(
                {
                    "text": text.strip()[:500],
                    "notes": notes[:10000],
                    "priority": priority,
                    "recurrence": recurrence,
                    "color": item_color,
                    "due_offset_days": offset,
                    "labels": clean_item_labels,
                }
            )
        lists.append({"title": title, "color": list_color, "items": items})
    return {"labels": labels, "lists": lists, "color": board_color}, None


def snapshot_board(board):
    """Captures a board's labels, lists and cards as a reusable structure."""
    today = timezone.localdate()
    labels = list(board.labels.order_by("position", "created_at"))
    label_by_id = {label.id: label for label in labels}
    lists = []
    for todo_list in board.lists.filter(deleted_at__isnull=True).order_by("created_at"):
        items = []
        for item in (
            TodoItem.objects.filter(
                todo_list=todo_list, parent__isnull=True, deleted_at__isnull=True
            )
            .prefetch_related("label_links__label")
            .order_by("position", "created_at")
        ):
            offset = None
            if item.due_date is not None:
                offset = (item.due_date - today).days
                offset = max(-365, min(offset, 3650))
            item_labels = []
            for link in item.label_links.all():
                label = label_by_id.get(link.label_id) or link.label
                item_labels.append(label.name)
            items.append(
                {
                    "text": item.text,
                    "notes": item.notes,
                    "priority": item.priority,
                    "recurrence": item.recurrence,
                    "color": item.color or "",
                    "due_offset_days": offset,
                    "labels": item_labels,
                }
            )
        lists.append(
            {"title": todo_list.title, "color": todo_list.color or "", "items": items}
        )
    return {
        "labels": [{"name": label.name, "color": label.color} for label in labels],
        "lists": lists,
        "color": board.color or "",
    }


def _apply_structure(board, structure, actor):
    """Adds labels, lists and cards from a validated structure to a board."""
    labels_by_name = {
        label.name.lower(): label for label in board.labels.all()
    }
    created_labels = 0
    for label_data in structure.get("labels", []):
        key = label_data["name"].lower()
        if key in labels_by_name:
            continue
        label = Label.objects.create(
            board=board,
            name=label_data["name"],
            color=label_data["color"],
            position=board.labels.count(),
            created_by=actor,
        )
        labels_by_name[key] = label
        created_labels += 1

    lists_created = 0
    items_created = 0
    today = timezone.localdate()
    for list_data in structure.get("lists", []):
        list_color = normalize_accent_color(list_data.get("color", "")) or ""
        todo_list = TodoList.objects.create(
            title=list_data["title"],
            board=board,
            owner=board.owner,
            color=list_color,
        )
        lists_created += 1
        for position, item_data in enumerate(list_data.get("items", [])):
            offset = item_data.get("due_offset_days")
            due_date = today + timedelta(days=offset) if offset is not None else None
            item = TodoItem.objects.create(
                todo_list=todo_list,
                created_by=actor,
                text=item_data["text"][:500],
                notes=item_data.get("notes", "")[:10000],
                due_date=due_date,
                position=position,
                priority=item_data.get("priority", 2),
                recurrence=item_data.get("recurrence", "none"),
                color=normalize_accent_color(item_data.get("color", "")) or "",
            )
            items_created += 1
            for label_name in item_data.get("labels", []):
                label = labels_by_name.get(label_name.lower())
                if label is not None:
                    CardLabel.objects.get_or_create(item=item, label=label)
    return created_labels, lists_created, items_created


def _serialize_board_light(board, user, role=None):
    from .views import _serialize_board

    return _serialize_board(board, user, role)


@feature_required("FEATURE_TEMPLATES")
@login_required
@require_http_methods(["GET", "POST"])
def template_list_create(request):
    if request.method == "GET":
        ensure_system_templates()
        workspace_filter = request.GET.get("workspace")
        queryset = (
            BoardTemplate.objects.filter(_template_accessible_q(request.user))
            .select_related("workspace")
            .distinct()
        )
        if workspace_filter:
            if not _is_uuid(workspace_filter):
                return JsonResponse({"error": "Invalid workspace id."}, status=400)
            workspace_uuid = uuid.UUID(str(workspace_filter))
            workspace = get_accessible_workspace(request.user, workspace_uuid)
            queryset = queryset.filter(
                Q(is_system=True) | Q(workspace=workspace)
            )
        return JsonResponse(
            {
                "templates": [
                    _serialize_template(template, request.user)
                    for template in queryset
                ]
            }
        )

    data, error = json_body(request)
    if error:
        return error
    name = data.get("name")
    if not isinstance(name, str) or not name.strip():
        return JsonResponse({"error": "Template name cannot be empty."}, status=400)
    name = name.strip()[:150]
    description = data.get("description") or ""
    if not isinstance(description, str):
        return JsonResponse({"error": "Description must be plain text."}, status=400)
    description = description.strip()[:300]

    board = None
    structure = None
    workspace = None
    if data.get("board_id"):
        board = get_accessible_board(request.user, data["board_id"])
        role = resolve_board_role(request.user, board)
        if not can_manage_board_lists(request.user, board, role):
            return JsonResponse(
                {"error": "Only the board owner or an admin can save a board as a template."},
                status=403,
            )
        structure = snapshot_board(board)
        workspace = board.workspace
    else:
        structure, structure_error = _clean_structure(data.get("structure"))
        if structure_error:
            return JsonResponse({"error": structure_error}, status=400)

    workspace_id = data.get("workspace")
    if workspace_id not in (None, ""):
        if not _is_uuid(workspace_id):
            return JsonResponse({"error": "Invalid workspace id."}, status=400)
        workspace_uuid = uuid.UUID(str(workspace_id))
        workspace = get_accessible_workspace(request.user, workspace_uuid)
        if not can_manage_workspace(request.user, workspace):
            return JsonResponse(
                {"error": "Only the workspace owner or an admin can add workspace templates."},
                status=403,
            )
    elif workspace is not None and not can_manage_workspace(request.user, workspace):
        workspace = None

    with transaction.atomic():
        lock_plan_owner(request.user)
        saved_template_count = BoardTemplate.objects.filter(
            created_by=request.user, is_system=False
        ).count()
        if exceeds_limit(request.user, "saved_templates", saved_template_count):
            return limit_reached(
                "saved_templates",
                "Standard includes three saved board templates. Delete one or upgrade to Pro.",
            )
        template = BoardTemplate.objects.create(
            workspace=workspace,
            name=name,
            description=description,
            structure=structure,
            is_system=False,
            created_by=request.user,
        )
    record_audit(
        "template.create",
        actor=request.user,
        board=board,
        workspace=workspace,
        target_type="template",
        target_id=str(template.id),
        detail={"name": template.name},
    )
    return JsonResponse(
        {"template": _serialize_template(template, request.user)}, status=201
    )


def _is_uuid(value):
    try:
        uuid.UUID(str(value))
        return True
    except (ValueError, TypeError, AttributeError):
        return False


@feature_required("FEATURE_TEMPLATES")
@login_required
@require_http_methods(["POST"])
def template_apply(request, template_id):
    ensure_system_templates()
    template = get_object_or_404(
        BoardTemplate.objects.filter(_template_accessible_q(request.user))
        .select_related("workspace")
        .distinct(),
        id=template_id,
    )
    data, error = json_body(request)
    if error:
        return error
    structure, structure_error = _clean_structure(template.structure)
    if structure_error:
        return JsonResponse({"error": structure_error}, status=400)

    created = False
    board_id = data.get("board_id")
    if board_id:
        board = get_accessible_board(request.user, board_id)
        role = resolve_board_role(request.user, board)
        if not can_manage_board_lists(request.user, board, role):
            return JsonResponse(
                {"error": "Only the board owner or an admin can apply a template."},
                status=403,
            )
    else:
        raw_name = data.get("name")
        board_name = (
            raw_name.strip()[:150]
            if isinstance(raw_name, str) and raw_name.strip()
            else template.name
        )
        workspace = None
        workspace_id = data.get("workspace")
        if workspace_id not in (None, ""):
            if not _is_uuid(workspace_id):
                return JsonResponse({"error": "Invalid workspace id."}, status=400)
            workspace = get_accessible_workspace(request.user, workspace_id)
        visibility = data.get("visibility") or Board.VISIBILITY_PRIVATE
        if visibility not in {Board.VISIBILITY_PRIVATE, Board.VISIBILITY_WORKSPACE}:
            return JsonResponse(
                {"error": "Visibility must be private or workspace."}, status=400
            )
        with transaction.atomic():
            lock_plan_owner(request.user)
            active_board_count = Board.objects.filter(
                owner=request.user, archived_at__isnull=True
            ).count()
            if exceeds_limit(request.user, "boards", active_board_count):
                return limit_reached(
                    "boards",
                    "Standard includes up to 10 active boards. Upgrade to Pro or archive a board first.",
                )
            board = Board.objects.create(
                name=board_name,
                owner=request.user,
                workspace=workspace,
                visibility=visibility,
                color=normalize_accent_color(structure.get("color", "")) or "",
            )
            created = True
        role = ROLE_OWNER

    with transaction.atomic():
        labels_created, lists_created, items_created = _apply_structure(
            board, structure, request.user
        )
    bump_board_revision(board)
    record_audit(
        "template.apply",
        actor=request.user,
        board=board,
        workspace=board.workspace,
        target_type="template",
        target_id=str(template.id),
        detail={
            "name": template.name,
            "created_board": created,
            "lists_created": lists_created,
            "items_created": items_created,
        },
    )
    board = Board.objects.select_related("owner", "workspace").get(pk=board.pk)
    return JsonResponse(
        {
            "template": _serialize_template(template, request.user),
            "board": _serialize_board_light(board, request.user, role),
            "created": created,
            "applied": {
                "labels_created": labels_created,
                "lists_created": lists_created,
                "items_created": items_created,
            },
        },
        status=201 if created else 200,
    )


@feature_required("FEATURE_TEMPLATES")
@login_required
@require_http_methods(["DELETE"])
def template_detail(request, template_id):
    template = get_object_or_404(
        BoardTemplate.objects.select_related("workspace"), id=template_id
    )
    if template.is_system:
        return JsonResponse(
            {"error": "Built-in templates cannot be deleted."}, status=403
        )
    if template.workspace_id:
        if not template.workspace.members.filter(user=request.user).exists() and template.workspace.owner_id != request.user.id:
            return JsonResponse({"error": "Template not found."}, status=404)
    elif template.created_by_id != request.user.id:
        return JsonResponse({"error": "Template not found."}, status=404)
    if not can_manage_template(request.user, template):
        return JsonResponse(
            {"error": "Only the template owner or a workspace admin can delete it."},
            status=403,
        )
    deleted_id = str(template.id)
    name = template.name
    workspace = template.workspace
    template.delete()
    record_audit(
        "template.delete",
        actor=request.user,
        workspace=workspace,
        target_type="template",
        target_id=deleted_id,
        detail={"name": name},
    )
    return JsonResponse({"deleted": True, "type": "template", "id": deleted_id})


# ---------------------------------------------------------------------------
# Calendar / agenda
# ---------------------------------------------------------------------------


def _calendar_payload(item, user):
    board = item.todo_list.board
    return {
        "id": str(item.id),
        "text": item.text,
        "is_done": item.is_done,
        "is_overdue": item.is_overdue,
        "due_date": item.due_date.isoformat() if item.due_date else None,
        "priority": item.priority,
        "priority_label": item.priority_label,
        "board": {"id": str(board.id), "name": board.name},
        "list": {"id": str(item.todo_list.id), "title": item.todo_list.title},
        "labels": [
            {"id": str(label.id), "name": label.name, "color": label.color}
            for label in (
                link.label for link in item.label_links.all()
            )
        ],
    }


@feature_required("FEATURE_CALENDAR")
@login_required
@require_http_methods(["GET"])
def calendar_view(request):
    today = timezone.localdate()
    start_raw = request.GET.get("start")
    end_raw = request.GET.get("end")
    try:
        start = date.fromisoformat(start_raw) if start_raw else today
        end = date.fromisoformat(end_raw) if end_raw else today + timedelta(days=30)
    except (ValueError, TypeError):
        return JsonResponse(
            {"error": "Dates must use YYYY-MM-DD format."}, status=400
        )
    if end < start:
        return JsonResponse(
            {"error": "End date must be on or after start date."}, status=400
        )
    if (end - start).days > MAX_CALENDAR_RANGE_DAYS:
        return JsonResponse(
            {"error": f"Calendar range cannot exceed {MAX_CALENDAR_RANGE_DAYS} days."},
            status=400,
        )

    queryset = (
        TodoItem.objects.filter(
            due_date__gte=start,
            due_date__lte=end,
            deleted_at__isnull=True,
            todo_list__deleted_at__isnull=True,
            todo_list__board__archived_at__isnull=True,
        )
        .filter(
            Q(todo_list__board__owner=request.user)
            | Q(todo_list__board__members__user=request.user)
            | workspace_visible_board_q(request.user, "todo_list__board__")
            | Q(todo_list__shares__user=request.user)
        )
        .select_related("todo_list", "todo_list__board")
        .prefetch_related("label_links__label")
        .distinct()
        .order_by("due_date", "priority", "position", "created_at")
    )
    return JsonResponse(
        {
            "start": start.isoformat(),
            "end": end.isoformat(),
            "items": [_calendar_payload(item, request.user) for item in queryset],
        }
    )


# ---------------------------------------------------------------------------
# Ownership transfer
# ---------------------------------------------------------------------------


@feature_required("FEATURE_TRANSFER")
@login_required
@require_http_methods(["POST"])
def board_transfer(request, board_id):
    board = get_accessible_board(request.user, board_id)
    if not can_transfer_board(request.user, board):
        return JsonResponse(
            {"error": "Only the current board owner can transfer ownership."},
            status=403,
        )
    data, error = json_body(request)
    if error:
        return error
    email = data.get("email")
    if not isinstance(email, str) or not email.strip():
        return JsonResponse({"error": "Please enter an email address."}, status=400)
    email = email.strip().lower()
    if not is_pro(board.owner):
        return pro_required("Board ownership transfer is available on Pro.")
    target = find_user_by_email(email)
    if target is None:
        return JsonResponse(
            {"error": "No account found for that email address."}, status=404
        )
    if target.id == request.user.id:
        return JsonResponse(
            {"error": "You already own this board."}, status=400
        )

    previous_owner = request.user
    with transaction.atomic():
        Board.objects.filter(pk=board.pk).update(owner=target)
        BoardMember.objects.filter(board=board, user=target).delete()
        membership, created = BoardMember.objects.get_or_create(
            board=board,
            user=previous_owner,
            defaults={"role": BoardMember.ROLE_ADMIN},
        )
        if not created and membership.role != BoardMember.ROLE_ADMIN:
            membership.role = BoardMember.ROLE_ADMIN
            membership.save(update_fields=["role"])
        bump_board_revision(board)
        record_audit(
            "board.transfer",
            actor=previous_owner,
            board=board,
            target_type="board",
            target_id=str(board.id),
            detail={
                "from": previous_owner.email,
                "to": target.email,
            },
        )
        board = Board.objects.select_related("owner", "workspace").get(pk=board.pk)
        notify_transfer(board, target, previous_owner)

    return JsonResponse(
        {
            "transferred": True,
            "board": _serialize_board_light(board, request.user, ROLE_ADMIN),
            "new_owner": {
                "id": target.id,
                "name": display_name(target),
                "email": target.email,
            },
        }
    )
