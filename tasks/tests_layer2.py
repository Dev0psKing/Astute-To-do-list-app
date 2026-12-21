"""Layer 2 contract tests: pin slice, preset/review gates, approval lifecycle.

These pin the merged-code behaviour (spec Phase 2 §2): pins are self-scoped
view state available to any role with board access (viewer and
workspace_viewer included, guests scoped to shared lists); approval rides
the existing _can_edit_list gate and never touches completion; preset
changes are owner-only and permission-neutral; review is team-only.
"""

import json

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from .models import (
    Board,
    BoardMember,
    BoardPinVersion,
    ItemPin,
    ListShare,
    TodoItem,
    TodoList,
    Workspace,
    WorkspaceMember,
)

User = get_user_model()


class Layer2Base(TestCase):
    def setUp(self):
        # No passwords needed: tests authenticate via force_login.
        self.owner = User.objects.create_user(username="owner", email="owner@example.com")
        self.viewer = User.objects.create_user(username="viewer", email="viewer@example.com")
        self.editor = User.objects.create_user(username="editor", email="editor@example.com")
        self.admin = User.objects.create_user(username="admin", email="admin@example.com")
        self.guest = User.objects.create_user(username="guest", email="guest@example.com")
        self.ws_viewer = User.objects.create_user(username="wsviewer", email="ws@example.com")
        self.outsider = User.objects.create_user(username="outsider", email="out@example.com")

        self.workspace = Workspace.objects.create(name="WS", owner=self.owner)
        WorkspaceMember.objects.create(workspace=self.workspace, user=self.ws_viewer, role=WorkspaceMember.ROLE_MEMBER)

        self.board = Board.objects.create(
            name="Team board", owner=self.owner,
            preset_type=Board.PRESET_TEAM, review_enabled=True,
            visibility=Board.VISIBILITY_WORKSPACE, workspace=self.workspace,
        )
        BoardMember.objects.create(board=self.board, user=self.viewer, role=BoardMember.ROLE_VIEWER)
        BoardMember.objects.create(board=self.board, user=self.editor, role=BoardMember.ROLE_EDITOR)
        BoardMember.objects.create(board=self.board, user=self.admin, role=BoardMember.ROLE_ADMIN)

        self.shared_list = TodoList.objects.create(title="Shared", board=self.board, owner=self.owner)
        self.other_list = TodoList.objects.create(title="Other", board=self.board, owner=self.owner)
        ListShare.objects.create(todo_list=self.shared_list, user=self.guest)

        self.item = TodoItem.objects.create(text="Shared card", todo_list=self.shared_list, created_by=self.owner)
        self.other_item = TodoItem.objects.create(text="Other card", todo_list=self.other_list, created_by=self.owner)
        self.subtask = TodoItem.objects.create(text="Child", todo_list=self.shared_list, parent=self.item, created_by=self.owner)

    def as_user(self, user):
        self.client.force_login(user)

    def pins_url(self):
        return reverse("api_board_pins", args=[self.board.id])

    def pin(self, user, item, pinned=True):
        self.as_user(user)
        return self.client.post(self.pins_url(), data=json.dumps({"item_id": str(item.id), "pinned": pinned}), content_type="application/json")

    def patch_item(self, user, item, **data):
        self.as_user(user)
        return self.client.patch(reverse("api_item_detail", args=[item.id]), data=json.dumps(data), content_type="application/json")

    def patch_board(self, user, **data):
        self.as_user(user)
        return self.client.patch(reverse("api_board_detail", args=[self.board.id]), data=json.dumps(data), content_type="application/json")


class PinSliceTests(Layer2Base):
    def test_viewer_can_pin_without_bumping_revision(self):
        revision_before = self.board.revision
        res = self.pin(self.viewer, self.item)
        self.assertEqual(res.status_code, 200, res.content)
        body = res.json()
        self.assertTrue(body["changed"])
        self.assertEqual(body["pin_version"], 1)
        self.assertIn(str(self.item.id), body["pins"])
        self.board.refresh_from_db()
        self.assertEqual(self.board.revision, revision_before)

    def test_workspace_viewer_can_pin_visible_items(self):
        res = self.pin(self.ws_viewer, self.item)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn(str(self.item.id), res.json()["pins"])

    def test_guest_pins_only_shared_list_items(self):
        ok = self.pin(self.guest, self.item)
        self.assertEqual(ok.status_code, 200, ok.content)
        denied = self.pin(self.guest, self.other_item)
        self.assertEqual(denied.status_code, 404)
        # A pre-existing pin row on an unshared list must not leak via GET.
        ItemPin.objects.create(user=self.guest, item=self.other_item, board=self.board)
        self.as_user(self.guest)
        res = self.client.get(self.pins_url())
        self.assertEqual(res.status_code, 200)
        self.assertIn(str(self.item.id), res.json()["pins"])
        self.assertNotIn(str(self.other_item.id), res.json()["pins"])

    def test_outsider_gets_404(self):
        self.as_user(self.outsider)
        self.assertEqual(self.client.get(self.pins_url()).status_code, 404)
        self.assertEqual(self.pin(self.outsider, self.item).status_code, 404)

    def test_revoked_member_loses_pin_access(self):
        self.assertEqual(self.pin(self.viewer, self.item).status_code, 200)
        BoardMember.objects.filter(board=self.board, user=self.viewer).delete()
        self.as_user(self.viewer)
        self.assertEqual(self.client.get(self.pins_url()).status_code, 404)
        self.assertEqual(self.pin(self.viewer, self.item).status_code, 404)

    def test_duplicate_pin_is_noop_and_keeps_version(self):
        first = self.pin(self.viewer, self.item).json()
        second = self.pin(self.viewer, self.item).json()
        self.assertTrue(first["changed"])
        self.assertFalse(second["changed"])
        self.assertEqual(second["pin_version"], first["pin_version"])
        self.assertEqual(BoardPinVersion.objects.get(user=self.viewer, board=self.board).version, 1)

    def test_unauthenticated_pin_redirects_to_login(self):
        res = self.client.get(self.pins_url())
        self.assertEqual(res.status_code, 302)
        self.assertIn("/accounts/login/", res.url)


class ApprovalTests(Layer2Base):
    def test_editor_approval_stamps_and_coexists_with_done(self):
        res = self.patch_item(self.editor, self.item, approval_status="approved")
        self.assertEqual(res.status_code, 200, res.content)
        self.item.refresh_from_db()
        self.assertEqual(self.item.approval_status, "approved")
        self.assertEqual(self.item.approval_by, self.editor)
        self.assertIsNotNone(self.item.approval_at)
        self.assertFalse(self.item.is_done)
        res = self.patch_item(self.editor, self.item, is_done=True)
        self.assertEqual(res.status_code, 200, res.content)
        self.item.refresh_from_db()
        self.assertTrue(self.item.is_done)
        self.assertEqual(self.item.approval_status, "approved")

    def test_pending_then_neutral_clears_stamp(self):
        self.patch_item(self.editor, self.item, approval_status="pending")
        self.item.refresh_from_db()
        self.assertEqual(self.item.approval_status, "pending")
        self.assertIsNone(self.item.approval_by)
        self.patch_item(self.editor, self.item, approval_status="approved")
        self.patch_item(self.editor, self.item, approval_status="none")
        self.item.refresh_from_db()
        self.assertEqual(self.item.approval_status, "none")
        self.assertIsNone(self.item.approval_by)
        self.assertIsNone(self.item.approval_at)

    def test_viewer_and_workspace_viewer_cannot_approve(self):
        self.assertEqual(self.patch_item(self.viewer, self.item, approval_status="approved").status_code, 403)
        self.assertEqual(self.patch_item(self.ws_viewer, self.item, approval_status="approved").status_code, 403)
        self.item.refresh_from_db()
        self.assertEqual(self.item.approval_status, "none")

    def test_guest_with_list_edit_can_approve_shared_but_not_other(self):
        res = self.patch_item(self.guest, self.item, approval_status="pending")
        self.assertEqual(res.status_code, 200, res.content)
        # Items on unshared lists are invisible to the guest: 404, not 403.
        self.assertEqual(self.patch_item(self.guest, self.other_item, approval_status="pending").status_code, 404)

    def test_subtask_and_invalid_value_rejected(self):
        self.assertEqual(self.patch_item(self.editor, self.subtask, approval_status="approved").status_code, 400)
        self.assertEqual(self.patch_item(self.editor, self.item, approval_status="rejected").status_code, 400)

    def test_personal_board_review_unavailable_but_state_preserved(self):
        self.patch_item(self.editor, self.item, approval_status="approved")
        res = self.patch_board(self.owner, preset_type="personal")
        self.assertEqual(res.status_code, 200, res.content)
        self.board.refresh_from_db()
        self.assertEqual(self.board.preset_type, "personal")
        self.assertFalse(self.board.review_enabled)
        # Approval writes now rejected, stored state inert-preserved.
        self.assertEqual(self.patch_item(self.editor, self.item, approval_status="none").status_code, 400)
        self.item.refresh_from_db()
        self.assertEqual(self.item.approval_status, "approved")
        # Serializers hide approval fields while review is unavailable.
        res = self.patch_item(self.editor, self.item, text="Renamed")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertNotIn("approval_status", res.json()["item"])

    def test_review_disabled_hides_fields_and_preserves_state(self):
        self.patch_item(self.editor, self.item, approval_status="pending")
        res = self.patch_board(self.admin, review_enabled=False)
        self.assertEqual(res.status_code, 200, res.content)
        res = self.patch_item(self.editor, self.item, text="Renamed again")
        self.assertNotIn("approval_status", res.json()["item"])
        self.item.refresh_from_db()
        self.assertEqual(self.item.approval_status, "pending")

    def test_recurrence_clone_starts_neutral(self):
        recurring = TodoItem.objects.create(
            text="Weekly", todo_list=self.shared_list, created_by=self.owner,
            recurrence="weekly", approval_status="approved", approval_by=self.editor,
        )
        res = self.patch_item(self.editor, recurring, is_done=True)
        self.assertEqual(res.status_code, 200, res.content)
        clone_id = res.json()["next_item"]["id"]
        clone = TodoItem.objects.get(id=clone_id)
        self.assertEqual(clone.approval_status, "none")
        self.assertIsNone(clone.approval_by)
        self.assertIsNone(clone.approval_at)


class PresetGateTests(Layer2Base):
    def test_preset_change_is_owner_only(self):
        self.assertEqual(self.patch_board(self.editor, preset_type="personal").status_code, 403)
        self.assertEqual(self.patch_board(self.admin, preset_type="personal").status_code, 403)
        self.assertEqual(self.patch_board(self.viewer, preset_type="personal").status_code, 403)
        res = self.patch_board(self.owner, preset_type="personal")
        self.assertEqual(res.status_code, 200, res.content)

    def test_review_enable_on_personal_rejected(self):
        self.patch_board(self.owner, preset_type="personal")
        self.assertEqual(self.patch_board(self.owner, review_enabled=True).status_code, 400)
        self.board.refresh_from_db()
        self.assertFalse(self.board.review_enabled)

    def test_admin_can_toggle_review_on_team(self):
        res = self.patch_board(self.admin, review_enabled=False)
        self.assertEqual(res.status_code, 200, res.content)
        self.board.refresh_from_db()
        self.assertFalse(self.board.review_enabled)

    def test_invalid_preset_and_review_values_rejected(self):
        self.assertEqual(self.patch_board(self.owner, preset_type="enterprise").status_code, 400)
        self.assertEqual(self.patch_board(self.owner, review_enabled="yes").status_code, 400)
