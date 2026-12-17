from django.conf import settings
from django.db import migrations


def backfill_workspaces(apps, schema_editor):
    """Give every existing board owner a workspace and attach their boards.

    Existing boards keep their ``private`` visibility, so the migration does
    not change who can see any board; it only creates the ownership seam.
    """
    Board = apps.get_model("tasks", "Board")
    Workspace = apps.get_model("tasks", "Workspace")
    WorkspaceMember = apps.get_model("tasks", "WorkspaceMember")
    User = apps.get_model(settings.AUTH_USER_MODEL)

    owner_ids = (
        Board.objects.order_by()
        .values_list("owner_id", flat=True)
        .distinct()
    )
    for owner_id in owner_ids.iterator():
        owner = User.objects.filter(pk=owner_id).first()
        if owner is None:
            continue
        label = getattr(owner, "email", "") or getattr(owner, "username", "") or "My"
        name = f"{label}'s workspace"[:150]
        workspace = Workspace.objects.create(name=name, owner_id=owner_id)
        WorkspaceMember.objects.get_or_create(
            workspace=workspace,
            user_id=owner_id,
            defaults={"role": "admin"},
        )
        Board.objects.filter(owner_id=owner_id, workspace__isnull=True).update(
            workspace=workspace
        )


class Migration(migrations.Migration):

    dependencies = [
        ("tasks", "0009_community_suite"),
    ]

    operations = [
        migrations.RunPython(backfill_workspaces, migrations.RunPython.noop),
    ]
