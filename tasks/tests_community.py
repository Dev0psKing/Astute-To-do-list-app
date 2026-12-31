"""Gate 0/1 community suite tests: workspaces, labels, assignees, export v2."""

import json
import uuid

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse

from allauth.account.models import EmailAddress

from .models import (
    ActivityLog,
    Board,
    CardAssignee,
    CardLabel,
    Label,
    PlanEntitlement,
    TodoItem,
    Workspace,
    WorkspaceMember,
)

User = get_user_model()


class CommunityBaseTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.alice = User.objects.create_user(
            username="alice",
            email="alice@example.com",
            first_name="Alice",
            last_name="Admin",
        )
        cls.bob = User.objects.create_user(
            username="bob",
            email="bob@example.com",
            first_name="Bob",
            last_name="Builder",
        )
        cls.carol = User.objects.create_user(
            username="carol",
            email="carol@example.com",
            first_name="Carol",
            last_name="Coordinator",
        )
        cls.dave = User.objects.create_user(
            username="dave",
            email="dave@example.com",
            first_name="Dave",
            last_name="Doer",
        )
        for user in (cls.alice, cls.bob, cls.carol, cls.dave):
            EmailAddress.objects.create(
                user=user,
                email=user.email,
                primary=True,
                verified=True,
            )
            PlanEntitlement.objects.create(
                user=user, plan=PlanEntitlement.PLAN_PRO
            )

    def setUp(self):
        self.client_a = Client()
        self.client_b = Client()
        self.client_c = Client()
        self.client_d = Client()
        self.client_a.force_login(self.alice)
        self.client_b.force_login(self.bob)
        self.client_c.force_login(self.carol)
        self.client_d.force_login(self.dave)

    def post_json(self, client, url, payload):
        return client.post(
            url, data=json.dumps(payload), content_type="application/json"
        )

    def patch_json(self, client, url, payload):
        return client.patch(
            url, data=json.dumps(payload), content_type="application/json"
        )

    def create_workspace(self, client=None, name="Team"):
        client = client or self.client_a
        res = self.post_json(client, reverse("api_workspaces"), {"name": name})
        self.assertEqual(res.status_code, 201)
        return res.json()["workspace"]

    def create_board(self, client=None, name="Test board", **extra):
        client = client or self.client_a
        payload = {"name": name, **extra}
        res = self.post_json(client, reverse("api_boards"), payload)
        self.assertEqual(res.status_code, 201)
        return res.json()["board"]

    def add_board_member(self, board_id, email, role="editor", client=None):
        client = client or self.client_a
        return self.post_json(
            client,
            reverse("api_board_members", args=[board_id]),
            {"email": email, "role": role},
        )

    def create_label(self, board_id, name, color="#e14b4f", client=None):
        client = client or self.client_a
        res = self.post_json(
            client,
            reverse("api_board_labels", args=[board_id]),
            {"name": name, "color": color},
        )
        self.assertEqual(res.status_code, 201)
        return res.json()["label"]


class WorkspaceTests(CommunityBaseTests):
    def test_workspace_crud_and_owner_only_archive(self):
        res = self.post_json(
            self.client_a,
            reverse("api_workspaces"),
            {"name": "  Study group  "},
        )
        self.assertEqual(res.status_code, 201)
        workspace = res.json()["workspace"]
        self.assertEqual(workspace["name"], "Study group")
        self.assertEqual(workspace["role"], "owner")
        self.assertTrue(workspace["is_owner"])
        self.assertEqual(workspace["boards_count"], 0)
        self.assertEqual(
            [member["email"] for member in workspace["members"]],
            ["alice@example.com"],
        )
        workspace_id = workspace["id"]
        detail_url = reverse("api_workspace_detail", args=[workspace_id])

        self.assertEqual(
            self.post_json(
                self.client_a, reverse("api_workspaces"), {"name": "   "}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.post_json(self.client_a, reverse("api_workspaces"), {}).status_code,
            400,
        )

        listed = self.client_a.get(reverse("api_workspaces")).json()["workspaces"]
        self.assertEqual([item["id"] for item in listed], [workspace_id])
        self.assertEqual(
            self.client_b.get(reverse("api_workspaces")).json()["workspaces"], []
        )

        renamed = self.patch_json(
            self.client_a, detail_url, {"name": "Book club"}
        )
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual(renamed.json()["workspace"]["name"], "Book club")
        self.assertEqual(
            self.patch_json(self.client_a, detail_url, {"name": " "}).status_code,
            400,
        )

        # Outsiders get a 404 rather than learning the workspace exists.
        self.assertEqual(self.client_b.get(detail_url).status_code, 404)
        self.assertEqual(
            self.patch_json(self.client_b, detail_url, {"name": "Hacked"}).status_code,
            404,
        )
        self.assertEqual(self.client_b.delete(detail_url).status_code, 404)

        # A workspace admin can rename it, but only the owner can archive it.
        added = self.post_json(
            self.client_a,
            reverse("api_workspace_members", args=[workspace_id]),
            {"email": "bob@example.com", "role": "admin"},
        )
        self.assertEqual(added.status_code, 200)
        self.assertEqual(
            self.patch_json(
                self.client_b, detail_url, {"name": "Admin renamed"}
            ).status_code,
            200,
        )
        self.assertEqual(self.client_b.delete(detail_url).status_code, 403)

        board = self.create_board(
            name="Workspace board",
            workspace=workspace_id,
            visibility="workspace",
        )
        self.assertEqual(
            board["workspace"], {"id": workspace_id, "name": "Admin renamed"}
        )

        archived = self.client_a.delete(detail_url)
        self.assertEqual(archived.status_code, 200)
        self.assertTrue(archived.json()["archived"])
        self.assertEqual(archived.json()["type"], "workspace")
        self.assertEqual(archived.json()["id"], workspace_id)
        board_obj = Board.objects.get(id=board["id"])
        self.assertIsNotNone(board_obj.archived_at)
        self.assertEqual(self.client_a.get(detail_url).status_code, 404)
        self.assertEqual(
            self.client_a.get(reverse("api_workspaces")).json()["workspaces"], []
        )
        self.assertEqual(
            self.client_a.get(reverse("api_boards")).json()["boards"], []
        )

    def test_workspace_member_roles_and_management(self):
        workspace = self.create_workspace(name="Members WS")
        workspace_id = workspace["id"]
        detail_url = reverse("api_workspace_detail", args=[workspace_id])
        members_url = reverse("api_workspace_members", args=[workspace_id])

        res = self.post_json(
            self.client_a, members_url, {"email": "bob@example.com"}
        )
        self.assertEqual(res.status_code, 200)
        payload = res.json()["workspace"]
        roles = {member["email"]: member["role"] for member in payload["members"]}
        self.assertEqual(roles["alice@example.com"], "owner")
        self.assertEqual(roles["bob@example.com"], "member")
        self.assertEqual(roles["bob@example.com"], "member")

        res = self.post_json(
            self.client_a,
            members_url,
            {"email": "carol@example.com", "role": "admin"},
        )
        self.assertEqual(res.status_code, 200)
        roles = {
            member["email"]: member["role"]
            for member in res.json()["workspace"]["members"]
        }
        self.assertEqual(roles["carol@example.com"], "admin")

        self.assertEqual(
            self.post_json(
                self.client_a,
                members_url,
                {"email": "dave@example.com", "role": "owner"},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.post_json(self.client_a, members_url, {"email": " "}).status_code,
            400,
        )
        self.assertEqual(
            self.post_json(
                self.client_a, members_url, {"email": "nobody@example.com"}
            ).status_code,
            404,
        )
        self.assertEqual(
            self.post_json(
                self.client_a, members_url, {"email": "alice@example.com"}
            ).status_code,
            400,
        )

        # Plain members cannot manage the workspace or its members.
        self.assertEqual(
            self.post_json(
                self.client_b,
                members_url,
                {"email": "dave@example.com", "role": "member"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.patch_json(
                self.client_b, detail_url, {"name": "Not allowed"}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client_b.delete(
                reverse("api_workspace_member_detail", args=[workspace_id, self.carol.id])
            ).status_code,
            403,
        )

        # Workspace admins can manage other members.
        res = self.post_json(
            self.client_c,
            members_url,
            {"email": "dave@example.com", "role": "member"},
        )
        self.assertEqual(res.status_code, 200)
        dave_url = reverse(
            "api_workspace_member_detail", args=[workspace_id, self.dave.id]
        )
        res = self.patch_json(self.client_c, dave_url, {"role": "admin"})
        self.assertEqual(res.status_code, 200)
        roles = {
            member["email"]: member["role"]
            for member in res.json()["workspace"]["members"]
        }
        self.assertEqual(roles["dave@example.com"], "admin")
        self.assertEqual(
            self.patch_json(self.client_c, dave_url, {"role": "boss"}).status_code,
            400,
        )
        res = self.client_c.delete(dave_url)
        self.assertEqual(res.status_code, 200)
        self.assertNotIn(
            "dave@example.com",
            [member["email"] for member in res.json()["workspace"]["members"]],
        )

        owner_url = reverse(
            "api_workspace_member_detail", args=[workspace_id, self.alice.id]
        )
        self.assertEqual(
            self.patch_json(self.client_a, owner_url, {"role": "member"}).status_code,
            400,
        )
        self.assertEqual(self.client_a.delete(owner_url).status_code, 400)
        self.assertEqual(
            self.patch_json(
                self.client_a,
                reverse("api_workspace_member_detail", args=[workspace_id, 999999]),
                {"role": "member"},
            ).status_code,
            404,
        )

        listed = self.client_b.get(reverse("api_workspaces")).json()["workspaces"]
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["role"], "member")
        self.assertFalse(listed[0]["is_owner"])


class WorkspaceBoardAccessTests(CommunityBaseTests):
    def test_workspace_visibility_roles_and_outsider_isolation(self):
        workspace = self.create_workspace(name="Visibility WS")
        workspace_id = workspace["id"]
        private_board = self.create_board(name="Private board", workspace=workspace_id)
        visible_board = self.create_board(
            name="Shared board", workspace=workspace_id, visibility="workspace"
        )
        self.assertEqual(private_board["visibility"], "private")
        self.assertEqual(visible_board["visibility"], "workspace")
        self.assertEqual(private_board["labels"], [])

        private_list_id = private_board["lists"][0]["id"]
        visible_list_id = visible_board["lists"][0]["id"]
        alice_item = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[visible_list_id]),
            {"text": "Visible task"},
        ).json()["item"]

        # Bob is a workspace member but not a board member.
        self.post_json(
            self.client_a,
            reverse("api_workspace_members", args=[workspace_id]),
            {"email": "bob@example.com", "role": "member"},
        )
        boards = self.client_b.get(reverse("api_boards")).json()["boards"]
        self.assertEqual([board["name"] for board in boards], ["Shared board"])
        self.assertEqual(boards[0]["role"], "workspace_viewer")
        self.assertFalse(boards[0]["can_manage"])

        detail = self.client_b.get(
            reverse("api_board_detail", args=[visible_board["id"]])
        )
        self.assertEqual(detail.status_code, 200)
        detail_board = detail.json()["board"]
        self.assertEqual(detail_board["role"], "workspace_viewer")
        self.assertTrue(all(lst["read_only"] for lst in detail_board["lists"]))
        self.assertFalse(detail_board["lists"][0]["can_edit"])

        self.assertEqual(
            self.client_b.get(
                reverse("api_board_detail", args=[private_board["id"]])
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client_b.get(
                reverse("api_list_detail", args=[private_list_id])
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client_b.get(
                reverse("api_list_detail", args=[visible_list_id])
            ).status_code,
            200,
        )

        # Read-only means no content, structure, label or member mutations.
        self.assertEqual(
            self.post_json(
                self.client_b,
                reverse("api_item_create", args=[visible_list_id]),
                {"text": "Nope"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.patch_json(
                self.client_b,
                reverse("api_item_detail", args=[alice_item["id"]]),
                {"text": "Nope"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                self.client_b,
                reverse("api_lists"),
                {"title": "Nope", "board_id": visible_board["id"]},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                self.client_b,
                reverse("api_board_labels", args=[visible_board["id"]]),
                {"name": "Nope", "color": "#123456"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.add_board_member(visible_board["id"], "dave@example.com", client=self.client_b).status_code,
            403,
        )
        self.assertEqual(
            self.patch_json(
                self.client_b,
                reverse("api_board_detail", args=[visible_board["id"]]),
                {"name": "Nope"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client_b.delete(
                reverse("api_board_detail", args=[visible_board["id"]])
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client_b.get(
                reverse("api_board_labels", args=[visible_board["id"]])
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client_b.get(
                reverse("api_board_labels", args=[private_board["id"]])
            ).status_code,
            404,
        )

        # Carol is a workspace admin: she can manage workspace boards but still
        # cannot edit board content or labels without a board role.
        self.post_json(
            self.client_a,
            reverse("api_workspace_members", args=[workspace_id]),
            {"email": "carol@example.com", "role": "admin"},
        )
        carol_boards = self.client_c.get(reverse("api_boards")).json()["boards"]
        self.assertEqual([board["name"] for board in carol_boards], ["Shared board"])
        self.assertEqual(carol_boards[0]["role"], "workspace_viewer")
        self.assertTrue(carol_boards[0]["can_manage"])

        board_url = reverse("api_board_detail", args=[visible_board["id"]])
        self.assertEqual(
            self.patch_json(
                self.client_c, board_url, {"name": "Admin renamed board"}
            ).status_code,
            200,
        )
        self.assertEqual(
            self.patch_json(
                self.client_c, board_url, {"visibility": "public"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.patch_json(self.client_c, board_url, {}).status_code, 400
        )
        self.assertEqual(
            self.post_json(
                self.client_c,
                reverse("api_item_create", args=[visible_list_id]),
                {"text": "Nope"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                self.client_c,
                reverse("api_lists"),
                {"title": "Nope", "board_id": visible_board["id"]},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                self.client_c,
                reverse("api_board_labels", args=[visible_board["id"]]),
                {"name": "Nope", "color": "#123456"},
            ).status_code,
            403,
        )

        # Workspace admins can manage board members (board settings).
        res = self.add_board_member(
            visible_board["id"], "dave@example.com", "editor", client=self.client_c
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            self.post_json(
                self.client_d,
                reverse("api_item_create", args=[visible_list_id]),
                {"text": "Dave task"},
            ).status_code,
            201,
        )

        # Switching to private hides the board from plain workspace members.
        self.assertEqual(
            self.patch_json(
                self.client_a, board_url, {"visibility": "private"}
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client_b.get(reverse("api_boards")).json()["boards"], []
        )
        self.assertEqual(self.client_b.get(board_url).status_code, 404)

        # A board editor still cannot manage board settings.
        self.patch_json(
            self.client_a, board_url, {"visibility": "workspace"}
        )
        self.add_board_member(visible_board["id"], "bob@example.com", "editor")
        self.assertEqual(
            self.patch_json(
                self.client_b, board_url, {"name": "Editor rename"}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                self.client_b,
                reverse("api_item_create", args=[visible_list_id]),
                {"text": "Bob task"},
            ).status_code,
            201,
        )

        # A board admin can manage board settings.
        self.add_board_member(visible_board["id"], "bob@example.com", "admin")
        res = self.patch_json(
            self.client_b,
            reverse("api_board_detail", args=[visible_board["id"]]),
            {"name": "Admin renamed board"},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["board"]["role"], "admin")
        self.assertTrue(res.json()["board"]["can_manage"])

        # Outsiders see nothing at all.
        self.assertEqual(self.client_c.get(reverse("api_boards")).status_code, 200)
        outsider = User.objects.create_user(
            username="erin", email="erin@example.com"
        )
        client_e = Client()
        client_e.force_login(outsider)
        self.assertEqual(
            client_e.get(reverse("api_workspaces")).json()["workspaces"], []
        )
        self.assertEqual(
            client_e.get(
                reverse("api_workspace_detail", args=[workspace_id])
            ).status_code,
            404,
        )
        self.assertEqual(client_e.get(reverse("api_boards")).json()["boards"], [])
        self.assertEqual(client_e.get(board_url).status_code, 404)
        self.assertEqual(
            client_e.get(
                reverse("api_board_labels", args=[visible_board["id"]])
            ).status_code,
            404,
        )
        self.assertEqual(
            client_e.get(
                reverse("api_list_detail", args=[visible_list_id])
            ).status_code,
            404,
        )

    def test_workspace_board_create_validation_and_defaults(self):
        workspace = self.create_workspace(self.client_b, name="Bob space")
        bad_uuid = self.post_json(
            self.client_a,
            reverse("api_boards"),
            {"name": "Bad", "workspace": "not-a-uuid"},
        )
        self.assertEqual(bad_uuid.status_code, 400)
        self.assertEqual(
            bad_uuid.json()["error"], "Invalid workspace id."
        )
        self.assertEqual(
            self.post_json(
                self.client_a,
                reverse("api_boards"),
                {"name": "Bad", "workspace": str(uuid.uuid4())},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.post_json(
                self.client_a,
                reverse("api_boards"),
                {"name": "Bad", "workspace": workspace["id"]},
            ).status_code,
            404,
        )
        bad_visibility = self.post_json(
            self.client_a,
            reverse("api_boards"),
            {"name": "Bad", "visibility": "public"},
        )
        self.assertEqual(bad_visibility.status_code, 400)
        self.assertEqual(
            bad_visibility.json()["error"],
            "Visibility must be private or workspace.",
        )

        # No workspace supplied: the board lands in the user's default workspace.
        board = self.create_board(self.client_a, name="Default workspace board")
        self.assertIsNotNone(board["workspace"])
        self.assertEqual(
            board["workspace"]["name"], "alice@example.com's workspace"
        )
        self.assertEqual(board["visibility"], "private")
        workspaces = self.client_a.get(reverse("api_workspaces")).json()["workspaces"]
        self.assertEqual(
            [item["name"] for item in workspaces],
            ["alice@example.com's workspace"],
        )
        self.assertEqual(workspaces[0]["boards_count"], 1)

    def test_archiving_workspace_removes_workspace_board_access(self):
        workspace = self.create_workspace(name="Archive WS")
        self.post_json(
            self.client_a,
            reverse("api_workspace_members", args=[workspace["id"]]),
            {"email": "bob@example.com", "role": "member"},
        )
        board = self.create_board(
            name="Shared board",
            workspace=workspace["id"],
            visibility="workspace",
        )
        board_url = reverse("api_board_detail", args=[board["id"]])
        self.assertEqual(self.client_b.get(board_url).status_code, 200)
        self.assertEqual(
            self.client_a.delete(
                reverse("api_workspace_detail", args=[workspace["id"]])
            ).status_code,
            200,
        )
        self.assertEqual(self.client_b.get(board_url).status_code, 404)
        self.assertEqual(
            self.client_b.get(reverse("api_boards")).json()["boards"], []
        )


class LabelTests(CommunityBaseTests):
    def test_label_crud_validation_and_board_role_permissions(self):
        board = self.create_board(name="Labels board")
        board_id = board["id"]
        labels_url = reverse("api_board_labels", args=[board_id])
        self.assertEqual(self.client_a.get(labels_url).json()["labels"], [])

        food = self.create_label(board_id, " Food ", "#E14B4F")
        self.assertEqual(food["name"], "Food")
        self.assertEqual(food["color"], "#E14B4F")
        self.assertEqual(food["position"], 0)
        urgent = self.create_label(board_id, "Urgent", "#ff9900")
        self.assertEqual(urgent["position"], 1)
        food_url = reverse("api_label_detail", args=[food["id"]])

        detail = self.client_a.get(
            reverse("api_board_detail", args=[board_id])
        ).json()["board"]
        self.assertEqual(
            [label["name"] for label in detail["labels"]], ["Food", "Urgent"]
        )

        for payload in [
            {"name": "", "color": "#123456"},
            {"name": "   ", "color": "#123456"},
            {"name": "x" * 51, "color": "#123456"},
            {"name": "No color", "color": "red"},
            {"name": "Short hex", "color": "#fff"},
            {"name": "Bad hex", "color": "#12345g"},
            {"name": "Missing color"},
            {"name": "Food", "color": "#000000"},
            {"name": "food", "color": "#000000"},
        ]:
            res = self.post_json(self.client_a, labels_url, payload)
            self.assertEqual(res.status_code, 400, payload)

        malformed = self.client_a.post(
            labels_url, data="{", content_type="application/json"
        )
        self.assertEqual(malformed.status_code, 400)

        res = self.patch_json(
            self.client_a,
            food_url,
            {"name": "Meals", "color": "#112233", "position": 5},
        )
        self.assertEqual(res.status_code, 200)
        updated = res.json()["label"]
        self.assertEqual(updated["name"], "Meals")
        self.assertEqual(updated["color"], "#112233")
        self.assertEqual(updated["position"], 5)

        self.assertEqual(
            self.patch_json(
                self.client_a, food_url, {"name": "Urgent"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.patch_json(self.client_a, food_url, {"name": ""}).status_code,
            400,
        )
        self.assertEqual(
            self.patch_json(
                self.client_a, food_url, {"color": "blue"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.patch_json(
                self.client_a, food_url, {"position": "abc"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.patch_json(self.client_a, food_url, {"position": -1}).status_code,
            400,
        )
        self.assertEqual(
            self.patch_json(self.client_a, food_url, {}).status_code, 400
        )

        # Editors can read labels but not manage them; viewers can only read.
        self.add_board_member(board_id, "bob@example.com", "editor")
        self.add_board_member(board_id, "carol@example.com", "viewer")
        self.assertEqual(self.client_b.get(labels_url).status_code, 200)
        self.assertEqual(self.client_c.get(labels_url).status_code, 200)
        self.assertEqual(
            self.post_json(
                self.client_b,
                labels_url,
                {"name": "Editor label", "color": "#123456"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.patch_json(
                self.client_b, food_url, {"name": "Editor rename"}
            ).status_code,
            403,
        )
        self.assertEqual(self.client_b.delete(food_url).status_code, 403)
        self.assertEqual(
            self.post_json(
                self.client_c,
                labels_url,
                {"name": "Viewer label", "color": "#123456"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.patch_json(
                self.client_c, food_url, {"name": "Viewer rename"}
            ).status_code,
            403,
        )
        self.assertEqual(self.client_c.delete(food_url).status_code, 403)
        self.assertEqual(self.client_d.get(labels_url).status_code, 404)
        self.assertEqual(
            self.patch_json(
                self.client_d, food_url, {"name": "Outsider"}
            ).status_code,
            404,
        )

        # A board admin can manage labels.
        self.add_board_member(board_id, "bob@example.com", "admin")
        bob_label = self.create_label(
            board_id, "Bob label", "#abcdef", client=self.client_b
        )
        bob_label_url = reverse("api_label_detail", args=[bob_label["id"]])
        self.assertEqual(
            self.patch_json(
                self.client_b, bob_label_url, {"color": "#000000"}
            ).status_code,
            200,
        )
        self.assertEqual(self.client_b.delete(bob_label_url).status_code, 200)

        # A workspace admin without a board role cannot manage labels.
        workspace = self.create_workspace(name="Label WS")
        ws_board = self.create_board(
            name="WS labels board",
            workspace=workspace["id"],
            visibility="workspace",
        )
        self.post_json(
            self.client_a,
            reverse("api_workspace_members", args=[workspace["id"]]),
            {"email": "dave@example.com", "role": "admin"},
        )
        ws_labels_url = reverse("api_board_labels", args=[ws_board["id"]])
        self.assertEqual(self.client_d.get(ws_labels_url).status_code, 200)
        self.assertEqual(
            self.post_json(
                self.client_d,
                ws_labels_url,
                {"name": "Nope", "color": "#123456"},
            ).status_code,
            403,
        )

        deleted = self.client_a.delete(food_url)
        self.assertEqual(deleted.status_code, 200)
        self.assertTrue(deleted.json()["deleted"])
        self.assertEqual(deleted.json()["type"], "label")
        self.assertEqual(
            [label["name"] for label in self.client_a.get(labels_url).json()["labels"]],
            ["Urgent"],
        )
        self.assertEqual(self.client_a.delete(food_url).status_code, 404)

    def test_boards_have_no_label_cap(self):
        board = self.create_board(name="Unlimited labels")
        labels_url = reverse("api_board_labels", args=[board["id"]])
        for index in range(30):
            res = self.post_json(
                self.client_a,
                labels_url,
                {"name": f"Label {index}", "color": f"#{index:06x}"},
            )
            self.assertEqual(res.status_code, 201)
        labels = self.client_a.get(labels_url).json()["labels"]
        self.assertEqual(len(labels), 30)
        self.assertEqual([label["position"] for label in labels], list(range(30)))


class ItemLabelAssigneeTests(CommunityBaseTests):
    def test_item_labels_assignees_create_update_and_validation(self):
        board = self.create_board(name="Cards board")
        board_id = board["id"]
        list_id = board["lists"][0]["id"]
        target_list_id = board["lists"][1]["id"]
        food = self.create_label(board_id, "Food", "#e14b4f")
        urgent = self.create_label(board_id, "Urgent", "#ff9900")
        other_board = self.create_board(name="Other board")
        other_label = self.create_label(
            other_board["id"], "Foreign", "#123456"
        )
        self.add_board_member(board_id, "bob@example.com", "editor")
        self.add_board_member(board_id, "carol@example.com", "viewer")

        res = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[list_id]),
            {
                "text": "Team lunch",
                "label_ids": [food["id"], urgent["id"], food["id"]],
                "assignee_ids": [self.bob.id, self.alice.id, self.bob.id],
            },
        )
        self.assertEqual(res.status_code, 201)
        item = res.json()["item"]
        self.assertEqual(
            {label["id"] for label in item["labels"]},
            {food["id"], urgent["id"]},
        )
        self.assertTrue(all("position" not in label for label in item["labels"]))
        self.assertEqual(
            {assignee["id"] for assignee in item["assignees"]},
            {self.bob.id, self.alice.id},
        )
        bob_payload = next(
            assignee
            for assignee in item["assignees"]
            if assignee["id"] == self.bob.id
        )
        self.assertEqual(bob_payload["email"], "bob@example.com")
        self.assertEqual(bob_payload["name"], "Bob Builder")

        before = TodoItem.objects.count()
        invalid_payloads = [
            {"text": "Bad label", "label_ids": [other_label["id"]]},
            {"text": "Bad label id", "label_ids": ["not-a-uuid"]},
            {"text": "Bad label type", "label_ids": "nope"},
            {"text": "Bad assignee", "assignee_ids": [999999]},
            {"text": "Outsider", "assignee_ids": [self.dave.id]},
            {"text": "Bad assignee id", "assignee_ids": ["abc"]},
            {"text": "Bad assignee bool", "assignee_ids": [True]},
            {"text": "Bad assignee type", "assignee_ids": "nope"},
        ]
        for payload in invalid_payloads:
            res = self.post_json(
                self.client_a,
                reverse("api_item_create", args=[list_id]),
                payload,
            )
            self.assertEqual(res.status_code, 400, payload)
        self.assertEqual(TodoItem.objects.count(), before)

        # Workspace viewers cannot be assigned.
        workspace = self.create_workspace(name="Assign WS")
        ws_board = self.create_board(
            name="WS assign board",
            workspace=workspace["id"],
            visibility="workspace",
        )
        self.post_json(
            self.client_a,
            reverse("api_workspace_members", args=[workspace["id"]]),
            {"email": "dave@example.com", "role": "member"},
        )
        res = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[ws_board["lists"][0]["id"]]),
            {"text": "Cannot assign viewer", "assignee_ids": [self.dave.id]},
        )
        self.assertEqual(res.status_code, 400)

        # Editors can assign labels and assignees on updates.
        res = self.post_json(
            self.client_b,
            reverse("api_item_create", args=[list_id]),
            {
                "text": "Editor card",
                "label_ids": [urgent["id"]],
                "assignee_ids": [self.carol.id],
            },
        )
        self.assertEqual(res.status_code, 201)
        editor_item = res.json()["item"]
        self.assertEqual(
            [label["name"] for label in editor_item["labels"]], ["Urgent"]
        )
        self.assertEqual(
            [assignee["email"] for assignee in editor_item["assignees"]],
            ["carol@example.com"],
        )

        # Viewers cannot edit cards (and therefore cannot assign labels).
        res = self.patch_json(
            self.client_c,
            reverse("api_item_detail", args=[editor_item["id"]]),
            {"label_ids": [food["id"]]},
        )
        self.assertEqual(res.status_code, 403)

        # Updating labels/assignees logs one combined item.update entry.
        logs_before = ActivityLog.objects.filter(todo_list_id=list_id).count()
        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {
                "label_ids": [urgent["id"]],
                "assignee_ids": [self.carol.id],
                "text": "Team lunch updated",
            },
        )
        self.assertEqual(res.status_code, 200)
        updated = res.json()["item"]
        self.assertEqual(
            [label["name"] for label in updated["labels"]], ["Urgent"]
        )
        self.assertEqual(
            [assignee["email"] for assignee in updated["assignees"]],
            ["carol@example.com"],
        )
        self.assertEqual(
            ActivityLog.objects.filter(todo_list_id=list_id).count(),
            logs_before + 1,
        )
        latest_log = (
            ActivityLog.objects.filter(todo_list_id=list_id)
            .order_by("-created_at")
            .first()
        )
        self.assertEqual(latest_log.action, "item.update")
        self.assertIn("updated labels", latest_log.detail)
        self.assertIn("updated assignees", latest_log.detail)

        # Invalid updates are rejected without changing links.
        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"label_ids": [other_label["id"]]},
        )
        self.assertEqual(res.status_code, 400)
        self.assertTrue(
            CardLabel.objects.filter(item_id=item["id"], label_id=urgent["id"]).exists()
        )
        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"assignee_ids": [self.dave.id]},
        )
        self.assertEqual(res.status_code, 400)
        self.assertTrue(
            CardAssignee.objects.filter(
                item_id=item["id"], user_id=self.carol.id
            ).exists()
        )

        # Clearing both lists works.
        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {"label_ids": [], "assignee_ids": []},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["item"]["labels"], [])
        self.assertEqual(res.json()["item"]["assignees"], [])

        # Labels and assignees travel with a subtask and a moved card.
        sub = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[list_id]),
            {
                "text": "Subtask with meta",
                "parent_id": item["id"],
                "label_ids": [food["id"]],
                "assignee_ids": [self.bob.id],
            },
        )
        self.assertEqual(sub.status_code, 201)
        sub_item = sub.json()["item"]
        self.assertEqual(
            [label["name"] for label in sub_item["labels"]], ["Food"]
        )
        self.assertEqual(
            [assignee["email"] for assignee in sub_item["assignees"]],
            ["bob@example.com"],
        )

        res = self.patch_json(
            self.client_a,
            reverse("api_item_detail", args=[item["id"]]),
            {
                "label_ids": [food["id"]],
                "assignee_ids": [self.bob.id],
            },
        )
        self.assertEqual(res.status_code, 200)
        moved = self.post_json(
            self.client_a,
            reverse("api_item_move", args=[item["id"]]),
            {"list_id": target_list_id, "position": 0},
        )
        self.assertEqual(moved.status_code, 200)
        moved_item = moved.json()["item"]
        self.assertEqual(
            [label["name"] for label in moved_item["labels"]], ["Food"]
        )
        self.assertEqual(
            [assignee["email"] for assignee in moved_item["assignees"]],
            ["bob@example.com"],
        )

        # Board detail exposes board labels and nested card metadata.
        board_detail = self.client_a.get(
            reverse("api_board_detail", args=[board_id])
        ).json()["board"]
        self.assertEqual(
            {label["name"] for label in board_detail["labels"]},
            {"Food", "Urgent"},
        )
        target_list = next(
            lst
            for lst in board_detail["lists"]
            if lst["id"] == target_list_id
        )
        moved_detail = next(
            entry for entry in target_list["items"] if entry["id"] == item["id"]
        )
        self.assertEqual(
            [label["name"] for label in moved_detail["labels"]], ["Food"]
        )
        self.assertEqual(
            [subtask["text"] for subtask in moved_detail["subtasks"]],
            ["Subtask with meta"],
        )
        self.assertEqual(
            [label["name"] for label in moved_detail["subtasks"][0]["labels"]],
            ["Food"],
        )

        # Deleting a label removes its card links.
        res = self.client_a.delete(
            reverse("api_label_detail", args=[food["id"]])
        )
        self.assertEqual(res.status_code, 200)
        self.assertFalse(
            CardLabel.objects.filter(label_id=food["id"]).exists()
        )
        board_detail = self.client_a.get(
            reverse("api_board_detail", args=[board_id])
        ).json()["board"]
        target_list = next(
            lst
            for lst in board_detail["lists"]
            if lst["id"] == target_list_id
        )
        moved_detail = next(
            entry for entry in target_list["items"] if entry["id"] == item["id"]
        )
        self.assertEqual(moved_detail["labels"], [])
        self.assertEqual(
            [assignee["email"] for assignee in moved_detail["assignees"]],
            ["bob@example.com"],
        )


class ExportImportTests(CommunityBaseTests):
    def test_export_v2_and_import_round_trip(self):
        workspace = self.create_workspace(name="Team space")
        board = self.create_board(
            name="Ops",
            workspace=workspace["id"],
            visibility="workspace",
        )
        board_id = board["id"]
        food = self.create_label(board_id, "Food", "#e14b4f")
        urgent = self.create_label(board_id, "Urgent", "#ff9900")
        self.create_label(board_id, "Unused", "#00aa00")
        self.add_board_member(board_id, "bob@example.com", "editor")
        list_id = board["lists"][0]["id"]

        parent = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[list_id]),
            {
                "text": "Plan lunch",
                "notes": "Parent note",
                "due_date": "2026-03-01",
                "priority": 1,
                "recurrence": "weekly",
                "label_ids": [food["id"], urgent["id"]],
                "assignee_ids": [self.bob.id, self.alice.id],
            },
        ).json()["item"]
        child = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[list_id]),
            {
                "text": "Book table",
                "parent_id": parent["id"],
                "notes": "Sub note",
                "due_date": "2026-02-20",
                "priority": 2,
                "label_ids": [food["id"]],
                "assignee_ids": [self.bob.id],
            },
        ).json()["item"]

        res = self.client_a.get(reverse("api_export"))
        self.assertEqual(res.status_code, 200)
        self.assertIn("attachment;", res["Content-Disposition"])
        payload = json.loads(res.content)
        self.assertEqual(payload["version"], 2)
        self.assertEqual(len(payload["boards"]), 1)
        exported_board = payload["boards"][0]
        self.assertEqual(exported_board["name"], "Ops")
        self.assertEqual(exported_board["workspace"], "Team space")
        self.assertEqual(exported_board["visibility"], "workspace")
        self.assertEqual(
            exported_board["labels"],
            [
                {"name": "Food", "color": "#e14b4f"},
                {"name": "Urgent", "color": "#ff9900"},
                {"name": "Unused", "color": "#00aa00"},
            ],
        )
        self.assertEqual(payload["lists"], exported_board["lists"])

        exported_list = next(
            lst for lst in exported_board["lists"] if lst["title"] == "To do"
        )
        self.assertEqual(len(exported_list["items"]), 1)
        exported_item = exported_list["items"][0]
        self.assertEqual(exported_item["text"], "Plan lunch")
        self.assertEqual(exported_item["notes"], "Parent note")
        self.assertEqual(exported_item["labels"], [
            {"name": "Food", "color": "#e14b4f"},
            {"name": "Urgent", "color": "#ff9900"},
        ])
        self.assertEqual(
            set(exported_item["assignees"]),
            {"alice@example.com", "bob@example.com"},
        )
        exported_sub = exported_item["subtasks"][0]
        self.assertEqual(exported_sub["text"], "Book table")
        self.assertEqual(exported_sub["due_date"], "2026-02-20")
        self.assertEqual(
            exported_sub["labels"], [{"name": "Food", "color": "#e14b4f"}]
        )
        self.assertEqual(exported_sub["assignees"], ["bob@example.com"])

        # Carol has no data yet: importing recreates the workspace and board.
        res = self.post_json(self.client_c, reverse("api_import"), payload)
        self.assertEqual(res.status_code, 200)
        summary = res.json()
        self.assertEqual(summary["imported_lists"], len(payload["lists"]))
        self.assertEqual(summary["imported_items"], 2)
        self.assertEqual(summary["imported_labels"], 3)

        workspaces = self.client_c.get(reverse("api_workspaces")).json()["workspaces"]
        self.assertEqual(len(workspaces), 1)
        self.assertEqual(workspaces[0]["name"], "Team space")
        self.assertEqual(workspaces[0]["role"], "owner")
        self.assertTrue(workspaces[0]["is_owner"])
        self.assertEqual(workspaces[0]["boards_count"], 1)
        imported_workspace_id = workspaces[0]["id"]
        self.assertTrue(
            WorkspaceMember.objects.filter(
                workspace_id=imported_workspace_id,
                user=self.carol,
                role=WorkspaceMember.ROLE_ADMIN,
            ).exists()
        )

        boards = self.client_c.get(reverse("api_boards")).json()["boards"]
        self.assertEqual(len(boards), 1)
        self.assertEqual(boards[0]["name"], "Ops")
        self.assertEqual(
            boards[0]["workspace"],
            {"id": imported_workspace_id, "name": "Team space"},
        )
        self.assertEqual(boards[0]["visibility"], "workspace")
        imported_board = self.client_c.get(
            reverse("api_board_detail", args=[boards[0]["id"]])
        ).json()["board"]
        self.assertEqual(
            imported_board["labels"],
            [
                {"id": imported_board["labels"][0]["id"], "name": "Food", "color": "#e14b4f", "position": 0},
                {"id": imported_board["labels"][1]["id"], "name": "Urgent", "color": "#ff9900", "position": 1},
                {"id": imported_board["labels"][2]["id"], "name": "Unused", "color": "#00aa00", "position": 2},
            ],
        )
        imported_list = next(
            lst for lst in imported_board["lists"] if lst["title"] == "To do"
        )
        imported_item = imported_list["items"][0]
        self.assertEqual(imported_item["text"], "Plan lunch")
        self.assertEqual(imported_item["notes"], "Parent note")
        self.assertEqual(imported_item["due_date"], "2026-03-01")
        self.assertEqual(imported_item["priority"], 1)
        self.assertEqual(imported_item["recurrence"], "weekly")
        self.assertEqual(
            [label["name"] for label in imported_item["labels"]],
            ["Food", "Urgent"],
        )
        self.assertEqual(
            set(assignee["email"] for assignee in imported_item["assignees"]),
            {"alice@example.com", "bob@example.com"},
        )
        bob_payload = next(
            assignee
            for assignee in imported_item["assignees"]
            if assignee["email"] == "bob@example.com"
        )
        self.assertEqual(bob_payload["name"], "Bob Builder")
        imported_sub = imported_item["subtasks"][0]
        self.assertEqual(imported_sub["text"], "Book table")
        self.assertEqual(imported_sub["notes"], "Sub note")
        self.assertEqual(imported_sub["due_date"], "2026-02-20")
        self.assertEqual(
            [label["name"] for label in imported_sub["labels"]], ["Food"]
        )
        self.assertEqual(
            [assignee["email"] for assignee in imported_sub["assignees"]],
            ["bob@example.com"],
        )

        # Importing again reuses the existing workspace by name.
        res = self.post_json(self.client_c, reverse("api_import"), payload)
        self.assertEqual(res.status_code, 200)
        workspaces = self.client_c.get(reverse("api_workspaces")).json()["workspaces"]
        self.assertEqual(len(workspaces), 1)
        self.assertEqual(workspaces[0]["boards_count"], 2)

    def test_import_v1_board_aware_and_legacy_flat(self):
        v1_payload = {
            "version": 1,
            "boards": [
                {
                    "id": str(uuid.uuid4()),
                    "name": "Old board",
                    "lists": [
                        {
                            "title": "Old list",
                            "items": [
                                {
                                    "text": "Parent old",
                                    "notes": "Old note",
                                    "is_done": False,
                                    "due_date": "2026-04-02",
                                    "priority": 1,
                                    "recurrence": "weekly",
                                    "subtasks": [
                                        {
                                            "text": "Sub old",
                                            "notes": "Sub note",
                                            "is_done": True,
                                            "due_date": "2026-04-01",
                                            "priority": 3,
                                        }
                                    ],
                                }
                            ],
                        }
                    ],
                }
            ],
        }
        res = self.post_json(self.client_b, reverse("api_import"), v1_payload)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["imported_lists"], 1)
        self.assertEqual(res.json()["imported_items"], 2)
        self.assertEqual(res.json()["imported_labels"], 0)

        workspaces = self.client_b.get(reverse("api_workspaces")).json()["workspaces"]
        imported_ws = next(
            item for item in workspaces if item["name"] == "Imported"
        )
        self.assertEqual(imported_ws["role"], "owner")
        self.assertEqual(imported_ws["boards_count"], 1)
        boards = self.client_b.get(reverse("api_boards")).json()["boards"]
        self.assertEqual(len(boards), 1)
        self.assertEqual(boards[0]["name"], "Old board")
        self.assertEqual(boards[0]["visibility"], "private")
        self.assertEqual(boards[0]["workspace"]["name"], "Imported")
        detail = self.client_b.get(
            reverse("api_board_detail", args=[boards[0]["id"]])
        ).json()["board"]
        self.assertEqual(detail["lists"][0]["title"], "Old list")
        item = detail["lists"][0]["items"][0]
        self.assertEqual(item["text"], "Parent old")
        self.assertEqual(item["notes"], "Old note")
        self.assertEqual(item["due_date"], "2026-04-02")
        self.assertEqual(item["priority"], 1)
        self.assertEqual(item["recurrence"], "weekly")
        sub = item["subtasks"][0]
        self.assertEqual(sub["text"], "Sub old")
        self.assertEqual(sub["notes"], "Sub note")
        self.assertTrue(sub["is_done"])
        self.assertEqual(sub["due_date"], "2026-04-01")
        self.assertEqual(sub["priority"], 3)

        # A non-numeric version is treated as v1 and ignores v2 fields.
        board_aware_v1 = {
            "version": "not-a-number",
            "boards": [
                {
                    "name": "Second old board",
                    "workspace": "Should be ignored",
                    "visibility": "workspace",
                    "lists": [
                        {"title": "Second list", "items": [{"text": "Task"}]}
                    ],
                }
            ],
        }
        res = self.post_json(self.client_b, reverse("api_import"), board_aware_v1)
        self.assertEqual(res.status_code, 200)
        workspaces = self.client_b.get(reverse("api_workspaces")).json()["workspaces"]
        self.assertEqual(len(workspaces), 1)
        imported_ws = workspaces[0]
        self.assertEqual(imported_ws["name"], "Imported")
        self.assertEqual(imported_ws["boards_count"], 2)
        second_board = Board.objects.get(name="Second old board")
        self.assertEqual(second_board.workspace_id, uuid.UUID(imported_ws["id"]))
        self.assertEqual(second_board.visibility, "private")

        # Legacy flat lists still land on the user's default board.
        legacy = {
            "version": 1,
            "lists": [
                {
                    "title": "Legacy flat list",
                    "items": [{"text": "Old task", "priority": 2}],
                }
            ],
        }
        res = self.post_json(self.client_d, reverse("api_import"), legacy)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["imported_lists"], 1)
        self.assertEqual(res.json()["imported_items"], 1)
        dave_boards = self.client_d.get(reverse("api_boards")).json()["boards"]
        self.assertEqual(len(dave_boards), 1)
        self.assertEqual(dave_boards[0]["name"], "My board")
        self.assertEqual(
            dave_boards[0]["workspace"]["name"], "dave@example.com's workspace"
        )
        dave_lists = self.client_d.get(reverse("api_lists")).json()["lists"]
        self.assertEqual(
            [lst["title"] for lst in dave_lists], ["Legacy flat list"]
        )
        self.assertEqual(dave_lists[0]["items"][0]["text"], "Old task")

    def test_import_v2_label_assignee_edges_and_validation(self):
        payload = {
            "version": 2,
            "boards": [
                {
                    "name": "Edge board",
                    "workspace": "  Edge WS  ",
                    "visibility": "bogus",
                    "labels": [
                        {"name": "Food", "color": "#e14b4f"},
                        {"name": "food", "color": "#000000"},
                        {"name": "BadColor", "color": "red"},
                        {"name": "", "color": "#ffffff"},
                        {"name": "x" * 51, "color": "#ffffff"},
                        {"name": "Good2", "color": "#00ff00"},
                    ],
                    "lists": [
                        {
                            "title": "Edge list",
                            "items": [
                                {
                                    "text": "Card",
                                    "labels": [
                                        {"name": "food", "color": "#e14b4f"},
                                        {"name": "ItemOnly", "color": "#123456"},
                                        {"name": "BadItem", "color": "nope"},
                                        {"name": "Food", "color": "#e14b4f"},
                                    ],
                                    "assignees": [
                                        "bob@example.com",
                                        "bob@example.com",
                                        "unknown@example.com",
                                        "alice@example.com",
                                    ],
                                },
                                {
                                    "text": "Sub parent",
                                    "subtasks": [
                                        {
                                            "text": "Sub card",
                                            "labels": [
                                                {
                                                    "name": "SubLabel",
                                                    "color": "#abcdef",
                                                }
                                            ],
                                            "assignees": ["carol@example.com"],
                                        }
                                    ],
                                },
                            ],
                        }
                    ],
                },
                {
                    "name": "No workspace board",
                    "labels": "not-a-list",
                    "lists": [{"title": "Empty list", "items": []}],
                },
            ],
        }
        res = self.post_json(self.client_d, reverse("api_import"), payload)
        self.assertEqual(res.status_code, 200)
        summary = res.json()
        self.assertEqual(summary["imported_lists"], 2)
        self.assertEqual(summary["imported_items"], 3)
        self.assertEqual(summary["imported_labels"], 4)

        workspaces = self.client_d.get(reverse("api_workspaces")).json()["workspaces"]
        self.assertEqual(
            {item["name"] for item in workspaces}, {"Edge WS", "Imported"}
        )
        edge_board = Board.objects.get(name="Edge board")
        other_board = Board.objects.get(name="No workspace board")
        self.assertEqual(edge_board.workspace.name, "Edge WS")
        self.assertEqual(edge_board.visibility, "private")
        self.assertEqual(other_board.workspace.name, "Imported")
        self.assertEqual(
            sorted(edge_board.labels.values_list("name", flat=True)),
            ["Food", "Good2", "ItemOnly", "SubLabel"],
        )
        food_label = edge_board.labels.get(name="Food")
        self.assertEqual(food_label.color, "#e14b4f")

        cards = TodoItem.objects.filter(
            todo_list__board=edge_board, text="Card"
        )
        card = cards.get()
        self.assertEqual(
            sorted(
                CardLabel.objects.filter(item=card).values_list(
                    "label__name", flat=True
                )
            ),
            ["Food", "ItemOnly"],
        )
        self.assertEqual(
            sorted(
                CardAssignee.objects.filter(item=card).values_list(
                    "user__email", flat=True
                )
            ),
            ["alice@example.com", "bob@example.com"],
        )
        sub_card = TodoItem.objects.get(text="Sub card")
        self.assertEqual(
            list(
                CardLabel.objects.filter(item=sub_card).values_list(
                    "label__name", flat=True
                )
            ),
            ["SubLabel"],
        )
        self.assertEqual(
            list(
                CardAssignee.objects.filter(item=sub_card).values_list(
                    "user__email", flat=True
                )
            ),
            ["carol@example.com"],
        )

        # Workspace lookup is case-insensitive and reuses the same workspace.
        reuse_payload = {
            "version": 2,
            "boards": [
                {
                    "name": "Reuse board",
                    "workspace": "edge ws",
                    "lists": [{"title": "Reuse list", "items": []}],
                }
            ],
        }
        res = self.post_json(self.client_d, reverse("api_import"), reuse_payload)
        self.assertEqual(res.status_code, 200)
        workspaces = self.client_d.get(reverse("api_workspaces")).json()["workspaces"]
        self.assertEqual(len(workspaces), 2)
        self.assertEqual(Workspace.objects.filter(name__iexact="Edge WS").count(), 1)

        # Empty and oversized imports are rejected.
        self.assertEqual(
            self.post_json(
                self.client_d, reverse("api_import"), {"version": 2}
            ).status_code,
            400,
        )
        empty_boards = {
            "version": 2,
            "boards": [{"name": "Empty", "lists": []}],
            "lists": [],
        }
        self.assertEqual(
            self.post_json(
                self.client_d, reverse("api_import"), empty_boards
            ).status_code,
            400,
        )
        too_many = {
            "version": 2,
            "boards": [
                {
                    "name": "Too many",
                    "lists": [
                        {"title": f"List {index}", "items": []}
                        for index in range(201)
                    ],
                }
            ],
        }
        res = self.post_json(self.client_d, reverse("api_import"), too_many)
        self.assertEqual(res.status_code, 400)
        self.assertIn("Too many lists", res.json()["error"])
