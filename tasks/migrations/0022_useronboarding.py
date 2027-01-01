import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def mark_existing_users_onboarded(apps, schema_editor):
    app_label, model_name = settings.AUTH_USER_MODEL.split(".")
    User = apps.get_model(app_label, model_name)
    UserOnboarding = apps.get_model("tasks", "UserOnboarding")
    existing_ids = set(
        UserOnboarding.objects.values_list("user_id", flat=True)
    )
    rows = [
        UserOnboarding(
            user_id=user_id,
            starter_board_created=True,
            tour_completed=False,
        )
        for user_id in User.objects.values_list("pk", flat=True)
        if user_id not in existing_ids
    ]
    if rows:
        UserOnboarding.objects.bulk_create(rows, batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ("tasks", "0021_activitylog_purge_after_auditevent_purge_after_and_more"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="UserOnboarding",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("starter_board_created", models.BooleanField(default=True)),
                ("tour_completed", models.BooleanField(default=False)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "user",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="onboarding",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
        ),
        migrations.RunPython(
            mark_existing_users_onboarded, migrations.RunPython.noop
        ),
    ]
