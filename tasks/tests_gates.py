"""Gate 2-5 community suite tests.

Covers comments/mentions, notifications, audit, templates, calendar, ownership
transfer, preferences/i18n, guest links and workspace invitations.
"""

import json
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.http import HttpResponse
from django.test import Client, RequestFactory, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone, translation

from .audit import record_audit
from .gate4_views import _rate_key
from .models import (
    AuditEvent,
    Board,
    BoardMember,
    BoardTemplate,
    Comment,
    GuestLink,
    Invitation,
    Notification,
    NotificationPreference,
    TodoItem,
    TodoList,
    UserPreference,
    Workspace,
    WorkspaceMember,
)
from .tests_community import CommunityBaseTests


class GateTestBase(CommunityBaseTests):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.workspace = Workspace.objects.create(name="Test workspace", owner=cls.alice)
        WorkspaceMember.objects.create(
            workspace=cls.workspace,
            user=cls.alice,
            role=WorkspaceMember.ROLE_ADMIN,
        )
        cls.board = Board.objects.create(
            name="Gate board",
            owner=cls.alice,
            workspace=cls.workspace,
        )
        cls.todo_list = TodoList.objects.create(
            board=cls.board, title="To do", owner=cls.alice
        )
        cls.other_list = TodoList.objects.create(
            board=cls.board, title="Done", owner=cls.alice
        )

    def setUp(self):
        super().setUp()
        cache.clear()
        mail.outbox.clear()

    def make_item(self, todo_list=None, text="Card", **extra):
        res = self.post_json(
            self.client_a,
            reverse("api_item_create", args=[(todo_list or self.todo_list).id]),
            {"text": text, **extra},
        )
        self.assertEqual(res.status_code, 201, res.content)
        return res.json()["item"]

    def make_comment(self, item_id, body="Hello", client=None):
        res = self.post_json(
            client or self.client_a,
            reverse("api_item_comments", args=[item_id]),
            {"body": body},
        )
        self.assertEqual(res.status_code, 201, res.content)
        return res.json()["comment"]


class FeatureFlagTests(GateTestBase):
    @override_settings(FEATURE_COMMENTS=False)
    def test_disabled_feature_returns_404(self):
        item = self.make_item()
        res = self.client_a.get(reverse("api_item_comments", args=[item["id"]]))
        self.assertEqual(res.status_code, 404)
        self.assertEqual(res.json(), {"error": "Not found."})

    @override_settings(
        FEATURE_NOTIFICATIONS=False,
        FEATURE_AUDIT=False,
        FEATURE_TEMPLATES=False,
        FEATURE_CALENDAR=False,
        FEATURE_TRANSFER=False,
        FEATURE_GUEST_LINKS=False,
        FEATURE_OFFLINE=False,
        FEATURE_LOW_DATA=False,
        FEATURE_I18N=False,
    )
    def test_all_gate_flags_off_hide_endpoints(self):
        self.assertEqual(
            self.client_a.get(reverse("api_notifications")).status_code, 404
        )
        self.assertEqual(
            self.client_a.get(reverse("api_templates")).status_code, 404
        )
        self.assertEqual(
            self.client_a.get(reverse("api_calendar")).status_code, 404
        )
        self.assertEqual(
            self.client_a.get(reverse("api_my_preferences")).status_code, 404
        )
        self.assertEqual(
            self.client_a.get(
                reverse("api_board_guest_links", args=[self.board.id])
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client_a.get(
                reverse("api_board_audit", args=[self.board.id])
            ).status_code,
            404,
        )

    def test_preferences_available_when_any_resilience_flag_is_on(self):
        for flag in ("FEATURE_LOW_DATA", "FEATURE_I18N", "FEATURE_OFFLINE"):
            settings_override = {
                "FEATURE_LOW_DATA": False,
                "FEATURE_I18N": False,
                "FEATURE_OFFLINE": False,
            }
            settings_override[flag] = True
            with override_settings(**settings_override):
                res = self.client_a.get(reverse("api_my_preferences"))
                self.assertEqual(res.status_code, 200, flag)

    def test_dashboard_exposes_feature_flags(self):
        res = self.client_a.get(reverse("dashboard"))
        self.assertEqual(res.status_code, 200)
        content = res.content.decode()
        self.assertIn('data-user-id="', content)
        for key in (
            "comments",
            "notifications",
            "audit",
            "templates",
            "calendar",
            "transfer",
            "guest_links",
            "offline",
            "low_data",
            "i18n",
        ):
            self.assertIn(f'data-feature-{key}="1"', content, key)
        for marker in (
            'id="notifications-btn"',
            'id="notifications-panel"',
            'id="preferences-btn"',
            'id="offline-banner"',
            'id="calendar-btn"',
            'id="board-templates-action"',
            'id="board-guest-links-action"',
            'id="board-audit-action"',
            'id="board-transfer-action"',
            'id="templates-modal"',
            'id="calendar-modal"',
            'id="guest-links-modal"',
            'id="transfer-modal"',
            'id="audit-modal"',
            'id="preferences-modal"',
            "js/app.js",
            "css/features.css",
        ):
            self.assertIn(marker, content, marker)

    @override_settings(
        FEATURE_COMMENTS=False,
        FEATURE_NOTIFICATIONS=False,
        FEATURE_AUDIT=False,
        FEATURE_TEMPLATES=False,
        FEATURE_CALENDAR=False,
        FEATURE_TRANSFER=False,
        FEATURE_GUEST_LINKS=False,
        FEATURE_OFFLINE=False,
        FEATURE_LOW_DATA=False,
        FEATURE_I18N=False,
    )
    def test_dashboard_hides_flagged_controls_when_flags_off(self):
        res = self.client_a.get(reverse("dashboard"))
        self.assertEqual(res.status_code, 200)
        content = res.content.decode()
        for key in (
            "comments",
            "notifications",
            "audit",
            "templates",
            "calendar",
            "transfer",
            "guest_links",
            "offline",
            "low_data",
            "i18n",
        ):
            self.assertIn(f'data-feature-{key}="0"', content, key)
        for marker in (
            'id="notifications-btn"',
            'id="preferences-btn"',
            'id="offline-banner"',
            'id="calendar-btn"',
            'id="board-templates-action"',
            'id="board-guest-links-action"',
            'id="board-audit-action"',
            'id="board-transfer-action"',
            'id="templates-modal"',
            'id="calendar-modal"',
            'id="guest-links-modal"',
            'id="transfer-modal"',
            'id="audit-modal"',
            'id="preferences-modal"',
        ):
            self.assertNotIn(marker, content, marker)
        # Core board shell still renders with every gate flag off.
        self.assertIn('id="board"', content)


class CommentTests(GateTestBase):
    def test_comment_create_edit_delete_and_permissions(self):
        item = self.make_item(text="Launch card")
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_EDITOR
        )
        BoardMember.objects.create(
            board=self.board, user=self.carol, role=BoardMember.ROLE_VIEWER
        )
        comments_url = reverse("api_item_comments", args=[item["id"]])

        # Outsiders cannot see the card at all.
        self.assertEqual(self.client_d.get(comments_url).status_code, 404)

        # Empty and over-long comments are rejected.
        self.assertEqual(
            self.post_json(self.client_a, comments_url, {"body": "  "}).status_code,
            400,
        )
        self.assertEqual(
            self.post_json(
                self.client_a, comments_url, {"body": "x" * 4001}
            ).status_code,
            400,
        )

        created = self.make_comment(item["id"], "First comment", client=self.client_b)
        self.assertEqual(created["body"], "First comment")
        self.assertEqual(created["author"]["email"], "bob@example.com")
        self.assertTrue(created["can_edit"])
        self.assertTrue(created["can_delete"])

        # Viewers can comment and read.
        viewer_res = self.client_c.get(comments_url)
        self.assertEqual(viewer_res.status_code, 200)
        self.assertTrue(viewer_res.json()["can_comment"])
        viewer_comment = self.make_comment(
            item["id"], "Viewer note", client=self.client_c
        )
        self.assertEqual(viewer_comment["author"]["email"], "carol@example.com")

        # A workspace member with no board role cannot comment.
        WorkspaceMember.objects.create(
            workspace=self.workspace,
            user=self.dave,
            role=WorkspaceMember.ROLE_MEMBER,
        )
        Board.objects.filter(pk=self.board.pk).update(
            visibility=Board.VISIBILITY_WORKSPACE
        )
        self.assertEqual(self.client_d.get(comments_url).status_code, 200)
        denied = self.post_json(
            self.client_d, comments_url, {"body": "Workspace viewer"}
        )
        self.assertEqual(denied.status_code, 403)

        # Only the author edits; edited_at is recorded.
        comment_url = reverse("api_comment_detail", args=[created["id"]])
        self.assertEqual(
            self.patch_json(
                self.client_a, comment_url, {"body": "Owner edit"}
            ).status_code,
            403,
        )
        edited = self.patch_json(
            self.client_b, comment_url, {"body": "Edited body"}
        )
        self.assertEqual(edited.status_code, 200)
        self.assertEqual(edited.json()["comment"]["body"], "Edited body")
        self.assertIsNotNone(edited.json()["comment"]["edited_at"])

        # Owner/admin can moderate (delete) a comment by someone else.
        deleted = self.client_a.delete(comment_url)
        self.assertEqual(deleted.status_code, 200)
        self.assertTrue(deleted.json()["deleted"])
        self.assertFalse(Comment.objects.get(id=created["id"]).deleted_at is None)
        self.assertEqual(self.client_b.delete(comment_url).status_code, 404)
        remaining = self.client_a.get(comments_url).json()["comments"]
        self.assertEqual([c["author"]["email"] for c in remaining], ["carol@example.com"])
        self.assertEqual(self.client_b.delete(comment_url).status_code, 404)

        # Viewer cannot delete someone else's comment, but can delete their own.
        self.assertEqual(self.client_c.delete(comment_url).status_code, 404)
        own = self.make_comment(item["id"], "Own note", client=self.client_c)
        own_url = reverse("api_comment_detail", args=[own["id"]])
        self.assertEqual(self.client_c.delete(own_url).status_code, 200)

    def test_list_guest_can_comment_only_on_shared_list(self):
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_EDITOR
        )
        shared_item = self.make_item()
        other_item = self.make_item(todo_list=self.other_list)
        TodoList.objects.get(pk=self.todo_list.pk).shares.create(user=self.dave)
        self.assertEqual(
            self.post_json(
                self.client_d,
                reverse("api_item_comments", args=[shared_item["id"]]),
                {"body": "Guest here"},
            ).status_code,
            201,
        )
        self.assertEqual(
            self.post_json(
                self.client_d,
                reverse("api_item_comments", args=[other_item["id"]]),
                {"body": "Not mine"},
            ).status_code,
            404,
        )

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_mentions_and_assignee_notifications(self):
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_EDITOR
        )
        BoardMember.objects.create(
            board=self.board, user=self.carol, role=BoardMember.ROLE_EDITOR
        )
        item = self.make_item(
            text="Notify card", assignee_ids=[self.alice.id, self.bob.id]
        )
        mail.outbox.clear()
        Notification.objects.all().delete()

        # Bob comments and mentions Carol by email; Alice is assigned and is
        # the board owner, Bob is the author and gets nothing.
        self.make_comment(
            item["id"],
            "@carol@example.com please check this",
            client=self.client_b,
        )
        notifications = list(
            Notification.objects.select_related("recipient").order_by("recipient__id")
        )
        by_recipient = {n.recipient.email: n for n in notifications}
        self.assertIn("alice@example.com", by_recipient)
        self.assertIn("carol@example.com", by_recipient)
        self.assertNotIn("bob@example.com", by_recipient)
        self.assertEqual(by_recipient["alice@example.com"].kind, Notification.KIND_COMMENT)
        self.assertEqual(by_recipient["carol@example.com"].kind, Notification.KIND_MENTION)

        # Mention by display name as well.
        Notification.objects.all().delete()
        mail.outbox.clear()
        self.make_comment(item["id"], "@Carol Coordinator hello", client=self.client_b)
        self.assertTrue(
            Notification.objects.filter(
                recipient=self.carol, kind=Notification.KIND_MENTION
            ).exists()
        )
        # Comment email went to Alice, mention email to Carol.
        recipients = sorted(m.to[0] for m in mail.outbox)
        self.assertEqual(recipients, ["alice@example.com", "carol@example.com"])

        # Mentioned assignee receives a mention, not a duplicate comment.
        Notification.objects.all().delete()
        self.make_comment(item["id"], "@Alice Admin take a look", client=self.client_b)
        alice_notifications = Notification.objects.filter(recipient=self.alice)
        self.assertEqual(alice_notifications.count(), 1)
        self.assertEqual(alice_notifications.get().kind, Notification.KIND_MENTION)

        # The comment author mentioning themselves gets no notification.
        Notification.objects.all().delete()
        self.make_comment(item["id"], "@bob@example.com self ping", client=self.client_b)
        self.assertFalse(
            Notification.objects.filter(recipient=self.bob).exists()
        )

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_email_preferences_suppress_collaboration_emails(self):
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_EDITOR
        )
        item = self.make_item(assignee_ids=[self.bob.id])
        mail.outbox.clear()
        preference = NotificationPreference.objects.get(user=self.bob)
        preference.assignment_emails = False
        preference.comment_emails = False
        preference.mention_emails = False
        preference.save()
        self.make_comment(item["id"], "@bob@example.com hi", client=self.client_a)
        self.assertEqual(mail.outbox, [])
        self.assertTrue(
            Notification.objects.filter(recipient=self.bob).exists()
        )
        preference.comment_emails = True
        preference.assignment_emails = True
        preference.mention_emails = True
        preference.save()
        Notification.objects.all().delete()
        self.make_comment(item["id"], "No mention", client=self.client_a)
        self.assertEqual([m.to[0] for m in mail.outbox], ["bob@example.com"])

        # Assignment email respects the toggle too.
        mail.outbox.clear()
        BoardMember.objects.create(
            board=self.board, user=self.carol, role=BoardMember.ROLE_EDITOR
        )
        self.make_item(text="Assigned card", assignee_ids=[self.carol.id])
        self.assertEqual([m.to[0] for m in mail.outbox], ["carol@example.com"])
        self.assertTrue(
            Notification.objects.filter(
                recipient=self.carol, kind=Notification.KIND_ASSIGNMENT
            ).exists()
        )

    def test_notification_endpoints(self):
        recipient = self.bob
        other = self.carol
        first = Notification.objects.create(
            recipient=recipient, kind=Notification.KIND_COMMENT, message="One"
        )
        second = Notification.objects.create(
            recipient=recipient, kind=Notification.KIND_MENTION, message="Two"
        )
        Notification.objects.create(
            recipient=other, kind=Notification.KIND_COMMENT, message="Theirs"
        )
        listed = self.client_b.get(reverse("api_notifications"))
        self.assertEqual(listed.status_code, 200)
        payload = listed.json()
        self.assertEqual(payload["unread_count"], 2)
        self.assertEqual(len(payload["notifications"]), 2)
        self.assertEqual(
            self.client_b.get(
                reverse("api_notifications") + "?unread=1&limit=1"
            ).json()["notifications"][0]["id"],
            second.id,
        )

        # Carol's notification cannot be read by Bob.
        self.assertEqual(
            self.client_b.post(
                reverse("api_notification_read", args=[Notification.objects.get(recipient=other).id])
            ).status_code,
            404,
        )
        read = self.client_b.post(
            reverse("api_notification_read", args=[first.id])
        )
        self.assertEqual(read.status_code, 200)
        self.assertTrue(read.json()["notification"]["is_read"])
        self.assertEqual(read.json()["unread_count"], 1)
        # Marking read twice is idempotent.
        self.assertEqual(
            self.client_b.post(
                reverse("api_notification_read", args=[first.id])
            ).status_code,
            200,
        )
        all_read = self.client_b.post(reverse("api_notifications_read_all"))
        self.assertEqual(all_read.status_code, 200)
        self.assertEqual(all_read.json()["unread_count"], 0)
        self.assertEqual(
            Notification.objects.filter(recipient=recipient, read_at__isnull=True).count(),
            0,
        )
        self.assertEqual(
            Notification.objects.filter(recipient=other, read_at__isnull=True).count(),
            1,
        )

    def test_email_toggle_form_fields_save(self):
        response = self.client_b.get(reverse("notification_settings"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "comment_emails")
        self.assertContains(response, "mention_emails")
        self.assertContains(response, "assignment_emails")
        res = self.client_b.post(
            reverse("notification_settings"),
            {
                "deadline_reminders": "",
                "login_alerts": "on",
                "comment_emails": "",
                "mention_emails": "on",
                "assignment_emails": "",
                "reminder_lead_days": 2,
                "timezone": "UTC",
            },
        )
        self.assertEqual(res.status_code, 302)
        preference = NotificationPreference.objects.get(user=self.bob)
        self.assertFalse(preference.comment_emails)
        self.assertTrue(preference.mention_emails)
        self.assertFalse(preference.assignment_emails)

    def test_unsubscribe_helpers_support_new_kinds(self):
        from . import notifications as notification_helpers

        prefs = notification_helpers.preferences_for(self.bob)
        self.assertFalse(notification_helpers.unsubscribe_already_applied(prefs, "comment"))
        notification_helpers.apply_unsubscribe(self.bob, "comment")
        prefs.refresh_from_db()
        self.assertFalse(prefs.comment_emails)
        self.assertTrue(prefs.mention_emails)
        self.assertTrue(
            notification_helpers.unsubscribe_already_applied(prefs, "comment")
        )
        notification_helpers.apply_unsubscribe(self.bob, "all")
        prefs.refresh_from_db()
        self.assertFalse(prefs.mention_emails)
        self.assertFalse(prefs.assignment_emails)
        self.assertFalse(prefs.login_alerts)


class AuditTests(GateTestBase):
    def test_audit_hooks_and_board_audit_access(self):
        label = self.create_label(str(self.board.id), "Urgent", "#e14b4f")
        item = self.make_item(text="Audited card")
        comment = self.make_comment(item["id"], "Audit me")
        response = self.client_a.get(reverse("api_board_audit", args=[self.board.id]))
        self.assertEqual(response.status_code, 200)
        events = response.json()["events"]
        actions = [event["action"] for event in events]
        self.assertIn("label.create", actions)
        self.assertIn("item.create", actions)
        self.assertIn("comment.create", actions)
        self.assertTrue(all(event["board"]["id"] == str(self.board.id) for event in events))
        self.assertTrue(
            AuditEvent.objects.filter(
                action="comment.create", target_id=item["id"]
            ).exists()
        )

        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_EDITOR
        )
        BoardMember.objects.create(
            board=self.board, user=self.carol, role=BoardMember.ROLE_ADMIN
        )
        self.assertEqual(
            self.client_b.get(
                reverse("api_board_audit", args=[self.board.id])
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client_c.get(
                reverse("api_board_audit", args=[self.board.id])
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client_d.get(
                reverse("api_board_audit", args=[self.board.id])
            ).status_code,
            404,
        )
        # Deleting a label/comment is audited too.
        self.client_a.delete(reverse("api_label_detail", args=[label["id"]]))
        self.client_a.delete(reverse("api_comment_detail", args=[comment["id"]]))
        self.assertTrue(AuditEvent.objects.filter(action="label.delete").exists())
        self.assertTrue(AuditEvent.objects.filter(action="comment.delete").exists())

    def test_workspace_audit_is_admin_only_and_includes_board_events(self):
        workspace_url = reverse("api_workspace_audit", args=[self.workspace.id])
        self.assertEqual(self.client_a.get(workspace_url).status_code, 200)
        self.make_item(text="Workspace audit card")
        events = self.client_a.get(workspace_url).json()["events"]
        self.assertIn("item.create", [event["action"] for event in events])

        WorkspaceMember.objects.create(
            workspace=self.workspace,
            user=self.bob,
            role=WorkspaceMember.ROLE_MEMBER,
        )
        self.assertEqual(self.client_b.get(workspace_url).status_code, 403)
        self.assertEqual(self.client_d.get(workspace_url).status_code, 404)

        WorkspaceMember.objects.create(
            workspace=self.workspace,
            user=self.carol,
            role=WorkspaceMember.ROLE_ADMIN,
        )
        self.assertEqual(self.client_c.get(workspace_url).status_code, 200)
        carol_events = self.client_c.get(workspace_url).json()["events"]
        self.assertIn("item.create", [event["action"] for event in carol_events])

    @override_settings(FEATURE_AUDIT=False)
    def test_audit_flag_off_records_nothing(self):
        record_audit(
            "board.test",
            actor=self.alice,
            board=self.board,
            target_type="board",
            target_id=str(self.board.id),
        )
        self.assertEqual(AuditEvent.objects.count(), 0)


class TemplateTests(GateTestBase):
    def test_system_templates_seeded_and_read_only(self):
        res = self.client_a.get(reverse("api_templates"))
        self.assertEqual(res.status_code, 200)
        templates = res.json()["templates"]
        names = [t["name"] for t in templates]
        self.assertIn("Simple project", names)
        self.assertIn("Weekly team check-in", names)
        self.assertIn("Community event planning", names)
        system = next(t for t in templates if t["is_system"])
        self.assertFalse(system["can_delete"])
        self.assertEqual(
            self.client_a.delete(
                reverse("api_template_detail", args=[system["id"]])
            ).status_code,
            403,
        )
        # Seeding is idempotent.
        self.client_a.get(reverse("api_templates"))
        self.assertEqual(
            BoardTemplate.objects.filter(is_system=True).count(), 3
        )

    def test_create_personal_template_validation_and_apply(self):
        templates_url = reverse("api_templates")
        structure = {
            "labels": [
                {"name": "Urgent", "color": "#e14b4f"},
                {"name": "Urgent", "color": "#000000"},
            ],
            "lists": [
                {
                    "title": "Backlog",
                    "items": [
                        {
                            "text": "Kickoff",
                            "notes": "Notes",
                            "priority": 1,
                            "due_offset_days": 7,
                            "labels": ["Urgent", "Missing"],
                        }
                    ],
                }
            ],
        }
        res = self.post_json(
            self.client_a,
            templates_url,
            {"name": "My template", "description": "Reusable", "structure": structure},
        )
        self.assertEqual(res.status_code, 201, res.content)
        template = res.json()["template"]
        self.assertEqual(template["name"], "My template")
        self.assertFalse(template["is_system"])
        self.assertTrue(template["can_delete"])
        self.assertEqual(template["structure"]["labels"], [{"name": "Urgent", "color": "#e14b4f"}])
        self.assertEqual(
            template["structure"]["lists"][0]["items"][0]["labels"], ["Urgent"]
        )

        for payload in [
            {"name": ""},
            {"name": "Bad", "structure": "nope"},
            {"name": "Bad", "structure": {"labels": "nope"}},
            {"name": "Bad", "structure": {"labels": [{"name": "", "color": "#123456"}]}},
            {"name": "Bad", "structure": {"labels": [{"name": "X", "color": "red"}]}},
            {"name": "Bad", "structure": {"lists": [{"title": ""}]}},
            {"name": "Bad", "structure": {"lists": [{"title": "L", "items": [{"text": ""}]}]}},
            {
                "name": "Bad",
                "structure": {
                    "lists": [
                        {"title": "L", "items": [{"text": "X", "due_offset_days": "abc"}]}
                    ]
                },
            },
        ]:
            bad = self.post_json(self.client_a, templates_url, payload)
            self.assertEqual(bad.status_code, 400, payload)

        apply_res = self.post_json(
            self.client_a,
            reverse("api_template_apply", args=[template["id"]]),
            {"name": "Fresh board"},
        )
        self.assertEqual(apply_res.status_code, 201, apply_res.content)
        payload = apply_res.json()
        self.assertTrue(payload["created"])
        self.assertEqual(payload["applied"], {"labels_created": 1, "lists_created": 1, "items_created": 1})
        board = Board.objects.get(id=payload["board"]["id"])
        self.assertEqual(board.owner, self.alice)
        self.assertEqual(board.labels.count(), 1)
        created_list = board.lists.get()
        self.assertEqual(created_list.title, "Backlog")
        item = created_list.items.get()
        self.assertEqual(item.text, "Kickoff")
        self.assertEqual(item.notes, "Notes")
        self.assertEqual(item.priority, 1)
        self.assertEqual(item.due_date, timezone.localdate() + timedelta(days=7))
        self.assertEqual(item.label_links.count(), 1)

        # Applying to an existing board appends lists and dedupes labels.
        board.labels.all().delete()
        existing = self.create_board(name="Existing board")
        existing_id = existing["id"]
        apply_existing = self.post_json(
            self.client_a,
            reverse("api_template_apply", args=[template["id"]]),
            {"board_id": existing_id},
        )
        self.assertEqual(apply_existing.status_code, 200)
        self.assertFalse(apply_existing.json()["created"])
        existing_obj = Board.objects.get(id=existing_id)
        self.assertTrue(existing_obj.lists.filter(title="Backlog").exists())
        self.assertEqual(existing_obj.labels.filter(name="Urgent").count(), 1)

        # Bob (editor) cannot apply a template to an existing board...
        BoardMember.objects.create(
            board=existing_obj, user=self.bob, role=BoardMember.ROLE_EDITOR
        )
        system_template = self.client_a.get(reverse("api_templates")).json()["templates"]
        system_id = next(t["id"] for t in system_template if t["is_system"])
        self.assertEqual(
            self.post_json(
                self.client_b,
                reverse("api_template_apply", args=[system_id]),
                {"board_id": existing_id},
            ).status_code,
            403,
        )
        # ...and another user's personal template is hidden entirely.
        self.assertEqual(
            self.client_b.get(reverse("api_templates")).json()["templates"],
            [
                t
                for t in self.client_b.get(reverse("api_templates")).json()["templates"]
                if t["is_system"]
            ],
        )
        self.assertEqual(
            self.client_b.delete(
                reverse("api_template_detail", args=[template["id"]])
            ).status_code,
            404,
        )
        self.assertEqual(
            self.post_json(
                self.client_b,
                reverse("api_template_apply", args=[template["id"]]),
                {"name": "Stolen"},
            ).status_code,
            404,
        )
        deleted = self.client_a.delete(
            reverse("api_template_detail", args=[template["id"]])
        )
        self.assertEqual(deleted.status_code, 200)
        self.assertTrue(deleted.json()["deleted"])

    def test_save_board_as_template_and_workspace_templates(self):
        self.create_label(str(self.board.id), "Food", "#e14b4f")
        item = self.make_item(text="Snapshot card", due_date=timezone.localdate().isoformat())
        self.post_json(
            self.client_a,
            reverse("api_item_create", args=[self.todo_list.id]),
            {"text": "Subtask", "parent_id": item["id"]},
        )
        res = self.post_json(
            self.client_a,
            reverse("api_templates"),
            {"name": "Board snapshot", "board_id": str(self.board.id)},
        )
        self.assertEqual(res.status_code, 201, res.content)
        template = res.json()["template"]
        structure = template["structure"]
        self.assertEqual([label["name"] for label in structure["labels"]], ["Food"])
        self.assertEqual(len(structure["lists"]), 2)
        snapshot_list = next(
            lst for lst in structure["lists"] if lst["title"] == "To do"
        )
        self.assertEqual([item["text"] for item in snapshot_list["items"]], ["Snapshot card"])
        self.assertEqual(snapshot_list["items"][0]["due_offset_days"], 0)
        # Workspace admin/owner can see and delete the workspace template.
        WorkspaceMember.objects.create(
            workspace=self.workspace, user=self.bob, role=WorkspaceMember.ROLE_ADMIN
        )
        bob_templates = self.client_b.get(
            reverse("api_templates") + f"?workspace={self.workspace.id}"
        ).json()["templates"]
        self.assertIn("Board snapshot", [t["name"] for t in bob_templates])
        self.assertEqual(
            self.client_b.delete(
                reverse("api_template_detail", args=[template["id"]])
            ).status_code,
            200,
        )

        # A non-manager workspace member cannot create workspace templates.
        WorkspaceMember.objects.create(
            workspace=self.workspace, user=self.carol, role=WorkspaceMember.ROLE_MEMBER
        )
        self.assertEqual(
            self.post_json(
                self.client_c,
                reverse("api_templates"),
                {
                    "name": "Member template",
                    "workspace": str(self.workspace.id),
                    "structure": {"lists": [{"title": "L"}]},
                },
            ).status_code,
            403,
        )


class CalendarTests(GateTestBase):
    def test_calendar_range_scoping_and_validation(self):
        today = timezone.localdate()
        due_today = self.make_item(text="Today", due_date=today.isoformat())
        self.make_item(text="Next week", due_date=(today + timedelta(days=7)).isoformat())
        done = self.make_item(text="Done today", due_date=today.isoformat())
        self.patch_json(
            self.client_a, reverse("api_item_detail", args=[done["id"]]), {"is_done": True}
        )
        self.make_item(text="Far away", due_date=(today + timedelta(days=100)).isoformat())
        other_board = self.create_board(name="Other calendar board")
        self.post_json(
            self.client_a,
            reverse("api_item_create", args=[other_board["lists"][0]["id"]]),
            {"text": "Other today", "due_date": today.isoformat()},
        )

        res = self.client_a.get(
            reverse("api_calendar")
            + f"?start={today.isoformat()}&end={(today + timedelta(days=10)).isoformat()}"
        )
        self.assertEqual(res.status_code, 200)
        payload = res.json()
        texts = [item["text"] for item in payload["items"]]
        self.assertIn("Today", texts)
        self.assertIn("Next week", texts)
        self.assertIn("Done today", texts)
        self.assertIn("Other today", texts)
        self.assertNotIn("Far away", texts)
        today_payload = next(item for item in payload["items"] if item["text"] == "Today")
        self.assertEqual(today_payload["board"]["id"], str(self.board.id))
        self.assertEqual(today_payload["list"]["id"], str(self.todo_list.id))
        done_payload = next(item for item in payload["items"] if item["text"] == "Done today")
        self.assertTrue(done_payload["is_done"])

        # Bob only sees boards he can access.
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_EDITOR
        )
        bob_res = self.client_b.get(
            reverse("api_calendar")
            + f"?start={today.isoformat()}&end={(today + timedelta(days=10)).isoformat()}"
        )
        bob_texts = [item["text"] for item in bob_res.json()["items"]]
        self.assertIn("Today", bob_texts)
        self.assertNotIn("Other today", bob_texts)

        # Workspace-visible boards are visible to workspace members.
        WorkspaceMember.objects.create(
            workspace=self.workspace, user=self.carol, role=WorkspaceMember.ROLE_MEMBER
        )
        Board.objects.filter(pk=self.board.pk).update(
            visibility=Board.VISIBILITY_WORKSPACE
        )
        carol_res = self.client_c.get(
            reverse("api_calendar")
            + f"?start={today.isoformat()}&end={(today + timedelta(days=10)).isoformat()}"
        )
        carol_texts = [item["text"] for item in carol_res.json()["items"]]
        self.assertIn("Today", carol_texts)
        self.assertNotIn("Other today", carol_texts)

        # Validation.
        self.assertEqual(
            self.client_a.get(reverse("api_calendar") + "?start=nope").status_code,
            400,
        )
        self.assertEqual(
            self.client_a.get(
                reverse("api_calendar")
                + f"?start={(today + timedelta(days=5)).isoformat()}&end={today.isoformat()}"
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client_a.get(
                reverse("api_calendar")
                + f"?start={today.isoformat()}&end={(today + timedelta(days=400)).isoformat()}"
            ).status_code,
            400,
        )

        # A soft-deleted item is excluded.
        from .models import TodoItem as ItemModel

        ItemModel.objects.filter(id=due_today["id"]).update(
            deleted_at=timezone.now()
        )
        after_delete = self.client_a.get(
            reverse("api_calendar")
            + f"?start={today.isoformat()}&end={today.isoformat()}"
        ).json()
        self.assertNotIn("Today", [item["text"] for item in after_delete["items"]])


class TransferTests(GateTestBase):
    def test_owner_transfer_roles_notifications_audit_and_permissions(self):
        BoardMember.objects.create(
            board=self.board, user=self.dave, role=BoardMember.ROLE_EDITOR
        )
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_VIEWER
        )
        url = reverse("api_board_transfer", args=[self.board.id])
        before_revision = Board.objects.get(pk=self.board.pk).revision

        # Only the owner can transfer.
        self.assertEqual(
            self.post_json(self.client_b, url, {"email": "carol@example.com"}).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(self.client_a, url, {"email": ""}).status_code, 400
        )
        self.assertEqual(
            self.post_json(self.client_a, url, {"email": "nobody@example.com"}).status_code,
            404,
        )
        self.assertEqual(
            self.post_json(self.client_a, url, {"email": "alice@example.com"}).status_code,
            400,
        )

        res = self.post_json(
            self.client_a, url, {"email": "BOB@example.com"}
        )
        self.assertEqual(res.status_code, 200, res.content)
        payload = res.json()
        self.assertTrue(payload["transferred"])
        self.assertEqual(payload["new_owner"]["email"], "bob@example.com")
        self.assertEqual(payload["board"]["is_owner"], False)
        self.assertEqual(payload["board"]["role"], "admin")

        board = Board.objects.get(pk=self.board.pk)
        self.assertEqual(board.owner, self.bob)
        self.assertGreater(board.revision, before_revision)
        # Former owner becomes a board admin, target's member row is removed.
        former = BoardMember.objects.get(board=board, user=self.alice)
        self.assertEqual(former.role, BoardMember.ROLE_ADMIN)
        self.assertFalse(
            BoardMember.objects.filter(board=board, user=self.bob).exists()
        )
        self.assertEqual(
            BoardMember.objects.get(board=board, user=self.dave).role,
            BoardMember.ROLE_EDITOR,
        )
        notification = Notification.objects.get(
            recipient=self.bob, kind=Notification.KIND_TRANSFER
        )
        self.assertEqual(notification.board_id, board.id)
        audit = AuditEvent.objects.get(board=board, action="board.transfer")
        self.assertEqual(audit.detail["to"], "bob@example.com")

        # New owner has owner controls; former owner still co-manages as admin
        # but can no longer transfer.
        self.assertEqual(
            self.patch_json(
                self.client_b,
                reverse("api_board_detail", args=[str(board.id)]),
                {"name": "Bob's board"},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.post_json(
                self.client_a, url, {"email": "dave@example.com"}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                self.client_b, url, {"email": "alice@example.com"}
            ).status_code,
            200,
        )
        self.assertEqual(Board.objects.get(pk=board.pk).owner, self.alice)
        self.assertEqual(
            BoardMember.objects.get(board=board, user=self.bob).role,
            BoardMember.ROLE_ADMIN,
        )

    def test_transfer_feature_flag_off(self):
        with override_settings(FEATURE_TRANSFER=False):
            self.assertEqual(
                self.post_json(
                    self.client_a,
                    reverse("api_board_transfer", args=[self.board.id]),
                    {"email": "bob@example.com"},
                ).status_code,
                404,
            )


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    SITE_URL="https://astute.example.test",
)
class AuthLanguageSelectorTests(CommunityBaseTests):
    def setUp(self):
        super().setUp()
        cache.clear()
        mail.outbox.clear()
        self.anon = Client()

    def test_auth_pages_render_language_selector_with_flags(self):
        from django.templatetags.static import static

        for route_name in ("account_login", "account_signup"):
            response = self.anon.get(reverse(route_name))
            self.assertEqual(response.status_code, 200)
            self.assertContains(response, reverse("set_auth_language"))
            self.assertContains(response, 'name="next"')
            self.assertContains(response, 'aria-current="true"')
            codes = [
                language["code"]
                for language in response.context["auth_languages"]
            ]
            self.assertEqual(codes, ["en", "fr", "es", "pt", "sw"])
            for code, flag in (
                ("en", "gb"),
                ("fr", "fr"),
                ("es", "es"),
                ("pt", "pt"),
                ("sw", "tz"),
            ):
                self.assertContains(
                    response, f'name="language" value="{code}"'
                )
                self.assertContains(response, static(f"flags/{flag}.svg"))

    def test_anonymous_language_choice_sets_cookie_and_redirects_safely(self):
        try:
            response = self.anon.post(
                reverse("set_auth_language"),
                {"language": "fr", "next": "/accounts/login/?next=/"},
            )
            self.assertEqual(response.status_code, 302)
            self.assertEqual(response["Location"], "/accounts/login/?next=/")
            self.assertEqual(response.cookies["django_language"].value, "fr")
            self.assertEqual(
                self.anon.session.get("_astute_signup_language"), "fr"
            )
            page = self.anon.get("/accounts/login/")
            self.assertEqual(page.status_code, 200)
            self.assertContains(page, '<html lang="fr">')
            self.assertEqual(
                page.context["auth_current_language"]["code"], "fr"
            )
        finally:
            translation.activate("en")

    def test_language_endpoint_rejects_bad_input_and_get(self):
        self.assertEqual(
            self.anon.get(reverse("set_auth_language")).status_code, 405
        )
        bad = self.anon.post(
            reverse("set_auth_language"), {"language": "de"}
        )
        self.assertEqual(bad.status_code, 400)
        self.assertNotIn("django_language", bad.cookies)
        external = self.anon.post(
            reverse("set_auth_language"),
            {"language": "es", "next": "https://evil.example/steal"},
        )
        self.assertEqual(external.status_code, 302)
        self.assertEqual(external["Location"], reverse("account_login"))
        self.assertEqual(external.cookies["django_language"].value, "es")

    def test_signed_in_choice_persists_preference_and_session(self):
        preference, _ = UserPreference.objects.get_or_create(user=self.alice)
        preference.language = "en"
        preference.data_saver = True
        preference.save()
        try:
            response = self.client_a.post(
                reverse("set_auth_language"),
                {"language": "pt", "next": reverse("dashboard")},
            )
            self.assertEqual(response.status_code, 302)
            self.assertEqual(response["Location"], reverse("dashboard"))
            preference.refresh_from_db()
            self.assertEqual(preference.language, "pt")
            self.assertTrue(preference.data_saver)
            self.assertEqual(
                self.client_a.session.get("_astute_language"), "pt"
            )
            self.assertEqual(
                response.cookies["django_language"].value, "pt"
            )
            page = self.client_a.get(reverse("dashboard"))
            self.assertEqual(page.status_code, 200)
            self.assertContains(page, '<html lang="pt">')
        finally:
            translation.activate("en")

    def test_signup_inherits_selected_language(self):
        try:
            switch = self.anon.post(
                reverse("set_auth_language"),
                {"language": "es", "next": reverse("account_signup")},
            )
            self.assertEqual(switch.status_code, 302)
            response = self.anon.post(
                reverse("account_signup"),
                {
                    "name": "Lang Signup",
                    "email": "langsignup@example.com",
                    "password1": "NewMemberPass2026!",
                    "password2": "NewMemberPass2026!",
                },
            )
            self.assertEqual(response.status_code, 302)
            user = get_user_model().objects.get(
                email="langsignup@example.com"
            )
            self.assertEqual(
                UserPreference.objects.get(user=user).language, "es"
            )
            self.assertIsNone(
                self.anon.session.get("_astute_signup_language")
            )
        finally:
            translation.activate("en")

    def test_signup_inherits_browser_language_without_selection(self):
        browser = Client(HTTP_ACCEPT_LANGUAGE="fr")
        try:
            response = browser.post(
                reverse("account_signup"),
                {
                    "name": "Browser Signup",
                    "email": "langbrowser@example.com",
                    "password1": "NewMemberPass2026!",
                    "password2": "NewMemberPass2026!",
                },
            )
            self.assertEqual(response.status_code, 302)
            user = get_user_model().objects.get(
                email="langbrowser@example.com"
            )
            self.assertEqual(
                UserPreference.objects.get(user=user).language, "fr"
            )
        finally:
            translation.activate("en")

    @override_settings(FEATURE_I18N=False)
    def test_selector_hidden_and_endpoint_disabled_when_i18n_off(self):
        page = self.anon.get(reverse("account_login"))
        self.assertEqual(page.status_code, 200)
        self.assertNotContains(page, 'name="language"')
        response = self.anon.post(
            reverse("set_auth_language"), {"language": "fr"}
        )
        self.assertEqual(response.status_code, 404)


class PreferenceAndI18nTests(GateTestBase):
    def test_preferences_get_patch_and_validation(self):
        url = reverse("api_my_preferences")
        initial = self.client_a.get(url)
        self.assertEqual(initial.status_code, 200)
        prefs = initial.json()["preferences"]
        self.assertEqual(prefs["language"], "en")
        self.assertFalse(prefs["data_saver"])
        self.assertFalse(prefs["shared_device"])
        codes = [language["code"] for language in prefs["languages"]]
        self.assertEqual(codes, ["en", "fr", "es", "pt", "sw"])

        updated = self.patch_json(
            self.client_a,
            url,
            {"data_saver": True, "shared_device": True, "language": "fr"},
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["preferences"]["language"], "fr")
        self.assertTrue(updated.json()["preferences"]["data_saver"])
        self.assertTrue(updated.json()["preferences"]["shared_device"])
        saved = UserPreference.objects.get(user=self.alice)
        self.assertEqual(saved.language, "fr")

        self.assertEqual(
            self.patch_json(self.client_a, url, {"language": "de"}).status_code, 400
        )
        self.assertEqual(
            self.patch_json(self.client_a, url, {"data_saver": "yes"}).status_code, 400
        )
        self.assertEqual(
            self.patch_json(self.client_a, url, {}).status_code, 400
        )
        self.assertEqual(
            self.client_a.get(reverse("api_my_preferences")).status_code, 200
        )

    def test_user_language_middleware_activates_saved_language(self):
        from .middleware import UserLanguageMiddleware

        UserPreference.objects.create(user=self.bob, language="fr")
        seen = {}

        def get_response(request):
            seen["language"] = translation.get_language()
            return HttpResponse("ok")

        request = RequestFactory().get("/")
        request.user = self.bob
        translation.activate("en")
        try:
            UserLanguageMiddleware(get_response)(request)
        finally:
            translation.activate("en")
        self.assertEqual(seen["language"], "fr")

    def test_dashboard_html_lang_follows_saved_language(self):
        url = reverse("api_my_preferences")
        try:
            res = self.patch_json(self.client_a, url, {"language": "fr"})
            self.assertEqual(res.status_code, 200, res.content)
            dashboard = self.client_a.get(reverse("dashboard"))
            self.assertEqual(dashboard.status_code, 200)
            self.assertIn(b'<html lang="fr">', dashboard.content)
            self.patch_json(self.client_a, url, {"language": "en"})
            dashboard = self.client_a.get(reverse("dashboard"))
            self.assertIn(b'<html lang="en">', dashboard.content)
        finally:
            translation.activate("en")

    def test_dashboard_uses_static_language_catalog(self):
        url = reverse("api_my_preferences")
        try:
            res = self.patch_json(self.client_a, url, {"language": "fr"})
            self.assertEqual(res.status_code, 200, res.content)
            dashboard = self.client_a.get(reverse("dashboard"))
            self.assertEqual(dashboard.status_code, 200)
            self.assertIn(b"/static/js/i18n/fr", dashboard.content)
            self.assertNotIn(b"/jsi18n/", dashboard.content)
            self.patch_json(self.client_a, url, {"language": "en"})
            dashboard = self.client_a.get(reverse("dashboard"))
            self.assertNotIn(b"/static/js/i18n/en", dashboard.content)
            self.assertNotIn(b"/jsi18n/", dashboard.content)
        finally:
            translation.activate("en")


class GuestLinkTests(GateTestBase):
    def create_guest_link(self, payload, client=None, board_id=None):
        return self.post_json(
            client or self.client_a,
            reverse("api_board_guest_links", args=[board_id or self.board.id]),
            payload,
        )

    def test_guest_link_management_and_permissions(self):
        url = reverse("api_board_guest_links", args=[self.board.id])
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_ADMIN
        )
        BoardMember.objects.create(
            board=self.board, user=self.carol, role=BoardMember.ROLE_VIEWER
        )
        # Viewer/editor/outsider cannot manage links.
        self.assertEqual(self.client_c.get(url).status_code, 403)
        self.assertEqual(self.client_d.get(url).status_code, 404)
        self.assertEqual(
            self.create_guest_link({"role": "viewer"}, client=self.client_c).status_code,
            403,
        )

        created = self.create_guest_link({"role": "viewer", "expires_in_days": 7})
        self.assertEqual(created.status_code, 201, created.content)
        link_payload = created.json()["guest_link"]
        self.assertIn("/guest/", link_payload["url"])
        self.assertTrue(link_payload["is_active"])
        self.assertEqual(link_payload["role"], "viewer")
        self.assertIsNone(link_payload["list"])
        self.assertIsNotNone(link_payload["expires_at"])

        # Admin can list and create. Editor must target a list.
        self.assertEqual(
            self.create_guest_link({"role": "editor"}, client=self.client_b).status_code,
            400,
        )
        self.assertEqual(
            self.create_guest_link(
                {"role": "editor", "list_id": str(self.other_list.id)},
                client=self.client_b,
            ).status_code,
            201,
        )
        self.assertEqual(
            self.create_guest_link({"role": "owner"}).status_code, 400
        )
        self.assertEqual(
            self.create_guest_link(
                {"role": "viewer", "list_id": "not-a-uuid"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.create_guest_link(
                {"role": "viewer", "expires_in_days": 0}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.create_guest_link(
                {"role": "viewer", "expires_at": "2000-01-01T00:00:00Z"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.create_guest_link({"role": "viewer", "expires_at": "soon"}).status_code,
            400,
        )
        listed = self.client_b.get(url).json()["guest_links"]
        self.assertEqual(len(listed), 2)

        # Revoke via DELETE; repeat is idempotent.
        link_id = link_payload["id"]
        revoked = self.client_b.delete(
            reverse("api_guest_link_detail", args=[link_id])
        )
        self.assertEqual(revoked.status_code, 200)
        self.assertTrue(revoked.json()["revoked"])
        self.assertEqual(
            self.client_b.delete(
                reverse("api_guest_link_detail", args=[link_id])
            ).status_code,
            200,
        )
        public = Client().get(
            reverse("api_guest_link", args=[link_payload["token"]])
        )
        self.assertEqual(public.status_code, 410)

    def test_viewer_public_api_and_read_only(self):
        res = self.create_guest_link({"role": "viewer"})
        link = res.json()["guest_link"]
        public = Client()
        data = public.get(reverse("api_guest_link", args=[link["token"]]))
        self.assertEqual(data.status_code, 200)
        payload = data.json()
        self.assertEqual(payload["board"]["name"], self.board.name)
        self.assertEqual(len(payload["lists"]), 2)
        self.assertFalse(payload["can_edit"])
        self.assertEqual(payload["link"]["role"], "viewer")
        self.assertEqual(
            self.post_json(
                public,
                reverse("api_guest_item_create", args=[link["token"]]),
                {"text": "Nope"},
            ).status_code,
            403,
        )

    def test_guest_payload_does_not_expose_user_emails(self):
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_EDITOR
        )
        item = self.make_item(assignee_ids=[self.bob.id])
        link = self.create_guest_link({"role": "viewer"})
        payload = Client().get(
            reverse("api_guest_link", args=[link.json()["guest_link"]["token"]])
        ).json()
        guest_item = payload["lists"][0]["items"][0]

        self.assertNotIn("email", guest_item["creator"])
        self.assertEqual(guest_item["assignees"][0]["name"], "Bob Builder")
        serialized = json.dumps(payload)
        self.assertNotIn("alice@example.com", serialized)
        self.assertNotIn("bob@example.com", serialized)
        self.assertEqual(guest_item["id"], item["id"])

    def test_guest_unlock_rate_key_ignores_forwarded_for(self):
        link = GuestLink.objects.create(
            board=self.board,
            created_by=self.alice,
            role=GuestLink.ROLE_VIEWER,
            password_hash="unused",
        )
        request = RequestFactory().post(
            "/guest/",
            HTTP_X_FORWARDED_FOR="198.51.100.10",
        )
        request.META["REMOTE_ADDR"] = "203.0.113.20"

        self.assertEqual(
            _rate_key(link, request),
            f"guest-link-unlock:{link.id}:203.0.113.20",
        )

    def test_editor_list_scope_items_comments_and_notifications(self):
        BoardMember.objects.create(
            board=self.board, user=self.bob, role=BoardMember.ROLE_EDITOR
        )
        existing = self.make_item(text="Shared card", assignee_ids=[self.bob.id])
        other_item = self.make_item(todo_list=self.other_list, text="Hidden card")
        mail.outbox.clear()
        Notification.objects.all().delete()

        created = self.create_guest_link(
            {"role": "editor", "list_id": str(self.todo_list.id)}
        )
        self.assertEqual(created.status_code, 201)
        link = created.json()["guest_link"]
        token = link["token"]
        public = Client()

        payload = public.get(reverse("api_guest_link", args=[token])).json()
        self.assertEqual(payload["board"]["id"], str(self.board.id))
        self.assertEqual([lst["id"] for lst in payload["lists"]], [str(self.todo_list.id)])
        self.assertEqual([item["text"] for item in payload["lists"][0]["items"]], ["Shared card"])
        self.assertTrue(payload["can_edit"])
        self.assertEqual(payload["target_list_id"], str(self.todo_list.id))

        # Create a card via the guest API.
        new_res = self.post_json(
            public,
            reverse("api_guest_item_create", args=[token]),
            {
                "text": "Guest card",
                "notes": "Added by guest",
                "due_date": "2026-05-01",
                "priority": 1,
                "recurrence": "weekly",
            },
        )
        self.assertEqual(new_res.status_code, 201, new_res.content)
        new_item = new_res.json()["item"]
        self.assertEqual(new_item["text"], "Guest card")
        self.assertEqual(new_item["due_date"], "2026-05-01")
        self.assertEqual(new_item["priority"], 1)
        self.assertEqual(new_item["recurrence"], "weekly")

        # Validation on create.
        self.assertEqual(
            self.post_json(
                public,
                reverse("api_guest_item_create", args=[token]),
                {"text": " "},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.post_json(
                public,
                reverse("api_guest_item_create", args=[token]),
                {"text": "Bad", "due_date": "nope"},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.post_json(
                public,
                reverse("api_guest_item_create", args=[token]),
                {"text": "Bad", "parent_id": "nope"},
            ).status_code,
            400,
        )

        # Update is limited to the shared list.
        update_url = reverse(
            "api_guest_item_update", args=[token, new_item["id"]]
        )
        updated = self.patch_json(
            public,
            update_url,
            {"text": "Guest card updated", "is_done": True, "priority": 3},
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        self.assertTrue(updated.json()["item"]["is_done"])
        self.assertEqual(updated.json()["item"]["text"], "Guest card updated")
        self.assertEqual(
            self.patch_json(public, update_url, {"priority": 99}).status_code, 400
        )
        self.assertEqual(
            self.patch_json(public, update_url, {"is_done": "yes"}).status_code, 400
        )
        self.assertEqual(
            self.patch_json(
                public,
                reverse("api_guest_item_update", args=[token, other_item["id"]]),
                {"text": "Out of scope"},
            ).status_code,
            404,
        )

        # Guest comments show up and notify assignees as anonymous Guest.
        comments_url = reverse("api_guest_item_comments", args=[token, existing["id"]])
        comment_res = self.post_json(
            public, comments_url, {"body": "Guest says hi"}
        )
        self.assertEqual(comment_res.status_code, 201)
        self.assertEqual(comment_res.json()["comment"]["author_name"], "Guest")
        listed = public.get(comments_url)
        self.assertEqual(listed.status_code, 200)
        self.assertTrue(listed.json()["can_comment"])
        self.assertEqual(listed.json()["comments"][0]["body"], "Guest says hi")
        comment = Comment.objects.get(body="Guest says hi")
        self.assertIsNone(comment.author)
        note = Notification.objects.get(recipient=self.bob)
        self.assertEqual(note.kind, Notification.KIND_COMMENT)
        self.assertIsNone(note.actor)
        self.assertEqual([m.to[0] for m in mail.outbox], ["bob@example.com"])
        # Viewer link cannot comment.
        self.assertEqual(
            self.post_json(
                public, comments_url, {"body": "   "}
            ).status_code, 400,
        )
        # Comment on out-of-scope card is 404.
        self.assertEqual(
            public.get(
                reverse("api_guest_item_comments", args=[token, other_item["id"]])
            ).status_code,
            404,
        )

    def test_guest_link_password_rate_limit_and_page(self):
        created = self.create_guest_link(
            {"role": "viewer", "password": "open sesame"}
        )
        link = created.json()["guest_link"]
        token = link["token"]
        template_obj = GuestLink.objects.get(id=link["id"])
        self.assertTrue(template_obj.password_hash)
        self.assertNotEqual(template_obj.password_hash, "open sesame")

        public = Client()
        api_url = reverse("api_guest_link", args=[token])
        locked = public.get(api_url)
        self.assertEqual(locked.status_code, 401)
        self.assertTrue(locked.json()["password_required"])

        with override_settings(GUEST_LINK_RATE_LIMIT=3, GUEST_LINK_RATE_WINDOW=300):
            for _ in range(2):
                wrong = self.post_json(public, api_url, {"password": "wrong"})
                self.assertEqual(wrong.status_code, 403)
                self.assertTrue(wrong.json()["password_required"])
            third = self.post_json(public, api_url, {"password": "wrong"})
            self.assertEqual(third.status_code, 403)
            limited = self.post_json(public, api_url, {"password": "open sesame"})
            self.assertEqual(limited.status_code, 429)
            self.assertTrue(limited.json()["password_required"])

            # A fresh client/IP is unaffected and unlocks with the password.
            fresh = Client(REMOTE_ADDR="10.0.0.9")
            unlocked = self.post_json(
                fresh, api_url, {"password": "open sesame"}
            )
            self.assertEqual(unlocked.status_code, 200, unlocked.content)
            self.assertTrue(unlocked.json()["board"]["name"])
            again = fresh.get(api_url)
            self.assertEqual(again.status_code, 200)

            # Password-protected page shows the unlock form on a fresh
            # client, then shares the session unlock with the API.
            page_client = Client(REMOTE_ADDR="10.0.0.10")
            page_url = reverse("guest_link_page", args=[token])
            page = page_client.get(page_url)
            self.assertEqual(page.status_code, 200)
            self.assertContains(page, "Password required")
            self.assertContains(page, 'name="password"')
            wrong_page = page_client.post(page_url, {"password": "bad"})
            self.assertEqual(wrong_page.status_code, 403)
            good_page = page_client.post(page_url, {"password": "open sesame"})
            self.assertEqual(good_page.status_code, 302)
            opened = page_client.get(page_url)
            self.assertEqual(opened.status_code, 200)
            self.assertContains(opened, 'id="guest-app"')
            self.assertEqual(page_client.get(api_url).status_code, 200)

    def test_guest_link_unavailable_states(self):
        missing = Client().get(reverse("api_guest_link", args=["no-such-token"]))
        self.assertEqual(missing.status_code, 404)

        created = self.create_guest_link({"role": "viewer"}).json()["guest_link"]
        token = created["token"]
        link_obj = GuestLink.objects.get(id=created["id"])

        # Expired.
        GuestLink.objects.filter(id=link_obj.id).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        expired = Client().get(reverse("api_guest_link", args=[token]))
        self.assertEqual(expired.status_code, 410)
        self.assertIn("expired", expired.json()["error"].lower())

        # Restore expiry, then archive the board.
        GuestLink.objects.filter(id=link_obj.id).update(expires_at=None)
        Board.objects.filter(pk=self.board.pk).update(archived_at=timezone.now())
        archived = Client().get(reverse("api_guest_link", args=[token]))
        self.assertEqual(archived.status_code, 410)
        Board.objects.filter(pk=self.board.pk).update(archived_at=None)

        # Delete the targeted list.
        created_list = self.create_guest_link(
            {"role": "viewer", "list_id": str(self.other_list.id)}
        ).json()["guest_link"]
        TodoList.objects.filter(pk=self.other_list.pk).update(deleted_at=timezone.now())
        deleted_list = Client().get(
            reverse("api_guest_link", args=[created_list["token"]])
        )
        self.assertEqual(deleted_list.status_code, 410)

        # Page also returns the error status for missing links.
        page_missing = Client().get(reverse("guest_link_page", args=["no-such-token"]))
        self.assertEqual(page_missing.status_code, 404)

    @override_settings(FEATURE_GUEST_LINKS=False)
    def test_guest_links_feature_flag_off(self):
        self.assertEqual(
            self.client_a.get(
                reverse("api_board_guest_links", args=[self.board.id])
            ).status_code,
            404,
        )
        self.assertEqual(
            Client().get(reverse("api_guest_link", args=["token"])).status_code,
            404,
        )


class WorkspaceInvitationTests(GateTestBase):
    def test_workspace_invitation_acceptance_and_revoke(self):
        from .views import _create_or_refresh_invitation

        invitation = _create_or_refresh_invitation(
            workspace=self.workspace,
            email="bob@example.com",
            role="admin",
            invited_by=self.alice,
        )
        self.assertEqual(invitation.kind, Invitation.KIND_WORKSPACE)
        self.assertIsNone(invitation.board_id)
        self.assertEqual(invitation.workspace_id, self.workspace.id)
        self.assertIn("workspace", str(invitation))

        # Refreshing reuses the pending row rather than duplicating it.
        refreshed = _create_or_refresh_invitation(
            workspace=self.workspace,
            email="bob@example.com",
            role="member",
            invited_by=self.alice,
        )
        self.assertEqual(refreshed.id, invitation.id)
        self.assertEqual(refreshed.role, "member")
        invitation.refresh_from_db()
        self.assertEqual(invitation.role, "member")
        self.assertEqual(
            Invitation.objects.filter(
                workspace=self.workspace, email="bob@example.com", accepted_at__isnull=True
            ).count(),
            1,
        )

        url = reverse("invitation_detail", args=[invitation.token])
        page = self.client_b.get(url)
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "join the workspace")
        self.assertContains(page, self.workspace.name)

        # A different signed-in user cannot accept.
        res = self.client_c.post(url)
        self.assertEqual(res.status_code, 302)
        self.assertFalse(
            WorkspaceMember.objects.filter(
                workspace=self.workspace, user=self.bob
            ).exists()
        )
        # The invited account accepts and gets workspace membership.
        accepted = self.client_b.post(url)
        self.assertEqual(accepted.status_code, 302)
        self.assertEqual(accepted["Location"], reverse("dashboard"))
        membership = WorkspaceMember.objects.get(
            workspace=self.workspace, user=self.bob
        )
        self.assertEqual(membership.role, WorkspaceMember.ROLE_MEMBER)
        invitation.refresh_from_db()
        self.assertIsNotNone(invitation.accepted_at)
        self.assertEqual(invitation.accepted_by_id, self.bob.id)

        # Revoke path: owner can revoke a workspace invitation.
        revoke_invite = _create_or_refresh_invitation(
            workspace=self.workspace,
            email="carol@example.com",
            role="admin",
            invited_by=self.alice,
        )
        revoke_url = reverse("api_invitation_revoke", args=[revoke_invite.id])
        self.assertEqual(self.client_b.delete(revoke_url).status_code, 403)
        self.assertEqual(self.client_a.delete(revoke_url).status_code, 200)
        self.assertFalse(Invitation.objects.filter(id=revoke_invite.id).exists())

    def test_workspace_invitation_string_and_validation(self):
        invitation = Invitation.objects.create(
            workspace=self.workspace,
            email="dave@example.com",
            kind=Invitation.KIND_WORKSPACE,
            role="member",
            invited_by=self.alice,
            expires_at=timezone.now() + timedelta(days=1),
        )
        self.assertIn(self.workspace.name, str(invitation))
