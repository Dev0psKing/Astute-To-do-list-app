from allauth.account.models import EmailAddress
from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from django.urls import reverse

from .models import Board, TodoItem, TodoList, UserOnboarding
from .onboarding import (
    STARTER_BOARD_NAME,
    onboarding_state_for,
    provision_new_user,
)

User = get_user_model()


class OnboardingProvisioningTests(TestCase):
    def setUp(self):
        cache.clear()

    def signup(self, email="newmember@example.com"):
        return self.client.post(
            reverse("account_signup"),
            {
                "name": "New Member",
                "email": email,
                "password1": "NewMemberPass2026!",
                "password2": "NewMemberPass2026!",
            },
        )

    def create_existing_user(self, email="existing@example.com"):
        user = User.objects.create_user(
            username=email, email=email, password="StrongPassword123!"
        )
        EmailAddress.objects.create(
            user=user, email=email, primary=True, verified=True
        )
        return user

    def test_new_signup_gets_starter_board_and_unfinished_tour(self):
        response = self.signup()

        self.assertEqual(response.status_code, 302)
        user = User.objects.get(email="newmember@example.com")
        onboarding = UserOnboarding.objects.get(user=user)
        self.assertTrue(onboarding.starter_board_created)
        self.assertFalse(onboarding.tour_completed)

        boards = list(Board.objects.filter(owner=user))
        self.assertEqual(len(boards), 1)
        board = boards[0]
        self.assertEqual(board.name, STARTER_BOARD_NAME)
        self.assertIsNotNone(board.workspace)
        self.assertEqual(
            list(
                TodoList.objects.filter(board=board)
                .order_by("created_at")
                .values_list("title", flat=True)
            ),
            ["To do", "Doing", "Done"],
        )

        cards = list(
            TodoItem.objects.filter(todo_list__board=board)
            .order_by("todo_list__title", "position")
            .values_list("todo_list__title", "text", "position")
        )
        self.assertIn(("To do", "Tap me to edit", 0), cards)
        self.assertIn(("To do", "Move me to Done", 1), cards)
        self.assertEqual(len(cards), 3)

    def test_duplicate_signup_does_not_provision_again(self):
        self.signup()
        cache.clear()
        self.signup()

        user = User.objects.get(email="newmember@example.com")
        self.assertEqual(Board.objects.filter(owner=user).count(), 1)
        self.assertEqual(UserOnboarding.objects.filter(user=user).count(), 1)

    def test_provision_is_idempotent_and_keeps_existing_boards_untouched(self):
        user = self.create_existing_user()
        existing = Board.objects.create(name="My real board", owner=user)

        first = provision_new_user(user)
        second = provision_new_user(user)

        self.assertTrue(first.starter_board_created)
        self.assertTrue(second.starter_board_created)
        self.assertEqual(
            list(Board.objects.filter(owner=user).values_list("id", flat=True)),
            [existing.id],
        )
        self.assertFalse(UserOnboarding.objects.get(user=user).tour_completed)

    def test_existing_user_without_row_gets_tour_without_sample_board(self):
        user = self.create_existing_user()
        existing = Board.objects.create(name="My real board", owner=user)

        state = onboarding_state_for(user)

        self.assertEqual(
            state, {"starter_board_created": True, "tour_completed": False}
        )
        self.assertFalse(UserOnboarding.objects.filter(user=user).exists())
        self.assertEqual(
            list(Board.objects.filter(owner=user).values_list("id", flat=True)),
            [existing.id],
        )

    def test_migration_backfill_shows_tour_without_touching_boards(self):
        user = self.create_existing_user()
        board = Board.objects.create(name="Before upgrade", owner=user)
        migration = __import__(
            "tasks.migrations.0022_useronboarding", fromlist=["mark_existing_users_onboarded"]
        )

        migration.mark_existing_users_onboarded(django_apps, None)

        onboarding = UserOnboarding.objects.get(user=user)
        self.assertTrue(onboarding.starter_board_created)
        self.assertFalse(onboarding.tour_completed)
        self.assertEqual(
            list(Board.objects.filter(owner=user).values_list("id", flat=True)),
            [board.id],
        )

    def test_dashboard_context_exposes_onboarding_state(self):
        user = self.create_existing_user()
        self.client.force_login(user)

        response = self.client.get(reverse("dashboard"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.context["onboarding"],
            {"starter_board_created": True, "tour_completed": False},
        )
        content = response.content.decode()
        self.assertIn('data-onboarding-show-tour="1"', content)
        self.assertIn('id="onboarding-tour-btn"', content)
        self.assertIn('id="install-guide-btn"', content)
        self.assertIn('id="install-modal"', content)
        self.assertIn('data-tour-step="board"', content)
        self.assertIn('data-tour-step="add-task"', content)
        self.assertIn("css/onboarding.css", content)

    def test_new_user_dashboard_shows_tour_flag(self):
        self.signup()
        user = User.objects.get(email="newmember@example.com")
        self.client.force_login(user)
        response = self.client.get(reverse("dashboard"))

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.context["onboarding"]["starter_board_created"])
        self.assertFalse(response.context["onboarding"]["tour_completed"])
        self.assertIn(
            'data-onboarding-show-tour="1"',
            response.content.decode(),
        )

    def test_onboarding_api_round_trip_and_validation(self):
        user = self.create_existing_user()
        self.client.force_login(user)
        url = reverse("api_my_onboarding")

        initial = self.client.get(url)
        self.assertEqual(initial.status_code, 200)
        self.assertEqual(
            initial.json(),
            {
                "onboarding": {
                    "starter_board_created": True,
                    "tour_completed": False,
                },
                "show_tour": True,
            },
        )

        missing = self.client.patch(
            url, data="{}", content_type="application/json"
        )
        self.assertEqual(missing.status_code, 400)

        wrong_type = self.client.patch(
            url,
            data='{"tour_completed": "yes"}',
            content_type="application/json",
        )
        self.assertEqual(wrong_type.status_code, 400)

        updated = self.client.patch(
            url,
            data='{"tour_completed": false}',
            content_type="application/json",
        )
        self.assertEqual(updated.status_code, 200)
        self.assertTrue(updated.json()["show_tour"])
        onboarding = UserOnboarding.objects.get(user=user)
        self.assertTrue(onboarding.starter_board_created)
        self.assertFalse(onboarding.tour_completed)
        self.assertFalse(Board.objects.filter(owner=user).exists())

        completed = self.client.patch(
            url,
            data='{"tour_completed": true}',
            content_type="application/json",
        )
        self.assertEqual(completed.status_code, 200)
        self.assertFalse(completed.json()["show_tour"])

    def test_onboarding_api_requires_login(self):
        response = self.client.get(reverse("api_my_onboarding"))

        self.assertEqual(response.status_code, 302)
        self.assertIn("/accounts/login/", response["Location"])
