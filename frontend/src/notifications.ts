// ---------------------------------------------------------------------------
// Notification bell, unread badge and panel.
// ---------------------------------------------------------------------------

import { api } from "./api";
import { $, $$, avatarHTML, esc, initials, timeAgo, toast } from "./dom";
import { selectBoard } from "./controller";
import { openCard } from "./drawer";
import { featureOn, lowDataMode } from "./flags";
import { isNetworkOffline } from "./offline";
import { state } from "./state";
import { NotificationEntry } from "./types";

let notifications: NotificationEntry[] = [];
let unreadCount = 0;
let panelOpen = false;
let loading = false;
let loadError = "";
let initialized = false;

function panelEl(): HTMLElement | null {
  return $("#notifications-panel");
}

function updateBadge(): void {
  const badge = $("#notifications-badge");
  const button = $("#notifications-btn");
  if (!badge) return;
  const count = Math.max(0, unreadCount);
  badge.textContent = count > 99 ? "99+" : String(count);
  badge.classList.toggle("hidden", count === 0);
  if (button) {
    button.setAttribute(
      "aria-label",
      count > 0 ? tHTML`Notifications, ${count} unread` : "Notifications"
    );
  }
}

function notificationRowHTML(entry: NotificationEntry): string {
  const actor = entry.actor?.name || entry.actor?.email || "";
  return `
    <button type="button" class="notification-row ${
      entry.is_read ? "is-read" : "is-unread"
    }" data-notification-id="${entry.id}" role="listitem">
      ${avatarHTML(entry.actor ?? { name: actor || "Astute" }, {
        className: "avatar notification-avatar",
        ariaHidden: true,
      })}
      <span class="notification-copy">
        <span class="notification-message">${esc(entry.message)}</span>
        <span class="notification-meta">${esc(actor ? tHTML`${actor} · ` : "")}${esc(
          timeAgo(entry.created_at)
        )}</span>
      </span>
      ${entry.is_read ? "" : '<span class="notification-dot" aria-label="Unread"></span>'}
    </button>`;
}

function renderNotificationsPanel(): void {
  const list = $("#notifications-list");
  if (!list) return;
  if (loading && !notifications.length) {
    list.innerHTML = tHTML`<p class="notifications-empty">Loading notifications…</p>`;
    return;
  }
  if (loadError && !notifications.length) {
    list.innerHTML = tHTML`<div class="notifications-empty">
        <p role="alert">${esc(loadError)}</p>
        <button type="button" class="btn btn-line btn-sm" data-notifications-retry>Try again</button>
      </div>`;
    return;
  }
  if (!notifications.length) {
    list.innerHTML = tHTML`<p class="notifications-empty">You're all caught up.</p>`;
    return;
  }
  list.innerHTML = notifications.map(notificationRowHTML).join("");
}

export function closeNotificationsPanel(): void {
  if (!panelOpen) return;
  panelOpen = false;
  const panel = panelEl();
  panel?.classList.remove("open");
  panel?.setAttribute("aria-hidden", "true");
  panel?.classList.add("hidden");
  $("#notifications-btn")?.setAttribute("aria-expanded", "false");
}

function openNotificationsPanel(): void {
  if (!featureOn("notifications")) return;
  panelOpen = true;
  const panel = panelEl();
  panel?.classList.remove("hidden");
  panel?.classList.add("open");
  panel?.setAttribute("aria-hidden", "false");
  $("#notifications-btn")?.setAttribute("aria-expanded", "true");
  renderNotificationsPanel();
  if (!lowDataMode() && !isNetworkOffline()) void refreshNotifications();
}

export async function refreshNotifications(): Promise<void> {
  if (!featureOn("notifications")) return;
  loading = true;
  try {
    const data = await api.getNotifications({ limit: 50 });
    notifications = Array.isArray(data.notifications) ? data.notifications : [];
    unreadCount = Number.isFinite(data.unread_count)
      ? data.unread_count
      : notifications.filter((entry) => !entry.is_read).length;
    loadError = "";
  } catch (error) {
    if (!notifications.length) {
      loadError =
        error instanceof Error && error.message
          ? error.message
          : "Could not load notifications.";
    }
  } finally {
    loading = false;
    updateBadge();
    if (panelOpen) renderNotificationsPanel();
  }
}

async function markRead(entry: NotificationEntry): Promise<void> {
  if (entry.is_read) return;
  try {
    const data = await api.markNotificationRead(entry.id);
    notifications = notifications.map((item) =>
      item.id === entry.id ? data.notification : item
    );
    unreadCount = data.unread_count;
    updateBadge();
    if (panelOpen) renderNotificationsPanel();
  } catch {
    // Navigation still works if marking read fails.
  }
}

async function markAllRead(): Promise<void> {
  const button = $("#notifications-mark-all") as HTMLButtonElement | null;
  if (button) button.disabled = true;
  try {
    await api.markAllNotificationsRead();
    const now = new Date().toISOString();
    notifications = notifications.map((entry) => ({
      ...entry,
      is_read: true,
      read_at: entry.read_at ?? now,
    }));
    unreadCount = 0;
    updateBadge();
    if (panelOpen) renderNotificationsPanel();
    toast("Notifications marked as read");
  } catch (error) {
    toast(
      error instanceof Error && error.message
        ? error.message
        : "Could not mark notifications as read.",
      undefined,
      true
    );
  } finally {
    const current = $("#notifications-mark-all") as HTMLButtonElement | null;
    if (current) current.disabled = false;
  }
}

async function openNotification(entry: NotificationEntry): Promise<void> {
  await markRead(entry);
  closeNotificationsPanel();
  if (!entry.board_id) return;
  if (state.board?.id !== entry.board_id) {
    await selectBoard(entry.board_id);
  }
  if (entry.item_id && state.board?.id === entry.board_id) {
    openCard(entry.item_id);
  }
}

export function initNotifications(): void {
  if (initialized || !featureOn("notifications")) return;
  initialized = true;

  const button = $("#notifications-btn");
  button?.addEventListener("click", () => {
    if (panelOpen) closeNotificationsPanel();
    else openNotificationsPanel();
  });

  $("#notifications-mark-all")?.addEventListener("click", () => {
    void markAllRead();
  });

  const panel = panelEl();
  panel?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-notifications-retry]")) {
      loadError = "";
      void refreshNotifications();
      return;
    }
    const row = target.closest<HTMLButtonElement>("[data-notification-id]");
    if (!row?.dataset.notificationId) return;
    const entry = notifications.find(
      (item) => item.id === Number(row.dataset.notificationId)
    );
    if (entry) void openNotification(entry);
  });

  document.addEventListener("click", (event) => {
    if (!panelOpen) return;
    const target = event.target as Node;
    if (target instanceof Element && target.closest(".notifications-wrap")) return;
    closeNotificationsPanel();
  });

  updateBadge();
  if (!lowDataMode() && !isNetworkOffline()) void refreshNotifications();

  window.setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (lowDataMode() || isNetworkOffline()) return;
    void refreshNotifications();
  }, 60_000);

  window.addEventListener("astute:low-data-change", (event) => {
    const enabled = Boolean((event as CustomEvent<{ enabled?: boolean }>).detail?.enabled);
    if (!enabled && !isNetworkOffline()) void refreshNotifications();
  });
  window.addEventListener("online", () => {
    if (!lowDataMode()) void refreshNotifications();
  });
}
