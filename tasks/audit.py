"""Structured audit trail helper for workspace and board activity."""

from .features import feature_enabled
from .plans import activity_purge_after


def record_audit(
    action,
    *,
    actor=None,
    board=None,
    workspace=None,
    target_type="",
    target_id="",
    detail=None,
):
    """Append an AuditEvent when the audit flag is enabled.

    Never raises into the calling mutation: audit logging is best-effort.
    """
    if not feature_enabled("audit"):
        return None
    from .models import AuditEvent

    if workspace is None and board is not None:
        workspace = board.workspace
    owner = board.owner if board is not None else getattr(workspace, "owner", None)
    try:
        return AuditEvent.objects.create(
            workspace=workspace,
            board=board,
            actor=actor if getattr(actor, "is_authenticated", False) else None,
            action=str(action)[:60],
            target_type=str(target_type or "")[:40],
            target_id=str(target_id or "")[:64],
            detail=detail if isinstance(detail, dict) else {},
            purge_after=activity_purge_after(owner),
        )
    except Exception:
        return None
