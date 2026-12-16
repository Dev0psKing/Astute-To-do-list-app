from django.contrib import admin
from .models import TodoList, ListShare, TodoItem


@admin.register(TodoList)
class TodoListAdmin(admin.ModelAdmin):
    list_display = ("title", "owner", "created_at")
    search_fields = ("title", "owner__email")


@admin.register(ListShare)
class ListShareAdmin(admin.ModelAdmin):
    list_display = ("todo_list", "user", "created_at")


@admin.register(TodoItem)
class TodoItemAdmin(admin.ModelAdmin):
    list_display = ("text", "todo_list", "is_done", "due_date", "position")
    list_filter = ("is_done", "due_date")
    search_fields = ("text",)