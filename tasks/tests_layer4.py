"""Layer 4 residual proof tests (Phase 2 spec §4 rows T-R2, T-S1, T-C1).

T-R2: approval never gates completion, moves, or deletion/restore.
T-S1: preset reclassification is permission-neutral - every role, visibility,
      membership and pin state identical before/after.
T-C1: new error paths carry specific action+recovery copy (never generic).
"""

import json

from django.urls import reverse

from . import permissions
from .models import BoardMember
from .tests_layer2 import Layer2Base


class ApprovalNeutralityTests(Layer2Base):
    """T-R2: pending approval must not block complete / move / delete."""

    def setUp(self):
        super().setUp()
        res = self.patch_item(self.editor, self.item, approval_status="pending")
        self.assertEqual(res.status_code, 200, res.content)

    def test_completion_allowed_while_pending_and_preserves_state(self):
        res = self.patch_item(self.editor, self.item, is_done=True)
        self.assertEqual(res.status_code, 200, res.content)
        self.item.refresh_from_db()
        self.assertTrue(self.item.is_done)
        self.assertEqual(self.item.approval_status, "pending")

    def test_move_allowed_while_pending_and_state_travels(self):
        self.as_user(self.editor)
        res = self.client.post(
            reverse("api_item_move", args=[self.item.id]),
            data=json.dumps({"list_id": str(self.other_list.id), "position": 0}),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.item.refresh_from_db()
        self.subtask.refresh_from_db()
        self.assertEqual(self.item.todo_list, self.other_list)
        self.assertEqual(self.subtask.todo_list, self.other_list)  # subtask travels
        self.assertEqual(self.item.approval_status, "pending")

    def test_viewer_move_still_denied_by_permission_not_approval(self):
        self.as_user(self.viewer)
        res = self.client.post(
            reverse("api_item_move", args=[self.item.id]),
            data=json.dumps({"list_id": str(self.other_list.id), "position": 0}),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 403)

    def test_delete_and_restore_preserve_pending_state(self):
        self.as_user(self.editor)
        res = self.client.delete(reverse("api_item_detail", args=[self.item.id]))
        self.assertEqual(res.status_code, 200, res.content)
        self.item.refresh_from_db()
        self.assertIsNotNone(self.item.deleted_at)
        self.assertEqual(self.item.approval_status, "pending")

        res = self.client.post(reverse("api_item_restore", args=[self.item.id]))
        self.assertEqual(res.status_code, 200, res.content)
        self.item.refresh_from_db()
        self.assertIsNone(self.item.deleted_at)
        self.assertEqual(self.item.approval_status, "pending")
        self.assertEqual(res.json()["item"]["approval_status"], "pending")


class PresetNeutralityTests(Layer2Base):
    """T-S1: preset flips change experience only - access identical."""

    def snapshot(self):
        users = [self.owner, self.viewer, self.editor, self.admin, self.guest, self.ws_viewer, self.outsider]
        roles = {u.username: permissions.resolve_board_role(u, self.board) for u in users}
        members = set(BoardMember.objects.filter(board=self.board).values_list("user__email", "role"))
        return roles, self.board.visibility, members

    def test_preset_flip_preserves_roles_visibility_members_and_pins(self):
        # Viewer pins a card before the flip.
        self.assertEqual(self.pin(self.viewer, self.item).status_code, 200)
        before = self.snapshot()

        res = self.patch_board(self.owner, preset_type="personal")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(self.snapshot(), before)

        # Pins survive reclassification (density/review availability only).
        self.as_user(self.viewer)
        pins = self.client.get(self.pins_url()).json()["pins"]
        self.assertIn(str(self.item.id), pins)

        res = self.patch_board(self.owner, preset_type="team")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(self.snapshot(), before)


class CopyContractTests(Layer2Base):
    """T-C1: error copy names the failed action; no generic fallback text."""

    GENERIC = "Something went wrong"

    def assert_specific(self, res, expected_fragment):
        self.assertNotIn(self.GENERIC, res.content.decode())
        self.assertIn(expected_fragment, res.json().get("error", ""))

    def test_approval_errors_are_specific(self):
        self.patch_board(self.owner, preset_type="personal")
        self.assert_specific(
            self.patch_item(self.editor, self.item, approval_status="approved"),
            "Review is not enabled on this board.",
        )

    def test_invalid_and_subtask_approval_errors_are_specific(self):
        self.assert_specific(
            self.patch_item(self.editor, self.item, approval_status="bogus"),
            "Invalid approval status.",
        )
        self.assert_specific(
            self.patch_item(self.editor, self.subtask, approval_status="approved"),
            "Subtasks cannot be approved.",
        )

    def test_preset_and_review_errors_are_specific(self):
        self.assert_specific(
            self.patch_board(self.admin, preset_type="personal"),
            "Only the board owner can change the board preset.",
        )
        self.assert_specific(
            self.patch_board(self.viewer, review_enabled=True),
            "Only the board owner or an admin can change board settings.",
        )
        self.patch_board(self.owner, preset_type="personal")
        self.assert_specific(
            self.patch_board(self.owner, review_enabled=True),
            "Review is only available on team boards.",
        )
