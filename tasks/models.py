import calendar
import uuid
from datetime import date, timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone


class Board(models.Model):
    """A Trello-style board: the permission boundary above lists.

    Boards are soft-archived rather than deleted so a mistaken archive can be
    undone. Lists always belong to exactly one board.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=150)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="owned_boards",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["owner", "archived_at"]),
        ]

    def __str__(self):
        return f"{self.name} ({self.owner.email})"

    @property
    def is_archived(self):
        return self.archived_at is not None


class BoardMember(models.Model):
    """Editor/viewer membership on a board. Owners are represented by Board.owner."""

    ROLE_EDITOR = "editor"
    ROLE_VIEWER = "viewer"
    ROLE_CHOICES = [
        (ROLE_EDITOR, "Editor"),
        (ROLE_VIEWER, "Viewer"),
    ]

    board = models.ForeignKey(
        Board,
        on_delete=models.CASCADE,
        related_name="members",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="board_memberships",
    )
    role = models.CharField(
        max_length=10, choices=ROLE_CHOICES, default=ROLE_EDITOR
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("board", "user")
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.user.email} ({self.role}) on {self.board.name}"


class TodoList(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=150)
    board = models.ForeignKey(
        Board,
        on_delete=models.CASCADE,
        related_name="lists",
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="owned_lists",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # Soft delete powers the trash + "Undo" flow without ever losing data.
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.title} ({self.owner.email})"

    @property
    def open_items_count(self):
        return self.items.filter(is_done=False, deleted_at__isnull=True).count()


class ListShare(models.Model):
    todo_list = models.ForeignKey(
        TodoList,
        on_delete=models.CASCADE,
        related_name="shares",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="shared_lists",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("todo_list", "user")

    def __str__(self):
        return f"{self.todo_list.title} shared with {self.user.email}"


class TodoItem(models.Model):
    PRIORITY_HIGH = 1
    PRIORITY_MEDIUM = 2
    PRIORITY_LOW = 3
    PRIORITY_CHOICES = [
        (PRIORITY_HIGH, "P1 · High"),
        (PRIORITY_MEDIUM, "P2 · Medium"),
        (PRIORITY_LOW, "P3 · Low"),
    ]

    RECURRENCE_CHOICES = [
        ("none", "Does not repeat"),
        ("daily", "Every day"),
        ("weekly", "Every week"),
        ("monthly", "Every month"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    todo_list = models.ForeignKey(
        TodoList,
        on_delete=models.CASCADE,
        related_name="items",
    )
    text = models.CharField(max_length=500)
    is_done = models.BooleanField(default=False)
    due_date = models.DateField(null=True, blank=True)
    position = models.PositiveIntegerField(default=0)
    priority = models.PositiveSmallIntegerField(
        choices=PRIORITY_CHOICES, default=PRIORITY_MEDIUM
    )
    # One level of subtasks: a parent must itself be top level (validated in views).
    parent = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="subtasks",
    )
    recurrence = models.CharField(
        max_length=10, choices=RECURRENCE_CHOICES, default="none"
    )
    completed_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["is_done", "position", "created_at"]

    @property
    def is_overdue(self):
        return bool(
            self.due_date
            and not self.is_done
            and self.due_date < timezone.localdate()
        )

    @property
    def priority_label(self):
        return dict(self.PRIORITY_CHOICES).get(self.priority, "P2 · Medium")

    @property
    def recurrence_label(self):
        return dict(self.RECURRENCE_CHOICES).get(self.recurrence, "Does not repeat")

    def next_due_date(self, base=None):
        """Returns the due date for the next occurrence of a repeating task."""
        base = base or self.due_date or timezone.localdate()
        if self.recurrence == "daily":
            return base + timedelta(days=1)
        if self.recurrence == "weekly":
            return base + timedelta(days=7)
        if self.recurrence == "monthly":
            month = base.month + 1
            year = base.year + (month - 1) // 12
            month = (month - 1) % 12 + 1
            day = min(base.day, calendar.monthrange(year, month)[1])
            return date(year, month, day)
        return None

    def __str__(self):
        return self.text


class ActivityLog(models.Model):
    """Human-readable audit trail shown inside each list."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    todo_list = models.ForeignKey(
        TodoList,
        on_delete=models.CASCADE,
        related_name="activity",
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="activity_entries",
    )
    action = models.CharField(max_length=40)
    detail = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.action}: {self.detail}"

    @property
    def actor_email(self):
        return self.actor.email if self.actor else "A deleted user"
