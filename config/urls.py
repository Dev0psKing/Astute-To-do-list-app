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
from django.urls import path, include

from tasks import views as task_views

urlpatterns = [
    path("admin/", admin.site.urls),
    # Email addresses: allauth view subclass adding real MFA state (see tasks.views).
    path("accounts/email/", task_views.AccountEmailView.as_view(), name="account_email"),
    # Handles /accounts/login/, /accounts/signup/, /accounts/logout/, /accounts/password/reset/, and OAuth
    path("accounts/", include("allauth.urls")),
    # All application routes and JSON endpoints
    path("", include("tasks.urls")),
]