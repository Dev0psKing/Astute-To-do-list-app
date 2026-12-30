from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from tasks.models import Board, BoardMember, Workspace


User = get_user_model()


class AccountDeletionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="delete-me",
            email="delete-me@example.com",
            password="StrongPassword123!",
        )
        self.collaborator = User.objects.create_user(
            username="collaborator",
            email="collaborator@example.com",
            password="StrongPassword123!",
        )
        self.client.force_login(self.user)

    def test_deletion_page_is_linked_from_settings_and_warns_about_shared_data(self):
        response = self.client.get(reverse("account_delete"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Shared collaborators will lose access")
        self.assertContains(response, "Download your data before deleting")
        self.assertContains(response, reverse("account_delete"))
        self.assertIn("no-store", response.headers["Cache-Control"])

    def test_invalid_confirmation_does_not_delete_account(self):
        response = self.client.post(
            reverse("account_delete"),
            {"email_confirmation": "someone-else@example.com"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(User.objects.filter(pk=self.user.pk).exists())
        self.assertContains(response, "Enter your current email address")

    def test_account_deletion_requires_reauthentication_and_deletes_owned_data(self):
        workspace = Workspace.objects.create(name="Shared workspace", owner=self.user)
        board = Board.objects.create(
            name="Shared board",
            owner=self.user,
            workspace=workspace,
        )
        BoardMember.objects.create(board=board, user=self.collaborator)

        response = self.client.post(
            reverse("account_delete"),
            {"email_confirmation": self.user.email},
        )

        self.assertEqual(response.status_code, 302)
        self.assertIn(reverse("account_reauthenticate"), response["Location"])
        self.assertTrue(User.objects.filter(pk=self.user.pk).exists())

        response = self.client.post(
            response["Location"],
            {"password": "StrongPassword123!"},
        )

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response["Location"], reverse("account_login"))
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())
        self.assertFalse(Workspace.objects.filter(pk=workspace.pk).exists())
        self.assertFalse(Board.objects.filter(pk=board.pk).exists())
        self.assertTrue(User.objects.filter(pk=self.collaborator.pk).exists())

        login_page = self.client.get(reverse("account_login"))
        self.assertContains(login_page, "Your Astute account has been deleted.")
