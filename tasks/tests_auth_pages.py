import re
import time

from allauth.account.internal.flows.email_verification_by_code import (
    EMAIL_VERIFICATION_CODE_SESSION_KEY,
)
from allauth.account.models import EmailAddress
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import NoReverseMatch, reverse

User = get_user_model()

CODE_PATTERN = re.compile(r"(?m)^[ \t]*(\d{6})[ \t]*$")


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    SITE_URL="https://astute.example.test",
)
class EmailVerificationCodeFlowTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()

    def signup(self, client=None, email="newmember@example.com"):
        client = client or self.client
        return client.post(
            reverse("account_signup"),
            {
                "name": "New Member",
                "email": email,
                "password1": "NewMemberPass2026!",
                "password2": "NewMemberPass2026!",
            },
        )

    def confirmation_email(self, to_email, subject_piece="Confirm"):
        return next(
            message
            for message in reversed(mail.outbox)
            if message.to == [to_email] and subject_piece in message.subject
        )

    def code_from(self, message):
        match = CODE_PATTERN.search(message.body)
        self.assertIsNotNone(match, message.body)
        return match.group(1)

    def pending_code(self, to_email="newmember@example.com"):
        message = self.confirmation_email(to_email)
        return self.code_from(message), message

    def create_verified_user(self, email, password="StrongPassword123!"):
        user = User.objects.create_user(
            username=email, email=email, password=password
        )
        EmailAddress.objects.create(
            user=user, email=email, primary=True, verified=True
        )
        return user

    def verification_state(self):
        return self.client.session[EMAIL_VERIFICATION_CODE_SESSION_KEY]

    def test_code_verification_settings(self):
        self.assertEqual(settings.ACCOUNT_EMAIL_VERIFICATION, "mandatory")
        self.assertTrue(settings.ACCOUNT_EMAIL_VERIFICATION_BY_CODE_ENABLED)
        self.assertEqual(settings.ACCOUNT_EMAIL_VERIFICATION_BY_CODE_MAX_ATTEMPTS, 3)
        self.assertEqual(
            settings.ACCOUNT_EMAIL_VERIFICATION_BY_CODE_TIMEOUT, 15 * 60
        )
        self.assertEqual(
            settings.ACCOUNT_EMAIL_VERIFICATION_BY_CODE_FORMAT,
            {"numeric": True, "length": 6, "dashed": False},
        )
        self.assertEqual(settings.ACCOUNT_EMAIL_VERIFICATION_SUPPORTS_RESEND, 2)
        self.assertEqual(settings.ACCOUNT_EMAIL_VERIFICATION_SUPPORTS_CHANGE, 2)

    def test_signup_sends_6_digit_code_and_shows_styled_entry_page(self):
        response = self.signup()

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response["Location"], reverse("account_email_verification_sent"))
        user = User.objects.get(email="newmember@example.com")
        self.assertFalse(
            EmailAddress.objects.get(user=user, email=user.email).verified
        )
        self.assertEqual(len(mail.outbox), 2)
        self.assertTrue(
            any("Welcome to Astute" in message.subject for message in mail.outbox)
        )
        code, message = self.pending_code()
        self.assertRegex(code, r"^\d{6}$")
        self.assertIn("Confirm", message.subject)
        self.assertNotIn("/accounts/confirm-email/", message.body)
        self.assertNotIn("http", message.body)

        page = self.client.get(response["Location"])
        self.assertEqual(page.status_code, 200)
        self.assertIn("no-store", page["Cache-Control"])
        self.assertContains(page, 'class="auth-shell"')
        self.assertContains(page, "css/auth.css")
        self.assertContains(page, "Verify your email address")
        self.assertContains(page, "newmember@example.com")
        self.assertContains(page, 'name="code"')
        self.assertContains(page, 'autocomplete="one-time-code"')
        self.assertContains(page, 'inputmode="numeric"')
        self.assertContains(page, 'pattern="[0-9]{6}"')
        self.assertContains(page, "Send a new code")
        self.assertContains(page, "Use a different email address")
        self.assertContains(page, "Cancel and sign in")
        self.assertNotContains(page, "Menu:")

    def test_entering_the_code_verifies_email_and_signs_user_in(self):
        self.signup()
        code, _ = self.pending_code()

        response = self.client.post(
            reverse("account_email_verification_sent"),
            {"action": "verify", "code": code},
        )

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response["Location"], "/")
        user = User.objects.get(email="newmember@example.com")
        self.assertTrue(
            EmailAddress.objects.get(user=user, email=user.email).verified
        )
        self.assertEqual(int(self.client.session["_auth_user_id"]), user.pk)

    def test_wrong_code_shows_error_and_locks_out_after_three_attempts(self):
        self.signup()
        code, _ = self.pending_code()
        wrong = "000000" if code != "000000" else "111111"
        url = reverse("account_email_verification_sent")

        first = self.client.post(url, {"action": "verify", "code": wrong})
        self.assertEqual(first.status_code, 200)
        self.assertContains(first, "Incorrect code")
        self.assertContains(first, 'aria-invalid="true"')

        second = self.client.post(url, {"action": "verify", "code": wrong})
        self.assertEqual(second.status_code, 200)

        third = self.client.post(url, {"action": "verify", "code": wrong})
        self.assertEqual(third.status_code, 302)
        self.assertEqual(third["Location"], reverse("account_login"))
        user = User.objects.get(email="newmember@example.com")
        self.assertFalse(
            EmailAddress.objects.get(user=user, email=user.email).verified
        )
        self.assertNotIn("_auth_user_id", self.client.session)

        login_page = self.client.get(reverse("account_login"))
        self.assertContains(login_page, "Too many failed login attempts")

        retry = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(retry.status_code, 302)
        self.assertEqual(retry["Location"], reverse("account_login"))

    def test_resend_sends_a_new_code_and_respects_the_quota(self):
        self.signup()
        _, first_message = self.pending_code()
        url = reverse("account_email_verification_sent")
        mail.outbox.clear()

        cache.clear()
        resend = self.client.post(url, {"action": "resend"})
        self.assertEqual(resend.status_code, 302)
        self.assertEqual(resend["Location"], url)
        self.assertEqual(len(mail.outbox), 1)
        second_message = mail.outbox[0]
        self.assertEqual(second_message.to, ["newmember@example.com"])
        second_code = self.code_from(second_message)
        self.assertRegex(second_code, r"^\d{6}$")
        self.assertNotEqual(second_code, self.code_from(first_message))

        page = self.client.get(resend["Location"])
        self.assertContains(page, "We sent a verification code to newmember@example.com.")
        self.assertContains(page, "Send a new code")

        cache.clear()
        second_resend = self.client.post(url, {"action": "resend"})
        self.assertEqual(second_resend.status_code, 302)
        self.assertEqual(len(mail.outbox), 2)

        page = self.client.get(url)
        self.assertEqual(page.status_code, 200)
        self.assertNotContains(page, "Send a new code")

        verified = self.client.post(
            url, {"action": "verify", "code": self.code_from(mail.outbox[-1])}
        )
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")

    def test_unverified_login_sends_code_and_valid_code_completes_login(self):
        user = User.objects.create_user(
            username="unverified@example.com",
            email="unverified@example.com",
            password="StrongPassword123!",
        )
        EmailAddress.objects.create(
            user=user,
            email="unverified@example.com",
            primary=True,
            verified=False,
        )

        response = self.client.post(
            reverse("account_login"),
            {"login": "unverified@example.com", "password": "StrongPassword123!"},
        )

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response["Location"], reverse("account_email_verification_sent"))
        self.assertNotIn("_auth_user_id", self.client.session)
        self.assertEqual(len(mail.outbox), 1)
        code = self.code_from(mail.outbox[0])

        page = self.client.get(response["Location"])
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, 'class="auth-shell"')
        self.assertContains(page, "Verify your email address")
        self.assertContains(page, "unverified@example.com")

        verified = self.client.post(
            reverse("account_email_verification_sent"),
            {"action": "verify", "code": code},
        )
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")
        self.assertTrue(
            EmailAddress.objects.get(user=user, email=user.email).verified
        )
        self.assertEqual(int(self.client.session["_auth_user_id"]), user.pk)

    def test_change_email_sends_new_code_to_the_new_address(self):
        self.signup()
        url = reverse("account_email_verification_sent")
        mail.outbox.clear()

        changed = self.client.post(
            url, {"action": "change", "email": "changed@example.com"}
        )

        self.assertEqual(changed.status_code, 302)
        self.assertEqual(changed["Location"], url)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["changed@example.com"])
        code = self.code_from(message)
        user = User.objects.get(email="changed@example.com")
        self.assertFalse(
            EmailAddress.objects.get(
                user=user, email="changed@example.com"
            ).verified
        )

        page = self.client.get(url)
        self.assertContains(page, "changed@example.com")
        verified = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")
        self.assertTrue(
            EmailAddress.objects.get(
                user=user, email="changed@example.com"
            ).verified
        )

    def test_confirm_page_without_pending_verification_redirects_to_login(self):
        response = self.client.get(reverse("account_email_verification_sent"))

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response["Location"], reverse("account_login"))

    def test_link_confirmation_route_is_not_mounted_in_code_mode(self):
        with self.assertRaises(NoReverseMatch):
            reverse("account_confirm_email", args=["some-key"])
        response = self.client.get("/accounts/confirm-email/some-key/")
        self.assertNotEqual(response.status_code, 200)

    def test_wrong_code_is_not_reflected_and_correct_code_still_works(self):
        self.signup()
        code, _ = self.pending_code()
        wrong = "999999" if code != "999999" else "888888"
        url = reverse("account_email_verification_sent")

        failed = self.client.post(url, {"action": "verify", "code": wrong})
        self.assertEqual(failed.status_code, 200)
        self.assertContains(failed, "Incorrect code")
        html = failed.content.decode()
        input_tag = re.search(r'<input[^>]*name="code"[^>]*>', html)
        self.assertIsNotNone(input_tag, html)
        self.assertNotIn("value=", input_tag.group(0))
        self.assertNotRegex(html, rf'value=["\']{wrong}["\']')

        verified = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")
        user = User.objects.get(email="newmember@example.com")
        self.assertTrue(
            EmailAddress.objects.get(user=user, email=user.email).verified
        )

    def test_change_form_rejects_same_email_case_insensitively_without_quota_use(
        self,
    ):
        self.signup()
        code, _ = self.pending_code()
        url = reverse("account_email_verification_sent")
        mail.outbox.clear()

        invalid = self.client.post(
            url, {"action": "change", "email": "NewMember@Example.COM"}
        )
        self.assertEqual(invalid.status_code, 200)
        self.assertContains(
            invalid, "The new value must be different from the current one."
        )
        self.assertContains(invalid, "newmember@example.com")
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.verification_state()["email"], "newmember@example.com")
        self.assertEqual(self.verification_state()["change_count"], 0)
        self.assertEqual(self.verification_state()["code"], code)

        malformed = self.client.post(
            url, {"action": "change", "email": "not-an-email"}
        )
        self.assertEqual(malformed.status_code, 200)
        self.assertContains(malformed, "Enter a valid email address.")
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.verification_state()["change_count"], 0)

        verified = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")

    def test_change_quota_exhaustion_hides_form_and_preserves_last_code(self):
        self.signup()
        url = reverse("account_email_verification_sent")
        mail.outbox.clear()

        first = self.client.post(url, {"action": "change", "email": "first@example.com"})
        self.assertEqual(first.status_code, 302)
        self.assertEqual(first["Location"], url)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["first@example.com"])

        mail.outbox.clear()
        second = self.client.post(
            url, {"action": "change", "email": "second@example.com"}
        )
        self.assertEqual(second.status_code, 302)
        self.assertEqual(second["Location"], url)
        self.assertEqual(len(mail.outbox), 1)
        second_code = self.code_from(mail.outbox[0])
        self.assertEqual(self.verification_state()["email"], "second@example.com")
        self.assertEqual(self.verification_state()["change_count"], 2)
        self.assertEqual(self.verification_state()["code"], second_code)

        page = self.client.get(url)
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "second@example.com")
        self.assertNotContains(page, "Use a different email address")
        self.assertNotContains(page, 'value="change"')

        mail.outbox.clear()
        stale = self.client.post(
            url, {"action": "change", "email": "third@example.com"}
        )
        self.assertEqual(stale.status_code, 200)
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.verification_state()["email"], "second@example.com")
        self.assertEqual(self.verification_state()["failed_attempts"], 1)
        self.assertFalse(
            User.objects.filter(email="third@example.com").exists()
        )

        verified = self.client.post(url, {"action": "verify", "code": second_code})
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")
        user = User.objects.get(email="second@example.com")
        self.assertTrue(
            EmailAddress.objects.get(user=user, email="second@example.com").verified
        )

    def test_resend_rate_limit_returns_styled_429_and_keeps_pending_code(self):
        self.signup()
        code, _ = self.pending_code()
        url = reverse("account_email_verification_sent")
        mail.outbox.clear()

        response = self.client.post(url, {"action": "resend"})

        self.assertEqual(response.status_code, 429)
        self.assertContains(response, 'class="auth-shell"', status_code=429)
        self.assertContains(response, "Too many requests", status_code=429)
        self.assertContains(response, "css/auth.css", status_code=429)
        self.assertNotContains(
            response, "newmember@example.com", status_code=429
        )
        self.assertIn("no-store", response["Cache-Control"])
        self.assertEqual(len(mail.outbox), 0)
        state = self.verification_state()
        self.assertEqual(state["code"], code)
        self.assertEqual(state["resend_count"], 0)

        verified = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")

    def expire_pending_process(self):
        state = self.verification_state().copy()
        state["at"] = (
            time.time() - settings.ACCOUNT_EMAIL_VERIFICATION_BY_CODE_TIMEOUT - 5
        )
        session = self.client.session
        session[EMAIL_VERIFICATION_CODE_SESSION_KEY] = state
        session.save()

    def test_expired_code_is_rejected_and_process_is_cleared(self):
        self.signup()
        code, _ = self.pending_code()
        url = reverse("account_email_verification_sent")
        self.expire_pending_process()

        response = self.client.post(url, {"action": "verify", "code": code})

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response["Location"], reverse("account_login"))
        self.assertNotIn(EMAIL_VERIFICATION_CODE_SESSION_KEY, self.client.session)
        self.assertNotIn("_auth_user_id", self.client.session)
        user = User.objects.get(email="newmember@example.com")
        self.assertFalse(
            EmailAddress.objects.get(user=user, email=user.email).verified
        )

    def test_expired_process_is_rejected_on_get_and_cleared(self):
        self.signup()
        code, _ = self.pending_code()
        url = reverse("account_email_verification_sent")
        self.expire_pending_process()

        response = self.client.get(url)

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response["Location"], reverse("account_login"))
        self.assertNotIn(EMAIL_VERIFICATION_CODE_SESSION_KEY, self.client.session)
        self.assertNotIn("account_login", self.client.session)
        retry = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(retry.status_code, 302)
        self.assertEqual(retry["Location"], reverse("account_login"))
        user = User.objects.get(email="newmember@example.com")
        self.assertFalse(
            EmailAddress.objects.get(user=user, email=user.email).verified
        )

    def test_cancel_clears_pending_code_and_returns_to_sign_in(self):
        self.signup()
        code, _ = self.pending_code()
        url = reverse("account_email_verification_sent")
        page = self.client.get(url)
        self.assertContains(page, 'name="action" value="cancel"')
        self.assertNotContains(page, reverse("account_logout"))

        cancelled = self.client.post(url, {"action": "cancel"})

        self.assertEqual(cancelled.status_code, 302)
        self.assertEqual(cancelled["Location"], reverse("account_login"))
        self.assertNotIn(EMAIL_VERIFICATION_CODE_SESSION_KEY, self.client.session)
        self.assertNotIn("account_login", self.client.session)
        self.assertNotIn("_auth_user_id", self.client.session)
        retry = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(retry.status_code, 302)
        self.assertEqual(retry["Location"], reverse("account_login"))
        user = User.objects.get(email="newmember@example.com")
        self.assertFalse(
            EmailAddress.objects.get(user=user, email=user.email).verified
        )

    def test_stale_verification_state_is_not_exposed_after_switching_accounts(self):
        self.signup()
        code, _ = self.pending_code()
        url = reverse("account_email_verification_sent")
        logged_out = self.client.post(
            reverse("account_logout"), {"next": reverse("account_login")}
        )
        self.assertEqual(logged_out.status_code, 302)
        self.assertIn(EMAIL_VERIFICATION_CODE_SESSION_KEY, self.client.session)

        other = self.create_verified_user("other@example.com")
        login = self.client.post(
            reverse("account_login"),
            {"login": "other@example.com", "password": "StrongPassword123!"},
        )
        self.assertEqual(login.status_code, 302)
        self.assertEqual(login["Location"], "/")
        mail.outbox.clear()

        page = self.client.get(url)

        self.assertEqual(page.status_code, 302)
        self.assertEqual(page["Location"], reverse("account_email"))
        self.assertNotIn(EMAIL_VERIFICATION_CODE_SESSION_KEY, self.client.session)
        self.assertEqual(int(self.client.session["_auth_user_id"]), other.pk)
        self.assertEqual(len(mail.outbox), 0)

        attempt = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(attempt.status_code, 302)
        self.assertEqual(attempt["Location"], reverse("account_email"))
        first = User.objects.get(email="newmember@example.com")
        self.assertFalse(
            EmailAddress.objects.get(user=first, email=first.email).verified
        )

    def test_used_code_cannot_be_replayed_after_verification(self):
        self.signup()
        code, _ = self.pending_code()
        url = reverse("account_email_verification_sent")

        verified = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")
        self.assertNotIn(EMAIL_VERIFICATION_CODE_SESSION_KEY, self.client.session)

        replay_get = self.client.get(url)
        self.assertEqual(replay_get.status_code, 302)
        self.assertEqual(replay_get["Location"], reverse("account_email"))

        replay_post = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(replay_post.status_code, 302)
        self.assertEqual(replay_post["Location"], reverse("account_email"))
        self.assertIn("_auth_user_id", self.client.session)

    def test_old_code_is_rejected_after_resend_and_new_code_works(self):
        self.signup()
        first_code, _ = self.pending_code()
        url = reverse("account_email_verification_sent")
        cache.clear()
        mail.outbox.clear()

        resent = self.client.post(url, {"action": "resend"})
        self.assertEqual(resent.status_code, 302)
        self.assertEqual(resent["Location"], url)
        self.assertEqual(len(mail.outbox), 1)
        new_code = self.code_from(mail.outbox[0])
        self.assertEqual(self.verification_state()["code"], new_code)

        stale = self.client.post(url, {"action": "verify", "code": first_code})
        if first_code != new_code:
            self.assertEqual(stale.status_code, 200)
            self.assertContains(stale, "Incorrect code")
            user = User.objects.get(email="newmember@example.com")
            self.assertFalse(
                EmailAddress.objects.get(user=user, email=user.email).verified
            )

        verified = self.client.post(url, {"action": "verify", "code": new_code})
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")

    def test_logged_in_add_email_verifies_new_address(self):
        user = self.create_verified_user("owner@example.com")
        login = self.client.post(
            reverse("account_login"),
            {"login": "owner@example.com", "password": "StrongPassword123!"},
        )
        self.assertEqual(login.status_code, 302)
        self.assertEqual(login["Location"], "/")
        mail.outbox.clear()

        added = self.client.post(
            reverse("account_email"),
            {"action_add": "1", "email": "alias@example.com"},
        )
        self.assertEqual(added.status_code, 302)
        url = reverse("account_email_verification_sent")
        self.assertEqual(added["Location"], url)
        message = self.confirmation_email("alias@example.com")
        self.assertEqual(message.to, ["alias@example.com"])
        code = self.code_from(message)

        page = self.client.get(url)
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "alias@example.com")
        self.assertContains(page, "Cancel")
        self.assertContains(page, reverse("account_email"))
        self.assertNotContains(page, "Cancel and sign in")
        self.assertNotContains(page, "Use a different email address")
        self.assertContains(page, "Send a new code")

        verified = self.client.post(url, {"action": "verify", "code": code})
        self.assertEqual(verified.status_code, 302)
        self.assertEqual(verified["Location"], "/")
        new_address = EmailAddress.objects.get(
            user=user, email="alias@example.com"
        )
        self.assertTrue(new_address.verified)
        self.assertFalse(new_address.primary)
        old_address = EmailAddress.objects.get(
            user=user, email="owner@example.com"
        )
        self.assertTrue(old_address.verified)
        self.assertTrue(old_address.primary)
        user.refresh_from_db()
        self.assertEqual(user.email, "owner@example.com")
        self.assertEqual(int(self.client.session["_auth_user_id"]), user.pk)

        settings_page = self.client.get(reverse("account_email"))
        self.assertContains(settings_page, "Send verification code")
        self.assertContains(settings_page, "6-digit verification code")
        self.assertContains(settings_page, "alias@example.com")

    def test_duplicate_signup_is_enumeration_safe_and_cannot_verify_existing_email(
        self,
    ):
        existing = self.create_verified_user("existing@example.com")

        response = self.signup(email="existing@example.com")

        self.assertEqual(response.status_code, 302)
        self.assertEqual(
            response["Location"], reverse("account_email_verification_sent")
        )
        self.assertEqual(
            User.objects.filter(email="existing@example.com").count(), 1
        )
        self.assertTrue(
            EmailAddress.objects.get(
                user=existing, email="existing@example.com"
            ).verified
        )
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["existing@example.com"])
        self.assertIn("already exists", message.subject.lower())
        self.assertNotIn("verification code", message.body.lower())

        page = self.client.get(response["Location"])
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, 'class="auth-shell"')
        self.assertContains(page, "existing@example.com")
        self.assertNotContains(page, "already exists")

        state = self.verification_state().copy()
        self.assertNotIn("user_id", state)
        attempt = self.client.post(
            reverse("account_email_verification_sent"),
            {"action": "verify", "code": state["code"]},
        )
        self.assertEqual(attempt.status_code, 200)
        self.assertContains(
            attempt, "A user is already registered with this email address."
        )
        self.assertNotIn("_auth_user_id", self.client.session)
        self.assertEqual(
            User.objects.filter(email="existing@example.com").count(), 1
        )
        self.assertTrue(
            EmailAddress.objects.get(
                user=existing, email="existing@example.com"
            ).verified
        )
        self.assertEqual(self.verification_state()["failed_attempts"], 1)

    def test_change_to_existing_account_is_enumeration_safe_and_cannot_verify(
        self,
    ):
        existing = self.create_verified_user("taken@example.com")
        self.signup()
        url = reverse("account_email_verification_sent")
        new_user = User.objects.get(email="newmember@example.com")
        mail.outbox.clear()

        changed = self.client.post(
            url, {"action": "change", "email": "Taken@Example.com"}
        )

        self.assertEqual(changed.status_code, 302)
        self.assertEqual(changed["Location"], url)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["taken@example.com"])
        self.assertIn("already exists", message.subject.lower())
        self.assertNotIn("verification code", message.body.lower())
        state = self.verification_state()
        self.assertEqual(state["email"], "taken@example.com")
        self.assertTrue(state["account_already_exists"])
        self.assertEqual(state["change_count"], 1)

        page = self.client.get(url)
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "taken@example.com")
        self.assertContains(
            page, "We sent a verification code to taken@example.com."
        )
        self.assertNotContains(page, "already exists")

        attempt = self.client.post(
            url, {"action": "verify", "code": state["code"]}
        )
        self.assertEqual(attempt.status_code, 200)
        self.assertContains(
            attempt, "A user is already registered with this email address."
        )
        self.assertNotIn("_auth_user_id", self.client.session)
        new_user.refresh_from_db()
        self.assertEqual(new_user.email, "newmember@example.com")
        self.assertFalse(
            EmailAddress.objects.get(
                user=new_user, email="newmember@example.com"
            ).verified
        )
        self.assertFalse(
            EmailAddress.objects.filter(user=new_user, email="taken@example.com").exists()
        )
        self.assertEqual(
            EmailAddress.objects.filter(email="taken@example.com").count(), 1
        )
        self.assertTrue(
            EmailAddress.objects.get(
                user=existing, email="taken@example.com"
            ).verified
        )

    def test_user_facing_docs_describe_code_verification(self):
        docs = self.client.get(reverse("docs_hub"))
        self.assertEqual(docs.status_code, 200)
        self.assertContains(
            docs, "6-digit code sent to their inbox"
        )
        self.assertContains(docs, "expires in 15 minutes")
        self.assertNotContains(docs, "confirmation link")
        self.assertNotContains(docs, "verification link")
