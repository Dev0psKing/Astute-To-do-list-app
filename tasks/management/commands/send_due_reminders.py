"""Email reminders for tasks that are due today, tomorrow, or overdue.

Designed to be run once a day (Vercel Cron, GitHub Actions schedule, a system
cron entry, or any other scheduler):

    python manage.py send_due_reminders

The command groups tasks per person, sends one digest email each, and supports
--dry-run so you can preview the output without sending anything.
"""

from collections import defaultdict
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.core.management.base import BaseCommand
from django.db.models import Q
from django.utils import timezone

from tasks.models import TodoItem


class Command(BaseCommand):
    help = "Email each user a digest of tasks due within the next N days (including overdue)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--days",
            type=int,
            default=1,
            help="How many days ahead to include (default: 1 = today and tomorrow).",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Print the digests instead of sending them.",
        )

    def handle(self, *args, **options):
        days = max(0, options["days"])
        dry_run = options["dry_run"]
        today = timezone.localdate()
        horizon = today + timedelta(days=days)

        items = (
            TodoItem.objects.filter(
                Q(todo_list__owner__is_active=True)
                | Q(todo_list__board__owner__is_active=True)
                | Q(todo_list__shares__user__is_active=True)
                | Q(todo_list__board__members__user__is_active=True),
                is_done=False,
                deleted_at__isnull=True,
                due_date__isnull=False,
                due_date__lte=horizon,
                todo_list__deleted_at__isnull=True,
                todo_list__board__archived_at__isnull=True,
            )
            .select_related("todo_list", "todo_list__owner", "todo_list__board")
            .prefetch_related(
                "todo_list__shares__user", "todo_list__board__members__user"
            )
            .order_by("due_date", "priority", "text")
            .distinct()
        )

        digests = defaultdict(list)
        seen = set()
        for item in items:
            recipients = {item.todo_list.owner, item.todo_list.board.owner}
            recipients.update(share.user for share in item.todo_list.shares.all())
            recipients.update(
                member.user for member in item.todo_list.board.members.all()
            )
            for user in recipients:
                key = (user.id, item.id)
                if key in seen or not user.email or not user.is_active:
                    continue
                seen.add(key)
                digests[user].append(item)

        sent = 0
        for user, user_items in digests.items():
            lines = []
            for item in user_items:
                when = item.due_date.isoformat()
                if item.due_date < today:
                    when += " (overdue)"
                list_name = item.todo_list.title
                lines.append(f"- [{list_name}] {item.text} — due {when}")

            subject = (
                f"{len(user_items)} task{'s' if len(user_items) != 1 else ''} need"
                f"{'' if len(user_items) != 1 else 's'} your attention"
            )
            body = (
                f"Hi,\n\nHere is what is due on your Todo-List by {horizon.isoformat()}:\n\n"
                + "\n".join(lines)
                + "\n\nOpen the app to mark something done or reschedule it.\n"
            )

            if dry_run:
                self.stdout.write(f"\n--- {user.email} ---\n{subject}\n\n{body}")
                sent += 1
                continue

            send_mail(
                subject,
                body,
                settings.DEFAULT_FROM_EMAIL,
                [user.email],
                fail_silently=False,
            )
            sent += 1

        verb = "Previewed" if dry_run else "Sent"
        self.stdout.write(
            self.style.SUCCESS(
                f"{verb} {sent} reminder email(s) covering {items.count()} task(s)."
            )
        )
