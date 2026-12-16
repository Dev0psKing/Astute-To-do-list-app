import json
from datetime import timedelta
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone
from .models import TodoItem, TodoList

User = get_user_model()


class TodoAppTests(TestCase):
    def setUp(self):
        self.user_a = User.objects.create_user(
            username="alice", email="alice@example.com", password="StrongPassword123!"
        )
        self.user_b = User.objects.create_user(
            username="bob", email="bob@example.com", password="StrongPassword123!"
        )
        self.client_a = Client()
        self.client_b = Client()
        self.client_a.force_login(self.user_a)
        self.client_b.force_login(self.user_b)

    def test_anonymous_user_redirected_to_login(self):
        anon = Client()
        res_dash = anon.get(reverse("dashboard"))
        self.assertEqual(res_dash.status_code, 302)
        self.assertIn("/accounts/login/", res_dash.url)

        res_api = anon.get(reverse("api_lists"))
        self.assertEqual(res_api.status_code, 302)

    def test_list_crud_and_open_count(self):
        # Create list
        res = self.client_a.post(
            reverse("api_lists"),
            data=json.dumps({"title": "Groceries"}),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 201)
        list_id = res.json()["list"]["id"]

        # Rename list
        res_rename = self.client_a.patch(
            reverse("api_list_detail", args=[list_id]),
            data=json.dumps({"title": "Weekly Groceries"}),
            content_type="application/json",
        )
        self.assertEqual(res_rename.status_code, 200)
        self.assertEqual(res_rename.json()["list"]["title"], "Weekly Groceries")

        # Add item with overdue date
        yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
        res_item = self.client_a.post(
            reverse("api_item_create", args=[list_id]),
            data=json.dumps({"text": "Buy milk", "due_date": yesterday}),
            content_type="application/json",
        )
        self.assertEqual(res_item.status_code, 201)
        item_data = res_item.json()["item"]
        self.assertTrue(item_data["is_overdue"])
        self.assertEqual(res_item.json()["open_count"], 1)

        # Toggle item done -> open_count drops to 0 and is_overdue becomes False
        res_toggle = self.client_a.patch(
            reverse("api_item_detail", args=[item_data["id"]]),
            data=json.dumps({"is_done": True}),
            content_type="application/json",
        )
        self.assertEqual(res_toggle.status_code, 200)
        self.assertEqual(res_toggle.json()["open_count"], 0)
        self.assertFalse(res_toggle.json()["item"]["is_overdue"])

        # Clear completed
        res_clear = self.client_a.post(reverse("api_clear_completed", args=[list_id]))
        self.assertEqual(res_clear.status_code, 200)
        self.assertEqual(len(res_clear.json()["list"]["items"]), 0)

    def test_cross_user_isolation_and_sharing(self):
        private_list = TodoList.objects.create(title="Secret Plan", owner=self.user_a)
        item = TodoItem.objects.create(todo_list=private_list, text="Top secret task")

        # User B cannot rename or delete User A's list
        res_patch = self.client_b.patch(
            reverse("api_list_detail", args=[private_list.id]),
            data=json.dumps({"title": "Hacked"}),
            content_type="application/json",
        )
        self.assertEqual(res_patch.status_code, 404)

        res_del = self.client_b.delete(reverse("api_list_detail", args=[private_list.id]))
        self.assertEqual(res_del.status_code, 404)

        # User B cannot toggle User A's item
        res_item = self.client_b.patch(
            reverse("api_item_detail", args=[item.id]),
            data=json.dumps({"is_done": True}),
            content_type="application/json",
        )
        self.assertEqual(res_item.status_code, 404)

        # User A shares list with User B
        res_share = self.client_a.post(
            reverse("api_list_share", args=[private_list.id]),
            data=json.dumps({"email": "bob@example.com"}),
            content_type="application/json",
        )
        self.assertEqual(res_share.status_code, 200)

        # Now User B can view the list and toggle the item, but still cannot delete the list
        res_lists_b = self.client_b.get(reverse("api_lists"))
        self.assertEqual(len(res_lists_b.json()["lists"]), 1)

        res_item_ok = self.client_b.patch(
            reverse("api_item_detail", args=[item.id]),
            data=json.dumps({"is_done": True}),
            content_type="application/json",
        )
        self.assertEqual(res_item_ok.status_code, 200)

        res_del_still_blocked = self.client_b.delete(
            reverse("api_list_detail", args=[private_list.id])
        )
        self.assertEqual(res_del_still_blocked.status_code, 404)