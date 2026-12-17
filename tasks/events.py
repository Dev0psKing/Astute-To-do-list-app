"""Event fan-out helpers for assignments, comments and ownership transfer.

Kept separate from views to avoid circular imports with notifications and models.
Each helper is best-effort: notification failures must never break the mutation.
"""

import logging

from .accounts import user_display_name
from .features import feature_enabled

logger = logging.getLogger(__name__)


def _display(user):
    if user is None:
        return "Someone"
    return user_display_name(user) or user.email or "Someone"


def notify_assignment(item, recipient, actor=None):
    if not feature_enabled("notifications"):
        return None
    if recipient is None or recipient.id == getattr(actor, "id", None):
        return None
    from . import notifications as notification_helpers
    from .models import Notification, TodoList

    todo_list = item.todo_list
    board = todo_list.board
    message = f'{_display(actor)} assigned you to "{item.text}"'[:255]
    try:
        notification = Notification.objects.create(
            recipient=recipient,
            actor=actor if getattr(actor, "is_authenticated", False) else None,
            kind=Notification.KIND_ASSIGNMENT,
            board=board,
            todo_list=todo_list,
            item=item,
            message=message,
        )
    except Exception:
        logger.exception("Could not create assignment notification")
        return None
    try:
        notification_helpers.send_assignment_email(recipient, item, actor)
    except Exception:
        logger.exception("Could not send assignment email")
    return notification


def notify_comment(comment, recipients, actor=None, mentioned_ids=None):
    """Create comment/mention notifications for the given recipient users.

    ``recipients`` is an iterable of users who should get a general comment
    notification; ``mentioned_ids`` receives mention notifications instead.
    """
    if not feature_enabled("notifications") or comment.deleted_at is not None:
        return []
    from . import notifications as notification_helpers
    from .models import Notification

    item = comment.item
    todo_list = item.todo_list
    board = todo_list.board
    mentioned = set(mentioned_ids or [])
    created = []
    actor = actor if getattr(actor, "is_authenticated", False) else None
    seen = set()
    for recipient in recipients:
        if recipient is None or recipient.id == getattr(actor, "id", None):
            continue
        if recipient.id in seen:
            continue
        seen.add(recipient.id)
        kind = (
            Notification.KIND_MENTION
            if recipient.id in mentioned
            else Notification.KIND_COMMENT
        )
        if kind == Notification.KIND_MENTION:
            message = f'{_display(actor)} mentioned you on "{item.text}"'[:255]
        else:
            message = f'{_display(actor)} commented on "{item.text}"'[:255]
        try:
            notification = Notification.objects.create(
                recipient=recipient,
                actor=actor,
                kind=kind,
                board=board,
                todo_list=todo_list,
                item=item,
                comment=comment,
                message=message,
            )
        except Exception:
            logger.exception("Could not create comment notification")
            continue
        created.append(notification)
        try:
            if kind == Notification.KIND_MENTION:
                notification_helpers.send_mention_email(recipient, comment, actor)
            else:
                notification_helpers.send_comment_email(recipient, comment, actor)
        except Exception:
            logger.exception("Could not send comment notification email")
    return created


def notify_transfer(board, new_owner, actor):
    if not feature_enabled("notifications") or new_owner is None:
        return None
    from .models import Notification

    message = f"{_display(actor)} transferred ownership of {board.name} to you"[:255]
    try:
        return Notification.objects.create(
            recipient=new_owner,
            actor=actor if getattr(actor, "is_authenticated", False) else None,
            kind=Notification.KIND_TRANSFER,
            board=board,
            message=message,
        )
    except Exception:
        logger.exception("Could not create transfer notification")
        return None
