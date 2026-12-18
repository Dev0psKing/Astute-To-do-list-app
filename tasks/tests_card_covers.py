import base64
import io
import json
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from django.urls import reverse
from PIL import Image

from .models import Board, BoardMember, TodoItem, TodoList

User = get_user_model()


def image_bytes(fmt="JPEG", size=(1600, 900), color=(200, 90, 60), padding=0):
    image = Image.new("RGB", size, color)
    buffer = io.BytesIO()
    image.save(buffer, format=fmt)
    data = buffer.getvalue()
    return data + b"x" * padding if padding else data


def upload_file(name="cover.jpg", **kwargs):
    return SimpleUploadedFile(name, image_bytes(**kwargs), content_type="image/jpeg")


class CardCoverTests(TestCase):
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
        self.board = Board.objects.create(name="Cover board", owner=self.owner)
        self.list = TodoList.objects.create(
            title="Todo", board=self.board, owner=self.owner
        )
        self.item = TodoItem.objects.create(
            todo_list=self.list, text="Covered card", created_by=self.owner
        )

    def cover_url(self):
        return reverse("api_item_cover", args=[self.item.id])

    def post_cover(self, client, **kwargs):
        return (client or self.client_owner).post(
            self.cover_url(), {"cover": upload_file(**kwargs)}
        )

    def test_upload_stores_resized_jpeg_and_serializes_url(self):
        res = self.post_cover(self.client_owner)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.json()["cover_url"].startswith(f"/api/items/{self.item.id}/cover/?v="))
        self.item.refresh_from_db()
        with Image.open(io.BytesIO(bytes(self.item.cover_image))) as stored:
            self.assertEqual(stored.format, "JPEG")
            self.assertLessEqual(max(stored.size), 1200)

        board = self.client_owner.get(
            reverse("api_board_detail", args=[self.board.id])
        ).json()["board"]
        items = {entry["id"]: entry for entry in board["lists"][0]["items"]}
        self.assertTrue(items[str(self.item.id)]["cover_url"])

    def test_served_cover_requires_login(self):
        self.post_cover(self.client_owner)
        served = self.client_owner.get(self.cover_url())
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served["Content-Type"], "image/jpeg")
        self.assertEqual(bytes(served.content[:2]), b"\xff\xd8")
        anon = Client()
        self.assertEqual(anon.get(self.cover_url()).status_code, 302)

    def test_no_cover_404s_and_serializes_none(self):
        self.assertEqual(self.client_owner.get(self.cover_url()).status_code, 404)
        board = self.client_owner.get(
            reverse("api_board_detail", args=[self.board.id])
        ).json()["board"]
        self.assertIsNone(board["lists"][0]["items"][0]["cover_url"])

    def test_invalid_and_missing_files_rejected(self):
        bad = SimpleUploadedFile("x.jpg", b"not an image", content_type="image/jpeg")
        res = self.client_owner.post(self.cover_url(), {"cover": bad})
        self.assertEqual(res.status_code, 400, res.content)
        res = self.client_owner.post(self.cover_url(), {})
        self.assertEqual(res.status_code, 400, res.content)
        self.item.refresh_from_db()
        self.assertFalse(self.item.cover_image)

    def test_oversize_rejected_and_large_photo_accepted(self):
        big = SimpleUploadedFile(
            "big.jpg", image_bytes(padding=10 * 1024 * 1024), content_type="image/jpeg"
        )
        res = self.client_owner.post(self.cover_url(), {"cover": big})
        self.assertEqual(res.status_code, 400, res.content)
        self.item.refresh_from_db()
        self.assertFalse(self.item.cover_image)

        res = self.post_cover(self.client_owner, padding=3 * 1024 * 1024)
        self.assertEqual(res.status_code, 200, res.content)

    def test_remove_cover(self):
        self.post_cover(self.client_owner)
        res = self.client_owner.delete(self.cover_url())
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.json()["removed"])
        self.item.refresh_from_db()
        self.assertFalse(self.item.cover_image)
        self.assertEqual(self.client_owner.get(self.cover_url()).status_code, 404)

    def test_upload_bumps_board_revision(self):
        self.board.refresh_from_db()
        before = self.board.revision
        self.post_cover(self.client_owner)
        self.board.refresh_from_db()
        self.assertGreater(self.board.revision, before)

    def test_viewer_cannot_change_cover_but_can_view(self):
        BoardMember.objects.create(
            board=self.board, user=self.other, role=BoardMember.ROLE_VIEWER
        )
        res = self.post_cover(self.client_other)
        self.assertEqual(res.status_code, 403, res.content)
        res = self.client_other.delete(self.cover_url())
        self.assertEqual(res.status_code, 403, res.content)

        self.post_cover(self.client_owner)
        served = self.client_other.get(self.cover_url())
        self.assertEqual(served.status_code, 200)

    def test_stranger_cannot_access_cover(self):
        self.post_cover(self.client_owner)
        res = self.client_other.get(self.cover_url())
        self.assertEqual(res.status_code, 404)
        res = self.post_cover(self.client_other)
        self.assertEqual(res.status_code, 404)

    def test_recurrence_clone_keeps_cover(self):
        self.post_cover(self.client_owner)
        self.item.refresh_from_db()
        self.item.recurrence = "daily"
        self.item.due_date = date.today() - timedelta(days=1)
        self.item.save()
        res = self.client_owner.patch(
            reverse("api_item_detail", args=[self.item.id]),
            data=json.dumps({"is_done": True}),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        next_item = res.json()["next_item"]
        self.assertTrue(next_item["cover_url"])
        clone = TodoItem.objects.get(id=next_item["id"])
        self.assertTrue(clone.cover_image)

    def test_export_import_round_trip_preserves_cover(self):
        self.post_cover(self.client_owner)
        payload = self.client_owner.get(reverse("api_export")).json()
        exported_item = payload["lists"][0]["items"][0]
        self.assertTrue(exported_item["cover_base64"])
        decoded = base64.b64decode(exported_item["cover_base64"])
        self.assertEqual(decoded[:2], b"\xff\xd8")

        res = self.client_other.post(
            reverse("api_import"),
            data=json.dumps(payload),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        imported = TodoItem.objects.get(text="Covered card", todo_list__owner=self.other)
        self.assertTrue(imported.cover_image)
        served = self.client_other.get(
            reverse("api_item_cover", args=[imported.id])
        )
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served["Content-Type"], "image/jpeg")

    def test_import_with_corrupt_cover_falls_back_without_failing(self):
        payload = {
            "version": 2,
            "boards": [
                {
                    "name": "Bad cover import",
                    "lists": [
                        {
                            "title": "L",
                            "items": [
                                {"text": "Broken", "cover_base64": "!!!not-base64!!!"},
                                {"text": "Not image", "cover_base64": base64.b64encode(b"hello").decode()},
                            ],
                        }
                    ],
                }
            ],
            "lists": [],
        }
        res = self.client_owner.post(
            reverse("api_import"),
            data=json.dumps(payload),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        items = TodoItem.objects.filter(todo_list__board__name="Bad cover import")
        self.assertEqual(items.count(), 2)
        for item in items:
            self.assertFalse(item.cover_image)
