from django.contrib import admin

from .models import (
    Board,
    BoardMember,
    FeedbackReport,
    Invitation,
    ListShare,
    TodoItem,
    TodoList,
)


@admin.register(Board)
class BoardAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "created_at", "archived_at")
    list_filter = ("archived_at",)
    search_fields = ("name", "owner__email")
    date_hierarchy = "created_at"


@admin.register(BoardMember)
class BoardMemberAdmin(admin.ModelAdmin):
    list_display = ("board", "user", "role", "created_at")
    list_filter = ("role",)
    search_fields = ("board__name", "user__email")


@admin.register(TodoList)
class TodoListAdmin(admin.ModelAdmin):
    list_display = ("title", "board", "owner", "created_at")
    list_filter = ("board",)
    search_fields = ("title", "owner__email", "board__name")


@admin.register(ListShare)
class ListShareAdmin(admin.ModelAdmin):
    list_display = ("todo_list", "user", "created_at")


@admin.register(Invitation)
class InvitationAdmin(admin.ModelAdmin):
    list_display = ("email", "kind", "board", "todo_list", "role", "expires_at", "accepted_at")
    list_filter = ("kind", "role")
    search_fields = ("email", "board__name", "todo_list__title")


@admin.register(TodoItem)
class TodoItemAdmin(admin.ModelAdmin):
    list_display = ("text", "todo_list", "is_done", "due_date", "position")
    list_filter = ("is_done", "due_date")
    search_fields = ("text",)


@admin.register(FeedbackReport)
class FeedbackReportAdmin(admin.ModelAdmin):
    list_display = ("kind", "subject", "email", "user", "created_at", "emailed_at")
    list_filter = ("kind", "created_at")
    search_fields = ("subject", "email", "message")
    readonly_fields = ("created_at",)
