"""Purge expired Trash items and expired activity history."""

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from tasks.models import ActivityLog, AuditEvent, TodoItem, TodoList


class Command(BaseCommand):
    help = "Permanently purge expired Trash content and activity history."

    def handle(self, *args, **options):
        now = timezone.now()
        with transaction.atomic():
            items_deleted = TodoItem.objects.filter(
                deleted_at__isnull=False,
                purge_after__lte=now,
                todo_list__deleted_at__isnull=True,
                todo_list__board__archived_at__isnull=True,
            ).delete()[0]
            lists_deleted = TodoList.objects.filter(
                deleted_at__isnull=False,
                purge_after__lte=now,
                board__archived_at__isnull=True,
            ).delete()[0]
            activity_deleted = ActivityLog.objects.filter(
                purge_after__lte=now
            ).delete()[0]
            audit_deleted = AuditEvent.objects.filter(
                purge_after__lte=now
            ).delete()[0]

        self.stdout.write(
            self.style.SUCCESS(
                "Purged "
                f"{items_deleted} trashed item(s), {lists_deleted} trashed list(s), "
                f"{activity_deleted} activity row(s) and {audit_deleted} audit event(s)."
            )
        )
