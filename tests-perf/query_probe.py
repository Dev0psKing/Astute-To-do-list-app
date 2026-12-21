"""Django query-count / latency probe for the Phase 1 perf baseline.

Runs against the same throwaway perf DB the browser harness seeds
(DATABASE_URL env). Prints JSON: {endpoint: {queries, median_ms, max_ms, bytes}}.
Mutating rows are confined to a scratch card/list created and deleted here.
"""
import json
import os
import statistics
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import django

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django.setup()

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import Client
from django.test.utils import CaptureQueriesContext

from tasks.models import Board, TodoItem, TodoList

User = get_user_model()
user = User.objects.get(email="perf@e2e.local")
b30 = Board.objects.get(name="PerfBoard30", owner=user)
b300 = Board.objects.get(name="PerfBoard300", owner=user)
client = Client()
client.force_login(user)

results = {}


def probe(name, fn, reps=5):
    times, counts, sizes = [], [], []
    code = None
    for _ in range(reps):
        with CaptureQueriesContext(connection) as cap:
            t0 = time.perf_counter()
            resp = fn()
            times.append((time.perf_counter() - t0) * 1000)
            counts.append(len(cap.captured_queries))
            code = resp.status_code
            sizes.append(len(resp.content))
    results[name] = {
        "status": code,
        "queries": counts[-1],
        "queries_all": counts,
        "median_ms": round(statistics.median(times), 2),
        "max_ms": round(max(times), 2),
        "bytes": sizes[-1],
    }


probe("boards_list", lambda: client.get("/api/boards/"))
probe("workspaces", lambda: client.get("/api/workspaces/"))
probe("board_detail_30", lambda: client.get(f"/api/boards/{b30.id}/"))
probe("board_detail_300", lambda: client.get(f"/api/boards/{b300.id}/"))
probe("sync_unchanged_30", lambda: client.get(f"/api/boards/{b30.id}/sync/?rev={b30.revision}"))
probe("pins_30", lambda: client.get(f"/api/boards/{b30.id}/pins/"))
probe("search", lambda: client.get("/api/search/?q=PerfCard"))

first_list = b30.lists.order_by("created_at").first()
scratch = TodoItem.objects.create(text="Probe scratch", todo_list=first_list, created_by=user, position=999)
second_list = b30.lists.order_by("created_at")[1]
probe("item_create", lambda: client.post(f"/api/lists/{first_list.id}/items/", data=json.dumps({"text": "Probe created"}), content_type="application/json"), reps=3)
probe("item_update", lambda: client.patch(f"/api/items/{scratch.id}/", data=json.dumps({"text": "Probe scratch v2"}), content_type="application/json"), reps=3)
probe("item_move", lambda: client.post(f"/api/items/{scratch.id}/move/", data=json.dumps({"list_id": str(second_list.id), "position": 0}), content_type="application/json"), reps=3)
scratch.delete()

print(json.dumps(results, indent=2))
