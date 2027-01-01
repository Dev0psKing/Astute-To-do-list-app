import json

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse

from .gate3_views import _apply_structure, _clean_structure, snapshot_board
from .models import Board, TodoItem, TodoList

User = get_user_model()

GREEN = "#4FA886"
RED = "#E45858"


class TaskColorTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            username="owner", email="owner@example.com", password="StrongPassword123!"
        )
        self.other = User.objects.create_user(
            username="other", email="other@example.com", password="StrongPassword123!"
        )
        self.client_owner = Client()
        self.client_owner.force_login(self.owner)
        self.client_other = Client()
        self.client_other.force_login(self.other)
        self.board = Board.objects.create(name="Task colors", owner=self.owner)
        self.todo_list = TodoList.objects.create(
            title="Todo", board=self.board, owner=self.owner
        )

    def post_json(self, client, url, payload):
        return client.post(
            url, data=json.dumps(payload), content_type="application/json"
        )

    def patch_json(self, client, url, payload):
        return client.patch(
            url, data=json.dumps(payload), content_type="application/json"
        )

    def create_item(self, text, **values):
        response = self.post_json(
            self.client_owner,
            reverse("api_item_create", args=[self.todo_list.id]),
            {"text": text, **values},
        )
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()["item"]

    def test_create_and_update_validate_normalize_and_serialize_color(self):
        invalid_create = self.post_json(
            self.client_owner,
            reverse("api_item_create", args=[self.todo_list.id]),
            {"text": "Invalid color", "color": "red"},
        )
        self.assertEqual(invalid_create.status_code, 400, invalid_create.content)

        item = self.create_item("Colored task", color="#4fa886")
        self.assertEqual(item["color"], GREEN)
        self.assertEqual(TodoItem.objects.get(id=item["id"]).color, GREEN)

        custom = self.patch_json(
            self.client_owner,
            reverse("api_item_detail", args=[item["id"]]),
            {"color": "#a1b2c3"},
        )
        self.assertEqual(custom.status_code, 200, custom.content)
        self.assertEqual(custom.json()["item"]["color"], "#A1B2C3")

        response = self.patch_json(
            self.client_owner,
            reverse("api_item_detail", args=[item["id"]]),
            {"color": "#e45858"},
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["item"]["color"], RED)

        for invalid in ["red", "#E4585", "url(javascript:alert(1))", None]:
            rejected = self.patch_json(
                self.client_owner,
                reverse("api_item_detail", args=[item["id"]]),
                {"color": invalid},
            )
            self.assertEqual(rejected.status_code, 400, (invalid, rejected.content))
        self.assertEqual(TodoItem.objects.get(id=item["id"]).color, RED)

        plain = self.create_item("Default task")
        self.assertEqual(plain["color"], "")

    def test_color_is_copied_to_recurring_occurrence(self):
        item = self.create_item("Weekly task", recurrence="weekly", color=GREEN)
        response = self.patch_json(
            self.client_owner,
            reverse("api_item_detail", args=[item["id"]]),
            {"is_done": True},
        )
        self.assertEqual(response.status_code, 200, response.content)
        next_item = response.json()["next_item"]
        self.assertEqual(next_item["color"], GREEN)
        self.assertEqual(TodoItem.objects.get(id=next_item["id"]).color, GREEN)

    def test_export_import_preserves_parent_and_subtask_colors(self):
        parent = self.create_item("Parent", color=GREEN)
        child = self.create_item("Child", parent_id=parent["id"], color=RED)

        exported = self.client_owner.get(reverse("api_export"))
        self.assertEqual(exported.status_code, 200)
        exported_board = next(
            board
            for board in exported.json()["boards"]
            if board["name"] == "Task colors"
        )
        exported_items = exported_board["lists"][0]["items"]
        self.assertEqual(exported_items[0]["color"], GREEN)
        self.assertEqual(exported_items[0]["subtasks"][0]["color"], RED)

        imported = self.post_json(
            self.client_other, reverse("api_import"), exported.json()
        )
        self.assertEqual(imported.status_code, 200, imported.content)
        imported_lists = self.client_other.get(reverse("api_lists")).json()["lists"]
        imported_parent = next(
            item
            for todo_list in imported_lists
            for item in todo_list["items"]
            if item["text"] == "Parent"
        )
        self.assertEqual(imported_parent["color"], GREEN)
        self.assertEqual(imported_parent["subtasks"][0]["color"], RED)
        self.assertNotEqual(child["id"], imported_parent["subtasks"][0]["id"])

    def test_template_snapshot_and_apply_preserve_task_color(self):
        self.create_item("Template task", color=GREEN)
        snapshot = snapshot_board(self.board)
        self.assertEqual(snapshot["lists"][0]["items"][0]["color"], GREEN)

        structure, error = _clean_structure(snapshot)
        self.assertIsNone(error)
        target = Board.objects.create(name="Template target", owner=self.owner)
        _apply_structure(target, structure, self.owner)
        copied = TodoItem.objects.get(todo_list__board=target)
        self.assertEqual(copied.color, GREEN)

