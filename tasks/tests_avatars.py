import io
import json

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from django.urls import reverse
from PIL import Image

from .gate3_views import _apply_structure
from .models import Board, TodoItem, TodoList, UserProfile

User = get_user_model()


def image_bytes(fmt="PNG", size=(320, 240), color=(70, 130, 180), exif=False):
    image = Image.new("RGB", size, color)
    buffer = io.BytesIO()
    if exif:
        tag = Image.Exif()
        tag[271] = "TestCamera"  # EXIF Make
        image.save(buffer, format=fmt, exif=tag)
    else:
        image.save(buffer, format=fmt)
    return buffer.getvalue()


def upload(name="avatar.png", **kwargs):
    return SimpleUploadedFile(name, image_bytes(**kwargs), content_type="image/png")


class AvatarUploadTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            username="owner", email="owner@example.com", password="StrongPassword123!"
        )
        self.client_owner = Client()
        self.client_owner.force_login(self.owner)

    def post_profile(self, data):
        return self.client_owner.post(reverse("profile_settings"), data)

    def test_upload_stores_square_jpeg_and_serves_it(self):
        res = self.post_profile({"avatar": upload()})
        self.assertEqual(res.status_code, 302, res.content)
        profile = UserProfile.objects.get(user=self.owner)
        self.assertEqual(profile.content_type, "image/jpeg")
        with Image.open(io.BytesIO(bytes(profile.image_data))) as stored:
            self.assertEqual(stored.format, "JPEG")
            self.assertEqual(stored.size, (192, 192))

        served = self.client_owner.get(reverse("api_avatar", args=[self.owner.id]))
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served["Content-Type"], "image/jpeg")
        self.assertEqual(bytes(served.content[:2]), b"\xff\xd8")

    def test_avatar_requires_login_and_404s_without_picture(self):
        anon = Client()
        res = anon.get(reverse("api_avatar", args=[self.owner.id]))
        self.assertEqual(res.status_code, 302)
        res = self.client_owner.get(reverse("api_avatar", args=[self.owner.id]))
        self.assertEqual(res.status_code, 404)

    def test_non_image_upload_rejected(self):
        bad = SimpleUploadedFile("notes.txt", b"definitely not an image", content_type="text/plain")
        res = self.post_profile({"avatar": bad})
        self.assertEqual(res.status_code, 302)
        self.assertFalse(UserProfile.objects.filter(user=self.owner).exists())

    def test_oversize_upload_rejected(self):
        big = SimpleUploadedFile(
            "big.png", b"x" * (10 * 1024 * 1024 + 1), content_type="image/png"
        )
        res = self.post_profile({"avatar": big})
        self.assertEqual(res.status_code, 302)
        self.assertFalse(UserProfile.objects.filter(user=self.owner).exists())

    def test_large_phone_photo_accepted(self):
        # A valid JPEG padded past typical phone-photo sizes (>2 MB) must
        # still be accepted; Pillow ignores the trailing padding bytes.
        padded = image_bytes(fmt="JPEG", size=(800, 600)) + b"x" * (3 * 1024 * 1024)
        photo = SimpleUploadedFile("phone.jpg", padded, content_type="image/jpeg")
        res = self.post_profile({"avatar": photo})
        self.assertEqual(res.status_code, 302, res.content)
        profile = UserProfile.objects.get(user=self.owner)
        with Image.open(io.BytesIO(bytes(profile.image_data))) as stored:
            self.assertEqual(stored.size, (192, 192))

    def test_exif_metadata_is_stripped(self):
        jpeg = SimpleUploadedFile(
            "photo.jpg", image_bytes(fmt="JPEG", exif=True), content_type="image/jpeg"
        )
        res = self.post_profile({"avatar": jpeg})
        self.assertEqual(res.status_code, 302, res.content)
        profile = UserProfile.objects.get(user=self.owner)
        with Image.open(io.BytesIO(bytes(profile.image_data))) as stored:
            self.assertEqual(len(stored.getexif()), 0)

    def test_transparent_png_is_flattened_to_jpeg(self):
        image = Image.new("RGBA", (100, 100), (255, 0, 0, 128))
        buffer = io.BytesIO()
        image.save(buffer, format="PNG")
        transparent = SimpleUploadedFile(
            "t.png", buffer.getvalue(), content_type="image/png"
        )
        res = self.post_profile({"avatar": transparent})
        self.assertEqual(res.status_code, 302, res.content)
        profile = UserProfile.objects.get(user=self.owner)
        with Image.open(io.BytesIO(bytes(profile.image_data))) as stored:
            self.assertEqual(stored.format, "JPEG")
            self.assertEqual(stored.mode, "RGB")

    def test_remove_avatar_deletes_profile(self):
        self.post_profile({"avatar": upload()})
        self.assertTrue(UserProfile.objects.filter(user=self.owner).exists())
        res = self.post_profile({"remove_avatar": "1"})
        self.assertEqual(res.status_code, 302)
        self.assertFalse(UserProfile.objects.filter(user=self.owner).exists())
        res = self.client_owner.get(reverse("api_avatar", args=[self.owner.id]))
        self.assertEqual(res.status_code, 404)

    def test_avatar_url_in_board_member_payload(self):
        board = Board.objects.create(name="Pic board", owner=self.owner)
        self.post_profile({"avatar": upload()})
        payload = self.client_owner.get(
            reverse("api_board_detail", args=[board.id])
        ).json()["board"]
        owner_payload = [m for m in payload["members"] if m["id"] == self.owner.id][0]
        self.assertTrue(
            owner_payload["avatar_url"].startswith(f"/api/avatars/{self.owner.id}/?v=")
        )

    def test_no_avatar_url_before_upload(self):
        board = Board.objects.create(name="Plain board", owner=self.owner)
        payload = self.client_owner.get(
            reverse("api_board_detail", args=[board.id])
        ).json()["board"]
        owner_payload = [m for m in payload["members"] if m["id"] == self.owner.id][0]
        self.assertIsNone(owner_payload["avatar_url"])


class CardCreatorTests(TestCase):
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
        self.board = Board.objects.create(name="Creator board", owner=self.owner)
        self.list = TodoList.objects.create(
            title="Todo", board=self.board, owner=self.owner
        )

    def post_json(self, client, url, payload):
        return client.post(url, data=json.dumps(payload), content_type="application/json")

    def patch_json(self, client, url, payload):
        return client.patch(url, data=json.dumps(payload), content_type="application/json")

    def create_item(self, client=None, **extra):
        payload = {"text": "A card"}
        payload.update(extra)
        res = self.post_json(
            client or self.client_owner,
            reverse("api_item_create", args=[self.list.id]),
            payload,
        )
        self.assertEqual(res.status_code, 201, res.content)
        return res.json()["item"]

    def test_created_by_stamped_and_serialized(self):
        item = self.create_item()
        self.assertEqual(item["creator"]["id"], self.owner.id)
        self.assertEqual(item["creator"]["email"], "owner@example.com")
        self.assertIsNone(item["creator"]["avatar_url"])
        self.assertTrue(item["created_at"])
        self.assertEqual(
            TodoItem.objects.get(id=item["id"]).created_by_id, self.owner.id
        )

    def test_creator_auto_assigned_when_assignees_omitted(self):
        item = self.create_item()
        self.assertEqual([a["id"] for a in item["assignees"]], [self.owner.id])
        self.assertTrue(
            TodoItem.objects.get(id=item["id"])
            .assignee_links.filter(user=self.owner)
            .exists()
        )

    def test_explicit_empty_assignees_respected(self):
        item = self.create_item(assignee_ids=[])
        self.assertEqual(item["assignees"], [])

    def test_explicit_other_assignee_not_auto_added(self):
        from .models import BoardMember

        BoardMember.objects.create(
            board=self.board, user=self.other, role=BoardMember.ROLE_EDITOR
        )
        item = self.create_item(assignee_ids=[self.other.id])
        self.assertEqual([a["id"] for a in item["assignees"]], [self.other.id])

    def test_unchecking_self_removes_auto_assignment(self):
        item = self.create_item()
        self.assertEqual(len(item["assignees"]), 1)
        res = self.patch_json(
            self.client_owner,
            reverse("api_item_detail", args=[item["id"]]),
            {"assignee_ids": []},
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["item"]["assignees"], [])

    def test_legacy_item_without_creator_serializes_none(self):
        legacy = TodoItem.objects.create(todo_list=self.list, text="Legacy card")
        board = self.client_owner.get(
            reverse("api_board_detail", args=[self.board.id])
        ).json()["board"]
        items = {entry["id"]: entry for entry in board["lists"][0]["items"]}
        self.assertIsNone(items[str(legacy.id)]["creator"])

    def test_creator_avatar_url_after_upload(self):
        item = self.create_item()
        self.client_owner.post(
            reverse("profile_settings"), {"avatar": upload()}
        )
        board = self.client_owner.get(
            reverse("api_board_detail", args=[self.board.id])
        ).json()["board"]
        items = {entry["id"]: entry for entry in board["lists"][0]["items"]}
        creator = items[item["id"]]["creator"]
        self.assertTrue(
            creator["avatar_url"].startswith(f"/api/avatars/{self.owner.id}/?v=")
        )

    def test_recurrence_clone_keeps_original_creator(self):
        from datetime import date, timedelta

        item = self.create_item(
            text="Water plants",
            recurrence="daily",
            due_date=(date.today() - timedelta(days=1)).isoformat(),
        )
        res = self.patch_json(
            self.client_owner,
            reverse("api_item_detail", args=[item["id"]]),
            {"is_done": True},
        )
        self.assertEqual(res.status_code, 200, res.content)
        next_item = res.json()["next_item"]
        self.assertEqual(next_item["creator"]["id"], self.owner.id)

    def test_import_attributes_cards_to_importer_not_untrusted_creator_email(self):
        payload = {
            "version": 2,
            "boards": [
                {
                    "name": "Imported creators",
                    "lists": [
                        {
                            "title": "L",
                            "items": [
                                {"text": "By owner", "creator_email": "owner@example.com"},
                                {"text": "By ghost", "creator_email": "ghost@example.com"},
                                {"text": "By nobody"},
                            ],
                        }
                    ],
                }
            ],
            "lists": [],
        }
        res = self.post_json(self.client_other, reverse("api_import"), payload)
        self.assertEqual(res.status_code, 200, res.content)
        items = TodoItem.objects.filter(todo_list__board__name="Imported creators")
        by_text = {item.text: item.created_by for item in items}
        self.assertEqual(by_text["By owner"], self.other)
        self.assertEqual(by_text["By ghost"], self.other)
        self.assertEqual(by_text["By nobody"], self.other)

    def test_export_includes_creator_email(self):
        self.create_item()
        payload = self.client_owner.get(reverse("api_export")).json()
        exported_items = payload["lists"][0]["items"]
        self.assertEqual(exported_items[0]["creator_email"], "owner@example.com")

    def test_template_apply_stamps_actor_as_creator(self):
        target = Board.objects.create(name="Template target", owner=self.other)
        _apply_structure(
            target,
            {
                "labels": [],
                "lists": [{"title": "L", "items": [{"text": "Templated card"}]}],
            },
            self.other,
        )
        item = TodoItem.objects.get(todo_list__board=target)
        self.assertEqual(item.created_by, self.other)
