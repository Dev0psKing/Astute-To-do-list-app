"""Seed data for the Phase 1 performance harness (throwaway perf DB only).

User: perf@e2e.local / E2ePass2026!
Boards: PerfBoard30 (5 lists x 6 cards = 30), PerfBoard300 (10 lists x 30 = 300).
Card titles are unique and stable: "PerfCard L{list} C{card}".
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import django

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django.setup()

from django.contrib.auth import get_user_model

from tasks.models import Board, TodoItem, TodoList

User = get_user_model()
user, _ = User.objects.get_or_create(email="perf@e2e.local", defaults={"username": "perf"})
user.set_password("E2ePass2026!")
user.save()


def make_board(name, list_count, cards_per_list):
    board, _ = Board.objects.get_or_create(
        name=name, owner=user, defaults={"preset_type": "team"}
    )
    lists = []
    for li in range(1, list_count + 1):
        lst, _ = TodoList.objects.get_or_create(
            title=f"List {li}", board=board, owner=user
        )
        lists.append(lst)
        for ci in range(1, cards_per_list + 1):
            TodoItem.objects.get_or_create(
                text=f"PerfCard L{li} C{ci}",
                todo_list=lst,
                defaults={"created_by": user, "position": ci - 1},
            )
    return board, lists


b30, l30 = make_board("PerfBoard30", 5, 6)
b300, l300 = make_board("PerfBoard300", 10, 30)
print("SEED_PERF_OK", b30.id, b300.id)
print("LISTS30", ",".join(str(x.id) for x in l30))
print("LISTS300", ",".join(str(x.id) for x in l300))
