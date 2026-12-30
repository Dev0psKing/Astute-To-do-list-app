from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from tasks.models import Board, BoardMember, TodoItem, TodoList


User = get_user_model()


class TrashPermanentDeletionTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            username="trash-owner",
            email="trash-owner@example.com",
            password="StrongPassword123!",
        )
        self.other = User.objects.create_user(
            username="trash-other",
            email="trash-other@example.com",
            password="StrongPassword123!",
        )
        self.owner_client = self.client
        self.owner_client.force_login(self.owner)
        self.other_client = Client()
        self.other_client.force_login(self.other)
        self.board = Board.objects.create(name="Owner board", owner=self.owner)
        self.todo_list = TodoList.objects.create(
            title="Owner list",
            board=self.board,
            owner=self.owner,
        )

    def test_delete_forever_requires_trash_and_deletes_subtasks(self):
        parent = TodoItem.objects.create(todo_list=self.todo_list, text="Parent")
        child = TodoItem.objects.create(
            todo_list=self.todo_list,
            parent=parent,
            text="Child",
        )
        url = reverse("api_item_delete_forever", args=[parent.pk])

        live_response = self.owner_client.delete(url)
        self.assertEqual(live_response.status_code, 400)
        self.assertTrue(TodoItem.objects.filter(pk=parent.pk).exists())

        deleted_at = timezone.now()
        TodoItem.objects.filter(pk__in=[parent.pk, child.pk]).update(
            deleted_at=deleted_at
        )
        response = self.owner_client.delete(url)

        self.assertEqual(response.status_code, 200)
        self.assertFalse(TodoItem.objects.filter(pk__in=[parent.pk, child.pk]).exists())

    def test_delete_forever_list_removes_its_cards(self):
        item = TodoItem.objects.create(todo_list=self.todo_list, text="Nested")
        self.todo_list.deleted_at = timezone.now()
        self.todo_list.save(update_fields=["deleted_at"])

        response = self.owner_client.delete(
            reverse("api_list_delete_forever", args=[self.todo_list.pk])
        )

        self.assertEqual(response.status_code, 200)
        self.assertFalse(TodoList.objects.filter(pk=self.todo_list.pk).exists())
        self.assertFalse(TodoItem.objects.filter(pk=item.pk).exists())

    def test_viewer_cannot_delete_a_trashed_card_forever(self):
        BoardMember.objects.create(
            board=self.board,
            user=self.other,
            role=BoardMember.ROLE_VIEWER,
        )
        item = TodoItem.objects.create(
            todo_list=self.todo_list,
            text="Read-only card",
            deleted_at=timezone.now(),
        )

        response = self.other_client.delete(
            reverse("api_item_delete_forever", args=[item.pk])
        )

        self.assertEqual(response.status_code, 403)
        self.assertTrue(TodoItem.objects.filter(pk=item.pk).exists())

    def test_empty_trash_preserves_live_items_archived_boards_and_other_users_data(self):
        trashed_item = TodoItem.objects.create(
            todo_list=self.todo_list,
            text="Trashed card",
            deleted_at=timezone.now(),
        )
        deleted_list = TodoList.objects.create(
            title="Deleted list",
            board=self.board,
            owner=self.owner,
            deleted_at=timezone.now(),
        )
        nested_item = TodoItem.objects.create(
            todo_list=deleted_list,
            text="List content",
        )
        live_item = TodoItem.objects.create(
            todo_list=self.todo_list,
            text="Keep this",
        )

        archived_board = Board.objects.create(
            name="Archived board",
            owner=self.owner,
            archived_at=timezone.now(),
        )
        other_board = Board.objects.create(name="Other board", owner=self.other)
        other_list = TodoList.objects.create(
            title="Other list",
            board=other_board,
            owner=self.other,
        )
        other_item = TodoItem.objects.create(
            todo_list=other_list,
            text="Other user's trash",
            deleted_at=timezone.now(),
        )

        trash = self.owner_client.get(reverse("api_trash")).json()
        self.assertTrue(trash["can_empty"])
        trashed_card = next(
            row for row in trash["items"] if row["id"] == str(trashed_item.pk)
        )
        self.assertTrue(trashed_card["can_delete"])

        response = self.owner_client.post(reverse("api_trash_empty"))

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["emptied"])
        self.assertFalse(TodoItem.objects.filter(pk=trashed_item.pk).exists())
        self.assertFalse(TodoList.objects.filter(pk=deleted_list.pk).exists())
        self.assertFalse(TodoItem.objects.filter(pk=nested_item.pk).exists())
        self.assertTrue(TodoItem.objects.filter(pk=live_item.pk).exists())
        self.assertTrue(Board.objects.filter(pk=archived_board.pk).exists())
        self.assertTrue(TodoItem.objects.filter(pk=other_item.pk).exists())
