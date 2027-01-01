"""Template context shared across pages."""

from __future__ import annotations

import logging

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
