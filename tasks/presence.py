"""Aggregate presence tracking and public community counters.

Only counts leave this module. Staff accounts, configured demo domains and
inactive users are excluded before anything is counted or stored.
"""

from __future__ import annotations

from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db.models import Q
from django.utils import timezone

from .models import UserPresence

STATS_CACHE_KEY = "astute:public-stats:v1"
LOGIN_STATS_REFRESH_SESSION_KEY = "_astute_login_stats_refresh"


def _excluded_domains():
    return [
        domain.strip().lower()
        for domain in settings.STATS_EXCLUDED_EMAIL_DOMAINS
        if domain.strip()
    ]


def eligible_users():
    """Active, non-staff accounts that are not demo addresses."""
    users = get_user_model().objects.filter(is_active=True, is_staff=False)
    domains = _excluded_domains()
    if domains:
        exclusion = Q()
        for domain in domains:
            exclusion |= Q(email__iendswith=f"@{domain}")
        users = users.exclude(exclusion)
    return users


def is_eligible_user(user):
    if not getattr(user, "is_authenticated", False):
        return False
    if not user.is_active or user.is_staff:
        return False
    email = (user.email or "").lower()
    return not any(email.endswith(f"@{domain}") for domain in _excluded_domains())


def touch_presence(user, now=None):
    """Marks the user active now, writing at most once per throttle window.

    Returns True when a row was created or updated.
    """
    if not is_eligible_user(user):
        return False
    now = now or timezone.now()
    throttle = max(0, int(settings.PRESENCE_THROTTLE_SECONDS))
    cutoff = now - timedelta(seconds=throttle)
    updated = UserPresence.objects.filter(
        user=user, last_seen_at__lt=cutoff
    ).update(last_seen_at=now)
    if updated:
        return True
    created = UserPresence.objects.get_or_create(
        user=user, defaults={"last_seen_at": now}
    )[1]
    return created


def clear_public_stats_cache():
    """Forgets the cached public counter so the next request recomputes it."""
    cache.delete(STATS_CACHE_KEY)


def public_stats():
    """Returns cached {"members": int, "active_now": int} with no identities."""
    cached = cache.get(STATS_CACHE_KEY)
    if cached is not None:
        return cached

    members_query = eligible_users()
    members = members_query.count()
    window_minutes = max(0, int(settings.STATS_ACTIVE_WINDOW_MINUTES))
    cutoff = timezone.now() - timedelta(minutes=window_minutes)
    active_now = UserPresence.objects.filter(
        user__in=members_query.values("pk"),
        last_seen_at__gte=cutoff,
    ).count()

    data = {"members": members, "active_now": min(active_now, members)}
    ttl = max(0, int(settings.STATS_CACHE_TTL))
    if ttl:
        cache.set(STATS_CACHE_KEY, data, ttl)
    return data
