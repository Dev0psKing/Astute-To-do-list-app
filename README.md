<div align="center">

<img src="assets/banner.svg" alt="Astute To-Do List — an animated banner showing the product name, a drawing checkmark, and the stack" width="100%" />

<br />

<img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=20&pause=1200&color=6B8AFD&center=true&vCenter=true&width=820&lines=Multi-user+task+management;Priorities%2C+subtasks+%26+repeats;Undo%2C+trash+%26+activity+log;Server+search+%2B+Ctrl%2BK+palette;PWA+offline%2C+2FA+%26+JSON+backup" alt="Animated tagline listing key features" />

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
Private lists, real collaboration, priorities, subtasks and repeats — with undo, offline access and two-factor security.

</div>

---

> [!TIP]
> **Try it live → [astute-to-do-list-app.vercel.app](https://astute-to-do-list-app.vercel.app)**
>
> Sign in with the judge account — `judge@todoapp.demo` / `JudgeDemoPassword2026!` — pre-seeded with two lists.
> Hosted on Vercel with a Neon Postgres database, daily reminder cron and HTTPS-only cookies.

## Overview

Astute is a multi-user task manager built on Django and a hand-written TypeScript frontend. Every list belongs to exactly one owner; task state lives in the database, not in your browser tab. The interface is a single dashboard where lists open in place, tasks reorder by drag, and completion state survives a refresh, a logout and a different device.

The frontend ships as one compiled bundle. No framework runtime, no client-side router — the page is server-rendered HTML, hydrated by about 62 KB of JavaScript that talks to JSON endpoints. A service worker adds installability and an offline fallback without a build-time dependency.

```
Django views  ──►  JSON endpoints  ──►  TypeScript client
      │                                        │
      ├──  login throttle middleware           ├──  service worker cache
      │                                        │
      └──────────  PostgreSQL  ◄───────────────┘
```

## The 13 features, by tier

| Tier | Feature | What shipped |
|---|---|---|
| 1 | **Revoke sharing** | `DELETE /api/lists/<id>/share/<user_id>/`; access disappears immediately from lists, items, search, trash and activity |
| 1 | **Undo & trash** | Soft-delete items and lists, an undo toast, a trash dialog and restore endpoints — even "clear completed" is reversible |
| 1 | **Server-side search** | Global search endpoint plus `?q=` list filtering; matched text stays scoped to lists you own or that are shared with you |
| 1 | **Login rate limiting** | Cache-backed per-IP throttle on failed password posts, a friendly `429` page, and a counter that resets on success |
| 2 | **Priorities** | `P1 · High`, `P2 · Medium` (default), `P3 · Low` on every task, with badges and a sort-by-priority view |
| 2 | **Subtasks** | One level deep, nested in list payloads, completed with their parent, never allowed to recurse further |
| 2 | **Recurring tasks** | Daily, weekly and monthly repeats; the next occurrence is created on a fresh completion, with month-end clamping |
| 2 | **Command palette** | `Ctrl`/`Cmd` + `K` for creating tasks, jumping to lists, searching, opening trash/activity and more |
| 2 | **Activity log** | A per-list, human-readable feed of who created, renamed, shared, completed, deleted or restored what |
| 3 | **Email reminders** | `manage.py send_due_reminders` builds one digest per user for tasks due soon (including overdue), with `--dry-run` |
| 3 | **PWA & offline** | Web manifest, maskable icons, a root-scoped service worker and a styled offline page; cached API reads when the network drops |
| 3 | **Two-factor authentication** | TOTP authenticator apps plus recovery codes, protected by password re-entry when enabling |
| 3 | **Export / import** | Download every owned list as JSON (including subtasks) and re-import it into any account |

## Features

### Accounts and security

| Capability | Behaviour |
|---|---|
| Email-first authentication | `django-allauth`, login by email rather than username |
| Registration | Instant sign-in; duplicate emails rejected, password confirmed twice |
| Password policy | Django validators — min 8 characters, blocks common, numeric and similarity-based passwords |
| Persistent sessions | 14-day session cookie (`1209600s`), refreshed on every request |
| Logout | POST-only with CSRF token, so a stray link can't sign you out |
| Password reset | Full allauth reset flow; emails print to the console in development |
| Failed-login throttle | After `LOGIN_RATE_LIMIT` failures (default 10) in `LOGIN_RATE_WINDOW` seconds (default 300) from one IP, login returns `429` until the window expires; a successful sign-in clears the counter |
| Two-factor authentication | Enable an authenticator app under **Security**, scan the QR code, confirm a code, then sign in with password + rotating code. Recovery codes are generated as a backup |
| Sensitive-change re-authentication | Enabling 2FA asks for your password again before showing the QR code |
| OAuth (optional) | Google and GitHub providers are installed and routed — activate by adding credentials |

The throttle is backed by Django's cache. Locally that is `LocMemCache`, which is per-process; a multi-worker deployment should point `CACHES` at Redis or Memcached so all workers share the counter. allauth also enforces its own per-account and per-IP failure limits, so the two protections layer rather than conflict.

### Lists

- Create, rename inline, and delete with a confirmation dialog that traps focus and closes on `Escape`.
- A live **open-task counter** per list, recomputed server-side on every mutation and inclusive of open subtasks.
- Deleting a list is a **soft delete**: it leaves the sidebar, appears in the trash, and can be restored with its tasks intact.
- Share any list you own with another registered user by email. The share dialog lists current collaborators with a **Revoke** button; access is removed immediately.
- Lists you own and lists shared with you appear in the same sidebar with distinct badges. Only the owner can rename, delete, share or revoke.

### Tasks

- Add tasks with an **optional due date**, a **priority**, a **repeat rule**, or as a **subtask** of the selected task.
- **Inline editing** via the edit button or double-click; `Enter` saves, `Escape` cancels.
- Toggle completion — completed tasks strike through and sink to the bottom of the list.
- **Drag to reorder** with SortableJS; positions persist to the database. A toolbar toggle switches between manual order and **priority order**.
- Filter by **All / Open / Done**, and clear completed tasks in one action. Cleared tasks go to the trash, so the toast can undo the whole batch.
- Overdue tasks are flagged automatically: due before today **and** not done.

**Priorities.** Every task carries `1` (P1 · High), `2` (P2 · Medium, the default) or `3` (P3 · Low). The API rejects anything else with `400`; the UI shows a coloured badge and can sort by priority without losing manual positions.

**Subtasks.** Any top-level task can own subtasks, one level deep. Creating a subtask of a subtask returns `400`. Completing a parent completes its open subtasks; reopening the parent leaves the subtasks done, so completion is never silently undone.

**Recurrence.** A repeating task stores `daily`, `weekly` or `monthly`. Completing it for the first time creates the next occurrence in the same list and returns it as `next_item`; toggling the same task done again does not spawn duplicates. The next date is based on the previous due date (or today when none was set); monthly repeats clamp to the last day of the target month, so Jan 31 → Feb 28. Recurrence is only valid on top-level tasks, and subtasks inherit nothing.

### Search, command palette and activity

- **Search** is server-side. The header box queries `GET /api/search/?q=` and shows matches across every accessible list, with the list name as context. Selecting a result opens that list and flashes the task. The same query can filter the sidebar through `GET /api/lists/?q=`, which matches list titles or active task text.
- **Command palette** opens with `Ctrl`/`Cmd` + `K` (or the toolbar button). It offers: new list, new task, search, theme toggle, priority sort toggle, open trash, export, import, security settings, activity for the active list, and a jump command for every list. Type to filter, arrow keys to move, `Enter` to run, `Escape` to close.
- **Activity log** records list creation/rename/delete/restore/share/revoke and item create/update/delete/restore/clear/repeat, with the actor's email and a readable sentence. The newest 100 entries are available per list to anyone with access.

### Undo, trash and data portability

- Deletes are **soft**: `deleted_at` is set instead of destroying rows. The toast's **Undo** action restores the last deleted item or list; the trash dialog lists everything restorable and can restore any entry.
- `GET /api/trash/` returns deleted lists owned by you and deleted items in lists you can access. Restoring a list brings back its tasks; restoring an item brings back its subtasks.
- **Export** downloads `todo-export-YYYY-MM-DD.json` with `version: 1`, every list you own, and each task's text, completion, due date, priority, recurrence and nested subtasks.
- **Import** accepts that same shape and creates fresh copies under the signed-in account, reporting `imported_lists` and `imported_items`. Empty payloads are rejected; imports are capped at 200 lists, 1,000 tasks per list and 100 subtasks per task. Imported lists are always private to the importer.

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
- Real delivery needs an SMTP backend — see [Environment variables](#environment-variables). In development the console backend prints the message.

Schedule it with any cron runner. On Vercel, `vercel.json` registers the secured `/api/cron/reminders` endpoint at 08:00 UTC and Vercel authenticates with `Authorization: Bearer $CRON_SECRET`; Hobby schedules run once a day. On a VPS:

```cron
0 8 * * * cd /srv/astute && ./.venv/bin/python manage.py send_due_reminders --days 1
```

### Interface

- **Dark and light themes** with `localStorage` persistence and a zero-flash first paint.
- **Responsive**: slide-over drawer on mobile, persistent two-pane layout on desktop.
- **Keyboard first**: the command palette, focus-managed modals, `Enter`/`Escape` handling and visible focus rings.
- **Accessible**: ARIA labels, `aria-live` status announcements, semantic dialogs, and `prefers-reduced-motion` honoured throughout.

### Keyboard shortcuts

| Keys | Action |
|---|---|
| `Ctrl` + `K` / `Cmd` + `K` | Open or close the command palette |
| `↑` / `↓` | Move through palette results |
| `Enter` | Run the highlighted palette command, or save an inline edit |
| `Escape` | Close a palette/dialog/drawer, or cancel an inline edit |
| Double-click task text | Start editing that task |
| Drag the handle | Reorder tasks; positions persist |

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
        AUTH["django-allauth<br/>login · signup · reset · 2FA"]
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

1. **UUID primary keys** — list and task URLs are unguessable, and ownership is still checked on every request.
2. **Board permissions compose** — `Board.owner` controls the board and its lists; `BoardMember` adds editor or viewer access; `ListShare` remains a single-list guest grant that allows card editing. Every list lives on exactly one board.
3. **Position ordering** — `TodoItem.Meta.ordering` is `(is_done, position, created_at)`, so completed work sorts itself to the bottom without a client-side sort.
4. **Soft delete everywhere** — `deleted_at` filters are applied to lists, items, search, trash and export, while `archived_at` hides whole boards; neither ever hard-deletes user content.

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
| **Owner** (`Board.owner`) | Every list and card, members, trash, archive | Board name, lists, sharing, every card | — |
| **Editor** (`BoardMember.role=editor`) | Every list and card, members | Add, edit, complete, reorder and delete cards | Board settings, list names, sharing, archive |
| **Viewer** (`BoardMember.role=viewer`) | Every list and card, members | Nothing — the drawer is read-only | Cards, lists, sharing, archive |
| **Guest** (`ListShare`) | Exactly the one list shared with them | Cards on that one list | Other lists, list settings, sharing, board |

The legacy `TodoList.owner` field is preserved for compatibility, but management authority now comes from the board. A direct `ListShare` still grants card editing on that single list, even for a board viewer.

<details>
<summary><strong>Example — create a high-priority subtask</strong></summary>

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
    "priority_label": "P1 · High",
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
<summary><strong>Example — complete a weekly task and receive the next occurrence</strong></summary>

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

`db.sqlite3` is gitignored, so this stays local. Every feature in this README works on SQLite — the models use only portable field types.

</details>

Open **http://127.0.0.1:8000/** and sign in.

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `DEBUG` | yes | `False` | Must be the string `True` to enable debug; also disables SSL redirect and manifest static hashing |
| `SECRET_KEY` | yes | unsafe dev key | Generate with `python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"` |
| `DATABASE_URL` | yes | — | `postgresql://…?sslmode=require` for Neon, or a `sqlite:///` URL locally |
| `ALLOWED_HOSTS` | yes | `localhost,127.0.0.1` | Comma-separated |
| `CSRF_TRUSTED_ORIGINS` | production | empty | Comma-separated `https://` origins |
| `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL` | Vercel | — | Injected by Vercel; appended to allowed hosts and CSRF origins automatically |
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

The [live demo](https://astute-to-do-list-app.vercel.app) ships with this account already seeded. Locally, the seed command recreates it with two boards — **Product launch** and **Personal** — covering open, completed and overdue tasks:

```bash
dev.cmd seed_judge      # Windows
python manage.py seed_judge   # macOS / Linux
```

| Email | Password |
|---|---|
| `judge@todoapp.demo` | `JudgeDemoPassword2026!` |

The demo account can also enable 2FA from **Security** — the flow works end to end, including password re-entry and recovery codes.

## Project structure

```text
Astute-To-do-list-app/
├── assets/
│   └── banner.svg              # animated README banner (self-hosted)
├── config/                     # Django project: settings, URLs, WSGI/ASGI
├── prototype/                  # approved board-first concept (HTML/CSS/JS reference)
├── frontend/src/
│   ├── main.ts                 # dashboard logic, palette, undo, search, drag & drop
│   ├── api.ts                  # typed fetch wrappers + CSRF handling
│   ├── types.ts                # shared JSON shapes
│   └── input.css               # stylesheet entry
├── tasks/
│   ├── models.py               # Board · BoardMember · TodoList · TodoItem · ListShare · ActivityLog
│   ├── views.py                # board roles, JSON endpoints, ownership and soft-delete scoping
│   ├── urls.py                 # board, list, item, PWA and cron routes
│   ├── middleware.py           # cache-backed login throttle
│   ├── tests.py                # 25 tests across all tiers, including board permissions
│   ├── templates/tasks/        # dashboard + rate-limited page
│   ├── migrations/             # boards, default-board backfill, priorities, repeats, soft delete
│   └── management/commands/    # seed_judge · send_due_reminders
├── templates/                  # base layout + allauth page overrides
├── static/
│   ├── css/theme.css           # theme, palette, trash, activity, subtask styles
│   ├── icons/                  # manifest icons (ordinary + maskable)
│   ├── js/sw.js                # service worker (copied to the site root)
│   ├── offline.html            # offline fallback page
│   └── js/app.js               # compiled bundle (generated)
├── .github/workflows/ci.yml    # type-check, build, test on Postgres 16
├── build.sh                    # production build for self-hosted VPS deploys
├── vercel.json                 # Vercel build command, function timeout and cron
└── dev.cmd                     # Windows shortcut for manage.py commands
```

## Testing

```bash
dev.cmd test        # Windows
python manage.py test     # macOS / Linux
```

The suite has **25 integration tests**:

| Area | Tests |
|---|---|
| Original requirements | anonymous redirects; list CRUD + open count; cross-user isolation and sharing |
| Boards | default **To do / Doing / Done** columns; legacy list landing; owner/editor/viewer permissions; single-list guests; board archive/restore; board-aware export/import and reminders |
| Tier 1 | share revocation; item soft delete/restore/trash; list soft delete/restore; search scoping; login throttle |
| Tier 2 | priorities and activity; subtask nesting/completion/counting; recurrence and month-end clamping; activity log; dashboard controls |
| Tier 3 | export/import round trip; reminder command and secured cron endpoint; manifest + service worker; MFA routes; health probe; auth guards on the new endpoints |

Locally the suite runs against SQLite for speed; CI swaps in PostgreSQL 16 so production-only SQL problems surface before a deploy.

Beyond the unit suite, the project was verified over real HTTP with a 41-check requirements audit, a 129-check feature audit (CSRF tokens, session cookies, file uploads, TOTP codes, throttle counters and all 13 features), and a 74-check board audit covering owner/editor/viewer/guest roles, archive and restore, revocation, and board-aware export/import. All pass end to end.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request to `main`:

1. `npm ci` → `tsc --noEmit` → `npm run build` (a type error fails the build, not the browser).
2. `pip install -r requirements.txt`.
3. `python manage.py check` → `python manage.py test` against a `postgres:16` service container.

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

Set the required environment variables, point `DATABASE_URL` at Neon (ending in `?sslmode=require`), and let WhiteNoise serve the hashed static files — no separate CDN or static host. Point the service health check at `/health`; it returns `200` only when the database is reachable. Run the Python service under Gunicorn (or any WSGI server) behind an HTTPS reverse proxy.

For reminder emails, schedule `python manage.py send_due_reminders --days 1` with system cron and configure the `EMAIL_*` variables. For multiple web workers, configure a shared `CACHES` backend so the login throttle is enforced across processes; the default LocMem cache is intentionally per-process.

## Security model

| Concern | Mitigation |
|---|---|
| Cross-tenant reads | Every list and item lookup filters by owner or share membership at the queryset level — including search, trash, activity and export |
| Enumeration | Unauthorised access returns `404`, so record existence is never confirmed |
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
- Drag-and-drop is an enhancement — filtering, keyboard ordering and buttons still work without it.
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
