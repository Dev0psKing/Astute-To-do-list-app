"""Seed data for the Layer 2 Playwright harness (throwaway e2e DB only).

Users: alice (owner), bob (viewer), carol/dave/erin (editors).
Boards: HarnessBoard (team, review on), PersonalBoard (personal).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import django

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django.setup()

from django.contrib.auth import get_user_model
from allauth.account.models import EmailAddress

from tasks.models import Board, BoardMember, CardAssignee, TodoItem, TodoList

User = get_user_model()


def mk(name):
    user, _ = User.objects.get_or_create(
        email=f"{name}@e2e.local", defaults={"username": name}
    )
    user.set_password("E2ePass2026!")
    user.save()
    EmailAddress.objects.update_or_create(
        user=user,
        email=user.email,
        defaults={"primary": True, "verified": True},
    )
    return user


alice = mk("alice")
bob = mk("bob")
carol = mk("carol")
dave = mk("dave")
erin = mk("erin")

board, _ = Board.objects.get_or_create(
    name="HarnessBoard",
    owner=alice,
    defaults={"preset_type": "team", "review_enabled": True},
)
board.preset_type = "team"
board.review_enabled = True
board.save(update_fields=["preset_type", "review_enabled"])
BoardMember.objects.get_or_create(board=board, user=bob, defaults={"role": "viewer"})
for editor in (carol, dave, erin):
    BoardMember.objects.get_or_create(
        board=board, user=editor, defaults={"role": "editor"}
    )

todo, _ = TodoList.objects.get_or_create(title="To do", board=board, owner=alice)
doing, _ = TodoList.objects.get_or_create(title="Doing", board=board, owner=alice)


def card(text, creator, assignees=(), position=0, **kw):
    item, _ = TodoItem.objects.get_or_create(
        text=text,
        todo_list=todo,
        defaults={"created_by": creator, "position": position, **kw},
    )
    for user in assignees:
        CardAssignee.objects.get_or_create(item=item, user=user, defaults={"assigned_by": alice})
    return item


harness = card("Harness card", alice, assignees=[alice], position=0)
many = card("Many owners", alice, assignees=[alice, bob, carol, dave, erin], position=1)
card("Legacy no identity", None, position=2)
card("Creator only card", alice, position=3)
approved = card("Approved card", alice, assignees=[alice], position=4)
approved.approval_status = "approved"
approved.approval_by = alice
approved.save(update_fields=["approval_status", "approval_by"])
awaiting = card("Awaiting card", alice, assignees=[alice], position=5)
awaiting.approval_status = "pending"
awaiting.save(update_fields=["approval_status"])
parent = card("Parent card", alice, assignees=[alice], position=6)
TodoItem.objects.get_or_create(
    text="Child task", todo_list=todo, defaults={"created_by": alice, "parent": parent, "position": 0}
)
weekly = card("Weekly task", alice, assignees=[alice], position=7, recurrence="weekly")
weekly.approval_status = "approved"
weekly.approval_by = alice
weekly.save(update_fields=["approval_status", "approval_by"])

personal, _ = Board.objects.get_or_create(
    name="PersonalBoard", owner=alice, defaults={"preset_type": "personal"}
)
personal.preset_type = "personal"
personal.review_enabled = False
personal.save(update_fields=["preset_type", "review_enabled"])
plist, _ = TodoList.objects.get_or_create(title="To do", board=personal, owner=alice)
pcard, _ = TodoItem.objects.get_or_create(
    text="Personal multi", todo_list=plist, defaults={"created_by": alice, "position": 0}
)
for user in (alice, bob, carol):
    CardAssignee.objects.get_or_create(item=pcard, user=user, defaults={"assigned_by": alice})
BoardMember.objects.get_or_create(board=personal, user=bob, defaults={"role": "viewer"})

print("SEED_OK", board.id, personal.id)
