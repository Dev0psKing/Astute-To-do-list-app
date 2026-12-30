"""Trust existing account login emails after switching to mandatory verification.

Accounts created while ``ACCOUNT_EMAIL_VERIFICATION`` was ``none`` have
unverified allauth ``EmailAddress`` rows even though the address was their
trusted login identity. Mark each account's current login email verified
(creating the row when it is missing) so enforcing verification does not lock
existing users out. Extra unverified addresses keep requiring verification.
"""

from django.conf import settings
from django.db import migrations


def verify_legacy_emails(apps, schema_editor):
    User = apps.get_model(settings.AUTH_USER_MODEL)
    EmailAddress = apps.get_model("account", "EmailAddress")

    for user in User.objects.iterator():
        email = (user.email or "").strip()
        if not email:
            continue

        conflict = (
            EmailAddress.objects.filter(verified=True, email__iexact=email)
            .exclude(user_id=user.pk)
            .exists()
        )
        if conflict:
            continue

        row = (
            EmailAddress.objects.filter(user_id=user.pk, email__iexact=email)
            .order_by("-primary", "pk")
            .first()
        )
        if row is None:
            row = EmailAddress(user_id=user.pk, email=email.lower())
        if not row.primary:
            EmailAddress.objects.filter(user_id=user.pk, primary=True).exclude(
                pk=row.pk
            ).update(primary=False)
        row.verified = True
        row.primary = True
        row.save()


class Migration(migrations.Migration):

    dependencies = [
        ("account", "0009_emailaddress_unique_primary_email"),
        ("tasks", "0018_phase2_approval_state"),
    ]

    operations = [
        migrations.RunPython(verify_legacy_emails, migrations.RunPython.noop),
    ]
