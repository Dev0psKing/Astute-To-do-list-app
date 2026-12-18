import json

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import Client, TestCase
from django.urls import reverse

from .gate3_views import _apply_structure, snapshot_board
from .models import ActivityLog, Board, BoardMember, TodoList

User = get_user_model()

BLUE = "#5B8DEF"
RED = "#E45858"


class ColumnColorTests(TestCase):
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
        self.board = Board.objects.create(name="Colour board", owner=self.owner)

    def post_json(self, client, url, payload):
        return client.post(url, data=json.dumps(payload), content_type="application/json")

    def patch_json(self, client, url, payload):
        return client.patch(url, data=json.dumps(payload), content_type="application/json")

    def create_list(self, title="Todo", color=None, client=None):
        payload = {"title": title, "board_id": str(self.board.id)}
        if color is not None:
            payload["color"] = color
        res = self.post_json(client or self.client_owner, reverse("api_lists"), payload)
        self.assertEqual(res.status_code, 201, res.content)
        return res.json()["list"]

    # -- creation ---------------------------------------------------------

    def test_create_with_valid_color_persists_and_serializes(self):
        created = self.create_list("Backlog", color=BLUE)
        self.assertEqual(created["color"], BLUE)
        todo_list = TodoList.objects.get(id=created["id"])
        self.assertEqual(todo_list.color, BLUE)

        detail = self.client_owner.get(reverse("api_list_detail", args=[created["id"]]))
        self.assertEqual(detail.json()["list"]["color"], BLUE)

        board = self.client_owner.get(
            reverse("api_board_detail", args=[self.board.id])
        ).json()["board"]
        board_lists = {item["id"]: item for item in board["lists"]}
        self.assertEqual(board_lists[created["id"]]["color"], BLUE)

    def test_create_without_color_defaults_to_empty(self):
        created = self.create_list("Plain")
        self.assertEqual(created["color"], "")

    def test_create_with_custom_color_accepted_and_normalized(self):
        created = self.create_list("Custom", color="#a1b2c3")
        self.assertEqual(created["color"], "#A1B2C3")
        self.assertEqual(TodoList.objects.get(id=created["id"]).color, "#A1B2C3")
        # Lowercase preset hex is the same colour, normalized to uppercase.
        created = self.create_list("Lower preset", color="#5b8def")
        self.assertEqual(created["color"], BLUE)
        # Any other #RRGGBB value is a valid custom colour too.
        created = self.create_list("Black", color="#000000")
        self.assertEqual(created["color"], "#000000")

    def test_create_with_invalid_color_rejected_and_creates_nothing(self):
        invalid = [
            "red",
            "#E4585",
            "#E45858 ",
            " #E45858",
            "url(javascript:alert(1))",
            "#E45858;}</style><script>",
            "",
        ]
        # Empty string is the valid "no colour" value, so drop it here.
        invalid = invalid[:-1]
        for value in invalid:
            before = TodoList.objects.filter(board=self.board).count()
            res = self.post_json(
                self.client_owner,
                reverse("api_lists"),
                {"title": "Bad", "board_id": str(self.board.id), "color": value},
            )
            self.assertEqual(res.status_code, 400, (value, res.content))
            self.assertEqual(TodoList.objects.filter(board=self.board).count(), before)

    def test_create_with_non_string_color_rejected(self):
        for value in [123, None, True, ["#5B8DEF"], {"value": "#5B8DEF"}]:
            res = self.post_json(
                self.client_owner,
                reverse("api_lists"),
                {"title": "Bad", "board_id": str(self.board.id), "color": value},
            )
            self.assertEqual(res.status_code, 400, (value, res.content))
        self.assertEqual(TodoList.objects.filter(board=self.board).count(), 0)

    # -- update -----------------------------------------------------------

    def test_update_color_bumps_revision_and_logs_activity(self):
        created = self.create_list("Doing")
        self.board.refresh_from_db()
        revision_before = self.board.revision

        res = self.patch_json(
            self.client_owner,
            reverse("api_list_detail", args=[created["id"]]),
            {"color": RED},
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["list"]["color"], RED)

        self.board.refresh_from_db()
        self.assertGreater(self.board.revision, revision_before)
        self.assertTrue(
            ActivityLog.objects.filter(todo_list_id=created["id"], action="list.color").exists()
        )

    def test_clearing_color_restores_default(self):
        created = self.create_list("Review", color=BLUE)
        res = self.patch_json(
            self.client_owner,
            reverse("api_list_detail", args=[created["id"]]),
            {"color": ""},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["list"]["color"], "")
        self.assertEqual(TodoList.objects.get(id=created["id"]).color, "")

    def test_update_with_custom_color_accepted_and_normalized(self):
        created = self.create_list("Custom update")
        res = self.patch_json(
            self.client_owner,
            reverse("api_list_detail", args=[created["id"]]),
            {"color": "#123abc"},
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["list"]["color"], "#123ABC")

    def test_update_with_invalid_or_non_string_color_rejected_and_unchanged(self):
        created = self.create_list("Keep", color=BLUE)
        for value in ["blue", "#12345", 42, None, ["#5B8DEF"], {"c": BLUE}]:
            res = self.patch_json(
                self.client_owner,
                reverse("api_list_detail", args=[created["id"]]),
                {"color": value},
            )
            self.assertEqual(res.status_code, 400, (value, res.content))
            self.assertEqual(TodoList.objects.get(id=created["id"]).color, BLUE)

    def test_title_only_update_preserves_color_and_vice_versa(self):
        created = self.create_list("Original", color=RED)
        res = self.patch_json(
            self.client_owner,
            reverse("api_list_detail", args=[created["id"]]),
            {"title": "Renamed"},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["list"]["title"], "Renamed")
        self.assertEqual(res.json()["list"]["color"], RED)

        res = self.patch_json(
            self.client_owner,
            reverse("api_list_detail", args=[created["id"]]),
            {"title": "Renamed again", "color": BLUE},
        )
        self.assertEqual(res.json()["list"]["title"], "Renamed again")
        self.assertEqual(res.json()["list"]["color"], BLUE)

    def test_model_clean_rejects_invalid_color(self):
        todo_list = TodoList(title="X", board=self.board, owner=self.owner, color="#00000")
        with self.assertRaises(ValidationError):
            todo_list.clean()

    # -- sync -------------------------------------------------------------

    def test_board_sync_includes_color_and_reports_change(self):
        created = self.create_list("Sync me", color=RED)
        sync = self.client_owner.get(reverse("api_board_sync", args=[self.board.id]))
        self.assertEqual(sync.status_code, 200)
        payload = sync.json()
        self.assertTrue(payload["changed"])
        synced = {item["id"]: item for item in payload["board"]["lists"]}
        self.assertEqual(synced[created["id"]]["color"], RED)
        revision = payload["revision"]

        self.patch_json(
            self.client_owner,
            reverse("api_list_detail", args=[created["id"]]),
            {"color": BLUE},
        )
        stale = self.client_owner.get(
            reverse("api_board_sync", args=[self.board.id]), {"rev": revision}
        ).json()
        self.assertTrue(stale["changed"])
        synced = {item["id"]: item for item in stale["board"]["lists"]}
        self.assertEqual(synced[created["id"]]["color"], BLUE)

    # -- permissions --------------------------------------------------------

    def test_editor_and_viewer_cannot_change_color_but_viewer_can_read(self):
        created = self.create_list("Guarded", color=RED)
        editor_member = BoardMember.objects.create(
            board=self.board, user=self.other, role=BoardMember.ROLE_EDITOR
        )
        res = self.patch_json(
            self.client_other,
            reverse("api_list_detail", args=[created["id"]]),
            {"color": BLUE},
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(TodoList.objects.get(id=created["id"]).color, RED)

        res = self.post_json(
            self.client_other,
            reverse("api_lists"),
            {"title": "Nope", "board_id": str(self.board.id), "color": BLUE},
        )
        self.assertEqual(res.status_code, 403)

        editor_member.role = BoardMember.ROLE_VIEWER
        editor_member.save()
        viewer_client = self.client_other
        res = self.patch_json(
            viewer_client,
            reverse("api_list_detail", args=[created["id"]]),
            {"color": BLUE},
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(TodoList.objects.get(id=created["id"]).color, RED)

    def test_stranger_cannot_access_or_recolor_list(self):
        created = self.create_list("Private", color=RED)
        res = self.patch_json(
            self.client_other,
            reverse("api_list_detail", args=[created["id"]]),
            {"color": BLUE},
        )
        self.assertEqual(res.status_code, 404)
        self.assertEqual(TodoList.objects.get(id=created["id"]).color, RED)

    # -- export / import ----------------------------------------------------

    def test_export_import_round_trip_preserves_color(self):
        self.create_list("Exportable", color=RED)
        payload = self.client_owner.get(reverse("api_export")).json()
        exported = {item["title"]: item for item in payload["lists"]}
        self.assertEqual(exported["Exportable"]["color"], RED)

        res = self.post_json(self.client_other, reverse("api_import"), payload)
        self.assertEqual(res.status_code, 200, res.content)
        imported = TodoList.objects.get(title="Exportable", owner=self.other)
        self.assertEqual(imported.color, RED)

    def test_legacy_import_without_color_defaults_to_empty(self):
        legacy = {
            "version": 1,
            "lists": [
                {"title": "Legacy list", "items": [{"text": "Old card"}]},
            ],
        }
        res = self.post_json(self.client_owner, reverse("api_import"), legacy)
        self.assertEqual(res.status_code, 200, res.content)
        todo_list = TodoList.objects.get(title="Legacy list", owner=self.owner)
        self.assertEqual(todo_list.color, "")

    def test_import_with_invalid_color_falls_back_without_failing(self):
        payload = {
            "version": 2,
            "boards": [
                {
                    "name": "Imported colours",
                    "lists": [
                        {"title": "Bad colour", "color": "#123456", "items": []},
                        {"title": "Injected", "color": "x;}</style>", "items": []},
                        {"title": "Numeric", "color": 123, "items": []},
                        {"title": "Good colour", "color": RED, "items": []},
                    ],
                }
            ],
            "lists": [],
        }
        res = self.post_json(self.client_owner, reverse("api_import"), payload)
        self.assertEqual(res.status_code, 200, res.content)
        by_title = {
            item.title: item.color
            for item in TodoList.objects.filter(owner=self.owner, board__name="Imported colours")
        }
        self.assertEqual(
            by_title,
            {
                # Any valid #RRGGBB hex is a legitimate custom colour now.
                "Bad colour": "#123456",
                "Injected": "",
                "Numeric": "",
                "Good colour": RED,
            },
        )

    # -- templates ----------------------------------------------------------

    def test_template_snapshot_and_apply_preserve_color(self):
        self.create_list("Templated", color=RED)
        structure = snapshot_board(self.board)
        by_title = {item["title"]: item for item in structure["lists"]}
        self.assertEqual(by_title["Templated"]["color"], RED)

        target = Board.objects.create(name="Template target", owner=self.other)
        _apply_structure(target, structure, self.other)
        applied = TodoList.objects.get(board=target, title="Templated")
        self.assertEqual(applied.color, RED)

        # A custom (non-preset) colour in a hand-built structure is kept,
        # normalized; a malformed one falls back to default.
        target_two = Board.objects.create(name="Template target two", owner=self.other)
        _apply_structure(
            target_two,
            {
                "labels": [],
                "lists": [
                    {"title": "Custom", "color": "#12ab34", "items": []},
                    {"title": "Nope", "color": "not-a-color", "items": []},
                ],
            },
            self.other,
        )
        self.assertEqual(
            TodoList.objects.get(board=target_two, title="Custom").color, "#12AB34"
        )
        self.assertEqual(
            TodoList.objects.get(board=target_two, title="Nope").color, ""
        )
