from django.apps import AppConfig


class TasksConfig(AppConfig):
    name = "tasks"

    def ready(self):
        # Connects the welcome-email and new-device login signal receivers.
        from . import notifications  # noqa: F401
