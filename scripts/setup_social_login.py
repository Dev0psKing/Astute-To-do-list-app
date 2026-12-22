"""Register Google/Microsoft OAuth credentials in the Astute database.

For Google, setting GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the
environment (.env locally, or the Vercel project for deployments) is the
preferred setup and needs no database record. This script remains for
Microsoft, or for deployments that keep credentials in the database
socialaccount_socialapp table instead.

Run this yourself in a local terminal (never paste secrets into chat):

    .\\.venv\\Scripts\\python.exe scripts\\setup_social_login.py

Which database it writes to is decided by DATABASE_URL in the environment,
falling back to the repo .env (local SQLite). To register credentials for
production/preview instead, point DATABASE_URL at the Neon pooled
connection string for that session first, for example in PowerShell:

    $env:DATABASE_URL = "postgresql://<user>:<password>@<host>/<db>?sslmode=require"
    .\\.venv\\Scripts\\python.exe scripts\\setup_social_login.py
    Remove-Item Env:DATABASE_URL

Secrets are read with getpass (typing is hidden), are never printed, and
are stored only in the socialaccount_socialapp row. The client IDs/secrets
themselves come from the Google Cloud Console / Microsoft Entra app
registration for this project; redirect URIs are printed at the end.
"""

import getpass
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import django  # noqa: E402

django.setup()

from django.conf import settings  # noqa: E402
from django.contrib.sites.models import Site  # noqa: E402

from allauth.socialaccount.models import SocialApp  # noqa: E402

# Branch-preview alias on Vercel; add it as a redirect URI alongside the
# production domain when testing on preview deployments.
PREVIEW_HOST = "astute-to-do-list-app-git-featu-6f4dd7-beinglegendarys-projects.vercel.app"

PROVIDERS = {
    "google": "Google",
    "microsoft": "Microsoft",
}


def ensure_site() -> Site:
    """Return the SITE_ID site, fixing the stock example.com domain."""
    host = urlparse(settings.SITE_URL).hostname or "www.todo.uwabor.me"
    site, _created = Site.objects.get_or_create(
        id=settings.SITE_ID,
        defaults={"domain": host, "name": settings.SITE_NAME},
    )
    if site.domain in ("", "example.com"):
        site.domain = host
        site.save(update_fields=["domain"])
    return site


def save_social_app(provider: str, client_id: str, secret: str) -> SocialApp:
    """Create or update the SocialApp for a provider on the current site."""
    site = ensure_site()
    app = SocialApp.objects.filter(provider=provider).order_by("pk").first()
    if app is None:
        app = SocialApp(provider=provider, name=f"Astute {PROVIDERS[provider]}")
    app.client_id = client_id
    app.secret = secret
    app.save()
    app.sites.add(site)
    return app


def callback_uris(provider: str) -> list[str]:
    prod_host = urlparse(settings.SITE_URL).hostname or "www.todo.uwabor.me"
    path = f"accounts/{provider}/login/callback/"
    return [
        f"https://{prod_host}/{path}",
        f"https://{PREVIEW_HOST}/{path}",
        f"http://localhost:8000/{path}",
    ]


def prompt_nonempty(label: str, *, secret: bool = False) -> str:
    while True:
        value = getpass.getpass(label) if secret else input(label).strip()
        if value:
            return value.strip()
        print("Value is required; try again.")


def main() -> int:
    db = settings.DATABASES["default"]
    engine = db["ENGINE"].rsplit(".", 1)[-1]
    target = db.get("HOST") or db.get("NAME")
    is_sqlite = "sqlite" in db["ENGINE"]
    print(f"Target database: {engine} @ {target}")
    if is_sqlite:
        print("This looks like the local SQLite development database.")
    expected = "local" if is_sqlite else "yes"
    confirm = input(f"Type '{expected}' to write social-login credentials to it: ")
    if confirm.strip().lower() != expected:
        print("Aborted; nothing was changed.")
        return 1

    print("\nProviders to configure:")
    print("  1) Google")
    print("  2) Microsoft")
    print("  3) Both")
    choice = input("Choose 1, 2 or 3: ").strip()
    if choice == "1":
        providers = ["google"]
    elif choice == "2":
        providers = ["microsoft"]
    elif choice == "3":
        providers = ["google", "microsoft"]
    else:
        print("Aborted; unknown choice.")
        return 1

    for provider in providers:
        print(f"\n-- {PROVIDERS[provider]} --")
        provider_settings = settings.SOCIALACCOUNT_PROVIDERS.get(provider) or {}
        if provider_settings.get("APP"):
            print(
                "Already configured through environment variables; "
                "skipping the database record."
            )
            continue
        client_id = prompt_nonempty("Client ID: ")
        secret = prompt_nonempty("Client secret (hidden): ", secret=True)
        app = save_social_app(provider, client_id, secret)
        secret = None  # drop the reference; it lives only in the database now
        print(f"Saved {provider} app (client_id ...{app.client_id[-6:]}) for site id={settings.SITE_ID}.")

    print("\nMake sure these redirect URIs are registered in the provider console:")
    for provider in providers:
        for uri in callback_uris(provider):
            print(f"  {provider}: {uri}")
    print("\nDone. Reload /accounts/login/ — the provider button(s) should appear.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
