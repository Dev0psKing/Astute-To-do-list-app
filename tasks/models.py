import uuid
from django.conf import settings
from django.db import models
from django.utils import timezone


class TodoList(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=150)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="owned_lists",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.title} ({self.owner.email})"

    @property
    def open_items_count(self):
        return self.items.filter(is_done=False).count()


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

    def __str__(self):
        return self.text