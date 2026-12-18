"""Private, owner-only analytics computed live from the database.

Nothing here is exposed through a public endpoint. The only view that renders
this data is /insights/, which requires an email in OWNER_EMAILS or a staff
account, and is never cached by the browser or the service worker.
"""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from django.utils import timezone

from .models import (
    Board,
    BoardMember,
    Invitation,
    ListShare,
    TodoItem,
    TodoList,
    UserPresence,
)
from .presence import STATS_CACHE_KEY, public_stats

CATEGORY_ORDER = ("real", "test", "demo", "staff", "inactive")
CATEGORY_META = {
    "real": {
        "label": "Real members",
        "note": "Active, non-staff accounts with a normal inbox. Your true registered users.",
    },
    "test": {
        "label": "Test / QA",
        "note": "Example domains or audit/feat/qa/test-style addresses. Counted publicly unless their domain is excluded.",
    },
    "demo": {
        "label": "Demo / excluded domains",
        "note": "Domains listed in STATS_EXCLUDED_EMAIL_DOMAINS. Hidden from the public counter.",
    },
    "staff": {
        "label": "Staff",
        "note": "is_staff accounts. Hidden from the public counter.",
    },
    "inactive": {
        "label": "Inactive",
        "note": "Deactivated accounts. Hidden from the public counter.",
    },
}

# Local parts created by QA scripts look like audit1797..., feat1797..., qa-12...
_TEST_LOCAL_RE = re.compile(
    r"^(audit|feat|qa|test|playwright|e2e)[-_]?\d", re.IGNORECASE
)
SIGNUP_CHART_DAYS = 14
RECENT_MEMBER_LIMIT = 25
RECENT_TEST_LIMIT = 12


def _clean_domains(value):
    if isinstance(value, str):
        items = value.split(",")
    else:
        items = value or []
    return {str(item).strip().lower() for item in items if str(item).strip()}


def owner_emails():
    return _clean_domains(getattr(settings, "OWNER_EMAILS", []))


def _owner_identifiers(user):
    """Every email address attached to the account, normalized."""
    candidates = [getattr(user, "email", "")]
    email_addresses = getattr(user, "emailaddress_set", None)
    if email_addresses is not None:
        candidates.extend(email_addresses.values_list("email", flat=True))
    return {
        (candidate or "").strip().lower()
        for candidate in candidates
        if (candidate or "").strip()
    }


def is_app_owner(user):
    """True for active staff accounts or emails configured in OWNER_EMAILS.

    Checks both ``User.email`` and any addresses stored by django-allauth so
    an account whose login email lives on ``EmailAddress`` still gets access.
    """
    if not getattr(user, "is_authenticated", False):
        return False
    if not getattr(user, "is_active", False):
        return False
    if getattr(user, "is_staff", False):
        return True
    owners = owner_emails()
    if not owners:
        return False
    if (getattr(user, "email", "") or "").strip().lower() in owners:
        return True
    email_addresses = getattr(user, "emailaddress_set", None)
    if email_addresses is None:
        return False
    return any(
        (address or "").strip().lower() in owners
        for address in email_addresses.values_list("email", flat=True)
    )


def _stats_excluded_domains():
    return _clean_domains(getattr(settings, "STATS_EXCLUDED_EMAIL_DOMAINS", []))


def _analytics_test_domains():
    return _clean_domains(getattr(settings, "ANALYTICS_TEST_EMAIL_DOMAINS", []))


def _split_email(email):
    clean = (email or "").strip().lower()
    if "@" in clean:
        local, domain = clean.rsplit("@", 1)
    else:
        local, domain = clean, ""
    return local, domain


def classify_account(
    email,
    *,
    is_active=True,
    is_staff=False,
    excluded_domains=None,
    test_domains=None,
):
    """Sorts an account into real, test, demo, staff or inactive.

    Order matters: inactive and staff accounts are hidden from the public
    counter no matter what address they use, and excluded demo domains win
    over the test pattern.
    """
    if not is_active:
        return "inactive"
    if is_staff:
        return "staff"
    local, domain = _split_email(email)
    excluded = (
        _stats_excluded_domains()
        if excluded_domains is None
        else _clean_domains(excluded_domains)
    )
    if domain and domain in excluded:
        return "demo"
    test = (
        _analytics_test_domains()
        if test_domains is None
        else _clean_domains(test_domains)
    )
    if (domain and domain in test) or _TEST_LOCAL_RE.match(local):
        return "test"
    return "real"


def build_analytics(now=None):
    """Builds every number rendered by the owner insights page."""
    now = now or timezone.now()
    today = timezone.localtime(now).date()
    excluded = _stats_excluded_domains()
    test_domains = _analytics_test_domains()

    user_rows = list(
        get_user_model()
        .objects.values("id", "email", "is_active", "is_staff", "date_joined")
    )
    presence = dict(UserPresence.objects.values_list("user_id", "last_seen_at"))

    active_window = max(0, int(getattr(settings, "STATS_ACTIVE_WINDOW_MINUTES", 5)))
    activity_cutoffs = {
        "active_now": now - timedelta(minutes=active_window),
        "active_24h": now - timedelta(hours=24),
        "active_7d": now - timedelta(days=7),
        "active_30d": now - timedelta(days=30),
    }
    signup_floors = {
        "new_today": today,
        "new_7d": today - timedelta(days=6),
        "new_30d": today - timedelta(days=29),
    }

    buckets = {
        key: {
            "key": key,
            "label": CATEGORY_META[key]["label"],
            "note": CATEGORY_META[key]["note"],
            "total": 0,
            "counted": 0,
            "active_now": 0,
            "active_24h": 0,
            "active_7d": 0,
            "active_30d": 0,
            "new_today": 0,
            "new_7d": 0,
            "new_30d": 0,
        }
        for key in CATEGORY_ORDER
    }

    chart_start = today - timedelta(days=SIGNUP_CHART_DAYS - 1)
    chart_counts = defaultdict(lambda: {"real": 0, "test": 0})
    real_rows = []
    test_rows = []

    board_counts = {
        row["owner_id"]: row["total"]
        for row in Board.objects.filter(archived_at__isnull=True)
        .values("owner_id")
        .annotate(total=Count("id"))
    }

    for row in user_rows:
        category = classify_account(
            row["email"],
            is_active=row["is_active"],
            is_staff=row["is_staff"],
            excluded_domains=excluded,
            test_domains=test_domains,
        )
        bucket = buckets[category]
        bucket["total"] += 1

        _, domain = _split_email(row["email"])
        counted_public = (
            row["is_active"]
            and not row["is_staff"]
            and (not domain or domain not in excluded)
        )
        if counted_public:
            bucket["counted"] += 1

        if category not in ("real", "test"):
            continue

        last_seen = presence.get(row["id"])
        if last_seen:
            for metric, cutoff in activity_cutoffs.items():
                if last_seen >= cutoff:
                    bucket[metric] += 1

        joined = (
            timezone.localtime(row["date_joined"]).date()
            if row["date_joined"]
            else None
        )
        if joined:
            for metric, floor in signup_floors.items():
                if floor <= joined <= today:
                    bucket[metric] += 1
            if chart_start <= joined <= today:
                chart_counts[joined][category] += 1

        entry = {
            "email": row["email"],
            "joined": row["date_joined"],
            "last_seen": last_seen,
            "boards": board_counts.get(row["id"], 0),
        }
        if category == "real":
            real_rows.append(entry)
        else:
            test_rows.append(entry)

    real_rows.sort(key=lambda item: item["joined"], reverse=True)
    test_rows.sort(key=lambda item: item["joined"], reverse=True)

    real_bucket = buckets["real"]
    test_bucket = buckets["test"]
    live_members = real_bucket["counted"] + test_bucket["counted"]
    real_pct = round(real_bucket["counted"] / live_members * 100, 1) if live_members else 0.0
    test_pct = round(100 - real_pct, 1) if live_members else 0.0

    raw_days = []
    max_day_total = 0
    for offset in range(SIGNUP_CHART_DAYS):
        day = chart_start + timedelta(days=offset)
        counts = chart_counts[day]
        total = counts["real"] + counts["test"]
        max_day_total = max(max_day_total, total)
        raw_days.append((day, counts["real"], counts["test"]))

    scale = max_day_total or 1
    chart_days = []
    for day, real_count, test_count in raw_days:
        chart_days.append(
            {
                "date": day,
                "real": real_count,
                "test": test_count,
                "total": real_count + test_count,
                "real_height": f"{real_count / scale * 100:.1f}",
                "test_height": f"{test_count / scale * 100:.1f}",
                "label": f"{day.day} {day.strftime('%b')}: {real_count} real, {test_count} test/QA",
            }
        )

    public_now = public_stats()
    board_totals = Board.objects.aggregate(
        total=Count("id"),
        archived=Count("id", filter=Q(archived_at__isnull=False)),
    )
    boards_total = board_totals["total"] or 0
    boards_archived = board_totals["archived"] or 0
    active_cards = TodoItem.objects.filter(deleted_at__isnull=True)
    cards_total = active_cards.count()
    cards_done = active_cards.filter(is_done=True).count()

    return {
        "generated_at": now,
        "today": today,
        "real": real_bucket,
        "test": test_bucket,
        "buckets": [buckets[key] for key in CATEGORY_ORDER],
        "total_accounts": len(user_rows),
        "composition": {
            "live_members": live_members,
            "real": real_bucket["counted"],
            "test": test_bucket["counted"],
            "real_pct": f"{real_pct:.1f}",
            "test_pct": f"{test_pct:.1f}",
        },
        "public": {
            "cached_members": int(public_now.get("members", 0)),
            "cached_active_now": int(public_now.get("active_now", 0)),
            "live_members": live_members,
            "live_active_now": real_bucket["active_now"] + test_bucket["active_now"],
            "cache_ttl": max(0, int(getattr(settings, "STATS_CACHE_TTL", 60))),
            "active_window": active_window,
            "cache_key": STATS_CACHE_KEY,
        },
        "signups": {
            "days": chart_days,
            "max": max_day_total,
            "range_start": chart_start,
            "range_end": today,
            "real_total": sum(day["real"] for day in chart_days),
            "test_total": sum(day["test"] for day in chart_days),
        },
        "real_members": {
            "rows": real_rows[:RECENT_MEMBER_LIMIT],
            "total": len(real_rows),
            "limit": RECENT_MEMBER_LIMIT,
        },
        "recent_test_accounts": {
            "rows": test_rows[:RECENT_TEST_LIMIT],
            "total": len(test_rows),
        },
        "content": {
            "boards_total": boards_total,
            "boards_active": boards_total - boards_archived,
            "boards_archived": boards_archived,
            "lists": TodoList.objects.filter(deleted_at__isnull=True).count(),
            "cards_total": cards_total,
            "cards_open": cards_total - cards_done,
            "cards_done": cards_done,
            "cards_overdue": active_cards.filter(
                is_done=False, due_date__lt=today
            ).count(),
            "board_members": BoardMember.objects.count(),
            "list_shares": ListShare.objects.count(),
            "invites_total": Invitation.objects.count(),
            "invites_accepted": Invitation.objects.filter(
                accepted_at__isnull=False
            ).count(),
            "invites_pending": Invitation.objects.filter(
                accepted_at__isnull=True, expires_at__gt=now
            ).count(),
            "invites_expired": Invitation.objects.filter(
                accepted_at__isnull=True, expires_at__lte=now
            ).count(),
        },
        "excluded_domains": sorted(excluded),
        "test_domains": sorted(test_domains),
    }
