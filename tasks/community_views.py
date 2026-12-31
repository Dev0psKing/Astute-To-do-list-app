"""Gate 1 community endpoints: workspaces and board labels.

Kept in its own module so the main views file only gains small hook calls.
"""

import json
import re
import uuid

from allauth.account.models import EmailAddress
from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.db.models import F, Max, Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from .audit import record_audit
from .models import Board, Label, Workspace, WorkspaceMember
from .plans import (
    exceeds_limit,
    limit_reached,
    lock_plan_owner,
    plan_for,
    pro_required,
)
from .permissions import (
    ROLE_OWNER,
    board_role,
    can_manage_board_labels,
    can_manage_workspace,
    get_accessible_board,
)

User = get_user_model()

LABEL_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
MAX_LABEL_NAME = 50
DEFAULT_IMPORTED_WORKSPACE = "Imported"


def parse_uuid(value):
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


def json_body(request):
    try:
        data = json.loads(request.body or b"{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None, JsonResponse({"error": "Invalid JSON payload."}, status=400)
    if not isinstance(data, dict):
        return None, JsonResponse({"error": "Invalid JSON payload."}, status=400)
    return data, None


def bump_board_revision(board):
    Board.objects.filter(pk=board.pk).update(revision=F("revision") + 1)
    board.revision = (board.revision or 0) + 1


def display_name(user):
    return user.get_full_name().strip() or user.username or user.email


def find_user_by_email(email):
    """Finds an account only through an address verified by django-allauth."""
    address = (
        EmailAddress.objects.select_related("user")
        .filter(email__iexact=email, verified=True)
        .order_by("-primary", "id")
        .first()
    )
    return address.user if address is not None else None


def _workspace_default_name(user):
    base = user.email or user.username or "My"
    return f"{base}'s workspace"[:150]


def default_workspace_for(user):
    """Returns the user's oldest active owned workspace, creating one if needed."""
    workspace = (
        Workspace.objects.filter(owner=user, archived_at__isnull=True)
        .order_by("created_at")
        .first()
    )
    if workspace is None:
        workspace = Workspace.objects.create(
            name=_workspace_default_name(user), owner=user
        )
    WorkspaceMember.objects.get_or_create(
        workspace=workspace,
        user=user,
        defaults={"role": WorkspaceMember.ROLE_ADMIN},
    )
    return workspace


def get_or_create_workspace_by_name(user, raw_name):
    """Finds or creates a non-archived workspace owned by ``user`` by name."""
    name = (str(raw_name or "").strip() or DEFAULT_IMPORTED_WORKSPACE)[:150]
    workspace = (
        Workspace.objects.filter(
            owner=user, name__iexact=name, archived_at__isnull=True
        )
        .order_by("created_at")
        .first()
    )
    if workspace is None:
        workspace = Workspace.objects.create(name=name, owner=user)
    WorkspaceMember.objects.get_or_create(
        workspace=workspace,
        user=user,
        defaults={"role": WorkspaceMember.ROLE_ADMIN},
    )
    return workspace


def get_accessible_workspace(user, workspace_id):
    queryset = (
        Workspace.objects.select_related("owner")
        .filter(Q(owner=user) | Q(members__user=user), archived_at__isnull=True)
        .distinct()
    )
    return get_object_or_404(queryset, id=workspace_id)


def _workspace_member_payload(user, role):
    return {
        "id": user.id,
        "user_id": user.id,
        "email": user.email,
        "name": display_name(user),
        "role": role,
    }


def serialize_workspace(workspace, user):
    is_owner = workspace.owner_id == user.id
    if is_owner:
        role = ROLE_OWNER
    else:
        membership = workspace.members.filter(user=user).only("role").first()
        role = membership.role if membership else None
    members = [_workspace_member_payload(workspace.owner, ROLE_OWNER)]
    for member in workspace.members.select_related("user").order_by("created_at"):
        if member.user_id == workspace.owner_id:
            continue
        members.append(_workspace_member_payload(member.user, member.role))
    return {
        "id": str(workspace.id),
        "name": workspace.name,
        "role": role,
        "is_owner": is_owner,
        "boards_count": workspace.boards.filter(archived_at__isnull=True).count(),
        "members": members,
    }


def serialize_label(label, include_position=False):
    payload = {
        "id": str(label.id),
        "name": label.name,
        "color": label.color,
    }
    if include_position:
        payload["position"] = label.position
    return payload


def _validate_workspace_name(data):
    name = (data.get("name") or "").strip() if isinstance(data.get("name"), str) else ""
    if not name:
        return None, JsonResponse(
            {"error": "Workspace name cannot be empty."}, status=400
        )
    return name[:150], None


@login_required
@require_http_methods(["GET", "POST"])
def workspace_list_create(request):
    if request.method == "GET":
        workspaces = (
            Workspace.objects.filter(
                Q(owner=request.user) | Q(members__user=request.user),
                archived_at__isnull=True,
            )
            .select_related("owner")
            .distinct()
            .order_by("created_at")
        )
        return JsonResponse(
            {
                "workspaces": [
                    serialize_workspace(workspace, request.user)
                    for workspace in workspaces
                ]
            }
        )

    data, error = json_body(request)
    if error:
        return error
    name, error = _validate_workspace_name(data)
    if error:
        return error
    with transaction.atomic():
        lock_plan_owner(request.user)
        current_workspaces = Workspace.objects.filter(
            owner=request.user, archived_at__isnull=True
        ).count()
        if exceeds_limit(request.user, "workspaces", current_workspaces):
            return limit_reached(
                "workspaces",
                "Standard includes one active workspace. Upgrade to Pro to create more.",
            )
        workspace = Workspace.objects.create(name=name, owner=request.user)
        WorkspaceMember.objects.create(
            workspace=workspace,
            user=request.user,
            role=WorkspaceMember.ROLE_ADMIN,
        )
    record_audit(
        "workspace.create",
        actor=request.user,
        workspace=workspace,
        target_type="workspace",
        target_id=str(workspace.id),
        detail={"name": workspace.name},
    )
    return JsonResponse(
        {"workspace": serialize_workspace(workspace, request.user)}, status=201
    )


@login_required
@require_http_methods(["GET", "PATCH", "DELETE"])
def workspace_detail(request, workspace_id):
    workspace = get_accessible_workspace(request.user, workspace_id)

    if request.method == "GET":
        return JsonResponse(
            {"workspace": serialize_workspace(workspace, request.user)}
        )

    if request.method == "DELETE":
        if workspace.owner_id != request.user.id:
            return JsonResponse(
                {"error": "Only the workspace owner can archive it."}, status=403
            )
        now = timezone.now()
        with transaction.atomic():
            if workspace.archived_at is None:
                workspace.archived_at = now
                workspace.save(update_fields=["archived_at"])
            Board.objects.filter(
                workspace=workspace, archived_at__isnull=True
            ).update(
                archived_at=now,
                updated_at=now,
                revision=F("revision") + 1,
            )
        record_audit(
            "workspace.archive",
            actor=request.user,
            workspace=workspace,
            target_type="workspace",
            target_id=str(workspace.id),
            detail={"name": workspace.name},
        )
        return JsonResponse(
            {
                "archived": True,
                "type": "workspace",
                "id": str(workspace.id),
                "name": workspace.name,
            }
        )

    # PATCH: rename
    if not can_manage_workspace(request.user, workspace):
        return JsonResponse(
            {"error": "Only the workspace owner or an admin can do that."},
            status=403,
        )
    data, error = json_body(request)
    if error:
        return error
    name, error = _validate_workspace_name(data)
    if error:
        return error
    old_name = workspace.name
    workspace.name = name
    workspace.save(update_fields=["name"])
    record_audit(
        "workspace.update",
        actor=request.user,
        workspace=workspace,
        target_type="workspace",
        target_id=str(workspace.id),
        detail={"from": old_name, "to": name},
    )
    return JsonResponse({"workspace": serialize_workspace(workspace, request.user)})


@login_required
@require_http_methods(["POST"])
def workspace_members(request, workspace_id):
    workspace = get_accessible_workspace(request.user, workspace_id)
    if not can_manage_workspace(request.user, workspace):
        return JsonResponse(
            {"error": "Only the workspace owner or an admin can manage members."},
            status=403,
        )
    data, error = json_body(request)
    if error:
        return error
    email = (data.get("email") or "").strip().lower() if isinstance(data.get("email"), str) else ""
    if not email:
        return JsonResponse({"error": "Please enter an email address."}, status=400)
    role = (data.get("role") or WorkspaceMember.ROLE_MEMBER)
    if isinstance(role, str):
        role = role.strip().lower()
    if role not in {WorkspaceMember.ROLE_ADMIN, WorkspaceMember.ROLE_MEMBER}:
        return JsonResponse(
            {"error": "Role must be admin or member."}, status=400
        )
    target = find_user_by_email(email)
    if target is None:
        return JsonResponse(
            {"error": "No account found for that email address."}, status=404
        )
    if target.id == workspace.owner_id:
        return JsonResponse(
            {"error": "The workspace owner cannot be changed."}, status=400
        )
    if (
        target.id != workspace.owner_id
        and not WorkspaceMember.objects.filter(
            workspace=workspace, user=target
        ).exists()
        and plan_for(workspace.owner) != "pro"
    ):
        return pro_required(
            "Workspace members and roles are available on Pro."
        )
    WorkspaceMember.objects.update_or_create(
        workspace=workspace, user=target, defaults={"role": role}
    )
    record_audit(
        "workspace.member.add",
        actor=request.user,
        workspace=workspace,
        target_type="user",
        target_id=str(target.id),
        detail={"email": target.email, "role": role},
    )
    return JsonResponse({"workspace": serialize_workspace(workspace, request.user)})


@login_required
@require_http_methods(["PATCH", "DELETE"])
def workspace_member_detail(request, workspace_id, user_id):
    workspace = get_accessible_workspace(request.user, workspace_id)
    if not can_manage_workspace(request.user, workspace):
        return JsonResponse(
            {"error": "Only the workspace owner or an admin can manage members."},
            status=403,
        )
    if user_id == workspace.owner_id:
        return JsonResponse(
            {"error": "The workspace owner cannot be changed."}, status=400
        )
    membership = get_object_or_404(
        WorkspaceMember, workspace=workspace, user_id=user_id
    )
    if request.method == "DELETE":
        member_email = membership.user.email
        membership.delete()
        record_audit(
            "workspace.member.remove",
            actor=request.user,
            workspace=workspace,
            target_type="user",
            target_id=str(user_id),
            detail={"email": member_email},
        )
        return JsonResponse({"workspace": serialize_workspace(workspace, request.user)})

    data, error = json_body(request)
    if error:
        return error
    role = (data.get("role") or "")
    if isinstance(role, str):
        role = role.strip().lower()
    if role not in {WorkspaceMember.ROLE_ADMIN, WorkspaceMember.ROLE_MEMBER}:
        return JsonResponse(
            {"error": "Role must be admin or member."}, status=400
        )
    if membership.role != role:
        membership.role = role
        membership.save(update_fields=["role"])
        record_audit(
            "workspace.member.role",
            actor=request.user,
            workspace=workspace,
            target_type="user",
            target_id=str(user_id),
            detail={"email": membership.user.email, "role": role},
        )
    return JsonResponse({"workspace": serialize_workspace(workspace, request.user)})


# ---------------------------------------------------------------------------
# Labels
# ---------------------------------------------------------------------------


def _label_name_error(raw_name):
    if not isinstance(raw_name, str) or not raw_name.strip():
        return None, JsonResponse({"error": "Label name cannot be empty."}, status=400)
    name = raw_name.strip()
    if len(name) > MAX_LABEL_NAME:
        return None, JsonResponse(
            {"error": f"Label name can be at most {MAX_LABEL_NAME} characters."},
            status=400,
        )
    return name, None


def _label_color_error(raw_color):
    color = raw_color.strip() if isinstance(raw_color, str) else ""
    if not LABEL_COLOR_RE.match(color):
        return None, JsonResponse(
            {"error": "Label color must be a hex value like #e14b4f."}, status=400
        )
    return color, None


def _label_name_taken(board, name, exclude_label=None):
    queryset = Label.objects.filter(board=board, name__iexact=name)
    if exclude_label is not None:
        queryset = queryset.exclude(pk=exclude_label.pk)
    return queryset.exists()


def _label_manage_denied():
    return JsonResponse(
        {"error": "Only the board owner or an admin can manage labels."},
        status=403,
    )


@login_required
@require_http_methods(["GET", "POST"])
def board_labels(request, board_id):
    board = get_accessible_board(request.user, board_id)
    if request.method == "GET":
        labels = board.labels.order_by("position", "created_at")
        return JsonResponse(
            {"labels": [serialize_label(label, include_position=True) for label in labels]}
        )

    role = board_role(request.user, board)
    if not can_manage_board_labels(request.user, board, role):
        return _label_manage_denied()
    data, error = json_body(request)
    if error:
        return error
    name, error = _label_name_error(data.get("name"))
    if error:
        return error
    color, error = _label_color_error(data.get("color"))
    if error:
        return error
    if _label_name_taken(board, name):
        return JsonResponse(
            {"error": "A label with that name already exists on this board."},
            status=400,
        )
    position = None
    if data.get("position") is not None:
        try:
            position = int(data["position"])
        except (TypeError, ValueError):
            return JsonResponse({"error": "Position must be a number."}, status=400)
        if position < 0:
            return JsonResponse({"error": "Position cannot be negative."}, status=400)
    if position is None:
        aggregate = board.labels.aggregate(max_position=Max("position"))
        position = (aggregate["max_position"] if aggregate["max_position"] is not None else -1) + 1
    label = Label.objects.create(
        board=board,
        name=name,
        color=color,
        position=position,
        created_by=request.user,
    )
    bump_board_revision(board)
    record_audit(
        "label.create",
        actor=request.user,
        board=board,
        target_type="label",
        target_id=str(label.id),
        detail={"name": label.name, "color": label.color},
    )
    return JsonResponse(
        {"label": serialize_label(label, include_position=True)}, status=201
    )


@login_required
@require_http_methods(["PATCH", "DELETE"])
def label_detail(request, label_id):
    label = get_object_or_404(
        Label.objects.select_related("board", "board__workspace"), id=label_id
    )
    board = get_accessible_board(request.user, label.board_id)
    role = board_role(request.user, board)
    if not can_manage_board_labels(request.user, board, role):
        return _label_manage_denied()

    if request.method == "DELETE":
        deleted_id = str(label.id)
        label_name = label.name
        label.delete()
        bump_board_revision(board)
        record_audit(
            "label.delete",
            actor=request.user,
            board=board,
            target_type="label",
            target_id=deleted_id,
            detail={"name": label_name},
        )
        return JsonResponse(
            {"deleted": True, "type": "label", "id": deleted_id}
        )

    data, error = json_body(request)
    if error:
        return error
    if not any(key in data for key in ("name", "color", "position")):
        return JsonResponse({"error": "Nothing to update."}, status=400)
    if "name" in data:
        name, error = _label_name_error(data.get("name"))
        if error:
            return error
        if _label_name_taken(board, name, exclude_label=label):
            return JsonResponse(
                {"error": "A label with that name already exists on this board."},
                status=400,
            )
        label.name = name
    if "color" in data:
        color, error = _label_color_error(data.get("color"))
        if error:
            return error
        label.color = color
    if "position" in data:
        try:
            position = int(data["position"])
        except (TypeError, ValueError):
            return JsonResponse({"error": "Position must be a number."}, status=400)
        if position < 0:
            return JsonResponse({"error": "Position cannot be negative."}, status=400)
        label.position = position
    label.save()
    bump_board_revision(board)
    record_audit(
        "label.update",
        actor=request.user,
        board=board,
        target_type="label",
        target_id=str(label.id),
        detail={"name": label.name, "color": label.color},
    )
    return JsonResponse(
        {"label": serialize_label(label, include_position=True)}
    )
