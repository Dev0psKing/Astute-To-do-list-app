from allauth.account.forms import SignupForm as AllauthSignupForm
from django import forms

from .accounts import clean_name, join_name, split_name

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


class SignupForm(AllauthSignupForm):
    """Allauth signup form that also collects the account's display name."""

    name = forms.CharField(
        label="Your name",
        max_length=150,
        strip=True,
        widget=forms.TextInput(
            attrs={
                "class": "field",
                "autocomplete": "name",
                "placeholder": "Name shown on invitations",
            }
        ),
        help_text="Shown on invitations you send.",
    )

    def save(self, request):
        user = super().save(request)
        user.first_name, user.last_name = split_name(self.cleaned_data.get("name", ""))
        user.save(update_fields=["first_name", "last_name"])
        return user


class ProfileNameForm(forms.Form):
    """Edits the name shown on invitations for an existing account."""

    name = forms.CharField(
        label="Your name",
        max_length=150,
        required=False,
        strip=True,
        widget=forms.TextInput(
            attrs={
                "class": "field-control",
                "autocomplete": "name",
                "placeholder": "Name shown on invitations",
            }
        ),
        help_text=(
            "Shown on invitations you send and to people you share boards or lists with. "
            "Leave blank to show your email address instead."
        ),
    )

    def __init__(self, *args, user=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.user = user
        if user is not None and not self.is_bound:
            self.initial["name"] = join_name(user.first_name, user.last_name)

    def clean_name(self):
        return clean_name(self.cleaned_data.get("name"))

    def save(self):
        self.user.first_name, self.user.last_name = split_name(
            self.cleaned_data.get("name", "")
        )
        self.user.save(update_fields=["first_name", "last_name"])
        return self.user
