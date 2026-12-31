import json
from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from allauth.account.models import EmailAddress
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from .models import (
    ActivityLog,
    AuditEvent,
    Board,
    BoardMember,
    BoardTemplate,
    GuestLink,
    Invitation,
    ListShare,
    PlanEntitlement,
    TodoItem,
    TodoList,
    UserPreference,
    Workspace,
    WorkspaceMember,
)


User = get_user_model()


class PlanEnforcementTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            username="plan-owner",
            email="plan-owner@example.com",
            password="StrongPassword123!",
        )
        self.client.force_login(self.owner)
        self.board = Board.objects.create(name="Plan board", owner=self.owner)
        self.todo_list = TodoList.objects.create(
            title="Plan list", board=self.board, owner=self.owner
        )

    def post_json(self, route, payload, *args):
        return self.client.post(
            reverse(route, args=args),
            data=json.dumps(payload),
            content_type="application/json",
        )

    def create_user(self, suffix):
        return User.objects.create_user(
            username=f"plan-user-{suffix}",
            email=f"plan-user-{suffix}@example.com",
            password="StrongPassword123!",
        )

    def grant_pro(self):
        return PlanEntitlement.objects.update_or_create(
            user=self.owner, defaults={"plan": PlanEntitlement.PLAN_PRO}
        )[0]

    def test_standard_quota_enforcement_covers_boards_workspaces_templates_and_shares(self):
        for index in range(9):
            Board.objects.create(name=f"Board {index}", owner=self.owner)
        response = self.post_json(
            "api_boards", {"name": "Eleventh board", "preset_type": "personal"}
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "plan_limit")

        Workspace.objects.create(name="Existing workspace", owner=self.owner)
        response = self.post_json("api_workspaces", {"name": "Second workspace"})
        self.assertEqual(response.status_code, 403)

        for index in range(3):
            self.owner.created_templates.create(
                name=f"Template {index}", structure={"lists": []}
            )
        response = self.post_json(
            "api_templates",
            {"name": "Fourth template", "structure": {"lists": [], "labels": []}},
        )
        self.assertEqual(response.status_code, 403)

        for index in range(3):
            ListShare.objects.create(todo_list=self.todo_list, user=self.create_user(index))
        response = self.post_json(
            "api_list_share",
            {"email": "new-share@example.com"},
            self.todo_list.pk,
        )
        self.assertEqual(response.status_code, 403)

    def test_collaborator_quota_uses_board_owner_plan_and_pro_removes_limit(self):
        for index in range(3):
            BoardMember.objects.create(
                board=self.board,
                user=self.create_user(index),
                role=BoardMember.ROLE_EDITOR,
            )
        target = self.create_user("fourth")
        response = self.post_json(
            "api_board_members",
            {"email": target.email, "role": BoardMember.ROLE_EDITOR},
            self.board.pk,
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "plan_limit")

        self.grant_pro()
        EmailAddress.objects.create(
            user=target, email=target.email, verified=True, primary=True
        )
        response = self.post_json(
            "api_board_members",
            {"email": target.email, "role": BoardMember.ROLE_EDITOR},
            self.board.pk,
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(BoardMember.objects.filter(board=self.board, user=target).exists())

    def test_pending_board_invitation_is_counted_when_accepting(self):
        for index in range(2):
            BoardMember.objects.create(
                board=self.board,
                user=self.create_user(f"existing-{index}"),
                role=BoardMember.ROLE_EDITOR,
            )
        invitee = self.create_user("invitee")
        EmailAddress.objects.create(
            user=invitee, email=invitee.email, verified=True, primary=True
        )
        now = timezone.now()
        current_invitation = Invitation.objects.create(
            board=self.board,
            email=invitee.email,
            kind=Invitation.KIND_BOARD,
            invited_by=self.owner,
            expires_at=now + timedelta(days=14),
        )
        Invitation.objects.create(
            board=self.board,
            email="other-pending@example.com",
            kind=Invitation.KIND_BOARD,
            invited_by=self.owner,
            expires_at=now + timedelta(days=14),
        )
        invite_client = self.client_class()
        invite_client.force_login(invitee)

        response = invite_client.post(
            reverse("invitation_detail", args=[current_invitation.token])
        )

        self.assertEqual(response.status_code, 302)
        self.assertFalse(
            BoardMember.objects.filter(board=self.board, user=invitee).exists()
        )
        current_invitation.refresh_from_db()
        self.assertIsNone(current_invitation.accepted_at)

    def test_import_and_template_application_obey_board_quota(self):
        for index in range(9):
            Board.objects.create(name=f"Board {index}", owner=self.owner)
        import_payload = {
            "version": 2,
            "boards": [
                {
                    "name": "Imported board",
                    "workspace": "Imported",
                    "lists": [{"title": "Imported list", "items": []}],
                }
            ],
        }
        response = self.client.post(
            reverse("api_import"),
            data=json.dumps(import_payload),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["resource"], "boards")

        template = BoardTemplate.objects.create(
            name="Template",
            structure={"lists": []},
            created_by=self.owner,
        )
        response = self.post_json(
            "api_template_apply",
            {"name": "Template board"},
            template.pk,
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["resource"], "boards")

    def test_import_obeys_workspace_quota(self):
        Workspace.objects.create(name="Personal", owner=self.owner)
        payload = {
            "version": 2,
            "boards": [
                {
                    "name": "Imported board",
                    "workspace": "Imported",
                    "lists": [{"title": "Imported list", "items": []}],
                }
            ],
        }
        response = self.client.post(
            reverse("api_import"),
            data=json.dumps(payload),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["resource"], "workspaces")

    def test_guest_link_quota_and_pro_retention_preference(self):
        url = reverse("api_board_guest_links", args=[self.board.pk])
        for index in range(2):
            response = self.client.post(
                url,
                data=json.dumps({"role": GuestLink.ROLE_VIEWER}),
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 201)
        response = self.client.post(
            url,
            data=json.dumps({"role": GuestLink.ROLE_VIEWER}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "plan_limit")

        pro_only_options = (
            {
                "role": GuestLink.ROLE_EDITOR,
                "list_id": str(self.todo_list.pk),
            },
            {"role": GuestLink.ROLE_VIEWER, "password": "protected"},
            {"role": GuestLink.ROLE_VIEWER, "expires_in_days": 30},
        )
        for payload in pro_only_options:
            with self.subTest(payload=payload):
                response = self.client.post(
                    url,
                    data=json.dumps(payload),
                    content_type="application/json",
                )
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.json()["code"], "pro_required")

        preferences_url = reverse("api_my_preferences")
        response = self.client.patch(
            preferences_url,
            data=json.dumps({"trash_retention_days": 60}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

        self.grant_pro()
        response = self.client.patch(
            preferences_url,
            data=json.dumps({"trash_retention_days": 60}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json()["preferences"]["plan"]["trash_retention_days"], 60
        )

        item = TodoItem.objects.create(todo_list=self.todo_list, text="Expiring card")
        response = self.client.delete(reverse("api_item_detail", args=[item.pk]))
        self.assertEqual(response.status_code, 200)
        item.refresh_from_db()
        remaining = item.purge_after - timezone.now()
        self.assertGreater(remaining, timedelta(days=59))
        self.assertLessEqual(remaining, timedelta(days=60))

        response = self.client.post(
            url,
            data=json.dumps(
                {
                    "role": GuestLink.ROLE_EDITOR,
                    "list_id": str(self.todo_list.pk),
                    "password": "shared-secret",
                    "expires_in_days": 30,
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)

    def test_workspace_membership_is_pro_gated_by_workspace_owner(self):
        workspace = Workspace.objects.create(
            name="Owner workspace", owner=self.owner
        )
        target = self.create_user("workspace-member")
        EmailAddress.objects.create(
            user=target, email=target.email, verified=True, primary=True
        )
        response = self.post_json(
            "api_workspace_members",
            {"email": target.email, "role": WorkspaceMember.ROLE_MEMBER},
            workspace.pk,
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "pro_required")

        self.grant_pro()
        response = self.post_json(
            "api_workspace_members",
            {"email": target.email, "role": WorkspaceMember.ROLE_MEMBER},
            workspace.pk,
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(
            WorkspaceMember.objects.filter(workspace=workspace, user=target).exists()
        )

    def test_purge_command_removes_expired_data_but_preserves_live_and_archived_trash(self):
        now = timezone.now()
        expired_item = TodoItem.objects.create(
            todo_list=self.todo_list,
            text="Expired",
            deleted_at=now - timedelta(days=15),
            purge_after=now - timedelta(seconds=1),
        )
        active_item = TodoItem.objects.create(
            todo_list=self.todo_list,
            text="Still recoverable",
            deleted_at=now,
            purge_after=now + timedelta(days=14),
        )
        expired_list = TodoList.objects.create(
            title="Expired list",
            board=self.board,
            owner=self.owner,
            deleted_at=now - timedelta(days=15),
            purge_after=now - timedelta(seconds=1),
        )
        archived_board = Board.objects.create(
            name="Archived board",
            owner=self.owner,
            archived_at=now,
        )
        archived_list = TodoList.objects.create(
            title="Archived trash",
            board=archived_board,
            owner=self.owner,
            deleted_at=now - timedelta(days=15),
            purge_after=now - timedelta(seconds=1),
        )
        activity = ActivityLog.objects.create(
            todo_list=self.todo_list, action="edit", detail="Expired activity"
        )
        ActivityLog.objects.filter(pk=activity.pk).update(
            purge_after=now - timedelta(seconds=1)
        )
        audit = AuditEvent.objects.create(
            board=self.board, actor=self.owner, action="board.update"
        )
        AuditEvent.objects.filter(pk=audit.pk).update(
            purge_after=now - timedelta(seconds=1)
        )
        output = StringIO()

        call_command("purge_expired_data", stdout=output)

        self.assertFalse(TodoItem.objects.filter(pk=expired_item.pk).exists())
        self.assertTrue(TodoItem.objects.filter(pk=active_item.pk).exists())
        self.assertFalse(TodoList.objects.filter(pk=expired_list.pk).exists())
        self.assertTrue(TodoList.objects.filter(pk=archived_list.pk).exists())
        self.assertFalse(ActivityLog.objects.filter(pk=activity.pk).exists())
        self.assertFalse(AuditEvent.objects.filter(pk=audit.pk).exists())
        self.assertIn("Purged", output.getvalue())


class PlanRetentionPreferenceTests(TestCase):
    def test_standard_plan_summary_has_expected_retention(self):
        user = User.objects.create_user(
            username="standard-retention",
            email="standard-retention@example.com",
            password="StrongPassword123!",
        )
        preference = UserPreference.objects.create(user=user)

        self.client.force_login(user)
        response = self.client.get(reverse("api_my_preferences"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["preferences"]["plan"]["code"], "standard")
        self.assertEqual(
            response.json()["preferences"]["plan"]["trash_retention_days"], 14
        )
        self.assertEqual(preference.trash_retention_days, 14)

    @override_settings(CRON_SECRET="test-cron-secret")
    @patch("tasks.views.call_command")
    def test_maintenance_cron_requires_bearer_secret(self, call_command_mock):
        url = reverse("api_cron_maintenance")

        self.assertEqual(self.client.get(url).status_code, 401)
        response = self.client.get(
            url, HTTP_AUTHORIZATION="Bearer test-cron-secret"
        )

        self.assertEqual(response.status_code, 200)
        call_command_mock.assert_called_once_with("purge_expired_data")
