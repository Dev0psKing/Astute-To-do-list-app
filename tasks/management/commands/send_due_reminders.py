"""Email reminders for tasks that are due soon or overdue.

Designed to be run once a day (Vercel Cron, GitHub Actions schedule, a system
cron entry, or any other scheduler):

    python manage.py send_due_reminders

Each person receives at most one digest per local calendar day. Their saved
preferences control whether reminders are on, how many days ahead to look and
which timezone decides "today". Every digest links straight to each board and
includes a signed opt-out link.
"""

from collections import defaultdict
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db.models import Q
from django.utils import timezone

from tasks import notifications
from tasks.models import TodoItem


class Command(BaseCommand):
    help = (
        "Email each user a digest of tasks due within their reminder window "
        "(including overdue)."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--days",
            type=int,
            default=None,
            help=(
                "Override every user's saved lead days for this run "
                "(default: use each user's own preference)."
            ),
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Print the digests instead of sending them.",
        )

    def handle(self, *args, **options):
        days_override = options["days"]
        if days_override is not None:
            days_override = max(0, days_override)
        dry_run = options["dry_run"]
        now = timezone.now()

        items = (
            TodoItem.objects.filter(
                Q(todo_list__owner__is_active=True)
                | Q(todo_list__board__owner__is_active=True)
                | Q(todo_list__shares__user__is_active=True)
                | Q(todo_list__board__members__user__is_active=True),
                is_done=False,
                deleted_at__isnull=True,
                due_date__isnull=False,
                todo_list__deleted_at__isnull=True,
                todo_list__board__archived_at__isnull=True,
            )
            .select_related(
                "todo_list",
                "todo_list__owner",
                "todo_list__board",
                "todo_list__board__owner",
            )
            .prefetch_related(
                "todo_list__shares__user", "todo_list__board__members__user"
            )
            .order_by("due_date", "priority", "text")
            .distinct()
        )

        preferences_cache = {}

        def preference_for(user):
            if user.pk not in preferences_cache:
                preferences_cache[user.pk] = notifications.preferences_for(user)
            return preferences_cache[user.pk]

        digests = defaultdict(list)
        local_today_by_user = {}
        horizon_by_user = {}
        included_item_ids = set()
        seen = set()

        for item in items:
            recipients = {item.todo_list.owner, item.todo_list.board.owner}
            recipients.update(share.user for share in item.todo_list.shares.all())
            recipients.update(
                member.user for member in item.todo_list.board.members.all()
            )
            for user in recipients:
                if not user.email or not user.is_active:
                    continue
                key = (user.pk, item.pk)
                if key in seen:
                    continue
                preference = preference_for(user)
                if not preference.deadline_reminders:
                    continue

                local_today = notifications.local_date_for(
                    preference.timezone, now
                )
                lead_days = (
                    days_override
                    if days_override is not None
                    else preference.reminder_lead_days
                )
                horizon = local_today + timedelta(days=max(0, lead_days))
                if item.due_date > horizon:
                    continue

                # Idempotency: skip anyone who already received a digest on
                # this local calendar day.
                if preference.last_digest_sent_at and notifications.local_date_for(
                    preference.timezone, preference.last_digest_sent_at
                ) >= local_today:
                    continue

                seen.add(key)
                digests[user].append(item)
                local_today_by_user[user.pk] = local_today
                horizon_by_user[user.pk] = horizon
                included_item_ids.add(item.pk)

        sent = 0
        for user in sorted(digests, key=lambda account: (account.email or "").lower()):
            user_items = digests[user]
            preference = preferences_cache[user.pk]
            local_today = local_today_by_user[user.pk]
            horizon = horizon_by_user[user.pk]

            if dry_run:
                subject = notifications.digest_subject(len(user_items))
                body = notifications.render_due_digest_text(
                    user,
                    user_items,
                    local_today,
                    horizon,
                    preference,
                )
                self.stdout.write(f"\n--- {user.email} ---\n{subject}\n\n{body}")
                sent += 1
                continue

            sent_ok = notifications.send_due_digest(
                user,
                user_items,
                local_today,
                horizon,
                preference,
            )
            if sent_ok:
                preference.last_digest_sent_at = now
                preference.save(
                    update_fields=["last_digest_sent_at", "updated_at"]
                )
                sent += 1

        verb = "Previewed" if dry_run else "Sent"
        self.stdout.write(
            self.style.SUCCESS(
                f"{verb} {sent} reminder email(s) covering "
                f"{len(included_item_ids)} task(s)."
            )
        )
