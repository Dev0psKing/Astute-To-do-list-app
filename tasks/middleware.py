"""Small, dependency-free protections that apply to every request."""

import logging
import secrets
import time

from django.conf import settings
from django.core.cache import cache
from django.db import DatabaseError
from django.shortcuts import render

from .notifications import DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE
from .presence import touch_presence

logger = logging.getLogger(__name__)
PRESENCE_SESSION_KEY = "_astute_presence_at"
LANGUAGE_SESSION_KEY = "_astute_language"


def trusted_client_ip(request):
    """Return the connection peer IP; forwarded headers are client-controlled."""
    return request.META.get("REMOTE_ADDR") or "unknown"


class LoginRateLimitMiddleware:
    """
    Throttles failed password attempts to slow down credential stuffing.

    A successful login clears the counter; a failed attempt increments it. Once
    the limit is reached the login view is never called, so no password is even
    checked until the window expires. Backed by Django's cache, so a shared
    cache (Redis/Memcached) can be configured later without changing this code.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    @staticmethod
    def _client_ip(request):
        return trusted_client_ip(request)

    def __call__(self, request):
        if request.method != "POST" or request.path != "/accounts/login/":
            return self.get_response(request)

        key = f"login-throttle:{self._client_ip(request)}"
        limit = getattr(settings, "LOGIN_RATE_LIMIT", 10)
        window = getattr(settings, "LOGIN_RATE_WINDOW", 300)

        if cache.get(key, 0) >= limit:
            return render(request, "tasks/rate_limited.html", status=429)

        response = self.get_response(request)

        # 302 means the credentials were accepted (redirect to the dashboard or
        # to the MFA step). Only failures should count against the visitor.
        if response.status_code in (301, 302):
            cache.delete(key)
        else:
            cache.set(key, cache.get(key, 0) + 1, window)
        return response


class PresenceMiddleware:
    """Issues the long-lived device cookie and records aggregate presence.

    The cookie is created before the view runs so a login request can hash the
    same value the browser receives. Presence writes are throttled in the
    database, keeping request cost to one light query at most.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        issue_cookie = False
        if not request.COOKIES.get(DEVICE_COOKIE):
            request._astute_device_token = secrets.token_urlsafe(24)
            issue_cookie = True

        user = getattr(request, "user", None)
        if user is not None and user.is_authenticated:
            self._maybe_touch_presence(request, user)

        response = self.get_response(request)

        if issue_cookie and getattr(request, "_astute_device_token", None):
            response.set_cookie(
                DEVICE_COOKIE,
                request._astute_device_token,
                max_age=DEVICE_COOKIE_MAX_AGE,
                path="/",
                httponly=True,
                samesite="Lax",
                secure=request.is_secure(),
            )
        return response

    @staticmethod
    def _maybe_touch_presence(request, user):
        """Throttles presence writes in the session before hitting the database.

        The session is already loaded for authenticated requests, so checking
        the last heartbeat there costs no extra query. Without this every API
        poll ran a presence UPDATE/SELECT even inside the throttle window.
        """
        throttle = max(0, int(getattr(settings, "PRESENCE_THROTTLE_SECONDS", 60)))
        session = getattr(request, "session", None)
        now = time.time()
        if session is not None and throttle:
            last = session.get(PRESENCE_SESSION_KEY)
            if isinstance(last, (int, float)) and now - last < throttle:
                return
        try:
            touch_presence(user)
        except DatabaseError:
            logger.exception("Could not record presence for user %s", user.pk)
            return
        if session is not None and throttle:
            session[PRESENCE_SESSION_KEY] = now


class UserLanguageMiddleware:
    """Activates the signed-in user's saved language preference."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if not getattr(settings, "FEATURE_I18N", True):
            return self.get_response(request)
        user = getattr(request, "user", None)
        if user is not None and user.is_authenticated:
            session = getattr(request, "session", None)
            # JSON endpoints never render translated templates, so their
            # per-request lookups can reuse the session value written on page
            # loads and preference saves. HTML pages always read fresh rows so
            # a language change in one session applies to the next page load
            # everywhere.
            use_session_cache = bool(
                session is not None and request.path.startswith("/api/")
            )
            language = (
                session.get(LANGUAGE_SESSION_KEY)
                if use_session_cache
                else None
            )
            if language is None:
                try:
                    from .models import UserPreference

                    preference = (
                        UserPreference.objects.filter(user=user)
                        .only("language")
                        .first()
                    )
                except Exception:
                    preference = None
                language = preference.language if preference is not None else ""
            if session is not None and session.get(LANGUAGE_SESSION_KEY) != language:
                session[LANGUAGE_SESSION_KEY] = language
            if language:
                from django.utils import translation

                allowed = {code for code, _ in settings.LANGUAGES}
                if language in allowed:
                    translation.activate(language)
                    request.LANGUAGE_CODE = language
        return self.get_response(request)
