"""First-run onboarding: starter board, tour state and the onboarding API."""

import logging

from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from .community_views import default_workspace_for, json_body
from .models import Board, TodoItem, TodoList, UserOnboarding

logger = logging.getLogger(__name__)

STARTER_BOARD_NAME = "Getting started"
STARTER_LISTS = (
    (
        "To do",
        (
            (
                "Tap me to edit",
                "Open this card to change the title, add a due date, or write notes.",
                TodoItem.PRIORITY_HIGH,
            ),
            (
                "Move me to Done",
                "Tap the circle to finish, or drag this card into Done.",
                TodoItem.PRIORITY_MEDIUM,
            ),
        ),
    ),
    (
        "Doing",
        (
            (
                "Add your own task",
                "Use the + button whenever you have something real to track.",
                TodoItem.PRIORITY_MEDIUM,
            ),
        ),
    ),
    ("Done", ()),
)


def _create_starter_board(user):
    workspace = default_workspace_for(user)
    board = Board.objects.create(
        name=STARTER_BOARD_NAME,
        owner=user,
        workspace=workspace,
    )
    for list_title, cards in STARTER_LISTS:
        todo_list = TodoList.objects.create(
            title=list_title, board=board, owner=user
        )
        for position, (text, notes, priority) in enumerate(cards):
            TodoItem.objects.create(
                todo_list=todo_list,
                created_by=user,
                text=text,
                notes=notes,
                priority=priority,
                position=position,
            )
    return board


def provision_new_user(user):
    """Creates the onboarding row and, once, a starter board for a new user.

    Idempotent: skips board creation when the user already has a starter
    board recorded or already owns any board. Safe to call more than once.
    """
    onboarding, _ = UserOnboarding.objects.get_or_create(
        user=user,
        defaults={
            "starter_board_created": False,
            "tour_completed": False,
        },
    )
    if onboarding.starter_board_created:
        return onboarding
    with transaction.atomic():
        get_user_model().objects.select_for_update().get(pk=user.pk)
        if not Board.objects.filter(owner=user).exists():
            _create_starter_board(user)
        onboarding.starter_board_created = True
        onboarding.save(update_fields=["starter_board_created", "updated_at"])
    return onboarding


def onboarding_state_for(user):
    """Returns flags; legacy users get the tour but no sample board."""
    onboarding = (
        UserOnboarding.objects.filter(user=user)
        .only("starter_board_created", "tour_completed")
        .first()
    )
    if onboarding is None:
        return {"starter_board_created": True, "tour_completed": False}
    return {
        "starter_board_created": onboarding.starter_board_created,
        "tour_completed": onboarding.tour_completed,
    }


def _serialize_onboarding(state):
    return {
        "onboarding": state,
        "show_tour": not state["tour_completed"],
    }


@login_required
@require_http_methods(["GET", "PATCH"])
def my_onboarding(request):
    if request.method == "GET":
        return JsonResponse(
            _serialize_onboarding(onboarding_state_for(request.user))
        )

    data, error = json_body(request)
    if error:
        return error
    if "tour_completed" not in data:
        return JsonResponse({"error": "Nothing to update."}, status=400)
    tour_completed = data["tour_completed"]
    if not isinstance(tour_completed, bool):
        return JsonResponse(
            {"error": "tour_completed must be true or false."}, status=400
        )
    onboarding, _ = UserOnboarding.objects.get_or_create(
        user=request.user,
        defaults={"starter_board_created": True, "tour_completed": True},
    )
    onboarding.tour_completed = tour_completed
    onboarding.save(update_fields=["tour_completed", "updated_at"])
    return JsonResponse(
        _serialize_onboarding(
            {
                "starter_board_created": onboarding.starter_board_created,
                "tour_completed": onboarding.tour_completed,
            }
        )
    )
