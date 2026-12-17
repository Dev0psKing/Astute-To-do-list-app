from django.urls import path
from . import community_views, views

urlpatterns = [
    # Main app shell (redirects to /accounts/login/ if signed out)
    path("", views.dashboard, name="dashboard"),

    # Public health probe (no login required)
    path("health", views.health, name="health"),

    # Public help and FAQ hub (no login required)
    path("docs/", views.docs_hub, name="docs_hub"),

    # Signed-in help flows: bug reports and feedback go to separate inbox emails
    path("feedback/bug/", views.report_bug, name="report_bug"),
    path("feedback/feedback/", views.send_feedback, name="send_feedback"),

    # Vercel Cron entry point (bearer-secret protected, no login session)
    path("api/cron/reminders", views.cron_reminders, name="api_cron_reminders"),
    # Aggregate community counts for the sidebar
    path("api/stats/", views.stats, name="api_stats"),
    # Private owner analytics dashboard (owner email or staff only)
    path("insights/", views.owner_insights, name="owner_insights"),

    # Profile display name used on invitations and shared boards
    path("accounts/profile/", views.profile_settings, name="profile_settings"),

    # Notification preferences and signed-token unsubscribe page
    path("accounts/notifications/", views.notification_settings, name="notification_settings"),
    path(
        "accounts/notifications/unsubscribe/",
        views.notification_unsubscribe,
        name="notification_unsubscribe",
    ),

    # Email invitations to boards and single lists
    path("invite/<str:token>/", views.invitation_detail, name="invitation_detail"),
    path(
        "api/invitations/<uuid:invitation_id>/",
        views.invitation_revoke,
        name="api_invitation_revoke",
    ),

    # Workspace endpoints
    path("api/workspaces/", community_views.workspace_list_create, name="api_workspaces"),
    path(
        "api/workspaces/<uuid:workspace_id>/",
        community_views.workspace_detail,
        name="api_workspace_detail",
    ),
    path(
        "api/workspaces/<uuid:workspace_id>/members/",
        community_views.workspace_members,
        name="api_workspace_members",
    ),
    path(
        "api/workspaces/<uuid:workspace_id>/members/<int:user_id>/",
        community_views.workspace_member_detail,
        name="api_workspace_member_detail",
    ),

    # Label endpoints
    path(
        "api/boards/<uuid:board_id>/labels/",
        community_views.board_labels,
        name="api_board_labels",
    ),
    path(
        "api/labels/<uuid:label_id>/",
        community_views.label_detail,
        name="api_label_detail",
    ),

    # Board endpoints
    path("api/boards/", views.board_create_or_get, name="api_boards"),
    path("api/boards/<uuid:board_id>/", views.board_detail, name="api_board_detail"),
    path("api/boards/<uuid:board_id>/restore/", views.board_restore, name="api_board_restore"),
    path("api/boards/<uuid:board_id>/activity/", views.board_activity, name="api_board_activity"),
    path("api/boards/<uuid:board_id>/sync/", views.board_sync, name="api_board_sync"),
    path("api/boards/<uuid:board_id>/members/", views.board_member_create, name="api_board_members"),
    path(
        "api/boards/<uuid:board_id>/members/<int:user_id>/",
        views.board_member_detail,
        name="api_board_member_detail",
    ),

    # List endpoints
    path("api/lists/", views.list_create_or_get, name="api_lists"),
    path("api/lists/<uuid:list_id>/", views.list_detail_update_delete, name="api_list_detail"),
    path("api/lists/<uuid:list_id>/share/", views.list_share, name="api_list_share"),
    path(
        "api/lists/<uuid:list_id>/share/<int:user_id>/",
        views.list_unshare,
        name="api_list_unshare",
    ),
    path("api/lists/<uuid:list_id>/restore/", views.list_restore, name="api_list_restore"),
    path("api/lists/<uuid:list_id>/activity/", views.list_activity, name="api_list_activity"),
    path("api/lists/<uuid:list_id>/clear-completed/", views.clear_completed, name="api_clear_completed"),
    path("api/lists/<uuid:list_id>/reorder/", views.reorder_items, name="api_reorder_items"),

    # Item endpoints
    path("api/lists/<uuid:list_id>/items/", views.item_create, name="api_item_create"),
    path("api/items/<uuid:item_id>/", views.item_update_delete, name="api_item_detail"),
    path("api/items/<uuid:item_id>/move/", views.item_move, name="api_item_move"),
    path("api/items/<uuid:item_id>/restore/", views.item_restore, name="api_item_restore"),

    # Cross-list features
    path("api/search/", views.search_items, name="api_search"),
    path("api/trash/", views.trash, name="api_trash"),
    path("api/export/", views.export_data, name="api_export"),
    path("api/import/", views.import_data, name="api_import"),

    # PWA assets served from the root so the service worker controls the whole app
    path("manifest.webmanifest", views.manifest, name="pwa_manifest"),
    path("sw.js", views.service_worker, name="pwa_service_worker"),
]
