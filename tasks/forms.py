from django import forms

from .models import NotificationPreference

# Common zones shown in the settings dropdown. Any existing saved value is
# preserved even if it is not listed here.
TIMEZONE_CHOICES = [
    ("UTC", "UTC"),
    ("Africa/Lagos", "Lagos (WAT)"),
    ("Africa/Accra", "Accra (GMT)"),
    ("Africa/Nairobi", "Nairobi (EAT)"),
    ("Africa/Johannesburg", "Johannesburg (SAST)"),
    ("Africa/Cairo", "Cairo (EET)"),
    ("Europe/London", "London"),
    ("Europe/Paris", "Paris / Berlin"),
    ("America/New_York", "New York"),
    ("America/Chicago", "Chicago"),
    ("America/Denver", "Denver"),
    ("America/Los_Angeles", "Los Angeles"),
    ("America/Toronto", "Toronto"),
    ("America/Sao_Paulo", "Sao Paulo"),
    ("Asia/Dubai", "Dubai"),
    ("Asia/Kolkata", "India"),
    ("Asia/Singapore", "Singapore"),
    ("Asia/Tokyo", "Tokyo"),
    ("Australia/Sydney", "Sydney"),
    ("Pacific/Auckland", "Auckland"),
]


class NotificationPreferenceForm(forms.ModelForm):
    timezone = forms.ChoiceField(label="Your timezone", choices=TIMEZONE_CHOICES)

    class Meta:
        model = NotificationPreference
        fields = [
            "deadline_reminders",
            "login_alerts",
            "reminder_lead_days",
            "timezone",
        ]
        widgets = {
            "reminder_lead_days": forms.NumberInput(
                attrs={"class": "field-control", "min": 0, "max": 14, "step": 1}
            ),
            "timezone": forms.Select(attrs={"class": "field-control"}),
        }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        current = (self.instance.timezone or "UTC").strip() or "UTC"
        choices = list(TIMEZONE_CHOICES)
        if current not in {value for value, _ in choices}:
            choices.insert(0, (current, current))
        self.fields["timezone"].choices = choices
