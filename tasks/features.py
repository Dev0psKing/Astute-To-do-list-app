"""Environment-driven feature flags for Gates 2-5.

Flags default ON in DEBUG and in the test runner, and OFF in production. Tests
can override any flag with ``@override_settings(FEATURE_COMMENTS=True)``.
"""

from functools import wraps

from django.conf import settings
from django.http import JsonResponse

FEATURE_FLAGS = {
    "comments": "FEATURE_COMMENTS",
    "notifications": "FEATURE_NOTIFICATIONS",
    "audit": "FEATURE_AUDIT",
    "templates": "FEATURE_TEMPLATES",
    "calendar": "FEATURE_CALENDAR",
    "transfer": "FEATURE_TRANSFER",
    "guest_links": "FEATURE_GUEST_LINKS",
    "offline": "FEATURE_OFFLINE",
    "low_data": "FEATURE_LOW_DATA",
    "i18n": "FEATURE_I18N",
}


def is_flag_enabled(setting_name):
    """Reads a flag from Django settings (so override_settings works)."""
    return bool(getattr(settings, setting_name, False))


def feature_enabled(key):
    setting_name = FEATURE_FLAGS.get(key, key)
    return is_flag_enabled(setting_name)


def feature_flags():
    """Dict of short flag name -> bool, exposed to templates."""
    return {key: feature_enabled(key) for key in FEATURE_FLAGS}


def feature_required(setting_name):
    """Returns a 404 JSON response when the flag is off."""

    def decorator(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            if not is_flag_enabled(setting_name):
                return JsonResponse({"error": "Not found."}, status=404)
            return view(request, *args, **kwargs)

        return wrapped

    return decorator
