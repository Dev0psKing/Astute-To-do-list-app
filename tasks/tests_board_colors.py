import json

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import Client, TestCase
from django.urls import reverse

from .gate3_views import snapshot_board
from .models import Board, BoardMember

User = get_user_model()

CUSTOM = "#12AB34"


class BoardColorTests(TestCase):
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
        self.board = Board.objects.create(name="Accent board", owner=self.owner)

    def post_json(self, client, url, payload):
        return client.post(url, data=json.dumps(payload), content_type="application/json")

    def patch_json(self, client, url, payload):
        return client.patch(url, data=json.dumps(payload), content_type="application/json")

    # -- create / defaults --------------------------------------------------

    def test_create_without_color_defaults_to_empty(self):
        res = self.post_json(self.client_owner, reverse("api_boards"), {"name": "Plain"})
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json()["board"]["color"], "")

    def test_create_with_custom_color_normalized_and_serialized(self):
        res = self.post_json(
            self.client_owner,
            reverse("api_boards"),
            {"name": "Custom board", "color": "#12ab34"},
        )
        self.assertEqual(res.status_code, 201, res.content)
        board = res.json()["board"]
        self.assertEqual(board["color"], CUSTOM)
        self.assertEqual(Board.objects.get(id=board["id"]).color, CUSTOM)

        listing = self.client_owner.get(reverse("api_boards")).json()["boards"]
        by_id = {item["id"]: item for item in listing}
        self.assertEqual(by_id[board["id"]]["color"], CUSTOM)

    def test_create_with_invalid_color_rejected(self):
        for value in ["red", "#12345", "#E45858 ", "x;}</style>", 42, None, ["#E45858"]]:
            res = self.post_json(
                self.client_owner,
                reverse("api_boards"),
                {"name": "Bad", "color": value},
            )
            self.assertEqual(res.status_code, 400, (value, res.content))
        self.assertFalse(Board.objects.filter(name="Bad").exists())

    # -- update -------------------------------------------------------------

    def test_patch_color_only_bumps_revision_and_preserves_name(self):
        self.board.refresh_from_db()
        revision_before = self.board.revision
        res = self.patch_json(
            self.client_owner,
            reverse("api_board_detail", args=[self.board.id]),
            {"color": CUSTOM},
        )
        self.assertEqual(res.status_code, 200, res.content)
        payload = res.json()["board"]
        self.assertEqual(payload["color"], CUSTOM)
        self.assertEqual(payload["name"], "Accent board")
        self.board.refresh_from_db()
        self.assertGreater(self.board.revision, revision_before)

    def test_patch_name_preserves_color_and_clearing_restores_default(self):
        self.board.color = CUSTOM
        self.board.save()
        res = self.patch_json(
            self.client_owner,
            reverse("api_board_detail", args=[self.board.id]),
            {"name": "Renamed board"},
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["board"]["color"], CUSTOM)

        res = self.patch_json(
            self.client_owner,
            reverse("api_board_detail", args=[self.board.id]),
            {"color": ""},
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["board"]["color"], "")

    def test_patch_with_invalid_color_rejected_and_unchanged(self):
        self.board.color = CUSTOM
        self.board.save()
        for value in ["blue", "#12345", 42, None, {"c": CUSTOM}]:
            res = self.patch_json(
                self.client_owner,
                reverse("api_board_detail", args=[self.board.id]),
                {"color": value},
            )
            self.assertEqual(res.status_code, 400, (value, res.content))
            self.board.refresh_from_db()
            self.assertEqual(self.board.color, CUSTOM)

    def test_model_clean_rejects_invalid_board_color(self):
        board = Board(name="X", owner=self.owner, color="not-a-color")
        with self.assertRaises(ValidationError):
            board.clean()

    # -- sync ---------------------------------------------------------------

    def test_board_sync_includes_color_and_reports_change(self):
        self.board.color = CUSTOM
        self.board.save()
        sync = self.client_owner.get(reverse("api_board_sync", args=[self.board.id]))
        self.assertEqual(sync.status_code, 200)
        payload = sync.json()
        self.assertTrue(payload["changed"])
        self.assertEqual(payload["board"]["color"], CUSTOM)
        revision = payload["revision"]

        self.patch_json(
            self.client_owner,
            reverse("api_board_detail", args=[self.board.id]),
            {"color": "#E45858"},
        )
        stale = self.client_owner.get(
            reverse("api_board_sync", args=[self.board.id]), {"rev": revision}
        ).json()
        self.assertTrue(stale["changed"])
        self.assertEqual(stale["board"]["color"], "#E45858")

    # -- permissions ----------------------------------------------------------

    def test_editor_and_viewer_cannot_change_board_color(self):
        self.board.color = CUSTOM
        self.board.save()
        member = BoardMember.objects.create(
            board=self.board, user=self.other, role=BoardMember.ROLE_EDITOR
        )
        for role in (BoardMember.ROLE_EDITOR, BoardMember.ROLE_VIEWER):
            member.role = role
            member.save()
            res = self.patch_json(
                self.client_other,
                reverse("api_board_detail", args=[self.board.id]),
                {"color": "#E45858"},
            )
            self.assertEqual(res.status_code, 403, (role, res.content))
            self.board.refresh_from_db()
            self.assertEqual(self.board.color, CUSTOM)

    def test_stranger_cannot_recolor_board(self):
        res = self.patch_json(
            self.client_other,
            reverse("api_board_detail", args=[self.board.id]),
            {"color": CUSTOM},
        )
        self.assertEqual(res.status_code, 404)

    # -- export / import ------------------------------------------------------

    def test_export_import_round_trip_preserves_board_color(self):
        from .models import TodoList

        self.board.color = CUSTOM
        self.board.save()
        TodoList.objects.create(title="Only list", board=self.board, owner=self.owner)
        payload = self.client_owner.get(reverse("api_export")).json()
        exported = {item["name"]: item for item in payload["boards"]}
        self.assertEqual(exported["Accent board"]["color"], CUSTOM)

        res = self.post_json(self.client_other, reverse("api_import"), payload)
        self.assertEqual(res.status_code, 200, res.content)
        imported = Board.objects.get(name="Accent board", owner=self.other)
        self.assertEqual(imported.color, CUSTOM)

    def test_import_with_invalid_board_color_falls_back_without_failing(self):
        payload = {
            "version": 2,
            "boards": [
                {
                    "name": "Bad accent",
                    "color": "x;}</style>",
                    "lists": [{"title": "L", "items": []}],
                },
                {
                    "name": "Good accent",
                    "color": "#12ab34",
                    "lists": [{"title": "L", "items": []}],
                },
            ],
            "lists": [],
        }
        res = self.post_json(self.client_owner, reverse("api_import"), payload)
        self.assertEqual(res.status_code, 200, res.content)
        by_name = {
            item.name: item.color
            for item in Board.objects.filter(owner=self.owner, name__in=["Bad accent", "Good accent"])
        }
        self.assertEqual(by_name, {"Bad accent": "", "Good accent": CUSTOM})

    # -- templates --------------------------------------------------------------

    def test_template_snapshot_carries_board_color_and_apply_inherits_it(self):
        self.board.color = CUSTOM
        self.board.save()
        structure = snapshot_board(self.board)
        self.assertEqual(structure["color"], CUSTOM)

        created = self.post_json(
            self.client_owner,
            reverse("api_templates"),
            {"name": "Accent template", "board_id": str(self.board.id)},
        )
        self.assertEqual(created.status_code, 201, created.content)
        template_id = created.json()["template"]["id"]

        applied = self.post_json(
            self.client_owner,
            reverse("api_template_apply", args=[template_id]),
            {"name": "From template"},
        )
        self.assertEqual(applied.status_code, 201, applied.content)
        new_board = applied.json()["board"]
        self.assertEqual(new_board["color"], CUSTOM)
