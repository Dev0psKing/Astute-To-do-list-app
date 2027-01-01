from django.urls import path

from . import (
    community_views,
    gate2_views,
    gate3_views,
    gate4_views,
    onboarding,
    pin_views,
    views,
)

urlpatterns = [
    # Root: public landing page when signed out, main app shell when signed in
    path("", views.dashboard, name="dashboard"),

    # Public health probe (no login required)
    path("health", views.health, name="health"),

    # One-click public demo sandbox from the landing page (POST only)
    path("demo/", views.demo_login, name="demo_login"),

    # Public help and FAQ hub (no login required)
    path("docs/", views.docs_hub, name="docs_hub"),
    path("plans/", views.plans_page, name="plans"),

    # Signed-in help flows: bug reports and feedback go to separate inbox emails
    path("feedback/bug/", views.report_bug, name="report_bug"),
    path("feedback/feedback/", views.send_feedback, name="send_feedback"),

    # Vercel Cron entry point (bearer-secret protected, no login session)
    path("api/cron/reminders", views.cron_reminders, name="api_cron_reminders"),
    path("api/cron/maintenance", views.cron_maintenance, name="api_cron_maintenance"),
    # Aggregate community counts for the sidebar
    path("api/stats/", views.stats, name="api_stats"),
    # First-run onboarding state (new account tour, replay completion)
    path("api/me/onboarding/", onboarding.my_onboarding, name="api_my_onboarding"),
    # Private owner analytics dashboard (owner email or staff only)
    path("insights/", views.owner_insights, name="owner_insights"),

    # Profile display name used on invitations and shared boards
    path("accounts/profile/", views.profile_settings, name="profile_settings"),
    path("accounts/delete/", views.account_delete, name="account_delete"),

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
    path(
        "api/workspaces/<uuid:workspace_id>/audit/",
        gate2_views.workspace_audit,
        name="api_workspace_audit",
    ),

    # Gate 2: comments, notifications, audit
    path(
        "api/items/<uuid:item_id>/comments/",
        gate2_views.item_comments,
        name="api_item_comments",
    ),
    path(
        "api/comments/<uuid:comment_id>/",
        gate2_views.comment_detail,
        name="api_comment_detail",
    ),
    path(
        "api/notifications/",
        gate2_views.notifications_list,
        name="api_notifications",
    ),
    path(
        "api/notifications/read-all/",
        gate2_views.notifications_read_all,
        name="api_notifications_read_all",
    ),
    path(
        "api/notifications/<int:notification_id>/read/",
        gate2_views.notification_read,
        name="api_notification_read",
    ),
    path(
        "api/boards/<uuid:board_id>/audit/",
        gate2_views.board_audit,
        name="api_board_audit",
    ),

    # Gate 3: templates, calendar, ownership transfer
    path(
        "api/templates/",
        gate3_views.template_list_create,
        name="api_templates",
    ),
    path(
        "api/templates/<uuid:template_id>/",
        gate3_views.template_detail,
        name="api_template_detail",
    ),
    path(
        "api/templates/<uuid:template_id>/apply/",
        gate3_views.template_apply,
        name="api_template_apply",
    ),
    path(
        "api/calendar/",
        gate3_views.calendar_view,
        name="api_calendar",
    ),
    path(
        "api/boards/<uuid:board_id>/transfer/",
        gate3_views.board_transfer,
        name="api_board_transfer",
    ),

    # Gate 4: preferences, guest links, public guest access
    path(
        "api/me/preferences/",
        gate4_views.my_preferences,
        name="api_my_preferences",
    ),
    path(
        "api/boards/<uuid:board_id>/guest-links/",
        gate4_views.board_guest_links,
        name="api_board_guest_links",
    ),
    path(
        "api/guest-links/<uuid:guest_link_id>/",
        gate4_views.guest_link_detail,
        name="api_guest_link_detail",
    ),
    path(
        "guest/<str:token>/",
        gate4_views.guest_link_page,
        name="guest_link_page",
    ),
    path(
        "api/guest/<str:token>/",
        gate4_views.guest_link_api,
        name="api_guest_link",
    ),
    path(
        "api/guest/<str:token>/items/",
        gate4_views.guest_item_create,
        name="api_guest_item_create",
    ),
    path(
        "api/guest/<str:token>/items/<uuid:item_id>/",
        gate4_views.guest_item_update,
        name="api_guest_item_update",
    ),
    path(
        "api/guest/<str:token>/items/<uuid:item_id>/comments/",
        gate4_views.guest_item_comments,
        name="api_guest_item_comments",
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
    path("api/boards/<uuid:board_id>/pins/", pin_views.pin_slice, name="api_board_pins"),
    path("api/boards/<uuid:board_id>/members/", views.board_member_create, name="api_board_members"),
    path(
        "api/boards/<uuid:board_id>/members/<int:user_id>/",
        views.board_member_detail,
        name="api_board_member_detail",
    ),

    # Profile pictures (signed-in only)
    path("api/avatars/<int:user_id>/", views.avatar_image, name="api_avatar"),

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
    path(
        "api/lists/<uuid:list_id>/delete-forever/",
        views.list_delete_forever,
        name="api_list_delete_forever",
    ),
    path("api/lists/<uuid:list_id>/activity/", views.list_activity, name="api_list_activity"),
    path("api/lists/<uuid:list_id>/clear-completed/", views.clear_completed, name="api_clear_completed"),
    path("api/lists/<uuid:list_id>/reorder/", views.reorder_items, name="api_reorder_items"),

    # Item endpoints
    path("api/lists/<uuid:list_id>/items/", views.item_create, name="api_item_create"),
    path("api/items/<uuid:item_id>/", views.item_update_delete, name="api_item_detail"),
    path("api/items/<uuid:item_id>/move/", views.item_move, name="api_item_move"),
    path("api/items/<uuid:item_id>/cover/", views.item_cover, name="api_item_cover"),
    path("api/items/<uuid:item_id>/restore/", views.item_restore, name="api_item_restore"),
    path(
        "api/items/<uuid:item_id>/delete-forever/",
        views.item_delete_forever,
        name="api_item_delete_forever",
    ),

    # Cross-list features
    path("api/search/", views.search_items, name="api_search"),
    path("api/trash/", views.trash, name="api_trash"),
    path("api/trash/empty/", views.empty_trash, name="api_trash_empty"),
    path("api/export/", views.export_data, name="api_export"),
    path("api/import/", views.import_data, name="api_import"),

    # PWA assets served from the root so the service worker controls the whole app
    path("manifest.webmanifest", views.manifest, name="pwa_manifest"),
    path("sw.js", views.service_worker, name="pwa_service_worker"),
]
