"""Require owners of legacy primary email addresses to verify them."""

from django.db import migrations


def unverify_primary_emails(apps, schema_editor):
    EmailAddress = apps.get_model("account", "EmailAddress")
    EmailAddress.objects.using(schema_editor.connection.alias).filter(
        primary=True, verified=True
    ).update(verified=False)


class Migration(migrations.Migration):

    dependencies = [
        ("tasks", "0019_verify_legacy_email_addresses"),
    ]

    operations = [
        migrations.RunPython(unverify_primary_emails, migrations.RunPython.noop),
    ]
