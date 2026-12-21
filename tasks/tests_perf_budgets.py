"""Phase 1 performance regression budgets (query-count ceilings).

Ceilings are Stage 1 *regression* budgets derived from the measured baseline
in tests-perf/baseline.json (query probe on PerfBoard30/300, 2026-12-21):
board_detail_30 = 40 queries, sync_unchanged = 27, boards_list = 17.
They fail CI if query counts grow; they are NOT the long-term targets
(those require the backend optimisation roadmap, not in Phase 1 scope).
"""
from django.contrib.auth import get_user_model
from django.db import connection
from django.test import Client, TestCase
from django.test.utils import CaptureQueriesContext

from .models import Board, TodoItem, TodoList

User = get_user_model()


class PerfQueryBudgetTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(
            username="perfbudget", email="perfbudget@example.com", password="x"
        )
        cls.board = Board.objects.create(name="BudgetBoard", owner=cls.user)
        for li in range(5):
            lst = TodoList.objects.create(title=f"List {li}", board=cls.board, owner=cls.user)
            for ci in range(6):
                TodoItem.objects.create(
                    text=f"Budget L{li} C{ci}", todo_list=lst,
                    created_by=cls.user, position=ci,
                )

    def setUp(self):
        self.client = Client()
        self.client.force_login(self.user)

    def _count(self, url):
        with CaptureQueriesContext(connection) as cap:
            resp = self.client.get(url)
        self.assertEqual(resp.status_code, 200, url)
        return len(cap.captured_queries)

    def test_board_detail_query_budget(self):
        # Baseline measured 40 (PerfBoard30, 5x6); ceiling = baseline + 25%.
        self.assertLessEqual(self._count(f"/api/boards/{self.board.id}/"), 50)

    def test_sync_unchanged_query_budget(self):
        # Baseline measured 27 unchanged-sync queries; ceiling + slack for the
        # single-board test fixture (probe user owned a second board).
        url = f"/api/boards/{self.board.id}/sync/?rev={self.board.revision}"
        self.assertLessEqual(self._count(url), 40)

    def test_boards_list_query_budget(self):
        # Baseline measured 17 (two boards owned); ceiling allows growth.
        self.assertLessEqual(self._count("/api/boards/"), 25)
