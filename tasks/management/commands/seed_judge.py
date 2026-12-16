from datetime import timedelta
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone
from tasks.models import TodoItem, TodoList

User = get_user_model()


class Command(BaseCommand):
    help = "Creates or resets the Judge test account with sample lists and tasks."

    def handle(self, *args, **options):
        email = "judge@todoapp.demo"
        password = "JudgeDemoPassword2026!"

        user, created = User.objects.get_or_create(
            email=email,
            defaults={"username": "judge_demo"},
        )
        user.set_password(password)
        user.save()

        # Clear existing lists on this demo account so re-running is idempotent
        TodoList.objects.filter(owner=user).delete()

        today = timezone.localdate()

        work_list = TodoList.objects.create(title="Product Launch Checklist", owner=user)
        TodoItem.objects.create(
            todo_list=work_list,
            text="Review deployment security & HTTPS headers",
            is_done=True,
            position=0,
        )
        TodoItem.objects.create(
            todo_list=work_list,
            text="Finalize README documentation & demo account",
            is_done=False,
            due_date=today + timedelta(days=2),
            position=1,
        )
        TodoItem.objects.create(
            todo_list=work_list,
            text="Fix overdue mobile Safari layout bug",
            is_done=False,
            due_date=today - timedelta(days=1),
            position=2,
        )

        personal_list = TodoList.objects.create(title="Weekend Errands", owner=user)
        TodoItem.objects.create(
            todo_list=personal_list,
            text="Buy coffee beans and oat milk",
            is_done=False,
            position=0,
        )
        TodoItem.objects.create(
            todo_list=personal_list,
            text="Book dentist appointment",
            is_done=True,
            position=1,
        )

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded judge account successfully:\n  Email: {email}\n  Password: {password}"
            )
        )