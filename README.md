<div align="center">

<img src="assets/banner.svg" alt="Astute To-Do List â€” an animated banner showing the product name, a drawing checkmark, and the stack" width="100%" />

<br />

<img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=20&pause=1200&color=6B8AFD&center=true&vCenter=true&width=820&lines=Boards%2C+columns+%26+cards;Priorities%2C+subtasks+%26+repeats;Undo%2C+trash+%26+activity+log;Server+search+%2B+Ctrl%2BK+palette;PWA+offline%2C+2FA+%26+JSON+backup" alt="Animated tagline listing key features" />

<br /><br />

<a href="https://github.com/Dev0psKing/Astute-To-do-list-app/actions/workflows/ci.yml"><img src="https://github.com/Dev0psKing/Astute-To-do-list-app/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status" /></a>
<img src="https://img.shields.io/badge/Django-6.1-0C4B33?style=flat-square&logo=django&logoColor=white" alt="Django 6.1" />
<img src="https://img.shields.io/badge/Python-3.12%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.12+" />
<img src="https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 7" />
<img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
<img src="https://img.shields.io/badge/PWA-offline--ready-5A0FC8?style=flat-square" alt="Installable PWA with offline support" />
<img src="https://img.shields.io/badge/2FA-TOTP-1F6FEB?style=flat-square" alt="TOTP two-factor authentication" />
<a href="https://astute-to-do-list-app.vercel.app"><img src="https://img.shields.io/badge/Live%20demo-vercel.app-000000?style=flat-square&logo=vercel&logoColor=white" alt="Live demo on Vercel" /></a>

<br /><br />

**A shared to-do app that stays out of your way.**<br />
Boards above lists, columns that read like a plan â€” with real collaboration, priorities, subtasks and repeats, undo, offline access and two-factor security.

</div>

---

> [!TIP]
> **Try it live â†’ [astute-to-do-list-app.vercel.app](https://astute-to-do-list-app.vercel.app)**
>
> Sign in with the judge account â€” `judge@todoapp.demo` / `JudgeDemoPassword2026!` â€” pre-seeded with two boards.
> Hosted on Vercel with a Neon Postgres database, daily reminder cron and HTTPS-only cookies.

## Overview

Astute is a multi-user, board-first task manager built on Django and a hand-written TypeScript frontend. Work is organized the way a plan reads: boards hold columns, columns hold cards. Every board belongs to exactly one owner and can be shared with editors and viewers; a single list can still be granted to a guest. State lives in the database, not in your browser tab, so a card dragged across columns survives a refresh, a logout and a different device.

The frontend ships as one compiled bundle. No framework runtime, no client-side router â€” the page is server-rendered HTML, hydrated by about 98 KB of JavaScript that talks to JSON endpoints. A service worker adds installability and an offline fallback without a build-time dependency.

```
Django views  â”€â”€â–º  JSON endpoints  â”€â”€â–º  TypeScript client
      â”‚                                        â”‚
      â”œâ”€â”€  login throttle middleware           â”œâ”€â”€  service worker cache
      â”‚                                        â”‚
      â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€  PostgreSQL  â—„â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

## The 13 features, by tier

These are the 13 graded features. They now live inside a board-first workspace â€” boards â†’ columns â†’ cards â€” with sharing, drag moves, a card drawer and a command palette layered on top.

| Tier | Feature | What shipped |
|---|---|---|
| 1 | **Revoke sharing** | `DELETE /api/lists/<id>/share/<user_id>/`; access disappears immediately from lists, items, search, trash and activity |
| 1 | **Undo & trash** | Soft-delete items and lists, an undo toast, a trash dialog and restore endpoints â€” even "clear completed" is reversible |
| 1 | **Server-side search** | Global search endpoint plus `?q=` list filtering; matched text stays scoped to lists you own or that are shared with you |
| 1 | **Login rate limiting** | Cache-backed per-IP throttle on failed password posts, a friendly `429` page, and a counter that resets on success |
| 2 | **Priorities** | `P1 Â· High`, `P2 Â· Medium` (default), `P3 Â· Low` on every task, with badges and a sort-by-priority view |
| 2 | **Subtasks** | One level deep, nested in list payloads, completed with their parent, never allowed to recurse further |
| 2 | **Recurring tasks** | Daily, weekly and monthly repeats; the next occurrence is created on a fresh completion, with month-end clamping |
| 2 | **Command palette** | `Ctrl`/`Cmd` + `K` for creating tasks, jumping to lists, searching, opening trash/activity and more |
| 2 | **Activity log** | A per-list, human-readable feed of who created, renamed, shared, completed, deleted or restored what |
| 3 | **Email reminders** | `manage.py send_due_reminders` builds one digest per user for tasks due soon (including overdue), with `--dry-run` |
| 3 | **PWA & offline** | Web manifest, maskable icons, a root-scoped service worker and a styled offline page; cached API reads when the network drops |
| 3 | **Two-factor authentication** | TOTP authenticator apps plus recovery codes, protected by password re-entry when enabling |
| 3 | **Export / import** | Download every owned list as JSON (including subtasks) and re-import it into any account |

## Feature tour

Illustrations of the shipped interface â€” same palette, type and controls as the live app.

<table>
<tr>
<td width="50%"><img src="assets/features/01-board-workspace.svg" width="100%" alt="Astute board workspace with sidebar, filters and To do, Doing and Done columns of paper cards" /></td>
<td width="50%"><img src="assets/features/02-card-drawer.svg" width="100%" alt="Card drawer open beside a board with priority, due date, repeat, list and trash controls" /></td>
</tr>
<tr>
<td width="50%"><img src="assets/features/03-quick-add.svg" width="100%" alt="Quick add short codes parsed into a card beside the full New card composer" /></td>
<td width="50%"><img src="assets/features/04-priorities-sorting.svg" width="100%" alt="Priority rails and the Manual, Priority and Due date sort cycle" /></td>
</tr>
<tr>
<td width="50%"><img src="assets/features/05-subtasks.svg" width="100%" alt="Subtasks nested one level deep with progress and parent completion rules" /></td>
<td width="50%"><img src="assets/features/06-recurring-tasks.svg" width="100%" alt="Recurring weekly and monthly cards creating the next occurrence with month-end clamping" /></td>
</tr>
<tr>
<td colspan="2" align="center"><img src="assets/features/07-drag-keyboard-move.svg" alt="Dragging a card across columns or moving it with Ctrl or Cmd plus the arrow keys" width="49%" /></td>
</tr>
</table>

## Features

### Boards

- **Board-first dashboard.** A board is a real shared object, not a filter: it owns its columns and cards, remembers its members and appears in the sidebar for everyone it is shared with. New boards start with **To do / Doing / Done**; `My board` is created on demand for legacy clients.
- **Columns and cards.** Columns sit side by side and scroll horizontally on narrow screens. Cards show priority, due state, subtask tally and recurrence at a glance; opening one slides in a card drawer with notes, schedule, repeat, subtask and move controls.
- **Quick add.** Every column has a one-line composer. `!1`/`!2`/`!3` or `!high`/`!medium`/`!low` set priority, `#today`, `#tomorrow` or `#YYYY-MM-DD` set the due date, and `Enter` adds without leaving the column (`Shift` + `Enter` for a new line).
- **Drag and keyboard moves.** Drag a card to another column, or focus it and press `Ctrl`/`Cmd` + `â†`/`â†’`. Moves are limited to top-level cards on the same board and require edit rights on both source and target. Manual sort is the drag order; priority and due sort are views that never overwrite it.
- **Filters, search and activity.** `All / Open / Done` filters and server search narrow every column at once. Board activity aggregates the visible lists; list activity stays available per column.
- **Sharing.** The owner invites **editors** (cards) or **viewers** (read-only) by email and can change their role or remove them at any time. A direct list share remains a one-list guest pass and still allows card editing on that list.
- **Archive, not delete.** Archiving a board removes it from the sidebar but keeps it in Trash; restoring brings back its columns and cards.

### Accounts and security

| Capability | Behaviour |
|---|---|
| Email-first authentication | `django-allauth`, login by email rather than username |
| Registration | Instant sign-in; duplicate emails rejected, password confirmed twice |
| Password policy | Django validators â€” min 8 characters, blocks common, numeric and similarity-based passwords |
| Persistent sessions | 14-day session cookie (`1209600s`), refreshed on every request |
| Logout | POST-only with CSRF token, so a stray link can't sign you out |
| Password reset | Full allauth reset flow; emails print to the console in development |
| Failed-login throttle | After `LOGIN_RATE_LIMIT` failures (default 10) in `LOGIN_RATE_WINDOW` seconds (default 300) from one IP, login returns `429` until the window expires; a successful sign-in clears the counter |
| Two-factor authentication | Enable an authenticator app under **Security**, scan the QR code, confirm a code, then sign in with password + rotating code. Recovery codes are generated as a backup |
| Sensitive-change re-authentication | Enabling 2FA asks for your password again before showing the QR code |
| Account settings pages | Email, password, connections, security and sign-out share the board shell, theme toggle and a responsive settings nav |
| OAuth (optional) | Google and GitHub providers are installed and routed â€” activate by adding credentials |

The throttle is backed by Django's cache. Locally that is `LocMemCache`, which is per-process; a multi-worker deployment should point `CACHES` at Redis or Memcached so all workers share the counter. allauth also enforces its own per-account and per-IP failure limits, so the two protections layer rather than conflict.

### Lists

- Lists are the **columns** on a board. Owners create them from the board header; editors and viewers see them in place.
- Rename a column inline from its menu. Deleting a column opens a focus-trapped confirmation dialog that closes on `Escape`.
- A live **open-card counter** per column, recomputed server-side on every mutation and inclusive of open subtasks.
- Deleting a list is a **soft delete**: it leaves the board, appears in Trash, and can be restored with its cards intact. Deleting a list also works from the command palette and card actions.
- Share a single list with another registered user by email. The share dialog lists guests with a **Revoke** button; access is removed immediately.
- Lists you own and lists shared with you appear in the same sidebar with distinct badges. Only the board owner can rename, delete, share or revoke lists.

### Tasks

- Add cards from the static **New card** dialog, the column quick composer, or the command palette, with an **optional due date**, a **priority**, a **repeat rule**, or as a **subtask** of the selected task.
- **Inline editing** via the edit button or double-click; `Enter` saves, `Escape` cancels. The card drawer edits the same fields plus column moves.
- Toggle completion â€” completed cards strike through and sink to the bottom of the column.
- **Drag to reorder** within a column or across columns with SortableJS; positions persist to the database. A toolbar toggle cycles **Manual / Priority / Due** sort views without discarding the manual order.
- Filter by **All / Open / Done**, and clear completed tasks in one action. Cleared cards go to Trash, so the toast can undo the whole batch.
- Overdue cards are flagged automatically: due before today **and** not done.

**Priorities.** Every task carries `1` (P1 Â· High), `2` (P2 Â· Medium, the default) or `3` (P3 Â· Low). The API rejects anything else with `400`; the UI shows a coloured badge and can sort by priority without losing manual positions.

**Subtasks.** Any top-level task can own subtasks, one level deep. Creating a subtask of a subtask returns `400`. Completing a parent completes its open subtasks; reopening the parent leaves the subtasks done, so completion is never silently undone.

**Recurrence.** A repeating task stores `daily`, `weekly` or `monthly`. Completing it for the first time creates the next occurrence in the same list and returns it as `next_item`; toggling the same task done again does not spawn duplicates. The next date is based on the previous due date (or today when none was set); monthly repeats clamp to the last day of the target month, so Jan 31 â†’ Feb 28. Recurrence is only valid on top-level tasks, and subtasks inherit nothing.

### Search, command palette and activity

- **Search** is server-side. The header box queries `GET /api/search/?q=` and shows matches across every accessible board and list, with board and list context. Selecting a result switches to the right board, opens the card and flashes it. The same query filters cards in every column as you type, and `GET /api/lists/?q=` matches column titles or active card text.
- **Command palette** opens with `Ctrl`/`Cmd` + `K` (or the header button). It offers: new card, new list (board owners), new board, search cards, filter by All/Open/Done, sort by manual/priority/due, board activity, share board, export this board or everything, open Trash, import, theme toggle, security settings, and a jump command for every column and board. Type to filter, arrow keys to move, `Enter` to run, `Escape` to close.
- **Activity log** records board creation/rename/archive/restore and membership changes, list creation/rename/delete/restore/share/revoke, and card create/update/move/delete/restore/clear/repeat, with the actor's email and a readable sentence. The newest 100 entries are available per list or across a board to anyone with access.

### Undo, trash and data portability

- Deletes are **soft**: `deleted_at` is set instead of destroying rows, and boards are archived with `archived_at`. The toast's **Undo** action restores the last deleted card or list; the Trash dialog lists archived boards, deleted lists and deleted cards and can restore any entry.
- `GET /api/trash/` returns archived boards you own, deleted lists you own and deleted cards in lists you can edit. Restoring a board brings back its columns and cards; restoring a list brings back its cards; restoring a card brings back its subtasks.
- **Export** downloads `todo-export-YYYY-MM-DD.json` with `version: 1`, an extra `boards` array and a flat `lists` array for backward compatibility, including each card's text, completion, due date, priority, recurrence and nested subtasks. The palette can export the whole workspace or just the active board.
- **Import** accepts that same shape and creates fresh copies under the signed-in account, preferring `boards` and falling back to legacy flat `lists`, then reports `imported_lists` and `imported_items`. Empty payloads are rejected; imports are capped at 200 lists, 1,000 tasks per list and 100 subtasks per task. Imported boards and lists are always private to the importer.

### Installable PWA and offline behaviour

- `/manifest.webmanifest` declares a standalone app with name, theme colours and ordinary + maskable SVG icons.
- `/sw.js` is served from the site root with `Service-Worker-Allowed: /`, so it controls the whole app.
- Navigations always try the network first and fall back to the styled `/static/offline.html` page when offline.
- Static assets are cache-first and refresh in the background; API reads are network-first with the last successful response as a fallback.
- Auth pages, the service worker itself and `/api/export/` are never cached, so credentials and exports never leak into the cache.
- Install it from Chrome/Edge's install button or **Add to Home Screen** in Safari. Installing requires HTTPS (or `localhost` during development).

### Email reminders

`send_due_reminders` groups tasks by user and sends one digest per person:

```bash
dev.cmd send_due_reminders --dry-run --days 0    # preview today's digest
dev.cmd send_due_reminders --days 1              # today + tomorrow + overdue
```

- `--days N` includes tasks due within the next N days (default `1`); overdue open tasks are always included.
- Completed and soft-deleted tasks are excluded, and users with nothing due receive no email.
- `--dry-run` prints the digests and recipients without sending anything.
- Real delivery needs an SMTP backend â€” see [Environment variables](#environment-variables). In development the console backend prints the message.

Schedule it with any cron runner. On Vercel, `vercel.json` registers the secured `/api/cron/reminders` endpoint at 08:00 UTC and Vercel authenticates with `Authorization: Bearer $CRON_SECRET`; Hobby schedules run once a day. On a VPS:

```cron
0 8 * * * cd /srv/astute && ./.venv/bin/python manage.py send_due_reminders --days 1
```

### Interface

- **Board-first shell.** A top bar, collapsible board sidebar and horizontally scrolling columns keep the Trello-style mental model while preserving Astute's navy/yellow palette, Bricolage Grotesque + Instrument Sans type and sharp edges.
- **Card drawer and stacked dialogs.** Cards open in a right-hand drawer; share, members, activity, Trash, confirm and command-palette modals stack cleanly with focus trapped and returned.
- **Account settings skins.** Email, password, connections, security/2FA and sign-out pages share the board shell, settings nav and theme toggle.
- **Dark and light themes** with `localStorage` persistence, one canonical `dark`/`light` class on `<html>` and a zero-flash first paint.
- **Responsive**: board columns scroll horizontally, the sidebar slides over on mobile with a backdrop, and settings pages collapse to a compact nav.
- **Keyboard first**: the command palette, focus-managed modals, `Enter`/`Escape` handling, `Ctrl`/`Cmd` + arrow card moves and visible focus rings.
- **Accessible**: ARIA labels, `aria-live` status announcements, semantic dialogs, and `prefers-reduced-motion` honoured throughout.

### Keyboard shortcuts

| Keys | Action |
|---|---|
| `Ctrl` + `K` / `Cmd` + `K` | Open or close the command palette |
| `Ctrl`/`Cmd` + `â†` / `â†’` | Move the focused card to the previous/next column |
| `â†‘` / `â†“` | Move through palette results |
| `Enter` | Run the highlighted palette command, add a quick card, or save an inline edit |
| `Shift` + `Enter` | Insert a new line in a card composer or description |
| `Escape` | Close a palette/dialog/drawer, or cancel an inline edit |
| Double-click task text | Start editing that task inline |
| Drag the handle | Reorder cards within or across columns; positions persist |

## Tech stack

<div align="center">
<img src="https://skillicons.dev/icons?i=py,django,ts,postgres,node,git,githubactions&theme=dark" alt="Python, Django, TypeScript, PostgreSQL, Node.js, Git, GitHub Actions" />
</div>

| Layer | Choice | Why |
|---|---|---|
| Web framework | **Django 6.1** | Server-rendered shell plus plain JSON endpoints; no API framework needed at this size |
| Auth | **django-allauth 65** | Email login, signup, reset, OAuth and TOTP MFA in one dependency |
| Two-factor | **allauth.mfa** with `qrcode` + `fido2` | TOTP secrets and QR codes server-side; recovery codes included |
| Frontend | **TypeScript 7**, bundled with **esbuild** | Type safety without a framework runtime; ~20 ms builds |
| Drag & drop | **SortableJS** | Accessible pointer and touch reordering with a small footprint |
| PWA | Hand-written **service worker** | Offline fallback and read-through caching without Workbox |
| Database | **PostgreSQL 16** (Neon in production) | Real constraints; SQLite accepted for local development |
| Static files | **WhiteNoise** / Vercel CDN | Manifest-hashed assets served by WhiteNoise on a VPS and by Vercel's CDN on Vercel |
| Reminders | **Management command + SMTP** | Cron-friendly digests without a background worker; Vercel Cron hits a secured endpoint |
| Throttling cache | **Django cache** (LocMem locally, database cache on Vercel) | Per-IP counters that stay global across serverless instances |
| Hosting | **Vercel** (primary) or a VPS | Vercel auto-detects Django and serves static from its CDN; `build.sh` covers self-hosted VPS deploys |
| CI | **GitHub Actions** | Type-check, bundle, then the Django suite against a real Postgres 16 service |

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        HTML["Server-rendered shell<br/>dashboard.html"]
        JS["app.js<br/>TypeScript bundle"]
        SW["sw.js<br/>offline cache"]
    end

    subgraph Django["Django application"]
        MW["LoginRateLimitMiddleware<br/>per-IP throttle"]
        AUTH["django-allauth<br/>login Â· signup Â· reset Â· 2FA"]
        VIEWS["tasks.views<br/>JSON endpoints"]
        ORM["Django ORM"]
        CMD["send_due_reminders<br/>management command"]
    end

    DB[("PostgreSQL<br/>Neon in production")]
    STATIC["WhiteNoise<br/>hashed static assets"]

    HTML --> JS
    JS -->|"fetch JSON + CSRF"| VIEWS
    JS -.->|"register"| SW
    HTML -->|"form POST"| MW --> AUTH
    VIEWS --> ORM
    AUTH --> ORM
    CMD --> ORM
    ORM --> DB
    STATIC -.-> HTML
    SW -.->|"offline fallback"| STATIC
```

### Data model

```mermaid
erDiagram
    USER ||--o{ BOARD : owns
    USER ||--o{ BOARDMEMBER : receives
    BOARD ||--o{ BOARDMEMBER : grants
    BOARD ||--o{ TODOLIST : contains
    USER ||--o{ TODOLIST : owns
    USER ||--o{ LISTSHARE : receives
    TODOLIST ||--o{ LISTSHARE : grants
    TODOLIST ||--o{ TODOITEM : contains
    TODOLIST ||--o{ ACTIVITYLOG : records
    USER ||--o{ ACTIVITYLOG : acts
    TODOITEM ||--o{ TODOITEM : "parent of"

    BOARD {
        uuid id PK
        string name
        uuid owner_id FK
        datetime archived_at
        datetime created_at
        datetime updated_at
    }
    BOARDMEMBER {
        int id PK
        uuid board_id FK
        uuid user_id FK
        string role
        datetime created_at
    }
    TODOLIST {
        uuid id PK
        uuid board_id FK
        string title
        uuid owner_id FK
        datetime deleted_at
        datetime created_at
    }
    TODOITEM {
        uuid id PK
        uuid todo_list_id FK
        uuid parent_id FK
        string text
        bool is_done
        date due_date
        int priority
        string recurrence
        int position
        datetime completed_at
        datetime deleted_at
        datetime created_at
    }
    LISTSHARE {
        int id PK
        uuid todo_list_id FK
        uuid user_id FK
        datetime created_at
    }
    ACTIVITYLOG {
        bigint id PK
        uuid todo_list_id FK
        uuid actor_id FK
        string action
        string detail
        datetime created_at
    }
```

Four invariants hold this together:

1. **UUID primary keys** â€” list and task URLs are unguessable, and ownership is still checked on every request.
2. **Board permissions compose** â€” `Board.owner` controls the board and its lists; `BoardMember` adds editor or viewer access; `ListShare` remains a single-list guest grant that allows card editing. Every list lives on exactly one board.
3. **Position ordering** â€” `TodoItem.Meta.ordering` is `(is_done, position, created_at)`, so completed work sorts itself to the bottom without a client-side sort.
4. **Soft delete everywhere** â€” `deleted_at` filters are applied to lists, items, search, trash and export, while `archived_at` hides whole boards; neither ever hard-deletes user content.

## API reference

All `/api/*` endpoints are `@login_required` and return JSON. Access is resolved through `_get_accessible_board()`, `_get_accessible_list()` and `_get_accessible_item()`. Records you cannot see return `404`, so existence is never confirmed; actions on a record you can see but cannot change (viewer card edits, editor list settings) return `403`. Validation failures return `400`.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/boards/` | Boards you own, belong to, or reach through a list share |
| `POST` | `/api/boards/` | Create a board with **To do / Doing / Done** columns |
| `GET` | `/api/boards/<uuid>/` | Board detail: lists with nested cards, members and your role |
| `PATCH` | `/api/boards/<uuid>/` | Rename a board (owner only) |
| `DELETE` | `/api/boards/<uuid>/` | Archive a board (owner only) |
| `POST` | `/api/boards/<uuid>/restore/` | Restore an archived board (owner only) |
| `GET` | `/api/boards/<uuid>/activity/` | Board-wide activity across all visible lists |
| `POST` | `/api/boards/<uuid>/members/` | Invite an editor or viewer by email (owner only) |
| `PATCH` | `/api/boards/<uuid>/members/<user_id>/` | Change a member's role (owner only) |
| `DELETE` | `/api/boards/<uuid>/members/<user_id>/` | Remove a member (owner only) |
| `GET` | `/api/lists/` | Every list on a board you own or belong to, plus lists shared with you directly; includes `board_id`, `role`, `can_edit` and `read_only` |
| `GET` | `/api/lists/?q=term` | The same payload filtered by list title or active task text |
| `GET` | `/api/lists/?board=<uuid>` | Only the lists on one board |
| `POST` | `/api/lists/` | Create a list on `board_id` (owner only); omitting `board_id` uses your oldest active board |
| `PATCH` | `/api/lists/<uuid>/` | Rename a list (board owner only) |
| `DELETE` | `/api/lists/<uuid>/` | Soft-delete a list (board owner only) |
| `POST` | `/api/lists/<uuid>/restore/` | Restore a deleted list from the trash (board owner only) |
| `POST` | `/api/lists/<uuid>/share/` | Share one list with an existing user by email (board owner only) |
| `DELETE` | `/api/lists/<uuid>/share/<user_id>/` | Revoke a list guest's access (board owner only) |
| `GET` | `/api/lists/<uuid>/activity/` | Newest 100 activity entries for an accessible list |
| `POST` | `/api/lists/<uuid>/clear-completed/` | Soft-delete all completed tasks and return their ids |
| `POST` | `/api/lists/<uuid>/reorder/` | Persist a new task order |
| `POST` | `/api/lists/<uuid>/items/` | Create a task, optionally with `due_date`, `priority`, `recurrence`, `parent_id` |
| `PATCH` | `/api/items/<uuid>/` | Edit text, `is_done`, `due_date`, `priority` or `recurrence` |
| `POST` | `/api/items/<uuid>/move/` | Move a top-level card to another column (`list_id`, optional `position`) on the same board; requires edit rights on source and target |
| `DELETE` | `/api/items/<uuid>/` | Soft-delete a task (subtasks travel with it) |
| `POST` | `/api/items/<uuid>/restore/` | Restore a deleted task and its subtasks |
| `GET` | `/api/search/?q=term` | Global task search across accessible boards and lists (max 50), with list and board context |
| `GET` | `/api/trash/` | Deleted lists, deleted cards you can edit, and archived boards you own |
| `GET` | `/api/export/` | Download all owned boards and lists as a JSON attachment |
| `POST` | `/api/import/` | Import an exported JSON document into the current account |
| `GET` | `/manifest.webmanifest` | PWA manifest (public) |
| `GET` | `/sw.js` | Service worker, root scope (public) |
| `GET` | `/health` | Public health probe; checks the database and returns `503` when it is unreachable |
| `GET` | `/api/cron/reminders` | Vercel Cron digest trigger; requires `Authorization: Bearer $CRON_SECRET` |

### Board permissions

| Role | Sees | Can change | Cannot change |
|---|---|---|---|
| **Owner** (`Board.owner`) | Every list and card, members, trash, archive | Board name, lists, sharing, every card | â€” |
| **Editor** (`BoardMember.role=editor`) | Every list and card, members | Add, edit, complete, reorder and delete cards | Board settings, list names, sharing, archive |
| **Viewer** (`BoardMember.role=viewer`) | Every list and card, members | Nothing â€” the drawer is read-only | Cards, lists, sharing, archive |
| **Guest** (`ListShare`) | Exactly the one list shared with them | Cards on that one list | Other lists, list settings, sharing, board |

The legacy `TodoList.owner` field is preserved for compatibility, but management authority now comes from the board. A direct `ListShare` still grants card editing on that single list, even for a board viewer.

<details>
<summary><strong>Example â€” create a high-priority subtask</strong></summary>

```http
POST /api/lists/7b072de9-de3a-4402-b9e2-5a9b02c2ad60/items/
Content-Type: application/json
X-CSRFToken: <token>
Cookie: sessionid=<session>

{
  "text": "Book flights",
  "due_date": "2026-12-18",
  "priority": 1,
  "parent_id": "2352bc54-38af-479a-9b84-dc3b12dde6a1"
}
```

```json
{
  "item": {
    "id": "9c1f5c3a-6aa0-4b6d-9c8e-0f4f0f0a6f11",
    "text": "Book flights",
    "is_done": false,
    "due_date": "2026-12-18",
    "is_overdue": false,
    "position": 0,
    "priority": 1,
    "priority_label": "P1 Â· High",
    "recurrence": "none",
    "recurrence_label": "Does not repeat",
    "completed_at": null,
    "parent_id": "2352bc54-38af-479a-9b84-dc3b12dde6a1",
    "subtasks": []
  },
  "open_count": 2
}
```

</details>

<details>
<summary><strong>Example â€” complete a weekly task and receive the next occurrence</strong></summary>

```http
PATCH /api/items/2352bc54-38af-479a-9b84-dc3b12dde6a1/
Content-Type: application/json

{ "is_done": true }
```

```json
{
  "item": { "id": "2352bc54-...", "is_done": true, "completed_at": "2026-12-16T09:00:00Z", "...": "..." },
  "next_item": {
    "id": "c4d1e8b2-...",
    "text": "Send the weekly report",
    "is_done": false,
    "due_date": "2026-12-23",
    "recurrence": "weekly",
    "priority": 1,
    "...": "..."
  },
  "open_count": 4
}
```

`next_item` appears only on a fresh completion. PK/validation errors use `400`; inaccessible records use `404`; unauthenticated API calls redirect to the login page.

</details>

## Quick start

**Prerequisites:** Python 3.12+, Node.js 20+, and a PostgreSQL URL (local Postgres or a free [Neon](https://neon.tech) database).

```bash
git clone https://github.com/Dev0psKing/Astute-To-do-list-app.git
cd Astute-To-do-list-app
```

### Windows

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm install
copy .env.example .env      # then edit the values below
npm run build
.\dev.cmd migrate
.\dev.cmd seed_judge        # optional demo data
.\dev.cmd                   # start the server with auto-reload
```

`dev.cmd` is a thin wrapper around `.venv\Scripts\python.exe manage.py`, so you never have to activate the environment by hand. It also builds the frontend bundle if `static/js/app.js` is missing. Pass any management command to it: `dev.cmd test`, `dev.cmd check`, `dev.cmd send_due_reminders --dry-run`, `dev.cmd shell`.

### macOS / Linux

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
npm install
cp .env.example .env        # then edit the values below
npm run build
python manage.py migrate
python manage.py seed_judge # optional demo data
python manage.py runserver
```

<details>
<summary><strong>Using SQLite instead of PostgreSQL</strong></summary>

`DATABASE_URL` is parsed by `dj-database-url`, which also understands SQLite. Point it at a local file to run without any database server:

```env
DATABASE_URL=sqlite:///C:/Users/you/Astute-To-do-list-app/db.sqlite3
```

`db.sqlite3` is gitignored, so this stays local. Every feature in this README works on SQLite â€” the models use only portable field types.

</details>

Open **http://127.0.0.1:8000/** and sign in.

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `DEBUG` | yes | `False` | Must be the string `True` to enable debug; also disables SSL redirect and manifest static hashing |
| `SECRET_KEY` | yes | unsafe dev key | Generate with `python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"` |
| `DATABASE_URL` | yes | â€” | `postgresql://â€¦?sslmode=require` for Neon, or a `sqlite:///` URL locally |
| `ALLOWED_HOSTS` | yes | `localhost,127.0.0.1` | Comma-separated |
| `CSRF_TRUSTED_ORIGINS` | production | empty | Comma-separated `https://` origins |
| `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL` | Vercel | â€” | Injected by Vercel; appended to allowed hosts and CSRF origins automatically |
| `CRON_SECRET` | Vercel cron | empty | Bearer token Vercel sends to `/api/cron/reminders`; leave unset to disable the endpoint |
| `USE_DB_CACHE` | no | `False` | Set `True` to force the shared database cache; automatic when `VERCEL` is set |
| `LOGIN_RATE_LIMIT` | no | `10` | Failed login attempts per client IP before `429` |
| `LOGIN_RATE_WINDOW` | no | `300` | Throttle window in seconds |
| `EMAIL_BACKEND` | no | console backend | Set `django.core.mail.backends.smtp.EmailBackend` for real mail |
| `DEFAULT_FROM_EMAIL` | no | `noreply@todoapp.local` | Sender for resets and reminder digests |
| `EMAIL_HOST` | SMTP | `localhost` | SMTP server hostname |
| `EMAIL_PORT` | no | `587` | SMTP port |
| `EMAIL_HOST_USER` | SMTP | empty | SMTP username |
| `EMAIL_HOST_PASSWORD` | SMTP | empty | SMTP password or API key |
| `EMAIL_USE_TLS` | no | `True` | Set `False` for a plaintext local SMTP relay |

## Demo account

The [live demo](https://astute-to-do-list-app.vercel.app) ships with this account already seeded. Locally, the seed command recreates it with two boards â€” **Product launch** and **Personal** â€” covering open, completed and overdue tasks:

```bash
dev.cmd seed_judge      # Windows
python manage.py seed_judge   # macOS / Linux
```

| Email | Password |
|---|---|
| `judge@todoapp.demo` | `JudgeDemoPassword2026!` |

The demo account can also enable 2FA from **Security** â€” the flow works end to end, including password re-entry and recovery codes.

## Project structure

```text
Astute-To-do-list-app/
â”œâ”€â”€ assets/
â”‚   â””â”€â”€ banner.svg              # animated README banner (self-hosted)
â”œâ”€â”€ config/                     # Django project: settings, URLs, WSGI/ASGI
â”œâ”€â”€ prototype/                  # approved board-first concept (HTML/CSS/JS reference)
â”œâ”€â”€ frontend/src/
â”‚   â”œâ”€â”€ main.ts                 # dashboard bootstrap, global keys, sidebar, board creation
â”‚   â”œâ”€â”€ boardView.ts            # columns, cards, filters/sort, drag, quick add, keyboard moves
â”‚   â”œâ”€â”€ cardView.ts             # card markup, badges and counts
â”‚   â”œâ”€â”€ drawer.ts               # card drawer: edit, schedule, subtasks, move
â”‚   â”œâ”€â”€ modals.ts               # share, members, activity, Trash and stacked confirms
â”‚   â”œâ”€â”€ palette.ts              # command palette commands and keyboard navigation
â”‚   â”œâ”€â”€ search.ts               # server search results and card jump
â”‚   â”œâ”€â”€ sidebar.ts              # board and shared-list sidebar rendering
â”‚   â”œâ”€â”€ controller.ts           # state transitions, refresh and board switching
â”‚   â”œâ”€â”€ state.ts                # board, filters, sort, modal and undo state
â”‚   â”œâ”€â”€ transfer.ts             # export/import dialogs and summaries
â”‚   â”œâ”€â”€ dom.ts                  # focus-trapped modals, toasts, icons and helpers
â”‚   â”œâ”€â”€ api.ts                  # typed fetch wrappers + CSRF handling
â”‚   â”œâ”€â”€ types.ts                # shared JSON shapes
â”‚   â””â”€â”€ input.css               # stylesheet entry
â”œâ”€â”€ tasks/
â”‚   â”œâ”€â”€ models.py               # Board Â· BoardMember Â· TodoList Â· TodoItem Â· ListShare Â· ActivityLog
â”‚   â”œâ”€â”€ views.py                # board roles, JSON endpoints, card moves, export/import and soft-delete scoping
â”‚   â”œâ”€â”€ urls.py                 # board, list, item, move, PWA and cron routes
â”‚   â”œâ”€â”€ middleware.py           # cache-backed login throttle
â”‚   â”œâ”€â”€ tests.py                # 28 tests across all tiers, including board permissions and pooled cursors
â”‚   â”œâ”€â”€ templates/tasks/        # board dashboard + rate-limited page
â”‚   â”œâ”€â”€ migrations/             # boards, default-board backfill, priorities, repeats, soft delete
â”‚   â””â”€â”€ management/commands/    # seed_judge Â· send_due_reminders
â”œâ”€â”€ templates/                  # base layout, settings/MFA skins + allauth page overrides
â”œâ”€â”€ static/
â”‚   â”œâ”€â”€ css/board.css           # board-first dashboard, drawer, modals, mobile shell
â”‚   â”œâ”€â”€ css/settings.css        # account settings and MFA pages
â”‚   â”œâ”€â”€ css/theme.css           # theme tokens, palette, trash, activity, subtask styles
â”‚   â”œâ”€â”€ icons/                  # manifest icons (ordinary + maskable)
â”‚   â”œâ”€â”€ js/sw.js                # service worker (copied to the site root)
â”‚   â”œâ”€â”€ offline.html            # offline fallback page
â”‚   â””â”€â”€ js/app.js               # compiled bundle (generated)
â”œâ”€â”€ .github/workflows/ci.yml    # type-check, build, test on Postgres 16
â”œâ”€â”€ build.sh                    # production build for self-hosted VPS deploys
â”œâ”€â”€ vercel.json                 # Vercel build command, function timeout and cron
â””â”€â”€ dev.cmd                     # Windows shortcut for manage.py commands
```

## Testing

```bash
dev.cmd test        # Windows
python manage.py test     # macOS / Linux
```

The suite has **28 integration tests**:

| Area | Tests |
|---|---|
| Original requirements | anonymous redirects; list CRUD + open count; cross-user isolation and sharing |
| Boards | default **To do / Doing / Done** columns; legacy list landing; owner/editor/viewer permissions; single-list guests; board archive/restore; same-board card moves; board-aware export/import and reminders |
| Tier 1 | share revocation; item soft delete/restore/trash; list soft delete/restore; search scoping; login throttle |
| Tier 2 | priorities and activity; subtask nesting/completion/counting; recurrence and month-end clamping; activity log; dashboard controls |
| Tier 3 | export/import round trip; reminder command and secured cron endpoint; manifest + service worker; MFA routes; health probe; auth guards on new endpoints; pooled Postgres cursor safeguard |

Locally the suite runs against SQLite for speed; CI swaps in PostgreSQL 16 so production-only SQL problems surface before a deploy. The settings/MFA templates were also rendered end to end in a headless browser on desktop and mobile, covering all five settings pages, the theme toggle and persistence.

Beyond the unit suite, the project was verified over real HTTP against production with a 41-check requirements audit, a 129-check feature audit (CSRF tokens, session cookies, file uploads, TOTP codes, throttle counters and all 13 features), and a 74-check board audit covering owner/editor/viewer/guest roles, archive and restore, revocation, and board-aware export/import. All pass end to end.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request to `main`:

1. `npm ci` â†’ `tsc --noEmit` â†’ `npm run build` (a type error fails the build, not the browser).
2. `pip install -r requirements.txt`.
3. `python manage.py check` â†’ `python manage.py test` against a `postgres:16` service container.

## Deployment

The app runs on Vercel in production; the same code and Neon database can also be self-hosted on a VPS.

### Vercel

Vercel detects Django from `manage.py` and `WSGI_APPLICATION`, runs the build command in `vercel.json`, publishes the collected static files to its CDN, and serves the app as one Vercel Function.

1. Import the repository at [vercel.com/new](https://vercel.com/new). Leave the framework preset on auto-detect.
2. Add environment variables for **Production** (and Preview if you use it): `DEBUG=False`, `SECRET_KEY`, `DATABASE_URL` (Neon, ending in `?sslmode=require`), `CRON_SECRET` (16+ header-safe characters), and the optional `EMAIL_*` values.
3. Deploy. The build runs `npm ci`, bundles TypeScript, collects static files, creates the cache table and applies migrations against Neon.
4. Seed the demo account once against the same database:

   ```powershell
   $env:DATABASE_URL='postgresql://...'
   dev.cmd seed_judge
   ```

Notes:

- With `VERCEL` set, the app switches from per-process LocMem to Neon-backed `DatabaseCache`, so the login throttle is shared by every function instance. `createcachetable` runs in the build step.
- Serverless invocations use short-lived database connections (`conn_max_age=0`); use Neon's pooled connection string.
- Pooled Postgres endpoints (Neon/PgBouncer) run in transaction mode. The app sets `DISABLE_SERVER_SIDE_CURSORS = True` so Django's `QuerySet.iterator()` cannot lose a named cursor between fetches â€” the cause of a rare `InvalidCursorName` 500 during sign-in before the fix.
- `vercel.json` registers `/api/cron/reminders` at 08:00 UTC. Vercel sends `Authorization: Bearer $CRON_SECRET`; if `CRON_SECRET` is unset the endpoint answers `401`. Cron jobs run only on production deployments, and Hobby plans run them once a day.
- `/health` is a database-backed probe for uptime monitors.

### Self-hosted VPS

`build.sh` is the whole deploy contract:

```bash
npm ci && npm run build
pip install -r requirements.txt
python manage.py collectstatic --no-input
python manage.py migrate
```

Set the required environment variables, point `DATABASE_URL` at Neon (ending in `?sslmode=require`), and let WhiteNoise serve the hashed static files â€” no separate CDN or static host. Point the service health check at `/health`; it returns `200` only when the database is reachable. Run the Python service under Gunicorn (or any WSGI server) behind an HTTPS reverse proxy.

For reminder emails, schedule `python manage.py send_due_reminders --days 1` with system cron and configure the `EMAIL_*` variables. For multiple web workers, configure a shared `CACHES` backend so the login throttle is enforced across processes; the default LocMem cache is intentionally per-process.

## Security model

| Concern | Mitigation |
|---|---|
| Cross-tenant reads | Every board, list and item lookup filters by ownership, board membership or list share at the queryset level â€” including search, trash, activity, moves and export |
| Board permissions | Board owners control board settings, lists, sharing and archive; editors edit cards; viewers are read-only; a direct list share is scoped to that one list and still allows card editing |
| Enumeration | Unauthorised access returns `404`, so record existence is never confirmed; visible but read-only actions return `403` |
| Brute force | Per-IP failed-login throttle (`10/5 min` by default) returns `429` before the auth view runs; success clears the counter. On Vercel the counter lives in the shared database cache. allauth adds its own per-account and per-IP limits |
| Account takeover | Optional TOTP 2FA with recovery codes; enabling it requires password re-entry |
| CSRF | All mutating endpoints require a token; logout is POST-only |
| Session hijacking surface | `HttpOnly` session cookies, 14-day expiry, refreshed each request; secure cookies in production |
| Deleted-data leakage | Soft-deleted rows are excluded from lists, search, trash counts, activity payloads and export, and restores re-check ownership |
| Import abuse | JSON imports are shape-checked and capped (200 lists, 1,000 tasks/list, 100 subtasks/task) |
| Offline cache leakage | The service worker never caches `/accounts/`, `/api/export/` or `/sw.js` |
| Secrets | Loaded from `.env` via `python-dotenv`; `.env`, `db.sqlite3` and build output are gitignored |
| Transport | With `DEBUG=False`, `SECURE_SSL_REDIRECT`, secure cookies and proxy SSL headers are enabled |

## Accessibility

- Modals use `role="dialog"`, `aria-modal`, labelled titles and focus return on close.
- Status changes are announced through an `aria-live="polite"` region.
- Drag-and-drop is an enhancement â€” filtering, keyboard ordering and buttons still work without it.
- The command palette is fully keyboard-driven, and every control has a visible focus ring.
- `prefers-reduced-motion` removes transitions, including the animated README banner above.

## Troubleshooting

<details>
<summary><strong>Buttons or drag-and-drop do nothing</strong></summary>

`static/js/app.js` is generated and gitignored. Run `npm run build`, then hard-refresh (`Ctrl` + `Shift` + `R`).
</details>

<details>
<summary><strong>Database connection error on start</strong></summary>

Check `DATABASE_URL` for stray quotes or spaces. Neon pooled connections must end with `?sslmode=require` when `DEBUG=False`.
</details>

<details>
<summary><strong>Rare <code>InvalidCursorName</code> 500 on sign-in</strong></summary>

PgBouncer transaction pooling (Neon's pooled endpoint) can drop Django's named server-side cursors between fetches. `config/settings.py` sets `DISABLE_SERVER_SIDE_CURSORS = True` for every database configuration; keep it when changing the database setup, and make sure the deployment uses the latest commit.
</details>

<details>
<summary><strong>Locked out with HTTP 429</strong></summary>

The login throttle blocks the client IP after `LOGIN_RATE_LIMIT` failures for `LOGIN_RATE_WINDOW` seconds. Wait for the window to expire, or restart the dev server to clear its LocMem cache. Check the real IP behind a proxy via `X-Forwarded-For`.
</details>

<details>
<summary><strong>Two-factor authentication is unavailable</strong></summary>

Sign-up in this app does not verify email addresses, so `MFA_ALLOW_UNVERIFIED_EMAIL = True` lets 2FA be enabled anyway. If you change that setting, users must verify their address first.
</details>

<details>
<summary><strong>Reminder emails only appear in the terminal</strong></summary>

The default `EMAIL_BACKEND` is the console backend. Set the SMTP backend plus `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` and `EMAIL_USE_TLS`, then test with `dev.cmd send_due_reminders --dry-run` before sending for real.
</details>

<details>
<summary><strong>The app will not install as a PWA</strong></summary>

Service workers require HTTPS or `localhost`. Confirm `/sw.js` returns `200`, then hard-refresh. The manifest and icons are served at `/manifest.webmanifest` and `/static/icons/`.
</details>

<details>
<summary><strong>Port 8000 already in use</strong></summary>

```powershell
Get-NetTCPConnection -LocalPort 8000 -State Listen | Select-Object OwningProcess
Stop-Process -Id <pid>
```

Or start on another port: `dev.cmd runserver 8001`.
</details>

<details>
<summary><strong><code>No module named django</code></strong></summary>

The project's packages live in `.venv`. Use `dev.cmd <command>`, or activate first with `.\.venv\Scripts\Activate.ps1`.
</details>

---

<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0e1830,100:070c18&height=100&section=footer" alt="" width="100%" />

<sub>Built with Django, TypeScript and a stubborn insistence on keyboard support.</sub>

</div>
