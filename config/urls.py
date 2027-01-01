"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.shortcuts import render
from django.urls import path, include
from django.views.decorators.cache import cache_control
from django.views.i18n import JavaScriptCatalog

from tasks import views as task_views


def handler429(request):
    """Renders the styled rate-limit page without caching the response."""
    response = render(request, "429.html", status=429)
    response["Cache-Control"] = "no-store"
    return response


urlpatterns = [
    path("admin/", admin.site.urls),
    # Compiled django-domain catalog for frontend and inline script translations.
    path(
        "jsi18n/",
        cache_control(no_store=True)(JavaScriptCatalog.as_view(domain="django")),
        name="javascript_catalog",
    ),
    # Email addresses: allauth view subclass adding real MFA state (see tasks.views).
    path("accounts/email/", task_views.AccountEmailView.as_view(), name="account_email"),
    # Email verification code page: project subclass adds no-store caching,
    # pending-email change validation, and safe handling of invalid change forms.
    path(
        "accounts/confirm-email/",
        task_views.EmailVerificationCodeView.as_view(),
        name="account_email_verification_sent",
    ),
    # Stores a language choice made on the shared auth pages before login.
    path(
        "accounts/language/",
        task_views.set_auth_language,
        name="set_auth_language",
    ),
    # Handles /accounts/login/, /accounts/signup/, /accounts/logout/, /accounts/password/reset/, and OAuth
    path("accounts/", include("allauth.urls")),
    # All application routes and JSON endpoints
    path("", include("tasks.urls")),
]