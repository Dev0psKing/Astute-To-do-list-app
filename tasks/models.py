import calendar
import re
import secrets
import uuid
from datetime import date, timedelta

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone


def invitation_token():
    """An unguessable, URL-safe token for an emailed invitation link."""
    return secrets.token_urlsafe(32)


def guest_link_token():
    """An unguessable, URL-safe token for a password-less guest link."""
    return secrets.token_urlsafe(24)


ACCENT_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def normalize_accent_color(value):
    """Returns the canonical (uppercase) accent hex, ``""`` for no accent,
    or ``None`` when the value is not a valid ``#RRGGBB`` string."""
    if not isinstance(value, str):
        return None
    if value == "":
        return ""
    if ACCENT_COLOR_RE.match(value):
        return value.upper()
    return None


class Workspace(models.Model):
    """A loose grouping above boards, owned by one user.

    Membership grants read access to workspace-visible boards; editing always
    requires board membership or a direct list share.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=150)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="owned_workspaces",
    )
    created_at = models.DateTimeField(auto_now_add=True)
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


class WorkspaceMember(models.Model):
    ROLE_ADMIN = "admin"
    ROLE_MEMBER = "member"
    ROLE_CHOICES = [
        (ROLE_ADMIN, "Admin"),
        (ROLE_MEMBER, "Member"),
    ]

    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="members",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="workspace_memberships",
    )
    role = models.CharField(
        max_length=10, choices=ROLE_CHOICES, default=ROLE_MEMBER
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("workspace", "user")
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.user.email} ({self.role}) in {self.workspace.name}"


class Board(models.Model):
    """A Trello-style board: the permission boundary above lists.

    Boards are soft-archived rather than deleted so a mistaken archive can be
    undone. Lists always belong to exactly one board.
    """

    VISIBILITY_PRIVATE = "private"
    VISIBILITY_WORKSPACE = "workspace"
    VISIBILITY_CHOICES = [
        (VISIBILITY_PRIVATE, "Private"),
        (VISIBILITY_WORKSPACE, "Workspace"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=150)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="owned_boards",
    )
    workspace = models.ForeignKey(
        Workspace,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="boards",
    )
    visibility = models.CharField(
        max_length=10, choices=VISIBILITY_CHOICES, default=VISIBILITY_PRIVATE
    )
    # Experience preset (Phase 2): describes intended defaults only - never
    # permissions. Existing boards default to team (conservative rule).
    PRESET_PERSONAL = "personal"
    PRESET_TEAM = "team"
    PRESET_CHOICES = [
        (PRESET_PERSONAL, "Personal"),
        (PRESET_TEAM, "Team"),
    ]
    preset_type = models.CharField(
        max_length=10, choices=PRESET_CHOICES, default=PRESET_TEAM, db_index=True
    )
    review_enabled = models.BooleanField(default=False)
    # Board accent colour - empty string means no accent. Any #RRGGBB hex
    # (preset or custom) is stored normalized to uppercase.
    color = models.CharField(max_length=7, default="", blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    archived_at = models.DateTimeField(null=True, blank=True)
    # Bumped on every collaboration-visible mutation so clients can poll for
    # changes cheaply with GET /api/boards/<id>/sync/?rev=<revision>.
    revision = models.PositiveBigIntegerField(default=0)

    class Meta:
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["owner", "archived_at"]),
            models.Index(fields=["workspace", "visibility", "archived_at"]),
        ]

    def __str__(self):
        return f"{self.name} ({self.owner.email})"

    @property
    def is_archived(self):
        return self.archived_at is not None

    def clean(self):
        super().clean()
        if normalize_accent_color(self.color or "") is None:
            raise ValidationError({"color": "Invalid board color."})


class BoardMember(models.Model):
    """Editor/viewer/admin membership on a board. Owners are Board.owner."""

    ROLE_ADMIN = "admin"
    ROLE_EDITOR = "editor"
    ROLE_VIEWER = "viewer"
    ROLE_CHOICES = [
        (ROLE_ADMIN, "Admin"),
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


class BoardPresence(models.Model):
    """Last sync heartbeat per user and board, used for "who is viewing"."""

    board = models.ForeignKey(
        Board,
        on_delete=models.CASCADE,
        related_name="presences",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="board_presences",
    )
    last_seen_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        unique_together = ("board", "user")
        ordering = ["-last_seen_at"]

    def __str__(self):
        return f"{self.user} on {self.board.name}"


class TodoList(models.Model):
    # Column accent color - empty string means default (no color).
    # Stores a 7-character hex value like "#E45858" (preset or custom,
    # normalized to uppercase) or empty string.
    PRESET_COLUMN_COLORS = {
        "",
        "#E45858",
        "#E8853D",
        "#D5A323",
        "#4FA886",
        "#3DA5A5",
        "#5B8DEF",
        "#9B7EDE",
        "#D4699E",
        "#7C9CB8",
    }
    # Backwards-compatible alias (custom hex values are also accepted).
    VALID_COLUMN_COLORS = PRESET_COLUMN_COLORS

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=150)
    color = models.CharField(max_length=7, default="", blank=True)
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
    purge_after = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.title} ({self.owner.email})"

    def clean(self):
        super().clean()
        if normalize_accent_color(self.color or "") is None:
            raise ValidationError({"color": "Invalid column color."})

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


class Invitation(models.Model):
    """A pending email invitation to a board or to one list.

    Created when an owner invites an address that has no account yet. The
    recipient accepts it from the emailed link; board invitations become a
    BoardMember row and list invitations become a ListShare row. Expired and
    accepted invitations are kept for a trail but can no longer be accepted.
    """

    KIND_BOARD = "board"
    KIND_LIST = "list"
    KIND_WORKSPACE = "workspace"
    KIND_CHOICES = [
        (KIND_BOARD, "Board"),
        (KIND_LIST, "List"),
        (KIND_WORKSPACE, "Workspace"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(db_index=True)
    board = models.ForeignKey(
        Board,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="invitations",
    )
    workspace = models.ForeignKey(
        Workspace,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="invitations",
    )
    todo_list = models.ForeignKey(
        TodoList,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="invitations",
    )
    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    role = models.CharField(
        max_length=10, choices=BoardMember.ROLE_CHOICES, default=BoardMember.ROLE_EDITOR
    )
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="sent_invitations",
    )
    token = models.CharField(max_length=64, unique=True, default=invitation_token)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    accepted_at = models.DateTimeField(null=True, blank=True)
    accepted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="accepted_invitations",
    )

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["board", "email"],
                condition=models.Q(kind="board", accepted_at__isnull=True),
                name="uniq_pending_board_invitation",
            ),
            models.UniqueConstraint(
                fields=["todo_list", "email"],
                condition=models.Q(kind="list", accepted_at__isnull=True),
                name="uniq_pending_list_invitation",
            ),
            models.UniqueConstraint(
                fields=["workspace", "email"],
                condition=models.Q(kind="workspace", accepted_at__isnull=True),
                name="uniq_pending_workspace_invitation",
            ),
        ]

    def __str__(self):
        if self.todo_list_id:
            target = self.todo_list.title
        elif self.board_id:
            target = self.board.name
        elif self.workspace_id:
            target = self.workspace.name
        else:
            target = "unknown target"
        return f"Invite for {self.email} to {target}"

    @property
    def is_expired(self):
        return self.expires_at <= timezone.now()

    @property
    def is_pending(self):
        return self.accepted_at is None and not self.is_expired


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
    # Null for legacy cards, guest-created cards and deleted creators;
    # the UI simply shows no creator avatar in those cases.
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_items",
    )
    text = models.CharField(max_length=500)
    # Optional cover photo, stored as processed JPEG bytes (see covers.py).
    cover_image = models.BinaryField(null=True, blank=True)
    cover_content_type = models.CharField(max_length=32, default="image/jpeg", blank=True)
    cover_updated_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, default="")
    is_done = models.BooleanField(default=False)
    due_date = models.DateField(null=True, blank=True)
    color = models.CharField(max_length=7, blank=True, default="")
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
    # Optional review marker (Phase 2): additive and neutral by default.
    # Only meaningful on team boards with review enabled; never gates
    # completion, moves, or visibility.
    APPROVAL_NONE = "none"
    APPROVAL_PENDING = "pending"
    APPROVAL_APPROVED = "approved"
    APPROVAL_CHOICES = [
        (APPROVAL_NONE, "None"),
        (APPROVAL_PENDING, "Pending"),
        (APPROVAL_APPROVED, "Approved"),
    ]
    approval_status = models.CharField(
        max_length=12, choices=APPROVAL_CHOICES, default=APPROVAL_NONE
    )
    approval_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="item_approvals",
    )
    approval_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    purge_after = models.DateTimeField(null=True, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["is_done", "position", "created_at"]
        indexes = [
            models.Index(fields=["todo_list", "approval_status"]),
        ]

    def clean(self):
        super().clean()
        normalized_color = normalize_accent_color(self.color or "")
        if normalized_color is None:
            raise ValidationError({"color": "Invalid task color."})
        self.color = normalized_color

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


class Label(models.Model):
    """A board-wide colored label. Boards have no cap on labels."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    board = models.ForeignKey(
        Board,
        on_delete=models.CASCADE,
        related_name="labels",
    )
    name = models.CharField(max_length=50)
    color = models.CharField(max_length=7)
    position = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_labels",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["position", "created_at"]
        indexes = [
            models.Index(fields=["board", "name"]),
        ]

    def __str__(self):
        return f"{self.name} ({self.color}) on {self.board.name}"


class CardLabel(models.Model):
    item = models.ForeignKey(
        TodoItem,
        on_delete=models.CASCADE,
        related_name="label_links",
    )
    label = models.ForeignKey(
        Label,
        on_delete=models.CASCADE,
        related_name="card_links",
    )

    class Meta:
        unique_together = ("item", "label")

    def __str__(self):
        return f"{self.label.name} on {self.item.text}"


class CardAssignee(models.Model):
    item = models.ForeignKey(
        TodoItem,
        on_delete=models.CASCADE,
        related_name="assignee_links",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="assigned_items",
    )
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assignments_made",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("item", "user")
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.user.email} assigned to {self.item.text}"


class ItemPin(models.Model):
    """One user's pin on one card. Personal view state only: pins never
    affect shared order, priority, status, or any other user's payload."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="item_pins",
    )
    item = models.ForeignKey(
        TodoItem,
        on_delete=models.CASCADE,
        related_name="pin_links",
    )
    board = models.ForeignKey(
        Board,
        on_delete=models.CASCADE,
        related_name="pin_links",
    )
    pinned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "item")
        ordering = ["pinned_at", "id"]
        indexes = [
            models.Index(fields=["user", "board"]),
        ]


class BoardPinVersion(models.Model):
    """Self-scoped monotonic pin version per (user, board), carried on the
    sync payload so a user's other sessions notice pin changes WITHOUT any
    shared Board.revision bump."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="board_pin_versions",
    )
    board = models.ForeignKey(
        Board,
        on_delete=models.CASCADE,
        related_name="pin_versions",
    )
    version = models.PositiveBigIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("user", "board")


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
    purge_after = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.action}: {self.detail}"

    @property
    def actor_email(self):
        return self.actor.email if self.actor else "A deleted user"


class NotificationPreference(models.Model):
    """Per-user email settings, reminder timing and digest idempotency.

    Missing rows mean "use the defaults" (everything on, one day ahead, UTC).
    """

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notification_preference",
    )
    deadline_reminders = models.BooleanField(default=True)
    login_alerts = models.BooleanField(default=True)
    comment_emails = models.BooleanField(default=True)
    assignment_emails = models.BooleanField(default=True)
    mention_emails = models.BooleanField(default=True)
    reminder_lead_days = models.PositiveSmallIntegerField(
        default=1,
        validators=[MinValueValidator(0), MaxValueValidator(14)],
    )
    timezone = models.CharField(max_length=64, default="UTC")
    last_digest_sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Notification preferences for {self.user}"


class KnownDevice(models.Model):
    """A browser/device fingerprint that has signed in for this user before.

    The fingerprint is a hash of a long-lived HttpOnly cookie value, so a
    different browser (or a cleared cookie jar) is treated as a new device.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="known_devices",
    )
    fingerprint = models.CharField(max_length=64)
    user_agent = models.CharField(max_length=255, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    first_seen_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(default=timezone.now)

    class Meta:
        unique_together = ("user", "fingerprint")
        ordering = ["-last_seen_at"]

    def __str__(self):
        return f"{self.user} device {self.fingerprint[:10]}"


class UserPresence(models.Model):
    """Last authenticated activity per user, used only for aggregate counts."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="presence",
    )
    last_seen_at = models.DateTimeField(default=timezone.now, db_index=True)

    def __str__(self):
        return f"{self.user} seen {self.last_seen_at:%Y-%m-%d %H:%M}"


class FeedbackReport(models.Model):
    """A bug report or feedback message emailed to the team inbox.

    The sender's email is snapshotted so the record stays meaningful even if
    the account is deleted later; the user link becomes null on deletion.
    """

    KIND_BUG = "bug"
    KIND_FEEDBACK = "feedback"
    KIND_CHOICES = [
        (KIND_BUG, "Bug report"),
        (KIND_FEEDBACK, "Feedback"),
    ]

    kind = models.CharField(max_length=16, choices=KIND_CHOICES)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="feedback_reports",
    )
    email = models.EmailField()
    subject = models.CharField(max_length=150)
    message = models.TextField()
    page_url = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    emailed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.get_kind_display()} from {self.email}: {self.subject[:50]}"


class Comment(models.Model):
    """A threaded comment on a card. Soft-deleted to preserve moderation trails."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    item = models.ForeignKey(
        TodoItem,
        on_delete=models.CASCADE,
        related_name="comments",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="comments",
    )
    author_email = models.EmailField(blank=True)
    author_name = models.CharField(max_length=150, blank=True)
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    edited_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["item", "deleted_at", "created_at"]),
        ]

    def __str__(self):
        return f"Comment by {self.author_email or self.author_name or 'guest'} on {self.item_id}"


class Notification(models.Model):
    """An in-app notification for a single recipient."""

    KIND_COMMENT = "comment"
    KIND_MENTION = "mention"
    KIND_ASSIGNMENT = "assignment"
    KIND_TRANSFER = "transfer"
    KIND_CHOICES = [
        (KIND_COMMENT, "Comment"),
        (KIND_MENTION, "Mention"),
        (KIND_ASSIGNMENT, "Assignment"),
        (KIND_TRANSFER, "Ownership transfer"),
    ]

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="triggered_notifications",
    )
    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    board = models.ForeignKey(
        Board, null=True, blank=True, on_delete=models.SET_NULL, related_name="notifications"
    )
    todo_list = models.ForeignKey(
        TodoList, null=True, blank=True, on_delete=models.SET_NULL, related_name="notifications"
    )
    item = models.ForeignKey(
        TodoItem, null=True, blank=True, on_delete=models.SET_NULL, related_name="notifications"
    )
    comment = models.ForeignKey(
        Comment, null=True, blank=True, on_delete=models.SET_NULL, related_name="notifications"
    )
    message = models.CharField(max_length=255)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["recipient", "read_at", "created_at"]),
        ]

    def __str__(self):
        return f"{self.kind} for {self.recipient}: {self.message[:50]}"


class AuditEvent(models.Model):
    """Workspace/board audit trail. Detail is a structured JSON payload."""

    workspace = models.ForeignKey(
        Workspace,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="audit_events",
    )
    board = models.ForeignKey(
        Board,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="audit_events",
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="audit_events",
    )
    action = models.CharField(max_length=60)
    target_type = models.CharField(max_length=40, blank=True)
    target_id = models.CharField(max_length=64, blank=True)
    detail = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    purge_after = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["workspace", "-created_at"]),
            models.Index(fields=["board", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.action} ({self.target_type}:{self.target_id})"


class BoardTemplate(models.Model):
    """A reusable board blueprint, either built-in or saved by a workspace."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="templates",
    )
    name = models.CharField(max_length=150)
    description = models.CharField(max_length=300, blank=True)
    structure = models.JSONField(default=dict, blank=True)
    is_system = models.BooleanField(default=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_templates",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-is_system", "name", "created_at"]
        indexes = [
            models.Index(fields=["workspace", "is_system"]),
        ]

    def __str__(self):
        return f"Template: {self.name}"


class UserPreference(models.Model):
    """Resilience and localization settings, kept separate from email prefs."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="preference",
    )
    data_saver = models.BooleanField(default=False)
    shared_device = models.BooleanField(default=False)
    language = models.CharField(max_length=8, default="en")
    trash_retention_days = models.PositiveSmallIntegerField(default=14)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Preferences for {self.user}"


class UserOnboarding(models.Model):
    """Tracks first-run state without changing existing users' boards.

    Accounts that predate onboarding are migrated without a starter board and
    with the tour available. New sign-ups get a row with both flags cleared
    and a starter board provisioned once.
    """

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="onboarding",
    )
    starter_board_created = models.BooleanField(default=True)
    tour_completed = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Onboarding for {self.user}"


class PlanEntitlement(models.Model):
    """Staff-managed plan access until hosted billing is available."""

    PLAN_STANDARD = "standard"
    PLAN_PRO = "pro"
    PLAN_CHOICES = [
        (PLAN_STANDARD, "Standard"),
        (PLAN_PRO, "Pro"),
    ]

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="plan_entitlement",
    )
    plan = models.CharField(
        max_length=10, choices=PLAN_CHOICES, default=PLAN_STANDARD, db_index=True
    )
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="granted_plan_entitlements",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["user__email"]

    def __str__(self):
        return f"{self.user.email}: {self.get_plan_display()}"


class UserProfile(models.Model):
    """A user's uploaded profile picture, stored as processed image bytes.

    Bytes (a small resized JPEG) live in the database rather than on disk
    so uploads survive serverless deployments with ephemeral filesystems.
    Absence of a row means the user shows initials instead of a picture.
    """

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profile_image",
    )
    image_data = models.BinaryField()
    content_type = models.CharField(max_length=32, default="image/jpeg")
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Profile image for {self.user}"


class GuestLink(models.Model):
    """An email-less, tokenized link to view or edit a board or one list."""

    ROLE_VIEWER = "viewer"
    ROLE_EDITOR = "editor"
    ROLE_CHOICES = [
        (ROLE_VIEWER, "Viewer"),
        (ROLE_EDITOR, "Editor"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    token = models.CharField(max_length=64, unique=True, default=guest_link_token)
    board = models.ForeignKey(
        Board,
        on_delete=models.CASCADE,
        related_name="guest_links",
    )
    todo_list = models.ForeignKey(
        TodoList,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="guest_links",
    )
    role = models.CharField(max_length=10, choices=ROLE_CHOICES, default=ROLE_VIEWER)
    expires_at = models.DateTimeField(null=True, blank=True)
    password_hash = models.CharField(max_length=128, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_guest_links",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["board", "revoked_at"]),
        ]

    def __str__(self):
        return f"Guest link ({self.role}) for {self.board.name}"

    @property
    def is_expired(self):
        return self.expires_at is not None and self.expires_at <= timezone.now()

    @property
    def is_active(self):
        return self.revoked_at is None and not self.is_expired
