"""Historical migration retained as a no-op.

The original data backfill trusted account emails without proof of ownership.
Migration 0020 reverses those verification grants for databases where it ran.
"""

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("account", "0009_emailaddress_unique_primary_email"),
        ("tasks", "0018_phase2_approval_state"),
    ]

    operations = [
        migrations.RunPython(migrations.RunPython.noop),
    ]
