"""Layer 5 preset-creation contract tests (Phase 2 spec §2.2).

The preset UI (creation selector + settings toggles) is frontend-only; these
tests pin the backend creation contract it relies on: `preset_type` accepted
at creation, Team default, boards always created review-disabled, invalid
preset rejected with specific copy.
"""

import json

from django.urls import reverse

from .tests_layer2 import Layer2Base


class BoardCreationPresetTests(Layer2Base):
    def create_board(self, user, **data):
        self.as_user(user)
        payload = {"name": data.pop("name", "Created board")}
        payload.update(data)
        return self.client.post(
            reverse("api_boards"),
            data=json.dumps(payload),
            content_type="application/json",
        )

    def test_create_with_personal_preset(self):
        res = self.create_board(self.owner, preset_type="personal")
        self.assertEqual(res.status_code, 201, res.content)
        board = res.json()["board"]
        self.assertEqual(board["preset_type"], "personal")
        self.assertFalse(board["review_enabled"])
        self.assertTrue(board["is_owner"])

    def test_create_defaults_to_team_review_off(self):
        res = self.create_board(self.owner)
        self.assertEqual(res.status_code, 201, res.content)
        board = res.json()["board"]
        self.assertEqual(board["preset_type"], "team")
        self.assertFalse(board["review_enabled"])

    def test_create_with_team_preset_stays_review_off(self):
        res = self.create_board(self.owner, preset_type="team", review_enabled=True)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertFalse(res.json()["board"]["review_enabled"])

    def test_create_invalid_preset_rejected_with_specific_copy(self):
        res = self.create_board(self.owner, preset_type="enterprise")
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn("Preset must be personal or team.", res.json().get("error", ""))
