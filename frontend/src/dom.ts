import { TodoItem } from "./types";

// ---------------------------------------------------------------------------
// Tiny DOM helpers
// ---------------------------------------------------------------------------

export const $ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document
): T | null => root.querySelector<T>(selector);

export const $$ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document
): T[] => Array.from(root.querySelectorAll<T>(selector));

export function esc(value: unknown): string {
  const map: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return String(value ?? "").replace(/[&<>"']/g, (ch) => map[ch]);
}

export function plural(count: number, one: string, many?: string): string {
  return count === 1 ? one : many ?? `${one}s`;
}

export function initials(emailOrName: string): string {
  const local = (emailOrName.split("@")[0] || "").replace(/[^a-zA-Z0-9]+/g, " ").trim();
  const parts = local.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return (local.slice(0, 2) || emailOrName.slice(0, 1) || "?").toUpperCase();
}

export interface AvatarPerson {
  name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
}

/**
 * Avatar markup: the person's picture when they have one (the initials
 * underneath remain as the fallback if the image fails to load), otherwise
 * initials. Decorative by default at call sites via ``ariaHidden``.
 */
export function avatarHTML(
  person: AvatarPerson | null | undefined,
  opts: {
    className?: string;
    title?: string;
    ariaLabel?: string;
    ariaHidden?: boolean;
  } = {}
): string {
  const display = person?.name || person?.email || "?";
  const className = opts.className ?? "avatar";
  const img = person?.avatar_url
    ? `<img class="avatar-img" src="${esc(person.avatar_url)}" alt="" loading="lazy" onerror="this.remove()">`
    : "";
  const attrs = opts.ariaHidden
    ? ` aria-hidden="true"`
    : ` role="img" aria-label="${esc(opts.ariaLabel ?? opts.title ?? display)}"`;
  const title = opts.title ? ` title="${esc(opts.title)}"` : "";
  return `<span class="${esc(className)}"${attrs}${title}>${esc(initials(display))}${img}</span>`;
}

// ---------------------------------------------------------------------------
// Inline icon set (stroke inherits currentColor from board.css)
// ---------------------------------------------------------------------------

export const ICONS = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  dots: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="16" height="14" rx="1"/><path d="M8 3v5M16 3v5M4 11h16"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
  subtasks: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 6 2 2 4-4M4 14l2 2 4-4M14 6h6M14 14h6M14 20h6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  activity: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
  users: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 2.5-5 6-5s6 2 6 5"/><path d="M16 5a3 3 0 0 1 0 6M17 15c2.3.4 4 2.1 4 5"/></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>',
  upload: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V9M7 14l5-5 5 5M4 4h16"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="1"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  board: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="1"/><path d="M9 4v16M15 4v16"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  arrowLeft: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4M10 6l-6 6 6 6"/></svg>',
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/></svg>',
  command: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3Z"/></svg>',
  grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>',
  note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h4"/></svg>',
  tag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.6 2.6 21 11a2 2 0 0 1 0 2.8l-7.2 7.2a2 2 0 0 1-2.8 0L2.6 12.6A2 2 0 0 1 2 11.2V4a2 2 0 0 1 2-2h7.2a2 2 0 0 1 1.4.6Z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg>',
  flag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 22V4m0 1h13l-2.8 3.5L17 12H4"/></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20.5c1.3-3.2 4-4.8 7.5-4.8s6.2 1.6 7.5 4.8"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4.5 13.5H11L9.8 22l8.7-11.5H12L13 2Z"/></svg>',
  comment: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z"/></svg>',
  image: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 3 3 4-4 4 4"/></svg>',
};

// ---------------------------------------------------------------------------
// Toast with undo
// ---------------------------------------------------------------------------

type ToastAction = {
  label?: string;
  run: () => void | Promise<void>;
};

let toastTimer: number | undefined;
let pendingToastAction: (() => void | Promise<void>) | null = null;

export function showError(error: unknown, actionLabel?: string): void {
  // COPY-1: errors name the failed action and the recovery. Server errors
  // already carry specific copy in Error.message (ApiError); offline/network
  // failures and unknown errors get action-aware fallbacks, never a bare
  // generic message.
  let message: string;
  if (error instanceof Error && error.message) {
    message = error.message;
  } else if (
    navigator.onLine === false ||
    (error instanceof TypeError && /fetch|network/i.test(error.message || ""))
  ) {
    message = `You appear to be offline. ${
      actionLabel ? `Your ${actionLabel} was not sent.` : "The change was not sent."
    } Reconnect and try again.`;
  } else {
    message = `${
      actionLabel ? `Couldn't finish ${actionLabel}.` : "That change didn't go through."
    } Check your connection and try again. Reload the board if it keeps failing.`;
  }
  toast(message, undefined, true);
}

export function toast(
  message: string,
  action?: ToastAction,
  error = false,
  duration?: number
): void {
  const root = $("#toast");
  const label = $("#toast-message");
  const button = $("#toast-action");
  if (!root || !label || !button) return;

  window.clearTimeout(toastTimer);
  label.textContent = message;
  pendingToastAction = action?.run ?? null;

  if (action && pendingToastAction) {
    button.textContent = action.label || "Undo";
    button.classList.remove("hidden");
  } else {
    button.classList.add("hidden");
    button.textContent = "";
  }

  root.classList.toggle("error", error);
  root.classList.add("show");
  toastTimer = window.setTimeout(hideToast, duration ?? (action ? 6200 : 3600));
}

export function hideToast(): void {
  const root = $("#toast");
  root?.classList.remove("show");
  window.clearTimeout(toastTimer);
  pendingToastAction = null;
}

export function initToast(): void {
  const button = $("#toast-action");
  button?.addEventListener("click", () => {
    const action = pendingToastAction;
    hideToast();
    if (!action) return;
    Promise.resolve(action()).catch(showError);
  });
}

// ---------------------------------------------------------------------------
// Modal + confirm dialog
// ---------------------------------------------------------------------------

let activeModal: HTMLElement | null = null;
let confirmResolve: ((value: boolean) => void) | null = null;
const modalStack: HTMLElement[] = [];
const modalOrigins = new Map<HTMLElement, HTMLElement | null>();

export function hasOpenModal(): boolean {
  return modalStack.length > 0;
}

export function closeTopModal(): void {
  const top = modalStack[modalStack.length - 1];
  if (top) closeModal(top);
}

export function openModal(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;

  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const menuSummary = focused
    ?.closest<HTMLDetailsElement>("details[open]")
    ?.querySelector<HTMLElement>("summary") ?? null;
  closeMenus();

  const existing = modalStack.indexOf(el);
  if (existing !== -1) modalStack.splice(existing, 1);
  else {
    modalOrigins.set(el, menuSummary ?? focused);
  }
  modalStack.push(el);

  el.classList.remove("hidden");
  void el.offsetWidth;
  el.classList.add("open");
  el.setAttribute("aria-hidden", "false");
  activeModal = el;
  $("#modal-overlay")?.classList.add("open");

  window.setTimeout(() => {
    if (activeModal !== el) return;
    const preferred =
      el.querySelector<HTMLElement>("[data-autofocus]") ||
      el.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
      ) ||
      el.querySelector<HTMLElement>("button:not([disabled])");
    preferred?.focus();
  }, 40);
}

export function closeModal(target?: string | HTMLElement, restoreFocus = true): void {
  const el =
    typeof target === "string"
      ? document.getElementById(target)
      : target ?? activeModal;
  if (!el) return;

  const wasTop = activeModal === el;
  const stackIndex = modalStack.indexOf(el);
  if (stackIndex !== -1) modalStack.splice(stackIndex, 1);
  const origin = modalOrigins.get(el) ?? null;
  modalOrigins.delete(el);

  el.classList.remove("open");
  el.setAttribute("aria-hidden", "true");
  window.setTimeout(() => {
    if (!el.classList.contains("open")) el.classList.add("hidden");
  }, 190);

  if (el.id === "confirm-modal" && confirmResolve) {
    confirmResolve(false);
    confirmResolve = null;
  }

  activeModal = modalStack.length ? modalStack[modalStack.length - 1] : null;
  if (!activeModal) {
    $("#modal-overlay")?.classList.remove("open");
  }

  if (restoreFocus && wasTop && origin && document.contains(origin)) {
    origin.focus({ preventScroll: true });
  }
}

export function initDialogs(): void {
  const overlay = $("#modal-overlay");
  overlay?.addEventListener("click", () => {
    if (activeModal) closeModal(activeModal);
  });

  $("#confirm-ok")?.addEventListener("click", () => {
    const resolve = confirmResolve;
    confirmResolve = null;
    closeModal("confirm-modal");
    resolve?.(true);
  });
  $("#confirm-cancel")?.addEventListener("click", () => closeModal("confirm-modal"));
  $("#confirm-cancel-btn")?.addEventListener("click", () => closeModal("confirm-modal"));

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || !activeModal) return;
    trapFocus(event, activeModal);
  });
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  const title = $("#confirm-title");
  const description = $("#confirm-desc");
  const ok = $("#confirm-ok");
  if (!title || !description || !ok) {
    return Promise.resolve(window.confirm(options.message));
  }

  title.textContent = options.title || "Are you sure?";
  description.textContent = options.message;
  ok.textContent = options.confirmLabel || "Delete";
  ok.classList.toggle("btn-danger", options.danger !== false);
  ok.classList.toggle("btn-primary", options.danger === false);

  if (activeModal === document.getElementById("confirm-modal")) {
    closeModal("confirm-modal", false);
  }
  openModal("confirm-modal");
  return new Promise((resolve) => {
    confirmResolve = resolve;
  });
}

export function trapFocus(event: KeyboardEvent, container: HTMLElement): void {
  if (event.key !== "Tab") return;
  const focusables = $$<HTMLElement>(
    'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
    container
  ).filter((el) => el.offsetParent !== null && el.getClientRects().length > 0);
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function closeMenus(except?: Node | null): void {
  $$<HTMLDetailsElement>("details[open]").forEach((details) => {
    if (except && details.contains(except)) return;
    details.open = false;
  });
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function isoToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isoInDays(days: number): string {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fmtDay(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export interface DueInfo {
  label: string;
  cls: string;
}

export function dueInfo(item: TodoItem): DueInfo | null {
  if (!item.due_date) return null;
  const today = isoToday();
  const tomorrow = isoInDays(1);
  if (item.is_done) {
    return { label: fmtDay(item.due_date), cls: "due-done" };
  }
  if (item.due_date < today) {
    return { label: fmtDay(item.due_date), cls: "due-over" };
  }
  if (item.due_date === today) {
    return { label: "Today", cls: "due-today" };
  }
  if (item.due_date === tomorrow) {
    return { label: "Tomorrow", cls: "due-today" };
  }
  return { label: fmtDay(item.due_date), cls: "" };
}

export function timeAgo(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function recurrenceShort(value: string): string {
  if (value === "daily") return "Daily";
  if (value === "weekly") return "Weekly";
  if (value === "monthly") return "Monthly";
  return "";
}

export function debounce<T extends (...args: never[]) => void>(
  fn: T,
  wait = 240
): (...args: Parameters<T>) => void {
  let handle: number | undefined;
  return (...args: Parameters<T>) => {
    window.clearTimeout(handle);
    handle = window.setTimeout(() => fn(...args), wait);
  };
}

export function downloadJSON(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
