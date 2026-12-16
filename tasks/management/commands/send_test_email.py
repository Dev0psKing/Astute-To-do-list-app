from django.conf import settings
from django.core.mail import send_mail
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Send a test email to verify the configured email backend."

    def add_arguments(self, parser):
        parser.add_argument(
            "recipient",
            help="Email address to send the test message to.",
        )

    def handle(self, *args, **options):
        recipient = options["recipient"].strip()
        if "@" not in recipient or recipient.startswith("@") or recipient.endswith("@"):
            raise CommandError("Provide a valid recipient email address.")

        try:
            sent = send_mail(
                "Astute email test",
                (
                    "This is a test message from Astute. If you received it, "
                    "password resets, account emails and due reminders can be delivered."
                ),
                settings.DEFAULT_FROM_EMAIL,
                [recipient],
                fail_silently=False,
            )
        except Exception as exc:
            raise CommandError(f"Email delivery failed: {exc}") from exc

        if not sent:
            raise CommandError(
                "Email delivery returned 0 messages. Check EMAIL_BACKEND and recipient."
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"Sent test email to {recipient} from {settings.DEFAULT_FROM_EMAIL} "
                f"via {settings.EMAIL_BACKEND}."
            )
        )
