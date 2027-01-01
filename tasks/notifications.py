"""Notification preferences, device tracking and account emails.

Welcome emails are sent once when an account is created. New-device login
alerts are sent only when a browser fingerprint has not been seen for that
user before. Every optional email includes a signed unsubscribe link that
works without signing in.

Emails are composed as plain text plus an HTML alternative so the Resend
backend can deliver both.
"""

from __future__ import annotations

import hashlib
import ipaddress
import logging
import secrets
from urllib.parse import urlencode
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from allauth.account.signals import user_signed_up
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.signals import user_logged_in
from django.core import signing
from django.core.mail import EmailMultiAlternatives
from django.db import DatabaseError
from django.dispatch import receiver
from django.template.loader import render_to_string
from django.urls import reverse
from django.utils import timezone

from .accounts import user_full_name, user_display_name
from .languages import signup_language_for_request
from .models import (
    FeedbackReport,
    Invitation,
    KnownDevice,
    NotificationPreference,
    UserPreference,
)
from .presence import LOGIN_STATS_REFRESH_SESSION_KEY

logger = logging.getLogger(__name__)

DEVICE_COOKIE = "astute_device"
DEVICE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365 * 2
UNSUBSCRIBE_SALT = "astute.notifications.unsubscribe"
UNSUBSCRIBE_KINDS = {
    "all",
    "deadline",
    "login",
    "comment",
    "mention",
    "assignment",
}
UNSUBSCRIBE_KIND_LABELS = {
    "all": "all optional emails",
    "deadline": "deadline reminders",
    "login": "new-device login alerts",
    "comment": "comment emails",
    "mention": "mention emails",
    "assignment": "assignment emails",
}


# ---------------------------------------------------------------------------
# Preferences and signed unsubscribe tokens
# ---------------------------------------------------------------------------


def preferences_for(user):
    """Returns the user's preferences, creating default ones on first use."""
    preferences, _ = NotificationPreference.objects.get_or_create(user=user)
    return preferences


def unsubscribe_token(user, kind="all"):
    if kind not in UNSUBSCRIBE_KINDS:
        raise ValueError(f"Unknown unsubscribe kind: {kind!r}")
    return signing.dumps(
        {"u": user.pk, "k": kind},
        salt=UNSUBSCRIBE_SALT,
        compress=True,
    )


def user_from_unsubscribe_token(token):
    """Returns (user, kind) for a valid token, otherwise (None, None)."""
    if not token:
        return None, None
    max_age = max(1, int(settings.UNSUBSCRIBE_TOKEN_MAX_AGE_DAYS)) * 86400
    try:
        data = signing.loads(token, salt=UNSUBSCRIBE_SALT, max_age=max_age)
    except signing.BadSignature:
        return None, None
    if not isinstance(data, dict):
        return None, None
    kind = data.get("k")
    user_id = data.get("u")
    if kind not in UNSUBSCRIBE_KINDS or not isinstance(user_id, int):
        return None, None
    user = get_user_model().objects.filter(pk=user_id, is_active=True).first()
    if user is None:
        return None, None
    return user, kind


def unsubscribe_already_applied(preferences, kind):
    if kind == "deadline":
        return not preferences.deadline_reminders
    if kind == "login":
        return not preferences.login_alerts
    if kind == "comment":
        return not preferences.comment_emails
    if kind == "mention":
        return not preferences.mention_emails
    if kind == "assignment":
        return not preferences.assignment_emails
    return (
        not preferences.deadline_reminders
        and not preferences.login_alerts
        and not preferences.comment_emails
        and not preferences.mention_emails
        and not preferences.assignment_emails
    )


def apply_unsubscribe(user, kind):
    preferences = preferences_for(user)
    if kind in {"deadline", "all"}:
        preferences.deadline_reminders = False
    if kind in {"login", "all"}:
        preferences.login_alerts = False
    if kind in {"comment", "all"}:
        preferences.comment_emails = False
    if kind in {"mention", "all"}:
        preferences.mention_emails = False
    if kind in {"assignment", "all"}:
        preferences.assignment_emails = False
    preferences.save(
        update_fields=[
            "deadline_reminders",
            "login_alerts",
            "comment_emails",
            "mention_emails",
            "assignment_emails",
            "updated_at",
        ]
    )
    return preferences


def unsubscribe_url(user, kind):
    query = urlencode({"token": unsubscribe_token(user, kind)})
    return f"{settings.SITE_URL}{reverse('notification_unsubscribe')}?{query}"


def notification_settings_url():
    return f"{settings.SITE_URL}{reverse('notification_settings')}"


def app_url():
    return f"{settings.SITE_URL}/"


# ---------------------------------------------------------------------------
# Timezone helpers
# ---------------------------------------------------------------------------


def resolve_timezone(name):
    """Returns a ZoneInfo, falling back to the project timezone if unknown."""
    try:
        return ZoneInfo((name or "").strip() or settings.TIME_ZONE)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo(settings.TIME_ZONE)


def local_date_for(timezone_name, moment=None):
    """The calendar date for a timezone at the given (or current) moment."""
    moment = moment or timezone.now()
    return moment.astimezone(resolve_timezone(timezone_name)).date()


# ---------------------------------------------------------------------------
# Device tracking
# ---------------------------------------------------------------------------


def _request_ip(request):
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    raw = forwarded.split(",")[0].strip() if forwarded else request.META.get("REMOTE_ADDR", "")
    if not raw:
        return None
    try:
        return str(ipaddress.ip_address(raw.strip()))
    except ValueError:
        return None


def _device_token(request):
    """The stable device cookie value, or the token issued for this request.

    Returns None when neither exists (for example a synthetic request that
    never passed through PresenceMiddleware).
    """
    return request.COOKIES.get(DEVICE_COOKIE) or getattr(
        request, "_astute_device_token", None
    )


def device_fingerprint(request):
    token = _device_token(request)
    if not token:
        return None
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def record_login_device(user, request):
    """Records a login device.

    Returns (device, is_new_device). The very first device for a user is
    recorded silently; a later unseen device returns is_new_device=True.
    """
    fingerprint = device_fingerprint(request)
    if not fingerprint:
        return None, False
    user_agent = (request.META.get("HTTP_USER_AGENT") or "")[:255]
    ip_address = _request_ip(request)
    now = timezone.now()
    device, created = KnownDevice.objects.get_or_create(
        user=user,
        fingerprint=fingerprint,
        defaults={
            "user_agent": user_agent,
            "ip_address": ip_address,
            "last_seen_at": now,
        },
    )
    if not created:
        device.last_seen_at = now
        if user_agent:
            device.user_agent = user_agent
        if ip_address:
            device.ip_address = ip_address
        device.save(update_fields=["last_seen_at", "user_agent", "ip_address"])
        return device, False

    has_other_devices = (
        KnownDevice.objects.filter(user=user).exclude(pk=device.pk).exists()
    )
    return device, has_other_devices


def describe_device(user_agent):
    """Turns a user-agent string into a short, human-readable label."""
    ua = user_agent or ""
    browser = ""
    for needle, label in (
        ("Edg/", "Edge"),
        ("OPR/", "Opera"),
        ("Chrome/", "Chrome"),
        ("Firefox/", "Firefox"),
        ("Safari/", "Safari"),
    ):
        if needle in ua:
            browser = label
            break

    system = ""
    for needle, label in (
        ("iPhone", "iPhone"),
        ("iPad", "iPad"),
        ("Android", "Android"),
        ("Windows", "Windows"),
        ("Macintosh", "macOS"),
        ("Mac OS X", "macOS"),
        ("Linux", "Linux"),
    ):
        if needle in ua:
            system = label
            break

    if browser and system:
        return f"{browser} on {system}"
    if browser:
        return browser
    if system:
        return system
    if ua:
        return ua[:80]
    return "Unknown browser"


# ---------------------------------------------------------------------------
# Email composition
# ---------------------------------------------------------------------------


def _greeting_name(user):
    name = user_full_name(user)
    return f" {name}" if name else ""


def _base_email_context(user):
    return {
        "site_name": settings.SITE_NAME,
        "app_url": app_url(),
        "settings_url": notification_settings_url(),
        "email": user.email,
        "greeting_name": _greeting_name(user),
        "first_name": user_full_name(user),
    }


def _send_plain_html_email(
    to_email, subject, template_stem, context, fail_silently=False, reply_to=None
):
    text_body = render_to_string(f"tasks/email/{template_stem}.txt", context)
    html_body = render_to_string(f"tasks/email/{template_stem}.html", context)
    message = EmailMultiAlternatives(
        subject=subject,
        body=text_body,
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=[to_email],
        reply_to=reply_to,
    )
    message.attach_alternative(html_body, "text/html")
    return message.send(fail_silently=fail_silently)


def _send_html_email(user, subject, template_stem, context, fail_silently=False):
    merged = {**_base_email_context(user), **context}
    return _send_plain_html_email(
        user.email, subject, template_stem, merged, fail_silently=fail_silently
    )


def send_welcome_email(user, request=None):
    """Sends the one-time welcome email with links to settings and opt-out."""
    if not user.email:
        return False
    context = {
        "unsubscribe_url": unsubscribe_url(user, "all"),
    }
    try:
        return (
            _send_html_email(
                user,
                f"Welcome to {settings.SITE_NAME}",
                "welcome",
                context,
                fail_silently=True,
            )
            > 0
        )
    except Exception:
        logger.exception("Could not send welcome email to user %s", user.pk)
        return False


def send_login_alert(user, request, device):
    """Emails the user about a sign-in from a previously unseen device."""
    preferences = preferences_for(user)
    if not preferences.login_alerts or not user.email:
        return False
    now = timezone.now()
    zone = resolve_timezone(preferences.timezone)
    context = {
        "login_time": now.astimezone(zone).strftime("%d %b %Y, %H:%M %Z"),
        "timezone_name": preferences.timezone,
        "device_label": describe_device(device.user_agent),
        "user_agent": device.user_agent or "Unknown",
        "ip_address": device.ip_address or "Unknown",
        "security_url": f"{settings.SITE_URL}{reverse('mfa_index')}",
        "unsubscribe_url": unsubscribe_url(user, "login"),
    }
    try:
        return (
            _send_html_email(
                user,
                f"New sign-in to your {settings.SITE_NAME} account",
                "login_alert",
                context,
                fail_silently=True,
            )
            > 0
        )
    except Exception:
        logger.exception("Could not send login alert to user %s", user.pk)
        return False


def digest_subject(task_count):
    plural = task_count != 1
    return f"{task_count} task{'s' if plural else ''} need{'s' if plural else ''} your attention"


def build_digest_groups(items, today):
    """Groups items by board while preserving their due-date order."""
    groups = {}
    order = []
    for item in items:
        todo_list = item.todo_list
        board = todo_list.board
        key = str(board.id)
        if key not in groups:
            groups[key] = {
                "name": board.name,
                "url": f"{settings.SITE_URL}/?board={board.id}",
                "items": [],
            }
            order.append(key)
        groups[key]["items"].append(
            {
                "list": todo_list.title,
                "text": item.text,
                "due": item.due_date.isoformat(),
                "overdue": item.due_date < today,
            }
        )
    return [groups[key] for key in order]


def _digest_context(user, items, today, horizon, preferences=None):
    return {
        "groups": build_digest_groups(items, today),
        "task_count": len(items),
        "horizon": horizon.isoformat(),
        "unsubscribe_url": unsubscribe_url(user, "deadline"),
    }


def render_due_digest_text(user, items, today, horizon, preferences=None):
    context = _digest_context(user, items, today, horizon, preferences)
    merged = {**_base_email_context(user), **context}
    return render_to_string("tasks/email/due_digest.txt", merged)


def send_due_digest(user, items, today, horizon, preferences=None):
    preferences = preferences or preferences_for(user)
    if not user.email or not preferences.deadline_reminders or not items:
        return False
    context = _digest_context(user, items, today, horizon, preferences)
    return (
        _send_html_email(user, digest_subject(len(items)), "due_digest", context) > 0
    )


# ---------------------------------------------------------------------------
# Gate 2 collaboration emails (comments, mentions, assignments)
# ---------------------------------------------------------------------------


def _collaboration_context(user, item, actor, comment=None, unsubscribe_kind="comment"):
    board = item.todo_list.board
    actor_name = user_display_name(actor) if actor else "Someone"
    item_url = f"{settings.SITE_URL}/?board={board.id}&item={item.id}"
    return {
        "actor_name": actor_name,
        "board_name": board.name,
        "list_title": item.todo_list.title,
        "item_text": item.text,
        "comment_body": comment.body if comment is not None else "",
        "item_url": item_url,
        "unsubscribe_url": unsubscribe_url(user, unsubscribe_kind),
    }


def send_comment_email(user, comment, actor):
    preferences = preferences_for(user)
    if not user.email or not preferences.comment_emails:
        return False
    try:
        context = _collaboration_context(user, comment.item, actor, comment, "comment")
        return (
            _send_html_email(
                user,
                f'{user_display_name(actor) if actor else "Someone"} commented on "{comment.item.text}"',
                "collaboration",
                context,
                fail_silently=True,
            )
            > 0
        )
    except Exception:
        logger.exception("Could not send comment email to user %s", user.pk)
        return False


def send_mention_email(user, comment, actor):
    preferences = preferences_for(user)
    if not user.email or not preferences.mention_emails:
        return False
    try:
        context = _collaboration_context(user, comment.item, actor, comment, "mention")
        return (
            _send_html_email(
                user,
                f'{user_display_name(actor) if actor else "Someone"} mentioned you on "{comment.item.text}"',
                "collaboration",
                context,
                fail_silently=True,
            )
            > 0
        )
    except Exception:
        logger.exception("Could not send mention email to user %s", user.pk)
        return False


def send_assignment_email(user, item, actor):
    preferences = preferences_for(user)
    if not user.email or not preferences.assignment_emails:
        return False
    try:
        context = _collaboration_context(user, item, actor, None, "assignment")
        return (
            _send_html_email(
                user,
                f'{user_display_name(actor) if actor else "Someone"} assigned you to "{item.text}"',
                "collaboration",
                context,
                fail_silently=True,
            )
            > 0
        )
    except Exception:
        logger.exception("Could not send assignment email to user %s", user.pk)
        return False


def invitation_url(invitation):
    return f"{settings.SITE_URL}{reverse('invitation_detail', args=[invitation.token])}"


def send_invitation_email(invitation):
    """Emails a pending board or list invitation to its recipient."""
    board = invitation.board
    workspace = invitation.workspace
    is_board_invite = invitation.kind == Invitation.KIND_BOARD
    is_workspace_invite = invitation.kind == Invitation.KIND_WORKSPACE
    inviter_name = user_display_name(invitation.invited_by)
    if is_workspace_invite:
        subject = (
            f"{inviter_name} invited you to {workspace.name} "
            f"on {settings.SITE_NAME}"
        )
    elif is_board_invite:
        subject = (
            f"{inviter_name} invited you to {board.name} "
            f"on {settings.SITE_NAME}"
        )
    else:
        subject = (
            f"{inviter_name} invited you to "
            f"{invitation.todo_list.title} on {settings.SITE_NAME}"
        )
    context = {
        "site_name": settings.SITE_NAME,
        "app_url": app_url(),
        "inviter_name": inviter_name,
        "board_name": board.name if board else (workspace.name if workspace else ""),
        "list_title": invitation.todo_list.title if invitation.todo_list_id else "",
        "role": invitation.role,
        "is_board_invite": is_board_invite,
        "is_workspace_invite": is_workspace_invite,
        "invitation_url": invitation_url(invitation),
        "expires_on": timezone.localtime(invitation.expires_at).strftime("%d %b %Y"),
        "expiry_days": settings.INVITATION_EXPIRY_DAYS,
        "email": invitation.email,
    }
    try:
        return (
            _send_plain_html_email(
                invitation.email,
                subject,
                "invitation",
                context,
                fail_silently=True,
            )
            > 0
        )
    except Exception:
        logger.exception(
            "Could not send invitation email to %s", invitation.email
        )
        return False


def send_feedback_email(report):
    """Emails a stored bug report or feedback message to the team inbox.

    The sender's address is set as Reply-To so the team can answer directly.
    Marks ``emailed_at`` only when the backend accepts the message.
    """
    is_bug = report.kind == FeedbackReport.KIND_BUG
    kind_label = "Bug report" if is_bug else "Feedback"
    template_stem = "feedback_report" if is_bug else "feedback_message"
    sender_name = ""
    if report.user is not None:
        sender_name = report.user.get_full_name().strip()
    submitted = report.created_at or timezone.now()
    context = {
        "site_name": settings.SITE_NAME,
        "kind_label": kind_label,
        "subject": report.subject,
        "message": report.message,
        "sender_email": report.email,
        "sender_name": sender_name,
        "username": report.user.get_username() if report.user else "",
        "page_url": report.page_url,
        "submitted_at": timezone.localtime(submitted).strftime("%d %b %Y, %H:%M %Z"),
        "app_url": app_url(),
    }
    try:
        sent = _send_plain_html_email(
            settings.FEEDBACK_EMAIL,
            f"[{settings.SITE_NAME} {('Bug' if is_bug else 'Feedback')}] {report.subject}",
            template_stem,
            context,
            fail_silently=True,
            reply_to=[report.email] if report.email else None,
        )
        if sent > 0:
            report.emailed_at = timezone.now()
            report.save(update_fields=["emailed_at"])
            return True
        return False
    except Exception:
        logger.exception("Could not email feedback report %s", report.pk)
        return False


# ---------------------------------------------------------------------------
# Signal receivers
# ---------------------------------------------------------------------------


@receiver(user_logged_in, dispatch_uid="astute_login_device_alert")
def _on_user_logged_in(sender, request, user, **kwargs):
    if request is not None:
        session = getattr(request, "session", None)
        if session is not None:
            session[LOGIN_STATS_REFRESH_SESSION_KEY] = True
    if request is None or not getattr(user, "is_active", False) or not user.email:
        return
    try:
        device, is_new_device = record_login_device(user, request)
    except DatabaseError:
        logger.exception("Could not record login device for user %s", user.pk)
        return
    if device is None or not is_new_device:
        return
    try:
        send_login_alert(user, request, device)
    except Exception:
        logger.exception("Could not send login alert to user %s", user.pk)


@receiver(user_signed_up, dispatch_uid="astute_welcome_email")
def _on_user_signed_up(sender, request, user, **kwargs):
    language = signup_language_for_request(request)
    if language:
        try:
            UserPreference.objects.update_or_create(
                user=user, defaults={"language": language}
            )
        except Exception:
            logger.exception("Could not save signup language for user %s", user.pk)
    try:
        from .onboarding import provision_new_user

        provision_new_user(user)
    except Exception:
        logger.exception("Could not provision onboarding for user %s", user.pk)
    if not user.email:
        return
    try:
        send_welcome_email(user, request)
    except Exception:
        logger.exception("Could not send welcome email to user %s", user.pk)
