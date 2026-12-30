from allauth.account.adapter import get_adapter
from allauth.account.forms import (
    ChangeEmailForm as AllauthChangeEmailForm,
    SignupForm as AllauthSignupForm,
)
from allauth.socialaccount.forms import SignupForm as AllauthSocialSignupForm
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
            "comment_emails",
            "assignment_emails",
            "mention_emails",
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


class SocialSignupForm(AllauthSocialSignupForm):
    """Style allauth's fallback social-signup form to match the auth pages."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        autocomplete = {
            "email": "email",
            "username": "username",
            "first_name": "given-name",
            "last_name": "family-name",
        }
        for name, field in self.fields.items():
            field.widget.attrs.setdefault("class", "auth-input")
            if name in autocomplete:
                field.widget.attrs.setdefault("autocomplete", autocomplete[name])
            if name == "email":
                field.widget.attrs.setdefault("placeholder", "you@example.com")
        if self.is_bound:
            for name in self.errors:
                field = self.fields.get(name)
                if field is not None:
                    field.widget.attrs["aria-invalid"] = "true"
                    field.widget.attrs["aria-describedby"] = f"id_{name}-error"


class ChangeEmailForm(AllauthChangeEmailForm):
    """Allauth change-email form with a case-insensitive current-address check."""

    def clean_email(self):
        email = (self.cleaned_data.get("email") or "").strip()
        current = (self.email or "").strip().lower()
        if current and email.lower() == current:
            raise get_adapter().validation_error("same_as_current")
        return super().clean_email()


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


class AccountDeletionForm(forms.Form):
    email_confirmation = forms.EmailField(
        label="Email address",
        widget=forms.EmailInput(
            attrs={"class": "field-control", "autocomplete": "email"}
        ),
    )

    def __init__(self, *args, user, **kwargs):
        super().__init__(*args, **kwargs)
        self.user = user

    def clean_email_confirmation(self):
        email = self.cleaned_data["email_confirmation"].strip()
        if email.casefold() != self.user.email.strip().casefold():
            raise forms.ValidationError(
                "Enter your current email address to confirm account deletion."
            )
        return email


class _FeedbackForm(forms.Form):
    """Shared validation for bug reports and feedback messages."""

    subject = forms.CharField(
        max_length=150,
        strip=True,
        widget=forms.TextInput(attrs={"class": "field-control", "autocomplete": "off"}),
    )
    message = forms.CharField(
        max_length=4000,
        strip=True,
        widget=forms.Textarea(attrs={"class": "field-control", "rows": 7}),
    )
    page_url = forms.CharField(
        label="Board or page (optional)",
        max_length=300,
        required=False,
        strip=True,
        widget=forms.TextInput(attrs={"class": "field-control", "autocomplete": "off"}),
    )
    # Honeypot: hidden from people, tempting to simple spam bots. A filled
    # value rejects the submission before any record or email is created.
    website = forms.CharField(
        required=False,
        widget=forms.TextInput(
            attrs={"class": "hp-field", "tabindex": "-1", "autocomplete": "off"}
        ),
    )

    def clean(self):
        cleaned = super().clean()
        if (cleaned.get("website") or "").strip():
            raise forms.ValidationError(
                "Could not send this message. Please try again."
            )
        return cleaned


class BugReportForm(_FeedbackForm):
    """Fields and copy for the Report a bug page."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["subject"].label = "What went wrong?"
        self.fields["subject"].widget.attrs["placeholder"] = "Short summary of the bug"
        self.fields["message"].label = "What happened?"
        self.fields["message"].widget.attrs["placeholder"] = (
            "What you did, what you expected, and what happened instead."
        )
        self.fields["message"].help_text = (
            "Include the steps you took and what you expected to see. "
            "Screenshots can't be attached here, so describe anything visual."
        )
        self.fields["page_url"].label = "Board or page (optional)"
        self.fields["page_url"].widget.attrs["placeholder"] = (
            "For example: Groceries list on the Home board"
        )


class FeedbackForm(_FeedbackForm):
    """Fields and copy for the Send feedback page."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["subject"].label = "Topic"
        self.fields["subject"].widget.attrs["placeholder"] = (
            "What is your feedback about?"
        )
        self.fields["message"].label = "Your feedback"
        self.fields["message"].widget.attrs["placeholder"] = (
            "What works well, what feels rough, or what would you like to see next?"
        )
        self.fields["message"].help_text = (
            "Tell us what you like, what is confusing, or what you'd like to see next."
        )
        self.fields["page_url"].label = "Related board or page (optional)"
        self.fields["page_url"].widget.attrs["placeholder"] = (
            "Optional: the board or page you were using"
        )
