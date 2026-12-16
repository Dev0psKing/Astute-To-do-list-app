from django.urls import path
from . import views

urlpatterns = [
    # Main app shell (redirects to /accounts/login/ if signed out)
    path("", views.dashboard, name="dashboard"),

    # List endpoints
    path("api/lists/", views.list_create_or_get, name="api_lists"),
    path("api/lists/<uuid:list_id>/", views.list_detail_update_delete, name="api_list_detail"),
    path("api/lists/<uuid:list_id>/share/", views.list_share, name="api_list_share"),
    path("api/lists/<uuid:list_id>/clear-completed/", views.clear_completed, name="api_clear_completed"),
    path("api/lists/<uuid:list_id>/reorder/", views.reorder_items, name="api_reorder_items"),

    # Item endpoints
    path("api/lists/<uuid:list_id>/items/", views.item_create, name="api_item_create"),
    path("api/items/<uuid:item_id>/", views.item_update_delete, name="api_item_detail"),
]