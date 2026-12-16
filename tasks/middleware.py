"""Small, dependency-free protections that apply to every request."""

from django.conf import settings
from django.core.cache import cache
from django.shortcuts import render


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
        forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
        if forwarded:
            return forwarded.split(",")[0].strip()
        return request.META.get("REMOTE_ADDR", "unknown")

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
