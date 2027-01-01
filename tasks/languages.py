"""Interface language metadata shared by auth and account flows."""

from __future__ import annotations

from django.conf import settings
from django.utils import translation

LANGUAGE_SESSION_KEY = "_astute_language"
SIGNUP_LANGUAGE_SESSION_KEY = "_astute_signup_language"

# Flags are decorative companions to the native language names; every option
# still has a visible text label so the selector never relies on color alone.
LANGUAGE_FLAGS = {
    "en": "flags/gb.svg",
    "fr": "flags/fr.svg",
    "es": "flags/es.svg",
    "pt": "flags/pt.svg",
    "sw": "flags/tz.svg",
}
DEFAULT_LANGUAGE_FLAG = "flags/gb.svg"


def allowed_language_codes():
    """Returns the language codes enabled in settings.LANGUAGES."""
    return {code for code, _ in settings.LANGUAGES}


def normalize_language_code(value):
    """Maps regional variants to a configured language code, or None."""
    if not isinstance(value, str):
        return None
    code = value.strip().lower().replace("_", "-")
    allowed = allowed_language_codes()
    if code in allowed:
        return code
    base = code.split("-")[0]
    return base if base in allowed else None


def language_options():
    """Returns fresh option dicts so callers can annotate them safely."""
    return [
        {
            "code": code,
            "name": name,
            "flag": LANGUAGE_FLAGS.get(code, DEFAULT_LANGUAGE_FLAG),
        }
        for code, name in settings.LANGUAGES
    ]


def current_language_code():
    """Returns the active interface language as a configured language code."""
    fallback = settings.LANGUAGES[0][0] if settings.LANGUAGES else "en"
    return (
        normalize_language_code(translation.get_language())
        or normalize_language_code(settings.LANGUAGE_CODE)
        or fallback
    )


def signup_language_for_request(request):
    """Returns the language a new account should inherit from its signup request."""
    if request is None:
        return None
    session = getattr(request, "session", None)
    if session is not None:
        language = normalize_language_code(
            session.pop(SIGNUP_LANGUAGE_SESSION_KEY, None)
        )
        if language:
            return language
    cookies = getattr(request, "COOKIES", None) or {}
    language = normalize_language_code(cookies.get(settings.LANGUAGE_COOKIE_NAME))
    if language:
        return language
    return normalize_language_code(translation.get_language())
