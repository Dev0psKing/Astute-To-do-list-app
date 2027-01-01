import base64
import json
import os
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlparse

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.sites.models import Site
from django.core import mail
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from django.core.mail import EmailMessage, EmailMultiAlternatives
from django.core.management import call_command
from django.test import (
    Client,
    RequestFactory,
    SimpleTestCase,
    TestCase,
    override_settings,
)
from django.urls import reverse
from django.utils import timezone

from allauth.account.models import EmailAddress
from allauth.socialaccount.models import SocialAccount, SocialApp

from .accounts import join_name, split_name, user_display_name, user_full_name
from .analytics import build_analytics, classify_account, is_app_owner
from .email_backends import ResendEmailBackend
from .middleware import LoginRateLimitMiddleware, trusted_client_ip
from .models import (
    ActivityLog,
    Board,
    BoardMember,
    BoardPresence,
    FeedbackReport,
    Invitation,
    KnownDevice,
    ListShare,
    NotificationPreference,
    TodoItem,
    TodoList,
    UserPresence,
)
from .notifications import (
    local_date_for,
    preferences_for,
    unsubscribe_token,
)
from .presence import STATS_CACHE_KEY

User = get_user_model()


class TrustedClientIpTests(SimpleTestCase):
    def test_forwarded_header_does_not_override_connection_peer(self):
        request = RequestFactory().post(
            "/accounts/login/",
            HTTP_X_FORWARDED_FOR="198.51.100.10",
        )
        request.META["REMOTE_ADDR"] = "203.0.113.20"

        self.assertEqual(trusted_client_ip(request), "203.0.113.20")
        self.assertEqual(
            LoginRateLimitMiddleware._client_ip(request), "203.0.113.20"
        )


class TodoAppTests(TestCase):
    def setUp(self):
        self.user_a = User.objects.create_user(
            username="alice", email="alice@example.com", password="StrongPassword123!"
        )
        self.user_b = User.objects.create_user(
            username="bob", email="bob@example.com", password="StrongPassword123!"
        )
        for user in (self.user_a, self.user_b):
            EmailAddress.objects.create(
                user=user, email=user.email, primary=True, verified=True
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

    def test_offline_task_create_retry_is_idempotent_and_list_scoped(self):
        list_id = self.make_list("Offline tasks")
        task_id = "20000000-0000-4000-8000-000000000001"
        url = reverse("api_item_create", args=[list_id])
        payload = {"id": task_id, "text": "Drafted offline"}

        first = self.post_json(self.client_a, url, payload)
        retry = self.post_json(self.client_a, url, payload)

        self.assertEqual(first.status_code, 201)
        self.assertEqual(retry.status_code, 200)
        self.assertEqual(first.json()["item"]["id"], task_id)
        self.assertEqual(retry.json()["item"]["id"], task_id)
        self.assertEqual(TodoItem.objects.filter(todo_list_id=list_id).count(), 1)

        other_list_id = self.make_list("Different list")
        collision = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[other_list_id]),
            payload,
        )
        self.assertEqual(collision.status_code, 409)
        self.assertEqual(TodoItem.objects.filter(id=task_id).count(), 1)

    # ------------------------------------------------------------------
    # Core authentication / isolation (original suite)
    # ------------------------------------------------------------------

    def test_anonymous_user_redirected_to_login(self):
        # Anonymous root is now the public landing page (it links to
        # signup/login); signed-in users still get the dashboard there.
        anon = Client()
        res_dash = anon.get(reverse("dashboard"))
        self.assertEqual(res_dash.status_code, 200)
        self.assertContains(res_dash, 'href="%s"' % reverse("account_signup"))
        self.assertContains(res_dash, 'href="%s"' % reverse("account_login"))
        self.assertTemplateUsed(res_dash, "tasks/landing.html")

        res_api = anon.get(reverse("api_lists"))
        self.assertEqual(res_api.status_code, 302)

    def test_landing_shows_live_stats_and_demo_form(self):
        cache.delete(STATS_CACHE_KEY)
        anon = Client()
        res = anon.get(reverse("dashboard"))
        self.assertContains(res, 'action="%s"' % reverse("demo_login"))
        self.assertContains(res, "<strong>2</strong> Members")
        self.assertContains(res, 'href="#compare"')
        self.assertContains(res, 'href="#open-source"')

    def test_demo_login_signs_in_demo_user_and_get_is_rejected(self):
        cache.clear()
        judge = User.objects.create_user(
            username="judge_demo",
            email="judge@todoapp.demo",
            password="JudgeDemoPassword2026!",
        )
        anon = Client()
        with override_settings(
            DEMO_LOGIN_EMAIL="judge@todoapp.demo",
            DEMO_LOGIN_PASSWORD="JudgeDemoPassword2026!",
        ):
            self.assertEqual(anon.get(reverse("demo_login")).status_code, 405)
            res = anon.post(reverse("demo_login"))
        self.assertEqual(res.status_code, 302)
        self.assertEqual(res.url, reverse("dashboard"))
        self.assertEqual(int(anon.session["_auth_user_id"]), judge.pk)

    def test_demo_login_unavailable_without_demo_user(self):
        cache.clear()
        anon = Client()
        with override_settings(
            DEMO_LOGIN_EMAIL="judge@todoapp.demo",
            DEMO_LOGIN_PASSWORD="JudgeDemoPassword2026!",
        ):
            res = anon.post(reverse("demo_login"))
        self.assertEqual(res.status_code, 302)
        self.assertNotIn("_auth_user_id", anon.session)
        landing = anon.get(reverse("dashboard"))
        self.assertContains(landing, "live demo is unavailable")

    def test_demo_login_keeps_signed_in_user(self):
        cache.clear()
        res = self.client_a.post(reverse("demo_login"))
        self.assertEqual(res.status_code, 302)
        self.assertEqual(int(self.client_a.session["_auth_user_id"]), self.user_a.pk)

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
        self.assertEqual(payload["version"], 2)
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

    def test_card_notes_create_update_normalization_and_validation(self):
        list_id = self.make_list("Notes list")
        bare = self.make_item(list_id, "No notes card")
        self.assertEqual(bare["notes"], "")

        item = self.make_item(
            list_id,
            "Has notes",
            notes="Line one\r\nLine two\rTrailing\n",
        )
        self.assertEqual(item["notes"], "Line one\nLine two\nTrailing\n")

        url = reverse("api_item_detail", args=[item["id"]])
        res = self.patch_json(
            self.client_a,
            url,
            {"notes": "  Keep leading and trailing \n\n"},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            res.json()["item"]["notes"], "  Keep leading and trailing \n\n"
        )

        # Whitespace-only and null notes collapse to an empty string.
        res = self.patch_json(self.client_a, url, {"notes": "   \n\t  "})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["item"]["notes"], "")

        res = self.patch_json(self.client_a, url, {"notes": None})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["item"]["notes"], "")

        for bad in (123, ["line"], {"a": 1}, True):
            res = self.patch_json(self.client_a, url, {"notes": bad})
            self.assertEqual(res.status_code, 400)

        too_long = "a" * 10001
        self.assertEqual(
            self.patch_json(self.client_a, url, {"notes": too_long}).status_code,
            400,
        )
        exact = "b" * 10000
        res = self.patch_json(self.client_a, url, {"notes": exact})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["item"]["notes"], exact)

        # item_create accepts optional notes and validates like PATCH.
        created = self.make_item(list_id, "Create with notes", notes="Hello\r\nworld")
        self.assertEqual(created["notes"], "Hello\nworld")
        self.assertEqual(
            self.post_json(
                self.client_a,
                reverse("api_item_create", args=[list_id]),
                {"text": "Bad notes", "notes": 42},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.post_json(
                self.client_a,
                reverse("api_item_create", args=[list_id]),
                {"text": "Too long notes", "notes": "c" * 10001},
            ).status_code,
            400,
        )

    def test_notes_only_edits_do_not_log_activity(self):
        list_id = self.make_list("Notes activity")
        item = self.make_item(list_id, "Quiet card")
        before = list(
            ActivityLog.objects.filter(todo_list_id=list_id).values_list(
                "action", "detail"
            )
        )
        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"notes": "First note\nsecond line"},
        )
        self.assertEqual(res.status_code, 200)
        after = list(
            ActivityLog.objects.filter(todo_list_id=list_id).values_list(
                "action", "detail"
            )
        )
        self.assertEqual(before, after)
        self.assertNotIn("First note", " ".join(detail for _, detail in after))

        # A combined text + notes edit logs only the text change.
        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"text": "Renamed card", "notes": "Another note"},
        )
        self.assertEqual(res.status_code, 200)
        entries = ActivityLog.objects.filter(todo_list_id=list_id)
        self.assertEqual(entries.count(), len(before) + 1)
        self.assertEqual(entries.order_by("-created_at").first().action, "item.update")
        self.assertIn("Renamed card", entries.order_by("-created_at").first().detail)
        self.assertNotIn("Another note", entries.order_by("-created_at").first().detail)

    def test_card_notes_respect_viewer_permissions(self):
        board = self.create_board("Notes board")
        list_id = board["lists"][0]["id"]
        item = self.make_item(list_id, "Owner card", notes="Owner-only context")
        self.assertEqual(self.invite(board["id"], role="editor").status_code, 200)
        changed = self.patch_json(
            self.client_a,
            reverse("api_board_member_detail", args=[board["id"], self.user_b.id]),
            {"role": "viewer"},
        )
        self.assertEqual(changed.status_code, 200)

        viewer_board = self.client_b.get(
            reverse("api_board_detail", args=[board["id"]])
        )
        self.assertEqual(viewer_board.status_code, 200)
        viewer_item = viewer_board.json()["board"]["lists"][0]["items"][0]
        self.assertEqual(viewer_item["notes"], "Owner-only context")
        res = self.patch_json(
            self.client_b,
            reverse("api_item_detail", args=[item["id"]]),
            {"notes": "Viewer edit"},
        )
        self.assertEqual(res.status_code, 403)
        owner_lists = self.client_a.get(reverse("api_lists")).json()["lists"]
        owner_list = next(lst for lst in owner_lists if lst["id"] == list_id)
        self.assertEqual(owner_list["items"][0]["notes"], "Owner-only context")

    def test_search_matches_card_notes_globally_and_on_board(self):
        list_id = self.make_list("Groceries")
        self.make_item(list_id, "Buy milk", notes="Remember oat milk and coupon")
        self.make_item(list_id, "Bake bread")
        parent = self.make_item(list_id, "Plan trip")
        self.post_json(
            self.client_a,
            reverse("api_item_create", args=[list_id]),
            {"text": "Book flights", "parent_id": parent["id"], "notes": "use miles"},
        )

        res = self.client_a.get(reverse("api_search"), {"q": "oat milk"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            [hit["item"]["text"] for hit in res.json()["results"]], ["Buy milk"]
        )
        res = self.client_a.get(reverse("api_search"), {"q": "use miles"})
        self.assertEqual(
            [hit["item"]["text"] for hit in res.json()["results"]], ["Book flights"]
        )
        self.assertEqual(
            [lst["title"] for lst in self.client_a.get(reverse("api_lists"), {"q": "coupon"}).json()["lists"]],
            ["Groceries"],
        )
        self.assertEqual(
            [lst["title"] for lst in self.client_a.get(reverse("api_lists"), {"q": "use miles"}).json()["lists"]],
            ["Groceries"],
        )

        # Deleted cards' notes no longer match either search path.
        deleted = self.make_item(list_id, "Deleted card", notes="secretnotephrase")
        self.client_a.delete(reverse("api_item_detail", args=[deleted["id"]]))
        self.assertEqual(
            self.client_a.get(reverse("api_search"), {"q": "secretnotephrase"}).json()["results"],
            [],
        )
        self.assertEqual(
            self.client_a.get(reverse("api_lists"), {"q": "secretnotephrase"}).json()["lists"],
            [],
        )

        # Notes on another user's private card never leak into search.
        other = TodoList.objects.create(
            title="Bob private notes",
            board=self.make_board("Bob notes board", self.user_b),
            owner=self.user_b,
        )
        TodoItem.objects.create(
            todo_list=other, text="Private card", notes="bobnotesecret"
        )
        self.assertEqual(
            self.client_a.get(reverse("api_search"), {"q": "bobnotesecret"}).json()["results"],
            [],
        )

    def test_recurring_task_copies_notes_to_next_occurrence(self):
        list_id = self.make_list("Recurring notes")
        item = self.make_item(
            list_id,
            "Weekly review",
            due_date="2026-03-01",
            recurrence="weekly",
            notes="Check metrics\nAsk team",
        )
        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"is_done": True},
        )
        self.assertEqual(res.status_code, 200)
        next_item = res.json()["next_item"]
        self.assertEqual(next_item["notes"], "Check metrics\nAsk team")
        self.assertEqual(next_item["due_date"], "2026-03-08")

    def test_export_and_import_round_trip_card_notes(self):
        list_id = self.make_list("Notes export")
        parent = self.make_item(
            list_id,
            "Parent notes card",
            notes="Parent line 1\nParent line 2\n",
        )
        self.post_json(
            self.client_a,
            reverse("api_item_create", args=[list_id]),
            {
                "text": "Subtask notes card",
                "parent_id": parent["id"],
                "notes": "Subtask context",
            },
        )

        payload = self.client_a.get(reverse("api_export")).json()
        exported = payload["lists"][0]["items"][0]
        self.assertEqual(exported["notes"], "Parent line 1\nParent line 2\n")
        self.assertEqual(exported["subtasks"][0]["notes"], "Subtask context")

        res = self.post_json(self.client_b, reverse("api_import"), payload)
        self.assertEqual(res.status_code, 200)
        imported = self.client_b.get(reverse("api_lists")).json()["lists"][0]
        self.assertEqual(imported["items"][0]["notes"], "Parent line 1\nParent line 2\n")
        self.assertEqual(
            imported["items"][0]["subtasks"][0]["notes"], "Subtask context"
        )

        # Legacy files without notes stay valid; bad/long values are sanitized.
        legacy_payload = {
            "version": 1,
            "lists": [
                {
                    "title": "Legacy notes",
                    "items": [
                        {
                            "text": "No notes field",
                            "subtasks": [{"text": "Old subtask"}],
                        },
                        {
                            "text": "Bad notes value",
                            "notes": 123,
                            "subtasks": [{"text": "Bad sub notes", "notes": ["x"]}],
                        },
                        {
                            "text": "Long notes value",
                            "notes": "z" * 10050,
                        },
                        {
                            "text": "Blank notes value",
                            "notes": "  \r\n  ",
                        },
                    ],
                }
            ],
        }
        res = self.post_json(self.client_b, reverse("api_import"), legacy_payload)
        self.assertEqual(res.status_code, 200)
        imported_lists = self.client_b.get(reverse("api_lists")).json()["lists"]
        legacy = next(lst for lst in imported_lists if lst["title"] == "Legacy notes")
        by_text = {card["text"]: card for card in legacy["items"]}
        self.assertEqual(by_text["No notes field"]["notes"], "")
        self.assertEqual(by_text["No notes field"]["subtasks"][0]["notes"], "")
        self.assertEqual(by_text["Bad notes value"]["notes"], "")
        self.assertEqual(by_text["Bad notes value"]["subtasks"][0]["notes"], "")
        self.assertEqual(len(by_text["Long notes value"]["notes"]), 10000)
        self.assertEqual(by_text["Blank notes value"]["notes"], "")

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
        self.assertEqual(data["name"], "Astute")
        self.assertEqual(data["short_name"], "Astute")
        self.assertEqual(data["theme_color"], "#091727")
        self.assertEqual(data["background_color"], "#091727")
        self.assertTrue(any(icon["type"] == "image/svg+xml" for icon in data["icons"]))
        self.assertTrue(
            any(icon["sizes"] == "192x192" and icon["type"] == "image/png" for icon in data["icons"])
        )
        self.assertTrue(
            any(
                icon["sizes"] == "512x512"
                and icon["type"] == "image/png"
                and icon["purpose"] == "maskable"
                for icon in data["icons"]
            )
        )

        worker = self.client.get(reverse("pwa_service_worker"))
        self.assertEqual(worker.status_code, 200)
        self.assertEqual(worker["Content-Type"], "application/javascript")
        self.assertEqual(worker["Service-Worker-Allowed"], "/")
        self.assertIn(b"addEventListener", worker.content)
        self.assertIn(b"todo-shell-v20", worker.content)
        self.assertIn(b"/static/offline-app.js", worker.content)
        self.assertIn(b"Static assets: hashed files are immutable", worker.content)
        self.assertIn(
            b"API responses can contain authenticated user data", worker.content
        )
        self.assertNotIn(
            b"caches.match(request)", worker.content.split(b"API responses")[1]
        )

    def test_offline_app_bundle_is_not_immutable_cached(self):
        config = json.loads((settings.BASE_DIR / "vercel.json").read_text())
        offline_rule = next(
            rule
            for rule in config["headers"]
            if rule["source"] == "/static/offline-app.js"
        )
        cache_control = next(
            header["value"]
            for header in offline_rule["headers"]
            if header["key"].lower() == "cache-control"
        )
        self.assertIn("max-age=0", cache_control)
        self.assertIn("must-revalidate", cache_control)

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
            'id="touch-move-hint"',
            'id="touch-move-hint-text"',
            'id="touch-move-hint-dismiss"',
            'href="%s"' % reverse("docs_hub"),
            'href="%s"' % reverse("report_bug"),
            'href="%s"' % reverse("send_feedback"),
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


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    SITE_URL="https://astute.example.test",
)
class NotificationAndPresenceTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()
        self.user = User.objects.create_user(
            username="ada",
            email="ada@example.com",
            password="StrongPassword123!",
        )
        self.other = User.objects.create_user(
            username="obi",
            email="obi@example.com",
            password="StrongPassword123!",
        )
        for user in (self.user, self.other):
            EmailAddress.objects.create(
                user=user, email=user.email, primary=True, verified=True
            )

    def login(self, client, email, password="StrongPassword123!", **extra):
        return client.post(
            reverse("account_login"),
            {"login": email, "password": password},
            **extra,
        )

    def make_board_list(
        self, owner, board_name="Client ops", list_title="Groceries"
    ):
        board = Board.objects.create(name=board_name, owner=owner)
        todo_list = TodoList.objects.create(
            title=list_title, board=board, owner=owner
        )
        return board, todo_list

    def test_signup_sends_welcome_email_with_opt_out_links(self):
        client = Client()
        response = client.post(
            reverse("account_signup"),
            {
                "name": "New Member",
                "email": "newmember@example.com",
                "password1": "NewMemberPass2026!",
                "password2": "NewMemberPass2026!",
            },
        )

        self.assertEqual(response.status_code, 302)
        new_user = User.objects.get(email="newmember@example.com")
        self.assertEqual(new_user.first_name, "New")
        self.assertEqual(new_user.last_name, "Member")
        self.assertEqual(len(mail.outbox), 2)
        self.assertFalse(
            EmailAddress.objects.get(user=new_user, email=new_user.email).verified
        )
        self.assertNotIn("_auth_user_id", client.session)
        message = next(
            message for message in mail.outbox if "Welcome to Astute" in message.subject
        )
        self.assertTrue(
            any("Confirm" in message.subject for message in mail.outbox)
        )
        self.assertEqual(message.to, [new_user.email])
        self.assertIn("Welcome to Astute", message.subject)
        self.assertIn("https://astute.example.test/", message.body)
        self.assertIn("/accounts/notifications/", message.body)
        self.assertIn(
            "/accounts/notifications/unsubscribe/?token=", message.body
        )
        self.assertTrue(message.alternatives)
        self.assertEqual(message.alternatives[0][1], "text/html")
        self.assertIn("Welcome aboard", message.alternatives[0][0])

    def test_password_login_requires_verified_email(self):
        user = User.objects.create_user(
            username="unverified",
            email="unverified@example.com",
            password="StrongPassword123!",
        )
        EmailAddress.objects.create(
            user=user,
            email=user.email,
            primary=True,
            verified=False,
        )
        client = Client()

        client.post(
            reverse("account_login"),
            {"login": user.email, "password": "StrongPassword123!"},
        )

        self.assertNotIn("_auth_user_id", client.session)

    def test_login_alert_sent_only_for_new_devices(self):
        first = Client()
        response = self.login(first, self.user.email)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(mail.outbox, [])
        self.assertEqual(KnownDevice.objects.filter(user=self.user).count(), 1)

        second = Client()
        response = self.login(
            second,
            self.user.email,
            HTTP_USER_AGENT="Mozilla/5.0 (X11; Linux x86_64) Firefox/128.0",
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, [self.user.email])
        self.assertIn("New sign-in to your Astute account", message.subject)
        self.assertIn("Firefox on Linux", message.body)
        self.assertIn("https://astute.example.test/accounts/2fa/", message.body)
        self.assertIn(
            "/accounts/notifications/unsubscribe/?token=", message.body
        )
        self.assertEqual(KnownDevice.objects.filter(user=self.user).count(), 2)

        logout_response = second.post(reverse("account_logout"))
        self.assertEqual(logout_response.status_code, 302)
        response = self.login(
            second,
            self.user.email,
            HTTP_USER_AGENT="Mozilla/5.0 (X11; Linux x86_64) Firefox/128.0",
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(len(mail.outbox), 1)

    def test_login_alert_respects_toggle(self):
        NotificationPreference.objects.create(
            user=self.user, login_alerts=False
        )

        first = Client()
        self.assertEqual(self.login(first, self.user.email).status_code, 302)
        second = Client()
        self.assertEqual(self.login(second, self.user.email).status_code, 302)

        self.assertEqual(mail.outbox, [])
        self.assertEqual(KnownDevice.objects.filter(user=self.user).count(), 2)

    def test_unsubscribe_turns_off_deadline_reminders(self):
        token = unsubscribe_token(self.user, "deadline")
        url = f"{reverse('notification_unsubscribe')}?token={token}"
        anonymous = Client()

        page = anonymous.get(url)
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "deadline reminders")
        self.assertContains(page, self.user.email)

        response = anonymous.post(url, {"token": token})
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "You are unsubscribed")
        preference = preferences_for(self.user)
        self.assertFalse(preference.deadline_reminders)
        self.assertTrue(preference.login_alerts)

        again = anonymous.get(url)
        self.assertContains(again, "already turned off")

    def test_unsubscribe_all_turns_off_both_channels(self):
        token = unsubscribe_token(self.user, "all")
        response = Client().post(
            reverse("notification_unsubscribe"), {"token": token}
        )
        self.assertEqual(response.status_code, 200)
        preference = preferences_for(self.user)
        self.assertFalse(preference.deadline_reminders)
        self.assertFalse(preference.login_alerts)

    def test_unsubscribe_rejects_invalid_token(self):
        response = Client().get(
            reverse("notification_unsubscribe"), {"token": "not-a-valid-token"}
        )
        self.assertEqual(response.status_code, 400)
        self.assertContains(
            response, "invalid or has expired", status_code=400
        )

    def test_notification_settings_requires_login_and_saves(self):
        anonymous = Client()
        response = anonymous.get(reverse("notification_settings"))
        self.assertEqual(response.status_code, 302)
        self.assertIn("/accounts/login/", response["Location"])

        client = Client()
        self.assertEqual(self.login(client, self.user.email).status_code, 302)
        self.assertEqual(mail.outbox, [])

        page = client.get(reverse("notification_settings"))
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "Deadline reminders")
        self.assertContains(page, "New-device login alerts")
        self.assertContains(page, "Reminder timing")

        response = client.post(
            reverse("notification_settings"),
            {
                "login_alerts": "on",
                "reminder_lead_days": "3",
                "timezone": "Africa/Lagos",
            },
        )
        self.assertRedirects(response, reverse("notification_settings"))
        preference = preferences_for(self.user)
        self.assertFalse(preference.deadline_reminders)
        self.assertTrue(preference.login_alerts)
        self.assertEqual(preference.reminder_lead_days, 3)
        self.assertEqual(preference.timezone, "Africa/Lagos")

        bad = client.post(
            reverse("notification_settings"),
            {
                "deadline_reminders": "on",
                "login_alerts": "on",
                "reminder_lead_days": "99",
                "timezone": "Mars/Olympus",
            },
        )
        self.assertEqual(bad.status_code, 200)
        self.assertContains(bad, "form-error")
        preference.refresh_from_db()
        self.assertEqual(preference.reminder_lead_days, 3)
        self.assertEqual(preference.timezone, "Africa/Lagos")

    def test_local_date_for_uses_requested_timezone(self):
        moment = datetime(2026, 12, 16, 12, 0, tzinfo=dt_timezone.utc)
        self.assertEqual(
            local_date_for("Pacific/Kiritimati", moment), date(2026, 12, 17)
        )
        self.assertEqual(
            local_date_for("Pacific/Honolulu", moment), date(2026, 12, 16)
        )
        self.assertEqual(
            local_date_for("Not/AZone", moment), date(2026, 12, 16)
        )

    def test_stats_requires_login_and_returns_cached_counts_only(self):
        self.assertEqual(
            Client().get(reverse("api_stats")).status_code, 302
        )

        staff = User.objects.create_user(
            username="staff",
            email="staff@example.com",
            password="StrongPassword123!",
            is_staff=True,
        )
        demo = User.objects.create_user(
            username="judge",
            email="judge@todoapp.demo",
            password="StrongPassword123!",
        )
        now = timezone.now()
        UserPresence.objects.update_or_create(
            user=self.user, defaults={"last_seen_at": now}
        )
        UserPresence.objects.update_or_create(
            user=self.other,
            defaults={"last_seen_at": now - timedelta(minutes=10)},
        )
        UserPresence.objects.update_or_create(
            user=staff, defaults={"last_seen_at": now}
        )
        UserPresence.objects.update_or_create(
            user=demo, defaults={"last_seen_at": now}
        )

        client = Client()
        self.assertEqual(self.login(client, self.user.email).status_code, 302)
        response = client.get(reverse("api_stats"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(), {"members": 2, "active_now": 1}
        )
        self.assertNotContains(response, self.user.email)
        self.assertNotContains(response, self.other.email)

        User.objects.create_user(
            username="newcomer",
            email="newcomer@example.com",
            password="StrongPassword123!",
        )
        cached = client.get(reverse("api_stats")).json()
        self.assertEqual(cached, {"members": 2, "active_now": 1})

        cache.clear()
        fresh = client.get(reverse("api_stats")).json()
        self.assertEqual(fresh, {"members": 3, "active_now": 1})

    def test_auth_pages_show_community_counts_without_identities(self):
        User.objects.create_user(
            username="staff3",
            email="staff3@example.com",
            password="StrongPassword123!",
            is_staff=True,
        )
        User.objects.create_user(
            username="judge3",
            email="judge3@todoapp.demo",
            password="StrongPassword123!",
        )
        User.objects.create_user(
            username="inactive",
            email="inactive@example.com",
            password="StrongPassword123!",
            is_active=False,
        )
        UserPresence.objects.update_or_create(
            user=self.other, defaults={"last_seen_at": timezone.now()}
        )

        response = Client().get(reverse("account_login"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'class="auth-community"')
        self.assertContains(response, 'data-community-members="2"')
        self.assertContains(response, 'data-community-active="1"')
        self.assertContains(response, "Online now")
        self.assertNotContains(response, self.user.email)
        self.assertNotContains(response, self.other.email)

    def test_login_refreshes_community_counts_without_showing_a_toast(self):
        client = Client()
        self.assertEqual(self.login(client, self.user.email).status_code, 302)

        page = client.get(reverse("dashboard"))
        self.assertNotContains(page, "data-login-members")
        self.assertNotContains(page, "data-login-active")

        again = client.get(reverse("dashboard"))
        self.assertNotContains(again, "data-login-members")
        self.assertNotContains(again, "data-login-active")

    def test_presence_middleware_throttles_and_skips_excluded_accounts(self):
        staff = User.objects.create_user(
            username="staff2",
            email="staff2@example.com",
            password="StrongPassword123!",
            is_staff=True,
        )
        demo = User.objects.create_user(
            username="judge2",
            email="judge2@todoapp.demo",
            password="StrongPassword123!",
        )
        old = timezone.now() - timedelta(seconds=120)
        UserPresence.objects.update_or_create(
            user=self.user, defaults={"last_seen_at": old}
        )

        client = Client()
        client.force_login(self.user)
        page = client.get(reverse("dashboard"))
        self.assertContains(page, 'id="side-stats"')
        self.assertContains(page, reverse("notification_settings"))
        presence = UserPresence.objects.get(user=self.user)
        self.assertGreater(presence.last_seen_at, old)
        first_seen = presence.last_seen_at

        client.get(reverse("dashboard"))
        presence.refresh_from_db()
        self.assertEqual(presence.last_seen_at, first_seen)

        for excluded in (staff, demo):
            excluded_client = Client()
            excluded_client.force_login(excluded)
            excluded_client.get(reverse("dashboard"))
        self.assertFalse(
            UserPresence.objects.filter(user__in=[staff, demo]).exists()
        )

    def test_due_digest_uses_preferences_and_includes_links(self):
        board, todo_list = self.make_board_list(self.user)
        today = timezone.localdate()
        TodoItem.objects.create(
            todo_list=todo_list, text="Due today card", due_date=today
        )
        TodoItem.objects.create(
            todo_list=todo_list,
            text="Later card",
            due_date=today + timedelta(days=3),
        )

        call_command("send_due_reminders", "--days", "1")

        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, [self.user.email])
        self.assertIn("Due today card", message.body)
        self.assertNotIn("Later card", message.body)
        self.assertIn(
            f"https://astute.example.test/?board={board.id}", message.body
        )
        self.assertIn(
            "https://astute.example.test/accounts/notifications/",
            message.body,
        )
        self.assertIn(
            "/accounts/notifications/unsubscribe/?token=", message.body
        )
        self.assertIn(
            f"https://astute.example.test/?board={board.id}",
            message.alternatives[0][0],
        )
        preference = preferences_for(self.user)
        self.assertIsNotNone(preference.last_digest_sent_at)

        mail.outbox.clear()
        call_command("send_due_reminders")
        self.assertEqual(mail.outbox, [])

        preference.reminder_lead_days = 3
        preference.last_digest_sent_at = timezone.now() - timedelta(days=1)
        preference.save()
        mail.outbox.clear()
        call_command("send_due_reminders")
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("Later card", mail.outbox[0].body)

        preference.deadline_reminders = False
        preference.last_digest_sent_at = timezone.now() - timedelta(days=2)
        preference.save()
        mail.outbox.clear()
        call_command("send_due_reminders")
        self.assertEqual(mail.outbox, [])

    @patch("tasks.notifications.timezone.now")
    def test_due_digest_respects_recipient_timezone(self, mocked_now):
        fixed = datetime(2026, 12, 16, 12, 0, tzinfo=dt_timezone.utc)
        mocked_now.return_value = fixed
        kiri = User.objects.create_user(
            username="kiri",
            email="kiri@example.com",
            password="StrongPassword123!",
        )
        hono = User.objects.create_user(
            username="hono",
            email="hono@example.com",
            password="StrongPassword123!",
        )
        NotificationPreference.objects.create(
            user=kiri, reminder_lead_days=0, timezone="Pacific/Kiritimati"
        )
        NotificationPreference.objects.create(
            user=hono, reminder_lead_days=0, timezone="Pacific/Honolulu"
        )
        _, todo_list = self.make_board_list(
            kiri, board_name="Island ops", list_title="Today"
        )
        ListShare.objects.create(todo_list=todo_list, user=hono)
        TodoItem.objects.create(
            todo_list=todo_list,
            text="Local tomorrow card",
            due_date=date(2026, 12, 17),
        )

        call_command("send_due_reminders")

        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, [kiri.email])
        self.assertIn("Local tomorrow card", message.body)
        self.assertIn("2026-12-17", message.body)
        self.assertEqual(
            NotificationPreference.objects.get(user=kiri).last_digest_sent_at,
            fixed,
        )
        self.assertIsNone(
            NotificationPreference.objects.get(
                user=hono
            ).last_digest_sent_at
        )

        mail.outbox.clear()
        call_command("send_due_reminders")
        self.assertEqual(mail.outbox, [])


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    SITE_URL="https://astute.example.test",
)
class AccountNameTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()
        self.user = User.objects.create_user(
            username="legendary",
            email="legendarycolins@example.com",
            password="StrongPassword123!",
        )
        EmailAddress.objects.create(
            user=self.user, email=self.user.email, primary=True, verified=True
        )
        self.client = Client()
        self.client.force_login(self.user)

    def test_signup_collects_name_and_stores_it(self):
        anonymous = Client()
        response = anonymous.post(
            reverse("account_signup"),
            {
                "name": "Ada Lovelace",
                "email": "newmember@example.com",
                "password1": "NewMemberPass2026!",
                "password2": "NewMemberPass2026!",
            },
        )
        self.assertEqual(response.status_code, 302)
        user = User.objects.get(email="newmember@example.com")
        self.assertEqual((user.first_name, user.last_name), ("Ada", "Lovelace"))
        self.assertEqual(user_full_name(user), "Ada Lovelace")
        self.assertEqual(len(mail.outbox), 2)
        self.assertTrue(
            any(
                "Welcome to Astute, Ada Lovelace!" in message.body
                for message in mail.outbox
            )
        )
        self.assertFalse(
            EmailAddress.objects.get(user=user, email=user.email).verified
        )

    def test_signup_requires_a_name(self):
        anonymous = Client()
        response = anonymous.post(
            reverse("account_signup"),
            {
                "email": "noname@example.com",
                "password1": "NewMemberPass2026!",
                "password2": "NewMemberPass2026!",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("name", response.context["form"].errors)
        self.assertContains(response, 'aria-invalid="true"')
        self.assertFalse(User.objects.filter(email="noname@example.com").exists())
        self.assertEqual(mail.outbox, [])

    def test_profile_name_requires_login_and_saves_or_clears(self):
        anonymous = Client()
        response = anonymous.get(reverse("profile_settings"))
        self.assertEqual(response.status_code, 302)
        self.assertIn("/accounts/login/", response["Location"])

        page = self.client.get(reverse("profile_settings"))
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "Save name")
        self.assertContains(page, reverse("profile_settings"))

        saved = self.client.post(
            reverse("profile_settings"), {"name": "  legendary   colins  "}
        )
        self.assertRedirects(
            saved, reverse("profile_settings"), fetch_redirect_response=False
        )
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, "legendary")
        self.assertEqual(self.user.last_name, "colins")
        self.assertEqual(user_display_name(self.user), "legendary colins")
        page = self.client.get(reverse("profile_settings"))
        self.assertContains(page, "Name saved.")
        self.assertContains(page, 'value="legendary colins"')

        cleared = self.client.post(reverse("profile_settings"), {"name": ""})
        self.assertRedirects(
            cleared, reverse("profile_settings"), fetch_redirect_response=False
        )
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, "")
        self.assertEqual(self.user.last_name, "")
        self.assertEqual(
            user_display_name(self.user), "legendarycolins@example.com"
        )

    def test_profile_rejects_very_long_name(self):
        response = self.client.post(
            reverse("profile_settings"), {"name": "x" * 151}
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("name", response.context["form"].errors)
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, "")
        self.assertEqual(self.user.last_name, "")

    def test_name_helpers_handle_whitespace_and_fallback(self):
        self.assertEqual(
            split_name("  Ada   Lovelace Byron "), ("Ada", "Lovelace Byron")
        )
        self.assertEqual(split_name("Prince"), ("Prince", ""))
        self.assertEqual(join_name("Ada", "Lovelace"), "Ada Lovelace")
        user = User(username="noname", email="noname@example.com")
        self.assertEqual(user_full_name(user), "")
        self.assertEqual(user_display_name(user), "noname@example.com")
        user.first_name = "Ada"
        user.last_name = "Lovelace"
        self.assertEqual(user_display_name(user), "Ada Lovelace")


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


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    SITE_URL="https://astute.example.test",
)
class CollaborationInvitationTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()
        self.owner = User.objects.create_user(
            username="owner", email="owner@example.com", password="StrongPassword123!"
        )
        self.other = User.objects.create_user(
            username="other", email="other@example.com", password="StrongPassword123!"
        )
        EmailAddress.objects.create(
            user=self.owner, email=self.owner.email, primary=True, verified=True
        )
        EmailAddress.objects.create(
            user=self.other, email=self.other.email, primary=True, verified=True
        )
        self.client_owner = Client()
        self.client_owner.force_login(self.owner)
        self.client_other = Client()
        self.client_other.force_login(self.other)

    def post_json(self, client, url, payload):
        return client.post(url, data=json.dumps(payload), content_type="application/json")

    def create_board(self, name="Team board"):
        res = self.post_json(self.client_owner, reverse("api_boards"), {"name": name})
        self.assertEqual(res.status_code, 201)
        return res.json()["board"]

    def invite_to_board(self, board_id, email="newbie@example.com", role="editor"):
        return self.post_json(
            self.client_owner,
            reverse("api_board_members", args=[board_id]),
            {"email": email, "role": role},
        )

    def share_list(self, list_id, email="guest@example.com"):
        return self.post_json(
            self.client_owner,
            reverse("api_list_share", args=[list_id]),
            {"email": email},
        )

    def test_board_invite_emails_non_user_and_accepts_after_signup(self):
        board = self.create_board()
        board_id = board["id"]

        res = self.invite_to_board(board_id, "newbie@example.com", "viewer")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["invitation_sent"])
        pending = res.json()["board"]["pending_invites"]
        self.assertEqual(len(pending), 1)
        self.assertEqual(pending[0]["email"], "newbie@example.com")
        self.assertEqual(pending[0]["role"], "viewer")

        invitation = Invitation.objects.get(email="newbie@example.com")
        self.assertEqual(invitation.kind, Invitation.KIND_BOARD)
        self.assertEqual(invitation.role, "viewer")
        self.assertAlmostEqual(
            (invitation.expires_at - timezone.now()).days, 14, delta=1
        )

        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["newbie@example.com"])
        self.assertIn("owner@example.com invited you to Team board", message.subject)
        invite_path = f"/invite/{invitation.token}/"
        self.assertIn(f"https://astute.example.test{invite_path}", message.body)
        self.assertIn("Team board", message.body)
        self.assertIn("viewer", message.body)
        self.assertIn("14 days", message.body)
        self.assertIn("Team board", message.alternatives[0][0])

        anonymous = Client()
        page = anonymous.get(invite_path)
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "Create an account")
        self.assertContains(page, "email=newbie%40example.com")
        self.assertContains(page, "next=%2Finvite%2F")

        # Signing out of the invite leads to signup with the address prefilled,
        # then back to the invite to accept it.
        mail.outbox.clear()
        signup = anonymous.post(
            reverse("account_signup"),
            {
                "name": "Newbie Person",
                "email": "newbie@example.com",
                "password1": "NewMemberPass2026!",
                "password2": "NewMemberPass2026!",
                "next": invite_path,
            },
        )
        self.assertEqual(signup.status_code, 302)
        self.assertIn("/accounts/confirm-email/", signup.url)
        self.assertEqual(len(mail.outbox), 2)
        self.assertTrue(
            any("Welcome to Astute" in message.subject for message in mail.outbox)
        )

        new_user = User.objects.get(email="newbie@example.com")
        verified_email = EmailAddress.objects.get(
            user=new_user, email="newbie@example.com"
        )
        self.assertFalse(verified_email.verified)
        verified_email.verified = True
        verified_email.save(update_fields=["verified"])
        anonymous.force_login(new_user)
        page_after_signup = anonymous.get(invite_path)
        self.assertContains(page_after_signup, "Accept invitation")

        accepted = anonymous.post(invite_path)
        self.assertEqual(accepted.status_code, 302)
        self.assertIn(f"/?board={board_id}", accepted.url)

        invitation.refresh_from_db()
        new_user = User.objects.get(email="newbie@example.com")
        self.assertIsNotNone(invitation.accepted_at)
        self.assertEqual(invitation.accepted_by, new_user)
        membership = BoardMember.objects.get(board_id=board_id, user=new_user)
        self.assertEqual(membership.role, "viewer")

        detail = anonymous.get(reverse("api_board_detail", args=[board_id]))
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["board"]["role"], "viewer")
        self.assertEqual(detail.json()["board"]["pending_invites"], [])

        again = anonymous.get(invite_path)
        self.assertContains(again, "already been accepted")

    def test_list_invite_accepts_after_login_and_grants_single_list(self):
        board = self.create_board()
        first_list = board["lists"][0]

        res = self.share_list(first_list["id"], "guest@example.com")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["invitation_sent"])
        pending = res.json()["list"]["pending_invites"]
        self.assertEqual(len(pending), 1)
        self.assertEqual(pending[0]["email"], "guest@example.com")

        invitation = Invitation.objects.get(email="guest@example.com")
        self.assertEqual(invitation.kind, Invitation.KIND_LIST)
        self.assertEqual(str(invitation.todo_list_id), first_list["id"])
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["guest@example.com"])
        self.assertIn("invited you to To do", message.subject)
        self.assertIn("Team board", message.body)
        self.assertIn("edit the list", message.body)

        guest = User.objects.create_user(
            username="guest", email="guest@example.com", password="StrongPassword123!"
        )
        EmailAddress.objects.create(
            user=guest, email=guest.email, primary=True, verified=True
        )
        guest_client = Client()
        login = guest_client.post(
            reverse("account_login"),
            {"login": "guest@example.com", "password": "StrongPassword123!"},
        )
        self.assertEqual(login.status_code, 302)

        invite_path = f"/invite/{invitation.token}/"
        page = guest_client.get(invite_path)
        self.assertContains(page, "Accept invitation")
        accepted = guest_client.post(invite_path)
        self.assertEqual(accepted.status_code, 302)
        self.assertIn(f"/?board={board['id']}", accepted.url)

        self.assertTrue(
            ListShare.objects.filter(todo_list_id=first_list["id"], user=guest).exists()
        )
        invitation.refresh_from_db()
        self.assertEqual(invitation.accepted_by, guest)

        lists = guest_client.get(reverse("api_lists")).json()["lists"]
        self.assertEqual([entry["id"] for entry in lists], [first_list["id"]])
        self.assertTrue(lists[0]["can_edit"])
        board_detail = guest_client.get(
            reverse("api_board_detail", args=[board["id"]])
        ).json()["board"]
        self.assertEqual(board_detail["role"], "guest")
        self.assertEqual(
            [entry["id"] for entry in board_detail["lists"]], [first_list["id"]]
        )
        activity = guest_client.get(
            reverse("api_list_activity", args=[first_list["id"]])
        ).json()["activity"]
        self.assertTrue(
            any("joined the list via email invitation" in entry["detail"] for entry in activity)
        )

    def test_pending_invite_can_be_revoked_and_reinvited(self):
        board = self.create_board()
        board_id = board["id"]

        first = self.invite_to_board(board_id, "newbie@example.com", "viewer")
        invitation = Invitation.objects.get(email="newbie@example.com")
        old_token = invitation.token
        self.assertEqual(len(mail.outbox), 1)

        # Re-inviting the same pending address updates the role instead of duplicating.
        second = self.invite_to_board(board_id, "newbie@example.com", "editor")
        self.assertEqual(second.status_code, 200)
        self.assertEqual(len(second.json()["board"]["pending_invites"]), 1)
        self.assertEqual(
            second.json()["board"]["pending_invites"][0]["role"], "editor"
        )
        self.assertEqual(Invitation.objects.filter(email="newbie@example.com").count(), 1)
        invitation.refresh_from_db()
        self.assertEqual(invitation.role, "editor")
        self.assertNotEqual(invitation.token, old_token)
        self.assertEqual(len(mail.outbox), 2)
        self.assertIn(invitation.token, mail.outbox[1].body)

        revoked_old = self.client_other.delete(
            reverse("api_invitation_revoke", args=[invitation.id])
        )
        self.assertEqual(revoked_old.status_code, 403)
        self.assertTrue(Invitation.objects.filter(id=invitation.id).exists())

        revoked = self.client_owner.delete(
            reverse("api_invitation_revoke", args=[invitation.id])
        )
        self.assertEqual(revoked.status_code, 200)
        self.assertTrue(revoked.json()["revoked"])
        self.assertFalse(Invitation.objects.filter(id=invitation.id).exists())
        self.assertEqual(
            Client().get(f"/invite/{invitation.token}/").status_code, 404
        )
        refreshed = self.client_owner.get(
            reverse("api_board_detail", args=[board_id])
        ).json()["board"]
        self.assertEqual(refreshed["pending_invites"], [])

    def test_invitation_rejects_wrong_account_expired_links_and_self_invite(self):
        board = self.create_board()
        board_id = board["id"]

        self.assertEqual(
            self.invite_to_board(board_id, "owner@example.com").status_code, 400
        )
        self.assertEqual(len(mail.outbox), 0)

        res = self.invite_to_board(board_id, "newbie@example.com", "editor")
        self.assertEqual(res.status_code, 200)
        invitation = Invitation.objects.get(email="newbie@example.com")
        invite_path = f"/invite/{invitation.token}/"

        wrong = self.client_other.post(invite_path, follow=True)
        self.assertEqual(wrong.status_code, 200)
        self.assertContains(wrong, "This invitation was sent to newbie@example.com")
        self.assertFalse(
            BoardMember.objects.filter(
                board_id=board_id, user__email="newbie@example.com"
            ).exists()
        )
        invitation.refresh_from_db()
        self.assertIsNone(invitation.accepted_at)

        Invitation.objects.filter(id=invitation.id).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        anonymous = Client()
        expired_page = anonymous.get(invite_path)
        self.assertEqual(expired_page.status_code, 200)
        self.assertContains(expired_page, "expired")
        self.assertNotContains(expired_page, "Accept invitation")

        # Re-inviting refreshes the expired invitation with a fresh token.
        renewed = self.invite_to_board(board_id, "newbie@example.com", "viewer")
        self.assertEqual(renewed.status_code, 200)
        self.assertTrue(renewed.json()["invitation_sent"])
        invitation.refresh_from_db()
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(Client().get(invite_path).status_code, 404)
        renewed_path = f"/invite/{invitation.token}/"
        self.assertEqual(anonymous.get(renewed_path).status_code, 200)

        newbie = User.objects.create_user(
            username="newbie", email="newbie@example.com", password="StrongPassword123!"
        )
        EmailAddress.objects.create(
            user=newbie, email=newbie.email, primary=True, verified=True
        )
        newbie_client = Client()
        newbie_client.force_login(newbie)
        renewed_page = newbie_client.get(renewed_path)
        self.assertContains(renewed_page, "Accept invitation")
        accepted = newbie_client.post(renewed_path)
        self.assertEqual(accepted.status_code, 302)
        self.assertEqual(
            BoardMember.objects.get(board_id=board_id, user=newbie).role, "viewer"
        )

    def test_board_invite_uses_inviter_name_in_email_and_landing(self):
        self.owner.first_name = "Legendary"
        self.owner.last_name = "Colins"
        self.owner.save(update_fields=["first_name", "last_name"])
        board = self.create_board()
        res = self.invite_to_board(board["id"], "newbie@example.com", "viewer")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["invitation_sent"])

        invitation = Invitation.objects.get(email="newbie@example.com")
        message = mail.outbox[0]
        self.assertIn(
            "Legendary Colins invited you to Team board", message.subject
        )
        self.assertNotIn("owner@example.com", message.subject)
        self.assertIn("Legendary Colins invited you", message.body)
        self.assertNotIn("owner@example.com", message.body)
        self.assertIn(
            "<strong>Legendary Colins</strong> invited you",
            message.alternatives[0][0],
        )
        self.assertNotIn("owner@example.com", message.alternatives[0][0])

        page = Client().get(f"/invite/{invitation.token}/")
        self.assertEqual(page.status_code, 200)
        self.assertContains(
            page, "<strong>Legendary Colins</strong> invited you"
        )
        self.assertNotContains(page, "owner@example.com")

    def test_list_and_expired_invites_follow_inviter_name_change(self):
        self.owner.first_name = "Ada"
        self.owner.last_name = "Lovelace"
        self.owner.save(update_fields=["first_name", "last_name"])
        board = self.create_board()
        first_list = board["lists"][0]
        res = self.share_list(first_list["id"], "guest@example.com")
        self.assertEqual(res.status_code, 200)
        invitation = Invitation.objects.get(email="guest@example.com")
        self.assertIn(
            "Ada Lovelace invited you to To do", mail.outbox[0].subject
        )
        invite_path = f"/invite/{invitation.token}/"
        pending = Client().get(invite_path)
        self.assertContains(pending, "<strong>Ada Lovelace</strong> invited you")
        self.assertNotContains(pending, "owner@example.com")

        Invitation.objects.filter(id=invitation.id).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        expired_page = Client().get(invite_path)
        self.assertContains(
            expired_page, "Ask Ada Lovelace to send a new invitation."
        )
        self.assertNotContains(expired_page, "owner@example.com")

        User.objects.filter(pk=self.owner.pk).update(first_name="", last_name="")
        fallback_page = Client().get(invite_path)
        self.assertContains(
            fallback_page,
            "Ask owner@example.com to send a new invitation.",
        )

    def test_existing_user_board_invite_still_adds_directly_without_email(self):
        board = self.create_board()
        # Simulate a pending invite sent before the address signed up.
        Invitation.objects.create(
            board_id=board["id"],
            email="other@example.com",
            kind=Invitation.KIND_BOARD,
            role="viewer",
            invited_by=self.owner,
            expires_at=timezone.now() + timedelta(days=14),
        )
        res = self.invite_to_board(board["id"], "other@example.com", "editor")
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.json()["invitation_sent"])
        self.assertEqual(mail.outbox, [])
        self.assertFalse(
            Invitation.objects.filter(
                board_id=board["id"], email="other@example.com"
            ).exists()
        )
        self.assertTrue(
            BoardMember.objects.filter(
                board_id=board["id"], user=self.other, role="editor"
            ).exists()
        )
        self.assertEqual(
            self.client_other.get(
                reverse("api_board_detail", args=[board["id"]])
            ).json()["board"]["role"],
            "editor",
        )

    def test_existing_user_invite_reports_no_email_and_no_pending_invite(self):
        board = self.create_board()
        res = self.invite_to_board(board["id"], "OTHER@example.com", "viewer")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertFalse(data["invitation_sent"])
        self.assertFalse(data["email_sent"])
        self.assertFalse(data["pending_invite"])
        self.assertEqual(mail.outbox, [])
        self.assertTrue(
            BoardMember.objects.filter(
                board_id=board["id"], user=self.other, role="viewer"
            ).exists()
        )

    def test_invalid_or_blank_invite_email_is_rejected(self):
        board = self.create_board()
        first_list = board["lists"][0]
        for bad in ("", "   ", "not-an-email", "missing@", "@example.com"):
            board_res = self.invite_to_board(board["id"], bad)
            self.assertEqual(board_res.status_code, 400, bad)
            share_res = self.share_list(first_list["id"], bad)
            self.assertEqual(share_res.status_code, 400, bad)
        self.assertEqual(mail.outbox, [])
        self.assertEqual(Invitation.objects.count(), 0)

    def test_invite_email_failure_keeps_pending_invite_and_reports_unsent(self):
        board = self.create_board()
        first_list = board["lists"][0]
        with patch("tasks.views.send_invitation_email", return_value=False):
            board_res = self.invite_to_board(board["id"], "newbie@example.com", "viewer")
            self.assertEqual(board_res.status_code, 200)
            data = board_res.json()
            self.assertFalse(data["invitation_sent"])
            self.assertFalse(data["email_sent"])
            self.assertTrue(data["pending_invite"])
            self.assertEqual(
                [entry["email"] for entry in data["board"]["pending_invites"]],
                ["newbie@example.com"],
            )
            self.assertTrue(
                Invitation.objects.filter(
                    board_id=board["id"], email="newbie@example.com"
                ).exists()
            )
            share_res = self.share_list(first_list["id"], "guest@example.com")
            self.assertEqual(share_res.status_code, 200)
            share_data = share_res.json()
            self.assertFalse(share_data["invitation_sent"])
            self.assertFalse(share_data["email_sent"])
            self.assertTrue(share_data["pending_invite"])
        self.assertEqual(mail.outbox, [])
        self.assertTrue(
            Invitation.objects.filter(
                todo_list_id=first_list["id"], email="guest@example.com"
            ).exists()
        )

    def test_verified_allauth_email_matches_invites_and_self_invite(self):
        board = self.create_board()
        first_list = board["lists"][0]
        EmailAddress.objects.create(
            user=self.owner, email="owner-alias@example.com", verified=True
        )
        self.assertEqual(
            self.invite_to_board(board["id"], "owner-alias@example.com").status_code,
            400,
        )
        self.assertEqual(
            self.share_list(first_list["id"], "owner-alias@example.com").status_code,
            400,
        )

        EmailAddress.objects.create(
            user=self.other, email="other-alias@example.com", verified=True
        )
        res = self.invite_to_board(board["id"], "OTHER-ALIAS@example.com", "viewer")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertFalse(data["invitation_sent"])
        self.assertFalse(data["email_sent"])
        self.assertFalse(data["pending_invite"])
        self.assertEqual(mail.outbox, [])
        self.assertTrue(
            BoardMember.objects.filter(
                board_id=board["id"], user=self.other, role="viewer"
            ).exists()
        )

        # List sharing uses the same verified-email lookup.
        other_list = board["lists"][1]
        share = self.share_list(other_list["id"], "other-alias@example.com")
        self.assertEqual(share.status_code, 200)
        self.assertFalse(share.json()["invitation_sent"])
        self.assertFalse(share.json()["pending_invite"])
        self.assertTrue(
            ListShare.objects.filter(
                todo_list_id=other_list["id"], user=self.other
            ).exists()
        )

    def test_unverified_allauth_email_does_not_match(self):
        board = self.create_board()
        unverified_user = User.objects.create_user(
            username="unverified",
            email="unverified-user@example.com",
            password="StrongPassword123!",
        )
        EmailAddress.objects.create(
            user=self.other, email="unverified@example.com", verified=False
        )
        for email in ("unverified@example.com", unverified_user.email):
            res = self.invite_to_board(board["id"], email, "viewer")
            self.assertEqual(res.status_code, 200)
            self.assertTrue(res.json()["invitation_sent"])
            self.assertTrue(res.json()["pending_invite"])
        self.assertFalse(BoardMember.objects.filter(board_id=board["id"]).exists())

    def test_invitation_accepts_verified_allauth_email(self):
        board = self.create_board()
        res = self.invite_to_board(board["id"], "alias@example.com", "viewer")
        self.assertEqual(res.status_code, 200)
        invitation = Invitation.objects.get(email="alias@example.com")
        # The address is verified only after the invite was created.
        EmailAddress.objects.create(
            user=self.other, email="alias@example.com", verified=True
        )
        path = f"/invite/{invitation.token}/"
        page = self.client_other.get(path)
        self.assertContains(page, "Accept invitation")
        accepted = self.client_other.post(path)
        self.assertEqual(accepted.status_code, 302)
        invitation.refresh_from_db()
        self.assertEqual(invitation.accepted_by, self.other)
        self.assertTrue(
            BoardMember.objects.filter(
                board_id=board["id"], user=self.other, role="viewer"
            ).exists()
        )
        # The accepted page offers the board link to the matched account.
        page_again = self.client_other.get(path)
        self.assertContains(page_again, "Open board")


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    SITE_URL="https://astute.example.test",
    BOARD_PRESENCE_TTL_SECONDS=45,
)
class LiveSyncTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()
        self.owner = User.objects.create_user(
            username="owner", email="owner@example.com", password="StrongPassword123!"
        )
        self.member = User.objects.create_user(
            username="member", email="member@example.com", password="StrongPassword123!"
        )
        for user in (self.owner, self.member):
            EmailAddress.objects.create(
                user=user, email=user.email, primary=True, verified=True
            )
        self.outsider = User.objects.create_user(
            username="outsider", email="outsider@example.com", password="StrongPassword123!"
        )
        EmailAddress.objects.create(
            user=self.outsider,
            email=self.outsider.email,
            primary=True,
            verified=True,
        )
        self.client_owner = Client()
        self.client_member = Client()
        self.client_outsider = Client()
        self.client_owner.force_login(self.owner)
        self.client_member.force_login(self.member)
        self.client_outsider.force_login(self.outsider)

        res = self.post_json(self.client_owner, reverse("api_boards"), {"name": "Live board"})
        self.assertEqual(res.status_code, 201)
        self.board = res.json()["board"]
        self.board_id = self.board["id"]
        self.sync_url = reverse("api_board_sync", args=[self.board_id])
        added = self.post_json(
            self.client_owner,
            reverse("api_board_members", args=[self.board_id]),
            {"email": "member@example.com", "role": "editor"},
        )
        self.assertEqual(added.status_code, 200)

    def post_json(self, client, url, payload):
        return client.post(url, data=json.dumps(payload), content_type="application/json")

    def get_sync(self, client, rev=None, url=None):
        url = url or self.sync_url
        if rev is not None:
            url = f"{url}?rev={rev}"
        return client.get(url)

    def current_rev(self):
        res = self.client_owner.get(reverse("api_board_detail", args=[self.board_id]))
        return res.json()["board"]["revision"]

    def test_sync_unchanged_then_changed_with_revision(self):
        detail = self.client_owner.get(
            reverse("api_board_detail", args=[self.board_id])
        ).json()["board"]
        rev = detail["revision"]
        self.assertGreaterEqual(rev, 1)

        # No rev: full snapshot plus a presence heartbeat.
        first = self.get_sync(self.client_member)
        self.assertEqual(first.status_code, 200)
        data = first.json()
        self.assertTrue(data["changed"])
        self.assertEqual(data["revision"], rev)
        self.assertEqual(data["board"]["id"], self.board_id)
        self.assertEqual(data["board"]["revision"], rev)
        self.assertEqual(data["self_id"], self.member.id)
        self.assertEqual(data["boards"][0]["id"], self.board_id)
        self.assertEqual(data["boards"][0]["revision"], rev)
        self.assertEqual(len(data["presence"]), 1)
        row = data["presence"][0]
        self.assertEqual(
            set(row), {"id", "user_id", "name", "email", "is_self"}
        )
        self.assertEqual(row["user_id"], self.member.id)
        self.assertTrue(row["is_self"])
        self.assertEqual(row["email"], "member@example.com")

        # Unchanged poll with the current revision omits the board payload.
        second = self.get_sync(self.client_member, rev)
        self.assertEqual(second.status_code, 200)
        data2 = second.json()
        self.assertFalse(data2["changed"])
        self.assertNotIn("board", data2)
        self.assertEqual(data2["revision"], rev)

        # A mutation bumps the revision and appears on the next poll.
        list_id = detail["lists"][0]["id"]
        created = self.post_json(
            self.client_owner,
            reverse("api_item_create", args=[list_id]),
            {"text": "Live card"},
        )
        self.assertEqual(created.status_code, 201)
        changed = self.get_sync(self.client_member, rev)
        data3 = changed.json()
        self.assertTrue(data3["changed"])
        self.assertEqual(data3["revision"], rev + 1)
        self.assertEqual(data3["board"]["revision"], rev + 1)
        texts = [
            item["text"]
            for entry in data3["board"]["lists"]
            for item in entry["items"]
        ]
        self.assertIn("Live card", texts)

        # A non-numeric revision is treated as unknown and returns the board.
        invalid = self.get_sync(self.client_member, "abc").json()
        self.assertTrue(invalid["changed"])
        self.assertEqual(invalid["board"]["revision"], rev + 1)

    def test_presence_lists_viewers_and_expires_stale_heartbeats(self):
        self.assertEqual(self.get_sync(self.client_owner).status_code, 200)
        member_sync = self.get_sync(self.client_member).json()
        presence = member_sync["presence"]
        self.assertEqual(len(presence), 2)
        by_email = {row["email"]: row for row in presence}
        self.assertTrue(by_email["member@example.com"]["is_self"])
        self.assertFalse(by_email["owner@example.com"]["is_self"])
        self.assertEqual(by_email["owner@example.com"]["user_id"], self.owner.id)
        self.assertEqual(by_email["owner@example.com"]["id"], self.owner.id)
        self.assertTrue(by_email["owner@example.com"]["name"])

        again = self.get_sync(self.client_owner).json()["presence"]
        flags = {row["email"]: row["is_self"] for row in again}
        self.assertEqual(
            flags, {"owner@example.com": True, "member@example.com": False}
        )

        stale = timezone.now() - timedelta(seconds=120)
        BoardPresence.objects.filter(
            user=self.member, board_id=self.board_id
        ).update(last_seen_at=stale)
        refreshed = self.get_sync(self.client_owner).json()["presence"]
        self.assertEqual([row["email"] for row in refreshed], ["owner@example.com"])
        self.assertFalse(
            BoardPresence.objects.filter(
                user=self.member, board_id=self.board_id
            ).exists()
        )
        self.get_sync(self.client_member)
        self.assertTrue(
            BoardPresence.objects.filter(
                user=self.member, board_id=self.board_id
            ).exists()
        )

    def test_sync_is_private_and_404_after_access_is_lost(self):
        self.assertEqual(self.get_sync(self.client_outsider).status_code, 404)
        self.assertEqual(Client().get(self.sync_url).status_code, 302)

        removed = self.client_owner.delete(
            reverse("api_board_member_detail", args=[self.board_id, self.member.id])
        )
        self.assertEqual(removed.status_code, 200)
        self.assertEqual(self.get_sync(self.client_member).status_code, 404)

        archived = self.client_owner.delete(
            reverse("api_board_detail", args=[self.board_id])
        )
        self.assertEqual(archived.status_code, 200)
        self.assertEqual(self.get_sync(self.client_owner).status_code, 404)

        restored = self.client_owner.post(
            reverse("api_board_restore", args=[self.board_id])
        )
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(self.get_sync(self.client_owner).status_code, 200)

    def test_mutations_bump_board_revision(self):
        def expect_bump(label, start):
            now = self.current_rev()
            self.assertEqual(now, start + 1, label)
            return now

        rev = self.current_rev()
        detail = self.client_owner.get(
            reverse("api_board_detail", args=[self.board_id])
        ).json()["board"]
        list_id = detail["lists"][0]["id"]
        item_url = lambda item_id: reverse("api_item_detail", args=[item_id])

        created = self.post_json(
            self.client_owner,
            reverse("api_item_create", args=[list_id]),
            {"text": "Card"},
        )
        self.assertEqual(created.status_code, 201)
        item_id = created.json()["item"]["id"]
        rev = expect_bump("item.create", rev)

        res = self.client_owner.patch(
            item_url(item_id),
            data=json.dumps({"text": "Card edited"}),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("item.update", rev)

        res = self.post_json(
            self.client_owner,
            reverse("api_reorder_items", args=[list_id]),
            {"ordered_ids": [item_id]},
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("item.reorder", rev)

        res = self.client_owner.patch(
            item_url(item_id),
            data=json.dumps({"is_done": True}),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("item.complete", rev)

        res = self.post_json(
            self.client_owner,
            reverse("api_clear_completed", args=[list_id]),
            {},
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("items.clear", rev)

        res = self.post_json(
            self.client_owner, reverse("api_item_restore", args=[item_id]), {}
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("item.restore", rev)

        res = self.client_owner.delete(item_url(item_id))
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("item.delete", rev)

        res = self.post_json(
            self.client_owner,
            reverse("api_lists"),
            {"title": "Second list", "board_id": self.board_id},
        )
        self.assertEqual(res.status_code, 201)
        second_list_id = res.json()["list"]["id"]
        rev = expect_bump("list.create", rev)

        res = self.client_owner.patch(
            reverse("api_list_detail", args=[second_list_id]),
            data=json.dumps({"title": "Renamed list"}),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("list.rename", rev)

        res = self.post_json(
            self.client_owner,
            reverse("api_list_share", args=[second_list_id]),
            {"email": "outsider@example.com"},
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("list.share", rev)

        res = self.client_owner.delete(
            reverse("api_list_unshare", args=[second_list_id, self.outsider.id])
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("list.unshare", rev)

        res = self.client_owner.delete(
            reverse("api_list_detail", args=[second_list_id])
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("list.delete", rev)

        res = self.post_json(
            self.client_owner,
            reverse("api_list_restore", args=[second_list_id]),
            {},
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("list.restore", rev)

        res = self.post_json(
            self.client_owner,
            reverse("api_board_members", args=[self.board_id]),
            {"email": "pending@example.com", "role": "viewer"},
        )
        self.assertEqual(res.status_code, 200)
        invitation_id = res.json()["board"]["pending_invites"][0]["id"]
        rev = expect_bump("board.invite", rev)

        res = self.client_owner.delete(
            reverse("api_invitation_revoke", args=[invitation_id])
        )
        self.assertEqual(res.status_code, 200)
        rev = expect_bump("invitation.revoke", rev)

        board_before = Board.objects.get(pk=self.board_id).revision
        res = self.client_owner.delete(
            reverse("api_board_detail", args=[self.board_id])
        )
        self.assertEqual(res.status_code, 200)
        board_after_archive = Board.objects.get(pk=self.board_id).revision
        self.assertEqual(board_after_archive, board_before + 1)

        res = self.client_owner.post(
            reverse("api_board_restore", args=[self.board_id])
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Board.objects.get(pk=self.board_id).revision, board_before + 2)


@override_settings(
    OWNER_EMAILS=["owner@gmail.com"],
    ANALYTICS_TEST_EMAIL_DOMAINS=["example.com", "example.org", "example.net"],
    STATS_EXCLUDED_EMAIL_DOMAINS=["todoapp.demo"],
    STATS_ACTIVE_WINDOW_MINUTES=5,
    STATS_CACHE_TTL=60,
)
class OwnerInsightsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.now = timezone.now()
        self.owner = User.objects.create_user(
            username="boss", email="owner@gmail.com", password="StrongPassword123!"
        )
        EmailAddress.objects.create(
            user=self.owner, email=self.owner.email, primary=True, verified=True
        )
        self.alice = User.objects.create_user(
            username="alice", email="alice@gmail.com", password="StrongPassword123!"
        )
        self.bob = User.objects.create_user(
            username="bob", email="bob@yahoo.com", password="StrongPassword123!"
        )
        User.objects.filter(pk=self.bob.pk).update(
            date_joined=self.now - timedelta(days=40)
        )
        self.qa = User.objects.create_user(
            username="qa", email="qa123@example.com", password="StrongPassword123!"
        )
        self.feat = User.objects.create_user(
            username="feat", email="feat1797@gmail.com", password="StrongPassword123!"
        )
        self.demo = User.objects.create_user(
            username="demo", email="judge@todoapp.demo", password="StrongPassword123!"
        )
        self.staff = User.objects.create_user(
            username="staff",
            email="staff@gmail.com",
            password="StrongPassword123!",
            is_staff=True,
        )
        self.gone = User.objects.create_user(
            username="gone",
            email="gone@gmail.com",
            password="StrongPassword123!",
            is_active=False,
        )

        UserPresence.objects.update_or_create(
            user=self.alice, defaults={"last_seen_at": self.now}
        )
        UserPresence.objects.update_or_create(
            user=self.qa, defaults={"last_seen_at": self.now}
        )
        UserPresence.objects.update_or_create(
            user=self.bob,
            defaults={"last_seen_at": self.now - timedelta(days=10)},
        )

        self.board = Board.objects.create(name="Roadmap", owner=self.alice)
        self.todo_list = TodoList.objects.create(
            title="Now", board=self.board, owner=self.alice
        )
        TodoItem.objects.create(
            todo_list=self.todo_list,
            text="Overdue card",
            due_date=timezone.localtime(self.now).date() - timedelta(days=1),
        )
        TodoItem.objects.create(
            todo_list=self.todo_list, text="Done card", is_done=True
        )
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_VIEWER
        )
        ListShare.objects.create(todo_list=self.todo_list, user=self.bob)
        Invitation.objects.create(
            email="pending@gmail.com",
            board=self.board,
            kind=Invitation.KIND_BOARD,
            invited_by=self.alice,
            expires_at=self.now + timedelta(days=7),
        )
        Invitation.objects.create(
            email="accepted@gmail.com",
            board=self.board,
            kind=Invitation.KIND_BOARD,
            invited_by=self.alice,
            expires_at=self.now + timedelta(days=7),
            accepted_at=self.now,
            accepted_by=self.bob,
        )

    def test_classify_account_sorts_real_test_demo_staff_and_inactive(self):
        self.assertEqual(classify_account("Someone@Example.COM"), "test")
        self.assertEqual(classify_account("qa_12@company.org"), "test")
        self.assertEqual(classify_account("feat1797@company.org"), "test")
        self.assertEqual(classify_account("qa@company.org"), "real")
        self.assertEqual(classify_account("judge@todoapp.demo"), "demo")
        self.assertEqual(
            classify_account("owner@gmail.com", is_staff=True), "staff"
        )
        self.assertEqual(
            classify_account("demo@example.com", is_active=False), "inactive"
        )
        self.assertTrue(is_app_owner(self.owner))
        self.assertTrue(is_app_owner(self.staff))
        self.assertFalse(is_app_owner(self.alice))

    def test_owner_matches_allauth_email_even_without_user_email(self):
        owner = User.objects.create_user(
            username="owner2", email="", password="StrongPassword123!"
        )
        EmailAddress.objects.create(
            user=owner,
            email="Owner@Gmail.com",
            primary=True,
            verified=True,
        )
        self.assertTrue(is_app_owner(owner))
        client = Client()
        client.force_login(owner)
        self.assertEqual(client.get(reverse("owner_insights")).status_code, 200)
        self.assertContains(client.get(reverse("dashboard")), "Owner analytics")

        other = User.objects.create_user(
            username="owner3", email="", password="StrongPassword123!"
        )
        EmailAddress.objects.create(
            user=other, email="alice@gmail.com", primary=True, verified=True
        )
        self.assertFalse(is_app_owner(other))

    def test_unverified_owner_email_does_not_grant_insights_access(self):
        unverified = User.objects.create_user(
            username="unverified-owner",
            email="owner@gmail.com",
            password="StrongPassword123!",
        )
        self.assertFalse(is_app_owner(unverified))

    def test_build_analytics_reconciles_public_counter_and_real_members(self):
        analytics = build_analytics(now=self.now)

        buckets = {bucket["key"]: bucket for bucket in analytics["buckets"]}
        self.assertEqual(analytics["total_accounts"], 8)
        self.assertEqual(buckets["real"]["total"], 3)
        self.assertEqual(buckets["test"]["total"], 2)
        self.assertEqual(buckets["demo"]["total"], 1)
        self.assertEqual(buckets["staff"]["total"], 1)
        self.assertEqual(buckets["inactive"]["total"], 1)
        self.assertEqual(buckets["real"]["counted"], 3)
        self.assertEqual(buckets["test"]["counted"], 2)
        self.assertEqual(buckets["demo"]["counted"], 0)
        self.assertEqual(buckets["staff"]["counted"], 0)
        self.assertEqual(buckets["inactive"]["counted"], 0)

        self.assertEqual(analytics["composition"]["live_members"], 5)
        self.assertEqual(analytics["composition"]["real"], 3)
        self.assertEqual(analytics["composition"]["test"], 2)
        self.assertEqual(analytics["composition"]["real_pct"], "60.0")
        self.assertEqual(analytics["composition"]["test_pct"], "40.0")
        self.assertEqual(analytics["public"]["cached_members"], 5)
        self.assertEqual(analytics["public"]["live_members"], 5)
        self.assertEqual(analytics["public"]["cached_active_now"], 2)
        self.assertEqual(analytics["public"]["live_active_now"], 2)
        self.assertEqual(analytics["public"]["cache_key"], STATS_CACHE_KEY)

        self.assertEqual(analytics["real"]["active_now"], 1)
        self.assertEqual(analytics["real"]["active_24h"], 1)
        self.assertEqual(analytics["real"]["active_7d"], 1)
        self.assertEqual(analytics["real"]["active_30d"], 2)
        self.assertEqual(analytics["real"]["new_today"], 2)
        self.assertEqual(analytics["real"]["new_7d"], 2)
        self.assertEqual(analytics["real"]["new_30d"], 2)
        self.assertEqual(analytics["test"]["active_now"], 1)
        self.assertEqual(analytics["test"]["new_7d"], 2)

        self.assertEqual(analytics["signups"]["max"], 4)
        self.assertEqual(analytics["signups"]["real_total"], 2)
        self.assertEqual(analytics["signups"]["test_total"], 2)
        today_bar = [
            day
            for day in analytics["signups"]["days"]
            if day["date"] == timezone.localtime(self.now).date()
        ][0]
        self.assertEqual(today_bar["real"], 2)
        self.assertEqual(today_bar["test"], 2)
        self.assertEqual(today_bar["real_height"], "50.0")

        self.assertEqual(analytics["real_members"]["total"], 3)
        boards_by_email = {
            row["email"]: row["boards"]
            for row in analytics["real_members"]["rows"]
        }
        self.assertEqual(boards_by_email, {
            "owner@gmail.com": 0,
            "alice@gmail.com": 1,
            "bob@yahoo.com": 0,
        })
        self.assertEqual(analytics["recent_test_accounts"]["total"], 2)

        content = analytics["content"]
        self.assertEqual(content["boards_active"], 1)
        self.assertEqual(content["lists"], 1)
        self.assertEqual(content["cards_total"], 2)
        self.assertEqual(content["cards_open"], 1)
        self.assertEqual(content["cards_done"], 1)
        self.assertEqual(content["cards_overdue"], 1)
        self.assertEqual(content["board_members"], 1)
        self.assertEqual(content["list_shares"], 1)
        self.assertEqual(content["invites_total"], 2)
        self.assertEqual(content["invites_accepted"], 1)
        self.assertEqual(content["invites_pending"], 1)
        self.assertEqual(
            analytics["test_domains"],
            ["example.com", "example.net", "example.org"],
        )
        self.assertEqual(analytics["excluded_domains"], ["todoapp.demo"])

    def test_only_owner_and_staff_can_open_insights(self):
        anonymous = Client()
        response = anonymous.get(reverse("owner_insights"))
        self.assertEqual(response.status_code, 302)
        self.assertIn("/accounts/login/", response["Location"])

        member = Client()
        member.force_login(self.alice)
        self.assertEqual(
            member.get(reverse("owner_insights")).status_code, 404
        )

        owner = Client()
        owner.force_login(self.owner)
        response = owner.get(reverse("owner_insights"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context["analytics"]["real"]["total"], 3)
        self.assertContains(response, "The reality check")
        self.assertContains(response, "qa123@example.com")
        self.assertContains(response, "noindex")
        self.assertIn("no-store", response["Cache-Control"])

        staff = Client()
        staff.force_login(self.staff)
        self.assertEqual(
            staff.get(reverse("owner_insights")).status_code, 200
        )

    def test_dashboard_shows_insights_link_only_to_owner_or_staff(self):
        owner = Client()
        owner.force_login(self.owner)
        page = owner.get(reverse("dashboard"))
        self.assertContains(page, reverse("owner_insights"))
        self.assertContains(page, "Owner analytics")

        member = Client()
        member.force_login(self.alice)
        page = member.get(reverse("dashboard"))
        self.assertNotContains(page, reverse("owner_insights"))

    def test_post_clears_public_counter_cache(self):
        owner = Client()
        owner.force_login(self.owner)
        cache.set(STATS_CACHE_KEY, {"members": 999, "active_now": 99}, 60)

        response = owner.get(reverse("owner_insights"))
        self.assertEqual(
            response.context["analytics"]["public"]["cached_members"], 999
        )

        response = owner.post(reverse("owner_insights"))
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response["Location"], reverse("owner_insights"))
        self.assertIsNone(cache.get(STATS_CACHE_KEY))

        fresh = owner.get(reverse("owner_insights"))
        self.assertEqual(
            fresh.context["analytics"]["public"]["cached_members"], 5
        )


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    FEEDBACK_EMAIL="team-inbox@example.com",
    FEEDBACK_RATE_LIMIT=5,
    FEEDBACK_RATE_WINDOW=600,
)
class DocsAndFeedbackTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()
        self.user = User.objects.create_user(
            username="alice",
            email="alice@example.com",
            password="StrongPassword123!",
        )
        self.client = Client()
        self.anon = Client()

    def test_docs_hub_is_public_and_renders_every_section(self):
        res = self.anon.get(reverse("docs_hub"))
        self.assertEqual(res.status_code, 200)
        for section_id in (
            "section-start",
            "section-capture",
            "section-move",
            "section-organize",
            "section-share",
            "section-reminders",
            "section-account",
            "section-offline",
            "section-backup",
            "section-faq",
            "section-plans",
            "section-contact",
        ):
            self.assertContains(res, f'id="{section_id}"')
        self.assertContains(res, "there is no self-service upgrade or checkout.")
        self.assertContains(res, "activity history is kept for 30 days.")
        self.assertContains(res, "Staff-assigned Pro")
        self.assertContains(res, 'id="docs-search"')
        self.assertContains(res, 'id="docs-search-status"')
        self.assertContains(res, 'id="theme-toggle"')
        self.assertContains(res, "css/docs.css")
        self.assertEqual(res.content.decode().count("<details data-faq>"), 10)

        # Anonymous readers get sign-in/up links and the public feedback pages.
        self.assertContains(res, reverse("account_login"))
        self.assertContains(res, reverse("account_signup"))
        self.assertContains(res, reverse("report_bug"))
        self.assertContains(res, reverse("send_feedback"))
        self.assertNotContains(res, "Open boards")

    def test_docs_hub_topbar_and_footer_adapt_when_signed_in(self):
        self.client.force_login(self.user)
        res = self.client.get(reverse("docs_hub"))
        self.assertEqual(res.status_code, 200)
        self.assertContains(res, "Open boards")
        self.assertContains(res, 'href="%s"' % reverse("dashboard"))
        self.assertNotContains(res, 'href="%s"' % reverse("account_login"))

    def test_auth_pages_link_to_help_hub(self):
        for route in ("/accounts/login/", "/accounts/signup/"):
            res = self.anon.get(route)
            self.assertEqual(res.status_code, 200)
            self.assertContains(res, 'href="%s"' % reverse("docs_hub"))

    def test_signed_in_menus_link_help_and_both_feedback_flows(self):
        self.client.force_login(self.user)
        dashboard = self.client.get(reverse("dashboard"))
        self.assertEqual(dashboard.status_code, 200)
        for marker in (
            "Help & FAQ",
            "Report a bug",
            "Send feedback",
            'href="%s"' % reverse("docs_hub"),
            'href="%s"' % reverse("report_bug"),
            'href="%s"' % reverse("send_feedback"),
        ):
            self.assertContains(dashboard, marker)

        settings_page = self.client.get(reverse("profile_settings"))
        self.assertEqual(settings_page.status_code, 200)
        for marker in (
            'href="%s"' % reverse("docs_hub"),
            'href="%s"' % reverse("report_bug"),
            'href="%s"' % reverse("send_feedback"),
        ):
            self.assertContains(settings_page, marker)

    def test_feedback_routes_require_login(self):
        for name in ("report_bug", "send_feedback"):
            url = reverse(name)
            get_res = self.anon.get(url)
            self.assertEqual(get_res.status_code, 302)
            self.assertIn("/accounts/login/", get_res["Location"])
            post_res = self.anon.post(url, {"subject": "Hi", "message": "There"})
            self.assertEqual(post_res.status_code, 302)
            self.assertIn("/accounts/login/", post_res["Location"])
        self.assertEqual(FeedbackReport.objects.count(), 0)
        self.assertEqual(mail.outbox, [])

    def test_feedback_pages_get_for_signed_in_user(self):
        self.client.force_login(self.user)
        for name, heading in (
            ("report_bug", "Report a bug"),
            ("send_feedback", "Send feedback"),
        ):
            res = self.client.get(reverse(name))
            self.assertEqual(res.status_code, 200)
            self.assertContains(res, heading)
            self.assertContains(res, 'class="hp-field"')
            self.assertContains(res, 'name="website"')
            self.assertContains(res, reverse("docs_hub"))

    def test_bug_report_post_stores_record_and_emails_team(self):
        self.client.force_login(self.user)
        res = self.client.post(
            reverse("report_bug"),
            {
                "subject": "Drag stops on tablet",
                "message": "Pressed and held a card but the board did not move.",
                "page_url": "Groceries list",
            },
            follow=True,
        )
        self.assertEqual(res.status_code, 200)
        self.assertContains(res, "was sent to the Astute team")

        report = FeedbackReport.objects.get()
        self.assertEqual(report.kind, FeedbackReport.KIND_BUG)
        self.assertEqual(report.user, self.user)
        self.assertEqual(report.email, "alice@example.com")
        self.assertEqual(report.subject, "Drag stops on tablet")
        self.assertEqual(
            report.message, "Pressed and held a card but the board did not move."
        )
        self.assertEqual(report.page_url, "Groceries list")
        self.assertIsNotNone(report.emailed_at)

        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["team-inbox@example.com"])
        self.assertEqual(message.subject, "[Astute Bug] Drag stops on tablet")
        self.assertEqual(message.reply_to, ["alice@example.com"])
        self.assertIn("Pressed and held a card", message.body)
        self.assertIn("Groceries list", message.body)
        self.assertTrue(
            any(mime == "text/html" for _, mime in message.alternatives)
        )

    def test_feedback_post_uses_feedback_kind_and_email(self):
        self.client.force_login(self.user)
        res = self.client.post(
            reverse("send_feedback"),
            {
                "subject": "Love the cream cards",
                "message": "The paper cards and navy theme feel calm.",
                "page_url": "",
            },
            follow=True,
        )
        self.assertEqual(res.status_code, 200)
        self.assertContains(res, "was sent to the Astute team")

        report = FeedbackReport.objects.get()
        self.assertEqual(report.kind, FeedbackReport.KIND_FEEDBACK)
        self.assertEqual(report.user, self.user)
        self.assertEqual(report.email, "alice@example.com")
        self.assertEqual(report.page_url, "")
        self.assertIsNotNone(report.emailed_at)

        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["team-inbox@example.com"])
        self.assertEqual(message.subject, "[Astute Feedback] Love the cream cards")
        self.assertEqual(message.reply_to, ["alice@example.com"])
        self.assertIn("paper cards", message.body)

    def test_feedback_validation_errors_do_not_store_or_email(self):
        self.client.force_login(self.user)
        for name in ("report_bug", "send_feedback"):
            res = self.client.post(reverse(name), {"subject": "", "message": ""})
            self.assertEqual(res.status_code, 200)
            self.assertTrue(res.context["form"].errors)
            self.assertEqual(FeedbackReport.objects.count(), 0)
            self.assertEqual(mail.outbox, [])

    def test_honeypot_submission_is_rejected_for_both_flows(self):
        self.client.force_login(self.user)
        for name in ("report_bug", "send_feedback"):
            res = self.client.post(
                reverse(name),
                {
                    "subject": "Spam",
                    "message": "Buy things",
                    "page_url": "",
                    "website": "https://spam.example",
                },
            )
            self.assertEqual(res.status_code, 200)
            self.assertContains(res, "Could not send this message")
        self.assertEqual(FeedbackReport.objects.count(), 0)
        self.assertEqual(mail.outbox, [])

    @override_settings(FEEDBACK_RATE_LIMIT=2, FEEDBACK_RATE_WINDOW=600)
    def test_feedback_throttle_is_shared_across_both_flows(self):
        self.client.force_login(self.user)
        first = self.client.post(
            reverse("report_bug"), {"subject": "One", "message": "First bug"}
        )
        self.assertEqual(first.status_code, 302)
        second = self.client.post(
            reverse("send_feedback"), {"subject": "Two", "message": "Second note"}
        )
        self.assertEqual(second.status_code, 302)

        third = self.client.post(
            reverse("report_bug"), {"subject": "Three", "message": "Third attempt"}
        )
        self.assertEqual(third.status_code, 429)
        self.assertContains(third, "sent several messages recently", status_code=429)

        self.assertEqual(FeedbackReport.objects.count(), 2)
        self.assertEqual(len(mail.outbox), 2)

    def test_failed_email_leaves_emailed_at_empty(self):
        self.client.force_login(self.user)
        with patch("tasks.notifications._send_plain_html_email", return_value=0):
            res = self.client.post(
                reverse("report_bug"), {"subject": "Silent", "message": "No mail"}
            )
        self.assertEqual(res.status_code, 302)
        report = FeedbackReport.objects.get()
        self.assertIsNone(report.emailed_at)

    def test_feedback_record_keeps_email_snapshot_after_account_delete(self):
        self.client.force_login(self.user)
        self.client.post(
            reverse("report_bug"),
            {"subject": "Delete me later", "message": "Still useful"},
        )
        report = FeedbackReport.objects.get()
        self.user.delete()
        report.refresh_from_db()
        self.assertIsNone(report.user)
        self.assertEqual(report.email, "alice@example.com")
        self.assertIsNotNone(report.emailed_at)

GOOGLE_TEST_PROVIDERS = {
    "google": {
        "APP": {
            "client_id": "test-google-client-id.apps.googleusercontent.com",
            "secret": "test-google-client-secret",
            "name": "Astute Google",
        }
    },
    "microsoft": {"tenant": "common"},
}


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    SITE_URL="https://astute.example.test",
    SOCIALACCOUNT_PROVIDERS=GOOGLE_TEST_PROVIDERS,
)
class GoogleSocialAuthTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()

    def start_google(self, client, action="login"):
        return client.post(f"{reverse('google_login')}?process={action}")

    def complete_google(self, client, state, userinfo):
        with patch(
            "allauth.socialaccount.providers.oauth2.client.OAuth2Client.get_access_token",
            return_value={"access_token": "test-token"},
        ), patch(
            "allauth.socialaccount.providers.google.views.GoogleOAuth2Adapter._fetch_user_info",
            return_value=userinfo,
        ):
            return client.get(
                f"{reverse('google_callback')}?code=test-code&state={state}"
            )

    def google_state(self, response):
        self.assertEqual(response.status_code, 302)
        return parse_qs(urlparse(response["Location"]).query)["state"][0]

    def test_login_and_signup_pages_show_google_button(self):
        for name in ("account_login", "account_signup"):
            response = self.client.get(reverse(name))
            self.assertEqual(response.status_code, 200)
            self.assertContains(response, "Continue with Google")
            self.assertContains(
                response,
                f'action="{reverse("google_login")}"',
            )

    @override_settings(
        SOCIALACCOUNT_PROVIDERS={
            "google": {},
            "microsoft": {"tenant": "common"},
        }
    )
    def test_google_button_hidden_without_credentials(self):
        response = self.client.get(reverse("account_login"))
        self.assertEqual(response.status_code, 200)
        self.assertNotContains(response, "Continue with Google")

    def test_google_login_redirects_to_google_authorize_url(self):
        response = self.start_google(self.client)
        self.assertEqual(response.status_code, 302)
        location = urlparse(response["Location"])
        self.assertEqual(location.scheme, "https")
        self.assertEqual(location.netloc, "accounts.google.com")
        self.assertEqual(location.path, "/o/oauth2/v2/auth")
        query = parse_qs(location.query)
        self.assertEqual(
            query["client_id"],
            [GOOGLE_TEST_PROVIDERS["google"]["APP"]["client_id"]],
        )
        self.assertEqual(
            query["redirect_uri"],
            ["http://testserver/accounts/google/login/callback/"],
        )
        self.assertEqual(query["response_type"], ["code"])
        self.assertIn("email", query["scope"][0].split())
        self.assertIn("profile", query["scope"][0].split())
        self.assertTrue(query["state"][0])

    def test_provider_login_get_confirmation_page_uses_auth_layout(self):
        response = self.client.get(f"{reverse('google_login')}?process=login")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "auth-shell")
        self.assertContains(response, "Continue with Google")

    def test_google_callback_creates_and_signs_in_new_user(self):
        start = self.start_google(self.client)
        state = self.google_state(start)
        callback = self.complete_google(
            self.client,
            state,
            {
                "sub": "google-uid-new",
                "email": "ada.google@example.com",
                "email_verified": True,
                "given_name": "Ada",
                "family_name": "Lovelace",
            },
        )
        self.assertEqual(callback.status_code, 302)
        self.assertEqual(callback["Location"], "/")

        user = User.objects.get(email="ada.google@example.com")
        self.assertEqual(user.first_name, "Ada")
        self.assertEqual(user.last_name, "Lovelace")
        self.assertFalse(user.has_usable_password())
        self.assertEqual(int(self.client.session["_auth_user_id"]), user.pk)

        account = SocialAccount.objects.get(user=user, provider="google")
        self.assertEqual(account.uid, "google-uid-new")
        email = EmailAddress.objects.get(user=user, email="ada.google@example.com")
        self.assertTrue(email.verified)
        self.assertTrue(email.primary)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].subject, "Welcome to Astute")

    def test_google_callback_does_not_auto_connect_to_unverified_account(self):
        user = User.objects.create_user(
            username="existing",
            email="existing@example.com",
            password="StrongPassword123!",
        )
        EmailAddress.objects.create(
            user=user,
            email="existing@example.com",
            primary=True,
            verified=False,
        )
        start = self.start_google(self.client)
        state = self.google_state(start)
        callback = self.complete_google(
            self.client,
            state,
            {
                "sub": "google-uid-existing",
                "email": "existing@example.com",
                "email_verified": True,
                "given_name": "Existing",
                "family_name": "User",
            },
        )
        self.assertEqual(callback.status_code, 302)
        self.assertNotEqual(callback["Location"], "/")
        self.assertNotIn("_auth_user_id", self.client.session)
        self.assertFalse(
            SocialAccount.objects.filter(
                user=user, provider="google", uid="google-uid-existing"
            ).exists()
        )

    def test_email_identity_requires_verification_and_disables_auto_connect(self):
        self.assertEqual(settings.ACCOUNT_EMAIL_VERIFICATION, "mandatory")
        self.assertEqual(settings.SOCIALACCOUNT_EMAIL_VERIFICATION, "mandatory")
        self.assertFalse(settings.MFA_ALLOW_UNVERIFIED_EMAIL)
        self.assertFalse(settings.SOCIALACCOUNT_EMAIL_AUTHENTICATION)
        self.assertFalse(settings.SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT)

    def test_environment_google_app_wins_over_database_social_app(self):
        site = Site.objects.get(pk=settings.SITE_ID)
        SocialApp.objects.create(
            provider="google",
            name="Database Google",
            client_id="database-client-id",
            secret="database-secret",
        ).sites.add(site)

        page = self.client.get(reverse("account_login"))
        self.assertEqual(page.status_code, 200)
        start = self.start_google(self.client)
        self.assertEqual(start.status_code, 302)
        query = parse_qs(urlparse(start["Location"]).query)
        self.assertEqual(
            query["client_id"],
            [GOOGLE_TEST_PROVIDERS["google"]["APP"]["client_id"]],
        )

    def test_social_error_and_cancelled_pages_use_auth_layout(self):
        cancelled = self.client.get(reverse("socialaccount_login_cancelled"))
        self.assertEqual(cancelled.status_code, 200)
        self.assertContains(cancelled, "auth-shell")
        self.assertContains(cancelled, "Sign-in cancelled")

        error = self.client.get(reverse("socialaccount_login_error"))
        self.assertEqual(error.status_code, 401)
        self.assertContains(error, "auth-shell", status_code=401)
        self.assertContains(error, "Could not sign in", status_code=401)

    @override_settings(SOCIALACCOUNT_AUTO_SIGNUP=False)
    def test_social_signup_fallback_form_creates_account(self):
        start = self.start_google(self.client)
        state = self.google_state(start)
        callback = self.complete_google(
            self.client,
            state,
            {
                "sub": "google-uid-fallback",
                "email": "fallback.google@example.com",
                "email_verified": True,
                "given_name": "Fallback",
                "family_name": "Google",
            },
        )
        self.assertEqual(callback.status_code, 302)
        self.assertEqual(callback["Location"], reverse("socialaccount_signup"))

        page = self.client.get(callback["Location"])
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "auth-shell")
        self.assertContains(page, "Complete your account")
        self.assertContains(page, 'class="auth-input"')

        done = self.client.post(
            reverse("socialaccount_signup"),
            {"email": "fallback.google@example.com"},
        )
        self.assertEqual(done.status_code, 302)
        user = User.objects.get(email="fallback.google@example.com")
        self.assertTrue(
            SocialAccount.objects.filter(
                user=user, provider="google", uid="google-uid-fallback"
            ).exists()
        )


class GoogleEnvConfigTests(SimpleTestCase):
    def test_google_app_requires_client_id_and_secret(self):
        from config.settings import _google_app_from_env

        with patch.dict(
            os.environ,
            {"GOOGLE_CLIENT_ID": "only-id", "GOOGLE_CLIENT_SECRET": ""},
        ):
            self.assertIsNone(_google_app_from_env())
        with patch.dict(
            os.environ,
            {"GOOGLE_CLIENT_ID": "", "GOOGLE_CLIENT_SECRET": "only-secret"},
        ):
            self.assertIsNone(_google_app_from_env())
        with patch.dict(
            os.environ,
            {"GOOGLE_CLIENT_ID": " client-id ", "GOOGLE_CLIENT_SECRET": "secret"},
        ):
            app = _google_app_from_env()
        self.assertEqual(app["client_id"], "client-id")
        self.assertEqual(app["secret"], "secret")
        self.assertEqual(app["name"], "Astute Google")


class EmailBackendConfigTests(SimpleTestCase):
    def test_production_rejects_console_backend(self):
        from config.settings import _email_backend_from_env

        for backend in (
            "",
            "django.core.mail.backends.console.EmailBackend",
        ):
            with self.subTest(backend=backend), patch.dict(
                os.environ,
                {
                    "EMAIL_BACKEND": backend,
                    "RESEND_API_KEY": "",
                    "EMAIL_HOST": "",
                },
            ):
                with self.assertRaisesMessage(
                    ImproperlyConfigured,
                    "Configure a deliverable email backend when DEBUG is disabled.",
                ):
                    _email_backend_from_env(debug=False)

    def test_development_can_use_console_backend(self):
        from config.settings import _email_backend_from_env

        with patch.dict(
            os.environ,
            {
                "EMAIL_BACKEND": "",
                "RESEND_API_KEY": "",
                "EMAIL_HOST": "",
            },
        ):
            self.assertEqual(
                _email_backend_from_env(debug=True),
                "django.core.mail.backends.console.EmailBackend",
            )


class LegacyEmailMigrationTests(TestCase):
    def test_corrective_migration_requires_primary_address_reverification(self):
        from importlib import import_module

        from django.apps import apps

        from django.db import connection

        unverify_primary_emails = import_module(
            "tasks.migrations.0020_reverify_primary_email_addresses"
        ).unverify_primary_emails

        user = User.objects.create_user(
            username="legacy", email="legacy@example.com", password="StrongPassword123!"
        )
        primary = EmailAddress.objects.create(
            user=user,
            email=user.email,
            primary=True,
            verified=True,
        )
        secondary = EmailAddress.objects.create(
            user=user,
            email="legacy-alias@example.com",
            primary=False,
            verified=True,
        )

        unverify_primary_emails(
            apps, Mock(connection=Mock(alias=connection.alias))
        )

        primary.refresh_from_db()
        secondary.refresh_from_db()
        self.assertFalse(primary.verified)
        self.assertTrue(secondary.verified)
