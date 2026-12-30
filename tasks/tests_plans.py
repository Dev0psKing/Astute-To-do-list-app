from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse


class PlansPageTests(TestCase):
    def test_plans_page_is_public_and_marks_checkout_as_preview(self):
        response = self.client.get(reverse("plans"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Preview only.")
        self.assertContains(response, "Pro and donations are not available to purchase yet.")
        self.assertContains(response, "$5")
        self.assertContains(response, "$48 / year")
        self.assertContains(response, "Support Astute")
        self.assertContains(response, "Contribution options are not available yet.")
        self.assertNotContains(response, "Checkout")

    def test_app_upgrade_and_account_links_open_plans_page(self):
        user = get_user_model().objects.create_user(
            username="plans-user",
            email="plans@example.com",
            password="StrongPassword123!",
        )
        self.client.force_login(user)
        plans_href = f'href="{reverse("plans")}"'

        for route in (
            "dashboard",
            "profile_settings",
            "notification_settings",
            "docs_hub",
        ):
            with self.subTest(route=route):
                response = self.client.get(reverse(route))
                self.assertEqual(response.status_code, 200)
                self.assertContains(response, plans_href)
