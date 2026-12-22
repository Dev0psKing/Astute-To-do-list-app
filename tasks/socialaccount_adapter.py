from allauth.socialaccount.adapter import DefaultSocialAccountAdapter


class AstuteSocialAccountAdapter(DefaultSocialAccountAdapter):
    """Treat environment-configured OAuth apps as the source of truth.

    django-allauth merges database-backed SocialApp rows with apps declared in
    ``SOCIALACCOUNT_PROVIDERS``. If both exist for the same provider, login
    raises ``MultipleObjectsReturned``. Filter out a leftover database row
    when the same provider is configured through the environment.
    """

    def list_apps(self, request, provider=None, client_id=None):
        apps = super().list_apps(
            request, provider=provider, client_id=client_id
        )
        env_providers = {app.provider for app in apps if app.pk is None}
        return [
            app
            for app in apps
            if app.pk is None or app.provider not in env_providers
        ]
