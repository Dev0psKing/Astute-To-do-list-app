import base64
import json
from datetime import timedelta
from unittest.mock import Mock, patch
from urllib.parse import urlparse

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from django.core.mail import EmailMessage, EmailMultiAlternatives
from django.core.management import call_command
from django.test import Client, SimpleTestCase, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from .email_backends import ResendEmailBackend
from .models import ActivityLog, Board, BoardMember, ListShare, TodoItem, TodoList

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

    def test_pooled_postgres_disables_server_side_cursors(self):
        self.assertTrue(
            settings.DATABASES["default"].get("DISABLE_SERVER_SIDE_CURSORS"),
            "PgBouncer pools drop named cursors; keep server-side cursors disabled.",
        )

    def post_json(self, client, url, payload):
        return client.post(url, data=json.dumps(payload), content_type="application/json")

    def patch_json(self, client, url, payload):
        return client.patch(url, data=json.dumps(payload), content_type="application/json")

    def make_board(self, name="Test board", owner=None):
        return Board.objects.create(name=name, owner=owner or self.user_a)

    def make_list(self, title="Groceries", client=None):
        client = client or self.client_a
        res = self.post_json(client, reverse("api_lists"), {"title": title})
        self.assertEqual(res.status_code, 201)
        return res.json()["list"]["id"]

    def make_item(self, list_id, text="Buy milk", client=None, **extra):
        client = client or self.client_a
        payload = {"text": text, **extra}
        res = self.post_json(client, reverse("api_item_create", args=[list_id]), payload)
        self.assertEqual(res.status_code, 201)
        return res.json()["item"]

    # ------------------------------------------------------------------
    # Core authentication / isolation (original suite)
    # ------------------------------------------------------------------

    def test_anonymous_user_redirected_to_login(self):
        anon = Client()
        res_dash = anon.get(reverse("dashboard"))
        self.assertEqual(res_dash.status_code, 302)
        self.assertIn("/accounts/login/", res_dash.url)

        res_api = anon.get(reverse("api_lists"))
        self.assertEqual(res_api.status_code, 302)

    def test_list_crud_and_open_count(self):
        list_id = self.make_list("Groceries")

        res_rename = self.patch_json(
            self.client_a,
            reverse("api_list_detail", args=[list_id]),
            {"title": "Weekly Groceries"},
        )
        self.assertEqual(res_rename.status_code, 200)
        self.assertEqual(res_rename.json()["list"]["title"], "Weekly Groceries")

        yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
        item = self.make_item(list_id, "Buy milk", due_date=yesterday)
        self.assertTrue(item["is_overdue"])

        res_toggle = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"is_done": True},
        )
        self.assertEqual(res_toggle.status_code, 200)
        self.assertEqual(res_toggle.json()["open_count"], 0)
        self.assertFalse(res_toggle.json()["item"]["is_overdue"])

        res_clear = self.client_a.post(reverse("api_clear_completed", args=[list_id]))
        self.assertEqual(res_clear.status_code, 200)
        self.assertEqual(len(res_clear.json()["list"]["items"]), 0)
        self.assertEqual(len(res_clear.json()["deleted_ids"]), 1)

    def test_cross_user_isolation_and_sharing(self):
        board_a = self.make_board("Alice board")
        private_list = TodoList.objects.create(
            title="Secret Plan", board=board_a, owner=self.user_a
        )
        item = TodoItem.objects.create(todo_list=private_list, text="Top secret task")

        res_patch = self.patch_json(
            self.client_b,
            reverse("api_list_detail", args=[private_list.id]),
            {"title": "Hacked"},
        )
        self.assertEqual(res_patch.status_code, 404)

        res_del = self.client_b.delete(reverse("api_list_detail", args=[private_list.id]))
        self.assertEqual(res_del.status_code, 404)

        res_item = self.patch_json(
            self.client_b,
            reverse("api_item_detail", args=[item.id]),
            {"is_done": True},
        )
        self.assertEqual(res_item.status_code, 404)

        res_share = self.post_json(
            self.client_a,
            reverse("api_list_share", args=[private_list.id]),
            {"email": "bob@example.com"},
        )
        self.assertEqual(res_share.status_code, 200)
        self.assertEqual(
            res_share.json()["list"]["shared_users"],
            [{"id": self.user_b.id, "email": "bob@example.com"}],
        )

        res_lists_b = self.client_b.get(reverse("api_lists"))
        self.assertEqual(len(res_lists_b.json()["lists"]), 1)

        res_item_ok = self.patch_json(
            self.client_b,
            reverse("api_item_detail", args=[item.id]),
            {"is_done": True},
        )
        self.assertEqual(res_item_ok.status_code, 200)

        res_del_still_blocked = self.client_b.delete(
            reverse("api_list_detail", args=[private_list.id])
        )
        self.assertEqual(res_del_still_blocked.status_code, 403)

    # ------------------------------------------------------------------
    # Boards
    # ------------------------------------------------------------------

    def create_board(self, name="Client ops", client=None):
        client = client or self.client_a
        res = self.post_json(client, reverse("api_boards"), {"name": name})
        self.assertEqual(res.status_code, 201)
        return res.json()["board"]

    def invite(self, board_id, email="bob@example.com", role="editor"):
        return self.post_json(
            self.client_a,
            reverse("api_board_members", args=[board_id]),
            {"email": email, "role": role},
        )

    def test_board_create_defaults_and_legacy_list_landing(self):
        board = self.create_board()
        self.assertEqual(board["name"], "Client ops")
        self.assertEqual(
            [lst["title"] for lst in board["lists"]],
            ["To do", "Doing", "Done"],
        )
        self.assertEqual(board["role"], "owner")
        self.assertFalse(board["lists"][0]["read_only"])
        self.assertEqual(
            [member["role"] for member in board["members"]], ["owner"]
        )

        boards = self.client_a.get(reverse("api_boards")).json()["boards"]
        self.assertEqual(len(boards), 1)
        self.assertEqual(boards[0]["list_count"], 3)
        self.assertEqual(boards[0]["open_count"], 0)

        # Old clients omit board_id; the list lands on the oldest board.
        legacy = self.post_json(
            self.client_a, reverse("api_lists"), {"title": "Legacy list"}
        )
        self.assertEqual(legacy.status_code, 201)
        self.assertEqual(legacy.json()["list"]["board_id"], board["id"])
        self.assertEqual(
            len(self.client_a.get(reverse("api_lists")).json()["lists"]), 4
        )

        blank = self.post_json(
            self.client_a, reverse("api_boards"), {"name": "   "}
        )
        self.assertEqual(blank.status_code, 400)

    def test_board_editor_and_viewer_permissions(self):
        board = self.create_board()
        board_id = board["id"]
        first_list = board["lists"][0]["id"]

        invited = self.invite(board_id, role="editor")
        self.assertEqual(invited.status_code, 200)
        self.assertEqual(
            sorted(
                member["email"]
                for member in invited.json()["board"]["members"]
            ),
            ["alice@example.com", "bob@example.com"],
        )

        bob_board = self.client_b.get(
            reverse("api_board_detail", args=[board_id])
        )
        self.assertEqual(bob_board.status_code, 200)
        self.assertEqual(bob_board.json()["board"]["role"], "editor")
        self.assertEqual(len(bob_board.json()["board"]["lists"]), 3)
        self.assertEqual(
            len(self.client_b.get(reverse("api_lists")).json()["lists"]), 3
        )

        created = self.post_json(
            self.client_b,
            reverse("api_item_create", args=[first_list]),
            {"text": "Editor card"},
        )
        self.assertEqual(created.status_code, 201)

        # Editors can use the trash; viewers must not see deleted cards.
        trashed_card = self.post_json(
            self.client_b,
            reverse("api_item_create", args=[first_list]),
            {"text": "Editor trash"},
        ).json()["item"]
        self.assertEqual(
            self.client_b.delete(
                reverse("api_item_detail", args=[trashed_card["id"]])
            ).status_code,
            200,
        )
        self.assertIn(
            "Editor trash",
            [
                item["text"]
                for item in self.client_b.get(reverse("api_trash")).json()["items"]
            ],
        )

        # Editors cannot touch board or list settings.
        self.assertEqual(
            self.client_b.delete(
                reverse("api_board_detail", args=[board_id])
            ).status_code,
            403,
        )
        self.assertEqual(
            self.patch_json(
                self.client_b,
                reverse("api_list_detail", args=[first_list]),
                {"title": "Hijacked"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                self.client_b,
                reverse("api_lists"),
                {"title": "Editor list", "board_id": board_id},
            ).status_code,
            403,
        )

        # Viewer access makes the same card read-only.
        changed = self.patch_json(
            self.client_a,
            reverse(
                "api_board_member_detail", args=[board_id, self.user_b.id]
            ),
            {"role": "viewer"},
        )
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(changed.json()["board"]["members"][1]["role"], "viewer")

        item_id = created.json()["item"]["id"]
        self.assertEqual(
            self.patch_json(
                self.client_b,
                reverse("api_item_detail", args=[item_id]),
                {"is_done": True},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                self.client_b,
                reverse("api_item_create", args=[first_list]),
                {"text": "Viewer card"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client_b.post(
                reverse("api_clear_completed", args=[first_list])
            ).status_code,
            403,
        )
        self.assertNotIn(
            "Editor trash",
            [
                item["text"]
                for item in self.client_b.get(reverse("api_trash")).json()["items"]
            ],
        )
        detail = self.client_b.get(
            reverse("api_board_detail", args=[board_id])
        ).json()["board"]
        self.assertTrue(all(lst["read_only"] for lst in detail["lists"]))

        # Removing the membership removes board and list visibility.
        removed = self.client_a.delete(
            reverse("api_board_member_detail", args=[board_id, self.user_b.id])
        )
        self.assertEqual(removed.status_code, 200)
        self.assertEqual(
            self.client_b.get(
                reverse("api_board_detail", args=[board_id])
            ).status_code,
            404,
        )
        self.assertEqual(self.client_b.get(reverse("api_lists")).json()["lists"], [])

    def test_list_share_guest_sees_only_their_column(self):
        board = self.create_board()
        board_id = board["id"]
        shared_list = board["lists"][0]
        other_list = board["lists"][1]

        res = self.post_json(
            self.client_a,
            reverse("api_list_share", args=[shared_list["id"]]),
            {"email": "bob@example.com"},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            res.json()["list"]["shared_users"][0]["email"], "bob@example.com"
        )

        lists = self.client_b.get(reverse("api_lists")).json()["lists"]
        self.assertEqual([lst["id"] for lst in lists], [shared_list["id"]])
        self.assertEqual(lists[0]["role"], "guest")
        self.assertTrue(lists[0]["can_edit"])
        self.assertFalse(lists[0]["is_owner"])
        self.assertEqual(lists[0]["shared_users"], [])

        boards = self.client_b.get(reverse("api_boards")).json()["boards"]
        self.assertEqual(len(boards), 1)
        self.assertEqual(boards[0]["role"], "guest")
        self.assertEqual(boards[0]["list_count"], 1)
        self.assertEqual(boards[0]["members"], [])

        detail = self.client_b.get(
            reverse("api_board_detail", args=[board_id])
        )
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(
            [lst["id"] for lst in detail.json()["board"]["lists"]],
            [shared_list["id"]],
        )

        allowed = self.post_json(
            self.client_b,
            reverse("api_item_create", args=[shared_list["id"]]),
            {"text": "Guest card"},
        )
        self.assertEqual(allowed.status_code, 201)
        blocked = self.post_json(
            self.client_b,
            reverse("api_item_create", args=[other_list["id"]]),
            {"text": "Should not exist"},
        )
        self.assertEqual(blocked.status_code, 404)
        self.assertEqual(
            self.patch_json(
                self.client_b,
                reverse("api_list_detail", args=[shared_list["id"]]),
                {"title": "Nope"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client_b.delete(
                reverse("api_board_detail", args=[board_id])
            ).status_code,
            403,
        )

    def test_board_archive_restore_and_reminder_filter(self):
        board = self.create_board()
        board_id = board["id"]
        list_id = board["lists"][0]["id"]
        self.make_item(
            list_id,
            "Archived reminder",
            due_date=timezone.localdate().isoformat(),
        )

        archived = self.client_a.delete(
            reverse("api_board_detail", args=[board_id])
        )
        self.assertEqual(archived.status_code, 200)
        self.assertTrue(archived.json()["archived"])
        self.assertEqual(self.client_a.get(reverse("api_lists")).json()["lists"], [])
        self.assertEqual(self.client_a.get(reverse("api_boards")).json()["boards"], [])
        self.assertEqual(
            self.client_a.get(
                reverse("api_search"), {"q": "Archived reminder"}
            ).json()["results"],
            [],
        )

        trash = self.client_a.get(reverse("api_trash")).json()
        self.assertEqual(
            [entry["name"] for entry in trash["boards"]], ["Client ops"]
        )

        with override_settings(
            EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"
        ):
            mail.outbox.clear()
            call_command("send_due_reminders", "--days", "0")
            self.assertEqual(mail.outbox, [])

        restored = self.client_a.post(
            reverse("api_board_restore", args=[board_id])
        )
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(restored.json()["board"]["name"], "Client ops")
        self.assertEqual(len(restored.json()["board"]["lists"]), 3)
        self.assertEqual(
            len(self.client_a.get(reverse("api_lists")).json()["lists"]), 3
        )

    def test_export_and_import_preserve_boards(self):
        board = self.create_board("Client ops")
        list_id = board["lists"][0]["id"]
        self.make_item(list_id, "Board task")

        payload = self.client_a.get(reverse("api_export")).json()
        self.assertEqual(payload["version"], 1)
        self.assertEqual(len(payload["boards"]), 1)
        self.assertEqual(payload["boards"][0]["name"], "Client ops")
        self.assertEqual(
            [lst["title"] for lst in payload["boards"][0]["lists"]],
            ["To do", "Doing", "Done"],
        )
        self.assertEqual(len(payload["lists"]), 3)

        imported = self.post_json(self.client_b, reverse("api_import"), payload)
        self.assertEqual(imported.status_code, 200)
        self.assertEqual(
            imported.json()["imported_lists"], len(payload["lists"])
        )
        self.assertEqual(imported.json()["imported_items"], 1)

        boards = self.client_b.get(reverse("api_boards")).json()["boards"]
        self.assertEqual(len(boards), 1)
        self.assertEqual(boards[0]["name"], "Client ops")
        self.assertEqual(boards[0]["list_count"], 3)
        imported_board = self.client_b.get(
            reverse("api_board_detail", args=[boards[0]["id"]])
        ).json()["board"]
        self.assertEqual(
            [lst["title"] for lst in imported_board["lists"]],
            ["To do", "Doing", "Done"],
        )
        self.assertEqual(
            imported_board["lists"][0]["items"][0]["text"], "Board task"
        )

        # Legacy exports without boards still land on the default board.
        legacy = {
            "version": 1,
            "lists": [{"title": "Legacy import", "items": [{"text": "Old task"}]}],
        }
        res = self.post_json(self.client_b, reverse("api_import"), legacy)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["imported_lists"], 1)
        legacy_lists = self.client_b.get(reverse("api_lists")).json()["lists"]
        self.assertEqual(legacy_lists[0]["title"], "Legacy import")
        self.assertEqual(len(legacy_lists), 4)

    def test_cards_move_between_lists_and_keep_subtasks(self):
        board = self.create_board()
        board_id = board["id"]
        source = board["lists"][0]
        target = board["lists"][1]
        parent = self.make_item(source["id"], "Move me")
        self.post_json(
            self.client_a,
            reverse("api_item_create", args=[source["id"]]),
            {"text": "Coming along", "parent_id": parent["id"]},
        )
        other = self.make_item(source["id"], "Stay here")
        self.make_item(target["id"], "Already there")

        moved = self.post_json(
            self.client_a,
            reverse("api_item_move", args=[parent["id"]]),
            {"list_id": target["id"], "position": 0},
        )
        self.assertEqual(moved.status_code, 200)
        self.assertEqual(moved.json()["to_list_id"], target["id"])
        self.assertEqual(
            [subtask["text"] for subtask in moved.json()["item"]["subtasks"]],
            ["Coming along"],
        )

        detail = self.client_a.get(
            reverse("api_board_detail", args=[board_id])
        ).json()["board"]
        source_after = detail["lists"][0]
        target_after = detail["lists"][1]
        self.assertEqual(
            [item["text"] for item in source_after["items"]], ["Stay here"]
        )
        self.assertEqual(target_after["items"][0]["text"], "Move me")
        self.assertEqual(
            [sub["text"] for sub in target_after["items"][0]["subtasks"]],
            ["Coming along"],
        )
        self.assertEqual(other["text"], "Stay here")

        # Same-list moves are reorders and stay inside the list.
        reordered = self.post_json(
            self.client_a,
            reverse("api_item_move", args=[parent["id"]]),
            {"list_id": target["id"], "position": 1},
        )
        self.assertEqual(reordered.status_code, 200)
        detail = self.client_a.get(
            reverse("api_board_detail", args=[board_id])
        ).json()["board"]
        self.assertEqual(
            [item["text"] for item in detail["lists"][1]["items"]],
            ["Already there", "Move me"],
        )

        activity = self.client_a.get(
            reverse("api_board_activity", args=[board_id])
        ).json()["activity"]
        self.assertIn("item.move", [entry["action"] for entry in activity])

        # Subtasks are not columns cards: they cannot be moved on their own.
        subtask_id = target_after["items"][0]["subtasks"][0]["id"]
        self.assertEqual(
            self.post_json(
                self.client_a,
                reverse("api_item_move", args=[subtask_id]),
                {"list_id": source["id"]},
            ).status_code,
            400,
        )

    def test_card_move_permissions_stay_on_board(self):
        board = self.create_board("Move rules")
        board_id = board["id"]
        source = board["lists"][0]
        target = board["lists"][1]
        card = self.make_item(source["id"], "Guarded card")
        foreign_board = self.create_board("Elsewhere")
        foreign_list = foreign_board["lists"][0]

        self.invite(board_id, role="editor")
        editor_move = self.post_json(
            self.client_b,
            reverse("api_item_move", args=[card["id"]]),
            {"list_id": target["id"]},
        )
        self.assertEqual(editor_move.status_code, 200)

        # Cross-board moves are rejected even for owners of both boards.
        cross_board = self.post_json(
            self.client_a,
            reverse("api_item_move", args=[card["id"]]),
            {"list_id": foreign_list["id"]},
        )
        self.assertEqual(cross_board.status_code, 400)

        # Viewers and list guests cannot move cards they cannot edit.
        self.patch_json(
            self.client_a,
            reverse("api_board_member_detail", args=[board_id, self.user_b.id]),
            {"role": "viewer"},
        )
        self.assertEqual(
            self.post_json(
                self.client_b,
                reverse("api_item_move", args=[card["id"]]),
                {"list_id": source["id"]},
            ).status_code,
            403,
        )

        self.post_json(
            self.client_a,
            reverse("api_list_share", args=[source["id"]]),
            {"email": "bob@example.com"},
        )
        guest = Client()
        guest.force_login(self.user_b)
        # A direct list share grants edits on that one list, not its neighbours.
        self.assertEqual(
            self.post_json(
                guest,
                reverse("api_item_move", args=[card["id"]]),
                {"list_id": target["id"]},
            ).status_code,
            403,
        )

    # ------------------------------------------------------------------
    # Tier 1
    # ------------------------------------------------------------------

    def test_revoke_share_removes_access(self):
        list_id = self.make_list()
        self.post_json(
            self.client_a,
            reverse("api_list_share", args=[list_id]),
            {"email": "bob@example.com"},
        )
        self.assertEqual(len(self.client_b.get(reverse("api_lists")).json()["lists"]), 1)

        res = self.client_a.delete(
            reverse("api_list_unshare", args=[list_id, self.user_b.id])
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["list"]["shared_users"], [])
        self.assertFalse(ListShare.objects.filter(user=self.user_b).exists())

        self.assertEqual(self.client_b.get(reverse("api_lists")).json()["lists"], [])
        self.assertEqual(
            self.client_b.patch(
                reverse("api_list_detail", args=[list_id]),
                data=json.dumps({"title": "hijack"}),
                content_type="application/json",
            ).status_code,
            404,
        )

    def test_item_soft_delete_restore_and_trash(self):
        list_id = self.make_list()
        item = self.make_item(list_id, "Throw me away")

        res = self.client_a.delete(reverse("api_item_detail", args=[item["id"]]))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["open_count"], 0)

        lists = self.client_a.get(reverse("api_lists")).json()["lists"]
        self.assertEqual(lists[0]["items"], [])

        trash = self.client_a.get(reverse("api_trash")).json()
        self.assertEqual([entry["text"] for entry in trash["items"]], ["Throw me away"])

        res_restore = self.client_a.post(reverse("api_item_restore", args=[item["id"]]))
        self.assertEqual(res_restore.status_code, 200)
        lists = self.client_a.get(reverse("api_lists")).json()["lists"]
        self.assertEqual(lists[0]["items"][0]["text"], "Throw me away")

        # Another user can neither see nor restore it.
        self.assertEqual(self.client_b.get(reverse("api_trash")).json()["items"], [])
        self.assertEqual(
            self.client_b.post(reverse("api_item_restore", args=[item["id"]])).status_code,
            404,
        )

    def test_list_soft_delete_restore_and_trash(self):
        list_id = self.make_list("Temporary list")
        self.make_item(list_id, "Nested task")

        res = self.client_a.delete(reverse("api_list_detail", args=[list_id]))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.client_a.get(reverse("api_lists")).json()["lists"], [])
        self.assertEqual(
            self.client_b.post(reverse("api_list_restore", args=[list_id])).status_code, 404
        )

        trash = self.client_a.get(reverse("api_trash")).json()
        self.assertEqual([entry["title"] for entry in trash["lists"]], ["Temporary list"])

        res_restore = self.client_a.post(reverse("api_list_restore", args=[list_id]))
        self.assertEqual(res_restore.status_code, 200)
        lists = self.client_a.get(reverse("api_lists")).json()["lists"]
        self.assertEqual(lists[0]["title"], "Temporary list")
        self.assertEqual(lists[0]["items"][0]["text"], "Nested task")

    def test_search_matches_own_and_shared_lists_only(self):
        list_id = self.make_list("Groceries")
        self.make_item(list_id, "Buy milk")
        self.make_item(list_id, "Bake bread")

        other = TodoList.objects.create(
            title="Bob private", board=self.make_board("Bob board", self.user_b), owner=self.user_b
        )
        TodoItem.objects.create(todo_list=other, text="Secret milk stash")

        res = self.client_a.get(reverse("api_search"), {"q": "milk"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()["results"]), 1)
        self.assertEqual(res.json()["results"][0]["item"]["text"], "Buy milk")
        self.assertEqual(res.json()["results"][0]["list_title"], "Groceries")

        res = self.client_a.get(reverse("api_lists"), {"q": "milk"})
        self.assertEqual([lst["title"] for lst in res.json()["lists"]], ["Groceries"])

        res_b = self.client_b.get(reverse("api_search"), {"q": "milk"})
        self.assertEqual(
            [hit["item"]["text"] for hit in res_b.json()["results"]], ["Secret milk stash"]
        )

    def test_login_rate_limit_blocks_after_repeated_failures(self):
        cache.clear()
        url = reverse("account_login")
        bad = {"login": "alice@example.com", "password": "definitely-wrong"}
        good = {"login": "alice@example.com", "password": "StrongPassword123!"}

        with override_settings(LOGIN_RATE_LIMIT=3, LOGIN_RATE_WINDOW=300):
            try:
                attacker = Client()
                for _ in range(3):
                    self.assertNotEqual(attacker.post(url, bad).status_code, 429)

                blocked = attacker.post(url, bad)
                self.assertEqual(blocked.status_code, 429)
                self.assertContains(
                    blocked, "Too many sign-in attempts", status_code=429
                )

                # Clear the counter by signing in correctly from a clean client.
                cache.clear()
                fresh = Client()
                ok = fresh.post(url, good)
                self.assertEqual(ok.status_code, 302)

                # A successful sign-in clears the counter: failures start again.
                another = Client()
                for _ in range(3):
                    self.assertNotEqual(another.post(url, bad).status_code, 429)
            finally:
                cache.clear()

    # ------------------------------------------------------------------
    # Tier 2
    # ------------------------------------------------------------------

    def test_priorities_on_create_update_and_activity(self):
        list_id = self.make_list()
        item = self.make_item(list_id, "Ship release", priority=1)
        self.assertEqual(item["priority"], 1)
        self.assertEqual(item["priority_label"], "P1 · High")

        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"priority": 3},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["item"]["priority_label"], "P3 · Low")

        bad = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"priority": 9},
        )
        self.assertEqual(bad.status_code, 400)

        activity = self.client_a.get(
            reverse("api_list_activity", args=[list_id])
        ).json()["activity"]
        details = " ".join(entry["detail"] for entry in activity)
        self.assertIn('added "Ship release"', details)
        self.assertIn("P3 · Low", details)
        self.assertEqual(activity[0]["actor_email"], "alice@example.com")
        self.assertEqual(
            self.client_b.get(reverse("api_list_activity", args=[list_id])).status_code,
            404,
        )

    def test_subtasks_nest_complete_with_parent_and_count_open(self):
        list_id = self.make_list()
        parent = self.make_item(list_id, "Plan trip")
        sub_res = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[list_id]),
            {"text": "Book flights", "parent_id": parent["id"]},
        )
        self.assertEqual(sub_res.status_code, 201)
        sub = sub_res.json()["item"]
        self.assertEqual(sub["parent_id"], parent["id"])

        # One level only.
        deep = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[list_id]),
            {"text": "Too deep", "parent_id": sub["id"]},
        )
        self.assertEqual(deep.status_code, 400)

        lists = self.client_a.get(reverse("api_lists")).json()["lists"]
        self.assertEqual(len(lists[0]["items"]), 1)
        self.assertEqual(lists[0]["items"][0]["subtasks"][0]["text"], "Book flights")
        self.assertEqual(lists[0]["open_count"], 2)

        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[parent["id"]]),
            {"is_done": True},
        )
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["item"]["subtasks"][0]["is_done"])
        self.assertEqual(res.json()["open_count"], 0)

        # Reopening the parent does not silently reopen the child.
        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[parent["id"]]),
            {"is_done": False},
        )
        self.assertTrue(res.json()["item"]["subtasks"][0]["is_done"])

    def test_recurring_task_creates_next_occurrence_on_completion(self):
        list_id = self.make_list()
        item = self.make_item(
            list_id,
            "Water plants",
            due_date="2026-01-01",
            recurrence="weekly",
            priority=1,
        )

        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"is_done": True},
        )
        self.assertEqual(res.status_code, 200)
        next_item = res.json()["next_item"]
        self.assertEqual(next_item["due_date"], "2026-01-08")
        self.assertEqual(next_item["recurrence"], "weekly")
        self.assertEqual(next_item["priority"], 1)
        self.assertFalse(next_item["is_done"])
        self.assertEqual(res.json()["open_count"], 1)

        # Completing the already-completed original does not schedule a third.
        res_again = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"is_done": True},
        )
        self.assertNotIn("next_item", res_again.json())

        lists = self.client_a.get(reverse("api_lists")).json()["lists"]
        self.assertEqual(len(lists[0]["items"]), 2)

    def test_activity_log_records_key_changes(self):
        list_id = self.make_list("Team list")
        item = self.make_item(list_id, "Review PR")
        self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"is_done": True},
        )
        self.client_a.delete(reverse("api_item_detail", args=[item["id"]]))

        activity = self.client_a.get(
            reverse("api_list_activity", args=[list_id])
        ).json()["activity"]
        actions = [entry["action"] for entry in activity]
        self.assertIn("list.create", actions)
        self.assertIn("item.create", actions)
        self.assertIn("item.update", actions)
        self.assertIn("item.delete", actions)
        self.assertTrue(ActivityLog.objects.filter(todo_list_id=list_id).exists())

    # ------------------------------------------------------------------
    # Tier 3
    # ------------------------------------------------------------------

    def test_export_and_import_round_trip(self):
        list_id = self.make_list("Exported list")
        parent = self.make_item(
            list_id, "Parent task", priority=1, recurrence="weekly", due_date="2026-02-01"
        )
        self.post_json(
            self.client_a,
            reverse("api_item_create", args=[list_id]),
            {"text": "Child task", "parent_id": parent["id"]},
        )

        res = self.client_a.get(reverse("api_export"))
        self.assertEqual(res.status_code, 200)
        self.assertIn("attachment;", res["Content-Disposition"])
        payload = json.loads(res.content)
        self.assertEqual(len(payload["lists"]), 1)
        exported = payload["lists"][0]
        self.assertEqual(exported["title"], "Exported list")
        self.assertEqual(exported["items"][0]["subtasks"][0]["text"], "Child task")

        res_import = self.post_json(self.client_b, reverse("api_import"), payload)
        self.assertEqual(res_import.status_code, 200)
        self.assertEqual(res_import.json()["imported_lists"], 1)
        self.assertEqual(res_import.json()["imported_items"], 2)

        imported = self.client_b.get(reverse("api_lists")).json()["lists"][0]
        self.assertEqual(imported["title"], "Exported list")
        self.assertEqual(imported["items"][0]["text"], "Parent task")
        self.assertEqual(imported["items"][0]["priority"], 1)
        self.assertEqual(imported["items"][0]["recurrence"], "weekly")
        self.assertEqual(imported["items"][0]["subtasks"][0]["text"], "Child task")

    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"
    )
    def test_send_due_reminders_command(self):
        mail.outbox.clear()
        list_id = self.make_list("Reminders")
        today = timezone.localdate().isoformat()
        self.make_item(list_id, "Due today", due_date=today)
        done_item = self.make_item(list_id, "Done already", due_date=today)
        self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[done_item["id"]]),
            {"is_done": True},
        )

        call_command("send_due_reminders", "--days", "0")

        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["alice@example.com"])
        self.assertIn("Due today", message.body)
        self.assertNotIn("Done already", message.body)

    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"
    )
    def test_send_test_email_command(self):
        mail.outbox.clear()

        call_command("send_test_email", "owner@example.com")

        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["owner@example.com"])
        self.assertEqual(message.from_email, settings.DEFAULT_FROM_EMAIL)
        self.assertIn("test message from Astute", message.body)

    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
        ACCOUNT_EMAIL_SUBJECT_PREFIX="[Astute] ",
        DEFAULT_FROM_EMAIL="Astute <noreply@example.com>",
    )
    def test_password_reset_email_delivers_branded_link_and_changes_password(self):
        mail.outbox.clear()
        client = Client()

        res = client.post(
            reverse("account_reset_password"), {"email": self.user_a.email}
        )

        self.assertRedirects(res, reverse("account_reset_password_done"))
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, [self.user_a.email])
        self.assertEqual(message.from_email, "Astute <noreply@example.com>")
        self.assertEqual(message.subject, "[Astute] Reset your password")
        self.assertIn("password reset for your Astute account", message.body)
        self.assertNotIn("example.com", message.body.replace(self.user_a.email, ""))
        reset_url = next(
            line.strip()
            for line in message.body.splitlines()
            if "/accounts/password/reset/key/" in line
        )
        self.assertTrue(reset_url.startswith("http://testserver/"))

        opened = client.get(urlparse(reset_url).path, follow=True)
        self.assertEqual(opened.status_code, 200)
        self.assertContains(opened, "Save password")
        set_password_url = opened.redirect_chain[-1][0]
        new_password = "FreshPass9876!"
        posted = client.post(
            set_password_url,
            {"password1": new_password, "password2": new_password},
        )
        self.assertEqual(posted.status_code, 302)

        self.user_a.refresh_from_db()
        self.assertTrue(self.user_a.check_password(new_password))
        login = client.post(
            reverse("account_login"),
            {"login": self.user_a.email, "password": new_password},
        )
        self.assertEqual(login.status_code, 302)
        self.assertNotIn("/accounts/login/", login.get("Location", ""))

    def test_pwa_manifest_and_service_worker(self):
        manifest = self.client.get(reverse("pwa_manifest"))
        self.assertEqual(manifest.status_code, 200)
        data = manifest.json()
        self.assertEqual(data["start_url"], "/")
        self.assertEqual(data["scope"], "/")
        self.assertEqual(data["display"], "standalone")
        self.assertTrue(any(icon["type"] == "image/svg+xml" for icon in data["icons"]))

        worker = self.client.get(reverse("pwa_service_worker"))
        self.assertEqual(worker.status_code, 200)
        self.assertEqual(worker["Content-Type"], "application/javascript")
        self.assertEqual(worker["Service-Worker-Allowed"], "/")
        self.assertIn(b"addEventListener", worker.content)

    def test_mfa_routes_are_mounted(self):
        anon = Client()
        res = anon.get("/accounts/2fa/")
        self.assertEqual(res.status_code, 302)
        self.assertIn("/accounts/login/", res.url)

        res = self.client_a.get("/accounts/2fa/")
        self.assertEqual(res.status_code, 200)

    def test_dashboard_exposes_new_controls(self):
        res = self.client_a.get(reverse("dashboard"))
        self.assertEqual(res.status_code, 200)
        for marker in (
            'id="search-input"',
            'id="palette-input"',
            'id="trash-modal"',
            'id="activity-modal"',
            'id="toast-action"',
            'id="import-file"',
            'id="new-item-priority"',
            'id="new-item-recurrence"',
            'id="sort-priority-btn"',
        ):
            self.assertContains(res, marker)

    def test_new_endpoints_require_authentication(self):
        anon = Client()
        list_id = self.make_list()
        item = self.make_item(list_id)
        board = self.make_board()
        for url in (
            reverse("api_search"),
            reverse("api_trash"),
            reverse("api_export"),
            reverse("api_list_activity", args=[list_id]),
            reverse("api_item_restore", args=[item["id"]]),
            reverse("api_item_move", args=[item["id"]]),
            reverse("api_boards"),
            reverse("api_board_detail", args=[board.id]),
            reverse("api_board_activity", args=[board.id]),
        ):
            res = anon.get(url) if url != reverse("api_item_restore", args=[item["id"]]) else anon.post(url)
            self.assertEqual(res.status_code, 302, url)
        for url in (
            reverse("api_board_restore", args=[board.id]),
            reverse("api_board_members", args=[board.id]),
        ):
            self.assertEqual(anon.post(url).status_code, 302, url)

    def test_health_endpoint_is_public(self):
        res = Client().get(reverse("health"))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"status": "ok", "database": "ok"})

    @override_settings(
        CRON_SECRET="test-cron-secret",
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    )
    def test_cron_reminders_requires_secret_and_sends_digest(self):
        mail.outbox.clear()
        list_id = self.make_list("Cron reminders")
        self.make_item(list_id, "Cron task", due_date=timezone.localdate().isoformat())

        url = reverse("api_cron_reminders")
        self.assertEqual(Client().get(url).status_code, 401)
        self.assertEqual(
            Client().get(url, HTTP_AUTHORIZATION="Bearer wrong").status_code, 401
        )

        res = Client().get(url, HTTP_AUTHORIZATION="Bearer test-cron-secret")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"status": "ok"})
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("Cron task", mail.outbox[0].body)


class ResendEmailBackendTests(SimpleTestCase):
    @override_settings(
        RESEND_API_KEY="re_test_key",
        DEFAULT_FROM_EMAIL="Astute <noreply@example.com>",
        EMAIL_TIMEOUT=12,
    )
    @patch("tasks.email_backends.requests.post")
    def test_posts_resend_payload(self, post):
        response = Mock(status_code=200)
        response.json.return_value = {"id": "email_123"}
        post.return_value = response
        message = EmailMultiAlternatives(
            subject="Reset your password",
            body="Plain body https://example.test/reset",
            from_email="Astute <noreply@example.com>",
            to=["user@example.com"],
            cc=["cc@example.com"],
            bcc=["bcc@example.com"],
            reply_to=["support@example.com"],
        )
        message.extra_headers["X-Entity-Ref-ID"] = "abc"
        message.attach_alternative("<p>Hello</p>", "text/html")
        message.attach("note.txt", "hello", "text/plain")

        sent = ResendEmailBackend().send_messages([message])

        self.assertEqual(sent, 1)
        args, kwargs = post.call_args
        self.assertEqual(args[0], "https://api.resend.com/emails")
        self.assertEqual(kwargs["headers"]["Authorization"], "Bearer re_test_key")
        self.assertEqual(kwargs["headers"]["Content-Type"], "application/json")
        self.assertEqual(kwargs["timeout"], 12)
        payload = kwargs["json"]
        self.assertEqual(payload["from"], "Astute <noreply@example.com>")
        self.assertEqual(payload["to"], ["user@example.com"])
        self.assertEqual(payload["cc"], ["cc@example.com"])
        self.assertEqual(payload["bcc"], ["bcc@example.com"])
        self.assertEqual(payload["reply_to"], ["support@example.com"])
        self.assertEqual(payload["subject"], "Reset your password")
        self.assertEqual(payload["text"], "Plain body https://example.test/reset")
        self.assertEqual(payload["html"], "<p>Hello</p>")
        self.assertEqual(payload["headers"], {"X-Entity-Ref-ID": "abc"})
        attachment = payload["attachments"][0]
        self.assertEqual(attachment["filename"], "note.txt")
        self.assertEqual(attachment["content_type"], "text/plain")
        self.assertEqual(base64.b64decode(attachment["content"]), b"hello")

    @override_settings(
        RESEND_API_KEY="re_test_key",
        DEFAULT_FROM_EMAIL="Astute <noreply@example.com>",
    )
    @patch("tasks.email_backends.requests.post")
    def test_surfaces_api_errors_and_supports_fail_silently(self, post):
        response = Mock(status_code=422)
        response.json.return_value = {"message": "The from address is not verified"}
        post.return_value = response
        message = EmailMessage(
            subject="Subject",
            body="Body",
            from_email="Astute <noreply@example.com>",
            to=["user@example.com"],
        )

        with self.assertRaisesMessage(
            RuntimeError, "Resend API error 422: The from address is not verified"
        ):
            ResendEmailBackend().send_messages([message])

        with self.assertLogs("tasks.email_backends", level="ERROR"):
            sent = ResendEmailBackend(fail_silently=True).send_messages([message])
        self.assertEqual(sent, 0)

    def test_requires_api_key(self):
        with self.assertRaises(ImproperlyConfigured):
            ResendEmailBackend(api_key="")
