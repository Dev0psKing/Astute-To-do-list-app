import os
import sys
from pathlib import Path
from django.core.exceptions import ImproperlyConfigured
from django.core.management.utils import get_random_secret_key
import dj_database_url
from dotenv import load_dotenv

# Load environment variables from .env into os.environ
load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent

# Core Security Settings
DEBUG = os.getenv("DEBUG", "False") == "True"
SECRET_KEY = os.getenv("SECRET_KEY")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("SECRET_KEY must be configured when DEBUG is disabled.")
    SECRET_KEY = get_random_secret_key()

ALLOWED_HOSTS = [
    h.strip()
    for h in os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
    if h.strip()
]

CSRF_TRUSTED_ORIGINS = [
    o.strip()
    for o in os.getenv("CSRF_TRUSTED_ORIGINS", "").split(",")
    if o.strip()
]

# Vercel injects these hostnames at build time and at runtime. Register them
# automatically so a fresh deploy works without copying the domain by hand.
for host_var in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
    if vercel_host := os.getenv(host_var):
        ALLOWED_HOSTS.append(vercel_host)
        CSRF_TRUSTED_ORIGINS.append(f"https://{vercel_host}")

# Application Definition
INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.sites",  # Required by django-allauth
    # Third-party Authentication (Email/Password, Password Reset, Google & GitHub OAuth)
    "allauth",
    "allauth.account",
    "allauth.mfa",
    "allauth.socialaccount",
    "allauth.socialaccount.providers.google",
    "allauth.socialaccount.providers.github",
    "allauth.socialaccount.providers.microsoft",
    # Local Application
    "tasks",
]

SITE_ID = 1

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    # Compress HTML/JSON responses: dynamic pages bypass the edge static
    # compression, and on hosted deploys every byte crosses the network.
    "django.middleware.gzip.GZipMiddleware",
    # WhiteNoise serves compressed static JS/CSS directly in production without needing Nginx/S3
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.locale.LocaleMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    # Throttles repeated failed password attempts before the auth view runs.
    "tasks.middleware.LoginRateLimitMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    # Applies the signed-in user's saved language preference.
    "tasks.middleware.UserLanguageMiddleware",
    # Tracks aggregate presence and issues the stable device cookie used by
    # new-device login alerts. Must run after AuthenticationMiddleware.
    "tasks.middleware.PresenceMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "allauth.account.middleware.AccountMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        # Look in root /templates first (for custom auth pages), then inside each app's /templates
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
                "tasks.context_processors.community_stats",
                "tasks.context_processors.auth_language_selector",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# PostgreSQL Database Configuration via DATABASE_URL
_db_url = os.getenv("DATABASE_URL", "")
# Fall back to a local SQLite file when DATABASE_URL is unset. Without this,
# dj-database-url yields Django's dummy backend and every DB-touching build
# step fails ("Please supply the ENGINE value"): Vercel Preview deployments
# have no environment variables unless they are explicitly added for the
# Preview environment, so `createcachetable`/`migrate` in vercel.json's
# build command crashed the whole preview build. With the fallback those
# steps succeed against a throwaway file during the build; Production and
# Preview runtimes still use the real DATABASE_URL when it is configured.
# Reuse PostgreSQL connections between invocations on warm serverless
# instances instead of paying a fresh TLS handshake on every request.
# CONN_HEALTH_CHECKS drops dead sockets (for example after a database restart
# or when an idle function is thawed) before a request uses them.
DATABASES = {
    "default": dj_database_url.parse(
        _db_url or f"sqlite:///{(BASE_DIR / 'db.sqlite3').as_posix()}",
        conn_max_age=0 if "test" in sys.argv else 600,
        conn_health_checks="test" not in sys.argv,
        # Only Postgres understands sslmode. This keeps SQLite usable even when
        # DEBUG=False (e.g. a small self-hosted install).
        ssl_require=not DEBUG
        and _db_url.split(":", 1)[0] in {"postgres", "postgresql"},
    )
}

# Use fast local SQLite when running `python manage.py test` on laptop
# GitHub Actions CI sets CI=true so it tests against the real Postgres 16 container
if "test" in sys.argv and not os.getenv("CI"):
    DATABASES["default"] = {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "test_db.sqlite3",
    }

# Neon and other PgBouncer-backed pools run in transaction mode, where named
# server-side cursors can be dropped between fetches. Django's QuerySet.iterator()
# uses them by default, which surfaced as InvalidCursorName during sign-in.
# Set after the test override so the safeguard stays verifiable in the suite.
DATABASES["default"]["DISABLE_SERVER_SIDE_CURSORS"] = True

# Password Validation (prevents weak passwords on signup)
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

AUTHENTICATION_BACKENDS = [
    "django.contrib.auth.backends.ModelBackend",
    "allauth.account.auth_backends.AuthenticationBackend",
]

# Authentication & Session Persistence Rules
LOGIN_URL = "/accounts/login/"
LOGIN_REDIRECT_URL = "/"
LOGOUT_REDIRECT_URL = "/accounts/login/"

ACCOUNT_LOGIN_METHODS = {"email"}
ACCOUNT_SIGNUP_FIELDS = ["email*", "password1*", "password2*"]
ACCOUNT_FORMS = {
    "signup": "tasks.forms.SignupForm",
    "change_email": "tasks.forms.ChangeEmailForm",
}
ACCOUNT_UNIQUE_EMAIL = True
ACCOUNT_EMAIL_VERIFICATION = "mandatory"
# Verify email ownership with a short numeric code instead of a link. Codes
# work in the installed PWA and across devices, do not leak through URL logs
# or email scanner prefetching, and stay inside the current verification flow.
ACCOUNT_EMAIL_VERIFICATION_BY_CODE_ENABLED = True
ACCOUNT_EMAIL_VERIFICATION_BY_CODE_MAX_ATTEMPTS = 3
ACCOUNT_EMAIL_VERIFICATION_BY_CODE_TIMEOUT = 15 * 60
ACCOUNT_EMAIL_VERIFICATION_BY_CODE_FORMAT = {
    "numeric": True,
    "length": 6,
    "dashed": False,
}
ACCOUNT_EMAIL_VERIFICATION_SUPPORTS_RESEND = 2
ACCOUNT_EMAIL_VERIFICATION_SUPPORTS_CHANGE = 2
ACCOUNT_LOGOUT_ON_GET = False  # Enforces POST logout with CSRF protection
SESSION_COOKIE_AGE = 1209600  # Sessions persist across refreshes for 14 days
# Presence tracking below refreshes active sessions periodically. Avoid a
# session UPDATE on every API poll and sync heartbeat.
SESSION_SAVE_EVERY_REQUEST = False

# Two-factor authentication (TOTP authenticator apps + recovery codes).
# allauth's /accounts/2fa/ routes are mounted through the existing include.
MFA_TOTP_ISSUER = "Todo-List"
MFA_SUPPORTED_TYPES = ["totp", "recovery_codes"]
# Email ownership must be verified before an address is used as an identity.
MFA_ALLOW_UNVERIFIED_EMAIL = False

# Social sign-in (Google / Microsoft / GitHub). The auth pages render a
# button per provider automatically once its OAuth credentials are
# configured. Google credentials come from the environment (GOOGLE_CLIENT_ID
# and GOOGLE_CLIENT_SECRET in .env locally and in the Vercel project), or
# from a SocialApp row in Django admin / scripts/setup_social_login.py.
# Environment credentials win if both are present (see
# tasks.socialaccount_adapter). Microsoft "common" accepts personal and
# work/school accounts.
def _google_app_from_env() -> dict[str, str] | None:
    client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        return None
    return {
        "client_id": client_id,
        "secret": client_secret,
        "name": "Astute Google",
    }


SOCIALACCOUNT_PROVIDERS = {
    "google": {},
    "microsoft": {"tenant": "common"},
}
_google_app = _google_app_from_env()
if _google_app:
    SOCIALACCOUNT_PROVIDERS["google"]["APP"] = _google_app
# Social accounts cannot sign in to or connect with an existing account based
# only on an email match. Users must connect providers from an authenticated
# account.
SOCIALACCOUNT_EMAIL_AUTHENTICATION = False
SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT = False
SOCIALACCOUNT_EMAIL_VERIFICATION = "mandatory"
SOCIALACCOUNT_ADAPTER = "tasks.socialaccount_adapter.AstuteSocialAccountAdapter"
SOCIALACCOUNT_FORMS = {"signup": "tasks.forms.SocialSignupForm"}

# Login throttling. The default cache is per-process; set a shared cache
# (Redis/Memcached) if you ever run multiple web workers.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "todo-login-throttle",
    }
}
# Vercel Functions do not share LocMem between instances, which would make the
# throttle per-instance. The database cache is shared through Neon instead;
# `createcachetable` runs in vercel.json's build step.
if os.getenv("VERCEL") or os.getenv("USE_DB_CACHE") == "True":
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.db.DatabaseCache",
            "LOCATION": "django_cache",
        }
    }
LOGIN_RATE_LIMIT = int(os.getenv("LOGIN_RATE_LIMIT", "10"))
LOGIN_RATE_WINDOW = int(os.getenv("LOGIN_RATE_WINDOW", "300"))

# Email (console in development; production must use a deliverable backend).
# An explicit EMAIL_BACKEND always takes precedence.
def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None or not value.strip():
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


SITE_NAME = os.getenv("SITE_NAME", "Astute").strip() or "Astute"
# Absolute base URL used for links inside emails. Keeping it explicit means a
# digest or login alert links to the public site even when it was sent by a
# cron job or management command.
SITE_URL = (
    os.getenv("SITE_URL", "https://www.todo.uwabor.me").strip()
    or "https://www.todo.uwabor.me"
).rstrip("/")
_custom_subject_prefix = os.getenv("ACCOUNT_EMAIL_SUBJECT_PREFIX", "").strip()
ACCOUNT_EMAIL_SUBJECT_PREFIX = (
    f"{_custom_subject_prefix} " if _custom_subject_prefix else f"[{SITE_NAME}] "
)

RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()
_raw_email_host = os.getenv("EMAIL_HOST", "").strip()
DEFAULT_FROM_EMAIL = (
    os.getenv("DEFAULT_FROM_EMAIL", "").strip() or "Astute <noreply@todoapp.local>"
)
EMAIL_HOST = _raw_email_host or "localhost"
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_SSL = _env_bool("EMAIL_USE_SSL", default=EMAIL_PORT == 465)
EMAIL_USE_TLS = _env_bool("EMAIL_USE_TLS", default=not EMAIL_USE_SSL)
EMAIL_TIMEOUT = float(os.getenv("EMAIL_TIMEOUT", "10"))


def _email_backend_from_env(debug: bool) -> str:
    email_backend = os.getenv("EMAIL_BACKEND", "").strip()
    resend_api_key = os.getenv("RESEND_API_KEY", "").strip()
    email_host = os.getenv("EMAIL_HOST", "").strip()
    if not email_backend:
        if resend_api_key:
            email_backend = "tasks.email_backends.ResendEmailBackend"
        elif email_host:
            email_backend = "django.core.mail.backends.smtp.EmailBackend"
        else:
            email_backend = "django.core.mail.backends.console.EmailBackend"
    if (
        not debug
        and email_backend == "django.core.mail.backends.console.EmailBackend"
    ):
        raise ImproperlyConfigured(
            "Configure a deliverable email backend when DEBUG is disabled."
        )
    return email_backend


EMAIL_BACKEND = _email_backend_from_env(DEBUG)

# Vercel Cron attaches `Authorization: Bearer $CRON_SECRET` to scheduled runs.
# Without this the reminder endpoint refuses every request.
CRON_SECRET = os.getenv("CRON_SECRET", "")

# Aggregate community counters shown in the sidebar ("X members · Y active
# now"). Only counts leave the server: staff, demo accounts and configured
# email domains are excluded before anything is counted.
STATS_ACTIVE_WINDOW_MINUTES = int(os.getenv("STATS_ACTIVE_WINDOW_MINUTES", "5"))
STATS_CACHE_TTL = int(os.getenv("STATS_CACHE_TTL", "60"))
# A board viewer stays listed as "viewing" until this many seconds after their
# last sync poll. Clients poll every 4s while visible, so 45s tolerates a few
# missed polls before dropping someone from the presence list.
BOARD_PRESENCE_TTL_SECONDS = int(os.getenv("BOARD_PRESENCE_TTL_SECONDS", "45"))
PRESENCE_THROTTLE_SECONDS = int(os.getenv("PRESENCE_THROTTLE_SECONDS", "60"))
STATS_EXCLUDED_EMAIL_DOMAINS = [
    domain.strip().lower()
    for domain in os.getenv("STATS_EXCLUDED_EMAIL_DOMAINS", "todoapp.demo").split(",")
    if domain.strip()
]
# Public one-click demo sandbox on the landing page. The defaults match the
# seeded bench account from `manage.py seed_judge`; override both variables
# (and reseed) to rotate the demo credentials. Never point these at a real
# account: anyone can sign in to it from the landing page.
DEMO_LOGIN_EMAIL = os.getenv("DEMO_LOGIN_EMAIL", "judge@todoapp.demo")
DEMO_LOGIN_PASSWORD = os.getenv("DEMO_LOGIN_PASSWORD", "JudgeDemoPassword2026!")

# The app owner can open /insights/ to see real vs test members and workspace
# activity. Staff accounts can open it too. Comma-separated emails.
OWNER_EMAILS = [
    email.strip().lower()
    for email in os.getenv("OWNER_EMAILS", "legendarycolins@yahoo.com").split(",")
    if email.strip()
]
# Email domains treated as test/QA signups in the owner analytics breakdown.
# This only classifies accounts for /insights/; to hide those accounts from the
# public counter as well, add the domain to STATS_EXCLUDED_EMAIL_DOMAINS.
ANALYTICS_TEST_EMAIL_DOMAINS = [
    domain.strip().lower()
    for domain in os.getenv(
        "ANALYTICS_TEST_EMAIL_DOMAINS", "example.com,example.org,example.net"
    ).split(",")
    if domain.strip()
]

# Signed unsubscribe links stay usable for this many days.
UNSUBSCRIBE_TOKEN_MAX_AGE_DAYS = int(os.getenv("UNSUBSCRIBE_TOKEN_MAX_AGE_DAYS", "90"))

# Collaboration invites sent by email stay pending for this many days.
INVITATION_EXPIRY_DAYS = int(os.getenv("INVITATION_EXPIRY_DAYS", "14"))

# Bug reports and feedback submitted from the signed-in Help pages are emailed
# to this inbox (with the sender as Reply-To) and stored as FeedbackReport rows.
FEEDBACK_EMAIL = (
    os.getenv("FEEDBACK_EMAIL", "").strip() or "legendarycolins@yahoo.com"
)
# Per-user throttle for bug report and feedback submissions. Both flows share
# one counter so a person cannot flood either inbox.
FEEDBACK_RATE_LIMIT = int(os.getenv("FEEDBACK_RATE_LIMIT", "5"))
FEEDBACK_RATE_WINDOW = int(os.getenv("FEEDBACK_RATE_WINDOW", "600"))

# Production HTTPS Hardening (automatically activates when DEBUG=False)
if not DEBUG:
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    # The app is HTTPS-only in production; ask browsers to remember that.
    SECURE_HSTS_SECONDS = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True

# --- Community Suite feature flags (Gate 2-5) -------------------------------
# Every feature is enabled by default and can still be disabled per deployment
# by setting its FEATURE_* environment variable to a false value.
FEATURE_COMMENTS = _env_bool("FEATURE_COMMENTS", True)
FEATURE_NOTIFICATIONS = _env_bool("FEATURE_NOTIFICATIONS", True)
FEATURE_AUDIT = _env_bool("FEATURE_AUDIT", True)
FEATURE_TEMPLATES = _env_bool("FEATURE_TEMPLATES", True)
FEATURE_CALENDAR = _env_bool("FEATURE_CALENDAR", True)
FEATURE_TRANSFER = _env_bool("FEATURE_TRANSFER", True)
FEATURE_GUEST_LINKS = _env_bool("FEATURE_GUEST_LINKS", True)
FEATURE_OFFLINE = _env_bool("FEATURE_OFFLINE", True)
FEATURE_LOW_DATA = _env_bool("FEATURE_LOW_DATA", True)
FEATURE_I18N = _env_bool("FEATURE_I18N", True)

# Guest link brute-force throttling (per token + client fingerprint).
GUEST_LINK_RATE_LIMIT = int(os.getenv("GUEST_LINK_RATE_LIMIT", "8"))
GUEST_LINK_RATE_WINDOW = int(os.getenv("GUEST_LINK_RATE_WINDOW", "300"))

# Internationalization
LANGUAGE_CODE = "en"
LANGUAGES = [
    ("en", "English"),
    ("fr", "Français"),
    ("es", "Español"),
    ("pt", "Português"),
    ("sw", "Kiswahili"),
]
LOCALE_PATHS = [BASE_DIR / "locale"]
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

# Static Files (Compiled TypeScript & Tailwind CSS)
STATIC_URL = "/static/"
STATICFILES_DIRS = [BASE_DIR / "static"]
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "staticfiles": {
        # Hashed, compressed files in production; plain files for local DEBUG so
        # the dev server and test runner never depend on a prior collectstatic.
        "BACKEND": (
            "django.contrib.staticfiles.storage.StaticFilesStorage"
            if DEBUG
            else "whitenoise.storage.CompressedManifestStaticFilesStorage"
        ),
    },
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"