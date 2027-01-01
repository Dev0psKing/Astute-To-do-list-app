"""Template context shared across pages."""

from __future__ import annotations

import logging

from django.conf import settings
from django.templatetags.static import static

from .languages import current_language_code, language_options
from .presence import public_stats

logger = logging.getLogger(__name__)

AUTH_PATH_PREFIX = "/accounts/"


def community_stats(request):
    """Adds aggregate member and online counts to signed-out auth pages.

    Only counts are exposed, never identities. Signed-in pages load the same
    numbers from the existing stats API (and the post-login notice is queued
    separately by the login signal).
    """
    user = getattr(request, "user", None)
    if getattr(user, "is_authenticated", False):
        return {}
    path = getattr(request, "path", "") or ""
    if not path.startswith(AUTH_PATH_PREFIX):
        return {}
    try:
        stats = public_stats()
    except Exception:
        logger.exception("Could not load community stats for an auth page")
        return {}
    return {"community_stats": stats}


def auth_language_selector(request):
    """Adds the language menu options to every auth page when i18n is on."""
    if not getattr(settings, "FEATURE_I18N", True):
        return {}
    path = getattr(request, "path", "") or ""
    if not path.startswith(AUTH_PATH_PREFIX):
        return {}
    current_code = current_language_code()
    languages = []
    current = None
    for option in language_options():
        item = {
            **option,
            "flag_url": static(option["flag"]),
            "current": option["code"] == current_code,
        }
        languages.append(item)
        if item["current"]:
            current = item
    if len(languages) < 2:
        return {}
    if current is None:
        languages[0]["current"] = True
        current = languages[0]
    return {
        "auth_languages": languages,
        "auth_current_language": current,
    }
