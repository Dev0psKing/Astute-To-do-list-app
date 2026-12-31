"""Plan entitlements, limits, and retention rules."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.http import JsonResponse
from django.utils import timezone

from .models import PlanEntitlement, UserPreference

STANDARD = PlanEntitlement.PLAN_STANDARD
PRO = PlanEntitlement.PLAN_PRO

STANDARD_LIMITS = {
    "boards": 10,
    "collaborators_per_board": 3,
    "single_list_shares": 3,
    "viewer_guest_links_per_board": 2,
    "workspaces": 1,
    "saved_templates": 3,
}
PRO_TRASH_RETENTION_DAYS = (30, 60, 90, 180)


def plan_for(user):
    if not getattr(user, "is_authenticated", False):
        return STANDARD
    return (
        PlanEntitlement.objects.filter(user_id=user.pk)
        .values_list("plan", flat=True)
        .first()
        or STANDARD
    )


def is_pro(user):
    return plan_for(user) == PRO


def lock_plan_owner(user):
    """Serialize quota checks for a user inside an atomic transaction."""
    return get_user_model().objects.select_for_update().get(pk=user.pk)


def plan_limit(user, resource):
    if is_pro(user):
        return None
    return STANDARD_LIMITS[resource]


def exceeds_limit(user, resource, current, adding=1):
    limit = plan_limit(user, resource)
    return limit is not None and current + adding > limit


def pro_required(message):
    return JsonResponse(
        {
            "error": message,
            "code": "pro_required",
            "upgrade_url": "/plans/",
        },
        status=403,
    )


def limit_reached(resource, message):
    return JsonResponse(
        {
            "error": message,
            "code": "plan_limit",
            "limit": STANDARD_LIMITS[resource],
            "resource": resource,
            "upgrade_url": "/plans/",
        },
        status=403,
    )


def effective_trash_retention_days(owner, preference=None):
    if not is_pro(owner):
        return 14
    if preference is None:
        days = UserPreference.objects.filter(user_id=owner.pk).values_list(
            "trash_retention_days", flat=True
        ).first()
    else:
        days = preference.trash_retention_days
    return days if days in PRO_TRASH_RETENTION_DAYS else 30


def trash_purge_after(owner, deleted_at=None):
    deleted_at = deleted_at or timezone.now()
    days = effective_trash_retention_days(owner)
    return deleted_at + timedelta(days=days)


def activity_purge_after(owner, created_at=None):
    created_at = created_at or timezone.now()
    retention_days = 365 if is_pro(owner) else 30
    return created_at + timedelta(days=retention_days)


def plan_summary(user, preference=None):
    pro = is_pro(user)
    return {
        "code": PRO if pro else STANDARD,
        "name": "Pro" if pro else "Standard",
        "limits": {
            key: None if pro else value
            for key, value in STANDARD_LIMITS.items()
        },
        "trash_retention_days": effective_trash_retention_days(
            user, preference
        ),
        "activity_retention_days": 365 if pro else 30,
        "pro_trash_retention_options": (
            list(PRO_TRASH_RETENTION_DAYS) if pro else []
        ),
    }
