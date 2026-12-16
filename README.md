<div align="center">

<img src="assets/banner.svg" alt="Astute To-Do List — an animated banner showing the product name, a drawing checkmark, and the stack" width="100%" />

<br />

<img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=20&pause=1200&color=6B8AFD&center=true&vCenter=true&width=780&lines=Multi-user+task+management;Drag-and-drop+reordering;Overdue+detection+%26+filters;Dark+and+light+themes;Django+%2B+TypeScript+%2B+PostgreSQL" alt="Animated tagline listing key features" />

<br /><br />

<a href="https://github.com/Dev0psKing/Astute-To-do-list-app/actions/workflows/ci.yml"><img src="https://github.com/Dev0psKing/Astute-To-do-list-app/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status" /></a>
<img src="https://img.shields.io/badge/Django-6.1-0C4B33?style=flat-square&logo=django&logoColor=white" alt="Django 6.1" />
<img src="https://img.shields.io/badge/Python-3.12%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.12+" />
<img src="https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 7" />
<img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
<img src="https://img.shields.io/badge/deploy-Render-46E3B7?style=flat-square&logo=render&logoColor=black" alt="Deployed on Render" />

<br /><br />

**A shared to-do app that stays out of your way.**<br />
Private lists, real collaboration, honest due dates — and an interface that works with a keyboard.

</div>

---

## Overview

Astute is a multi-user task manager built on Django and a hand-written TypeScript frontend. Every list belongs to exactly one owner; task state lives in the database, not in your browser tab. The interface is a single dashboard where lists open in place, tasks reorder by drag, and completion state survives a refresh, a logout and a different device.

The frontend ships as one compiled bundle. No framework runtime, no client-side router — the page is server-rendered HTML, hydrated by ~46 KB of JavaScript that talks to JSON endpoints.

```
Django views  ──►  JSON endpoints  ──►  TypeScript client
     │                                        │
     └──────────  PostgreSQL  ◄───────────────┘
```

## Features

### Accounts and sessions

| Capability | Behaviour |
|---|---|
| Email-first authentication | `django-allauth`, login by email rather than username |
| Registration | Instant sign-in; duplicate emails rejected, password confirmed twice |
| Password policy | Django validators — min 8 characters, blocks common, numeric and similarity-based passwords |
| Persistent sessions | 14-day session cookie (`1209600s`), refreshed on every request |
| Logout | POST-only with CSRF token, so a stray link can't sign you out |
| Password reset | Full allauth reset flow; emails print to the console in development |
| OAuth (optional) | Google and GitHub providers are installed and routed — activate by adding credentials |

### Lists

- Create, rename inline, and delete with a confirmation dialog that traps focus and closes on `Escape`.
- A live **open-task counter** per list, recomputed server-side on every mutation.
- Deleting a list cascades to its tasks and its share records.
- Lists you own and lists shared with you appear in the same sidebar with distinct badges.

### Tasks

- Add tasks with an **optional due date**.
- **Inline editing** via the edit button or double-click; `Enter` saves, `Escape` cancels.
- Toggle completion — completed tasks strike through and sink to the bottom of the list.
- **Drag to reorder** with SortableJS; positions persist to the database.
- Filter by **All / Open / Done**, and clear completed tasks in one action.
- Overdue tasks are flagged automatically: due before today **and** not done.

### Collaboration

- Share any list you own with another registered user by email address.
- Collaborators can view and edit tasks; only the owner can rename, delete or re-share.
- Every lookup is scoped at the query level, so a guessed URL returns `404` — never someone else's data.

### Interface

- **Dark and light themes** with `localStorage` persistence and a zero-flash first paint.
- **Responsive**: slide-over drawer on mobile, persistent two-pane layout on desktop.
- **Keyboard first**: focus-managed modals, `Enter`/`Escape` handling, visible focus rings.
- **Accessible**: ARIA labels, `aria-live` status announcements, semantic dialogs, and `prefers-reduced-motion` honoured throughout.

## Tech stack

<div align="center">
<img src="https://skillicons.dev/icons?i=py,django,ts,postgres,node,git,githubactions&theme=dark" alt="Python, Django, TypeScript, PostgreSQL, Node.js, Git, GitHub Actions" />
</div>

| Layer | Choice | Why |
|---|---|---|
| Web framework | **Django 6.1** | Server-rendered shell plus plain JSON endpoints; no API framework needed at this size |
| Auth | **django-allauth 65** | Email login, signup, reset and optional OAuth in one dependency |
| Frontend | **TypeScript 7**, bundled with **esbuild** | Type safety without a framework runtime; 19 ms builds |
| Drag & drop | **SortableJS** | Accessible pointer and touch reordering with a small footprint |
| Database | **PostgreSQL 16** (Neon in production) | Real constraints; SQLite accepted for local development |
| Static files | **WhiteNoise** | Compressed, manifest-hashed assets served straight from the app |
| Hosting | **Render** | `build.sh` runs npm build, collectstatic and migrate on deploy |
| CI | **GitHub Actions** | Type-check, bundle, then the Django suite against a real Postgres 16 service |

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        HTML["Server-rendered shell<br/>dashboard.html"]
        JS["app.js<br/>TypeScript bundle"]
    end

    subgraph Django["Django application"]
        AUTH["django-allauth<br/>login · signup · reset"]
        VIEWS["tasks.views<br/>JSON endpoints"]
        ORM["Django ORM"]
    end

    DB[("PostgreSQL<br/>Neon in production")]
    STATIC["WhiteNoise<br/>hashed static assets"]

    HTML --> JS
    JS -->|"fetch JSON + CSRF"| VIEWS
    HTML -->|"form POST"| AUTH
    VIEWS --> ORM
    AUTH --> ORM
    ORM --> DB
    STATIC -.-> HTML
```

### Data model

```mermaid
erDiagram
    USER ||--o{ TODOLIST : owns
    USER ||--o{ LISTSHARE : receives
    TODOLIST ||--o{ LISTSHARE : grants
    TODOLIST ||--o{ TODOITEM : contains

    TODOLIST {
        uuid id PK
        string title
        uuid owner_id FK
        datetime created_at
    }
    TODOITEM {
        uuid id PK
        uuid todo_list_id FK
        string text
        bool is_done
        date due_date
        int position
        datetime created_at
    }
    LISTSHARE {
        int id PK
        uuid todo_list_id FK
        uuid user_id FK
        datetime created_at
    }
```

Two invariants hold this together:

1. **UUID primary keys** — list and task URLs are unguessable, and ownership is still checked on every request.
2. **Position ordering** — `TodoItem.Meta.ordering` is `(is_done, position, created_at)`, so completed work sorts itself to the bottom without a client-side sort.

## API reference

All endpoints are `@login_required` and return JSON. Access is resolved through two helpers — `_get_accessible_list()` and `_get_accessible_item()` — that return `404` rather than `403`, so a non-owner cannot tell whether a record exists.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/lists/` | Every list owned by or shared with you, with items and open counts |
| `POST` | `/api/lists/` | Create a list |
| `PATCH` | `/api/lists/<uuid>/` | Rename a list (owner only) |
| `DELETE` | `/api/lists/<uuid>/` | Delete a list (owner only) |
| `POST` | `/api/lists/<uuid>/share/` | Share with an existing user by email |
| `POST` | `/api/lists/<uuid>/clear-completed/` | Delete all completed tasks in a list |
| `POST` | `/api/lists/<uuid>/reorder/` | Persist a new task order |
| `POST` | `/api/lists/<uuid>/items/` | Create a task, optionally with `due_date` |
| `PATCH` | `/api/items/<uuid>/` | Edit text, toggle `is_done`, change `due_date` |
| `DELETE` | `/api/items/<uuid>/` | Delete a task |

<details>
<summary><strong>Example — create a task and read the open count</strong></summary>

```http
POST /api/lists/7b072de9-de3a-4402-b9e2-5a9b02c2ad60/items/
Content-Type: application/json
X-CSRFToken: <token>
Cookie: sessionid=<session>

{ "text": "Ship the release notes", "due_date": "2026-12-18" }
```

```json
{
  "item": {
    "id": "2352bc54-38af-479a-9b84-dc3b12dde6a1",
    "text": "Ship the release notes",
    "is_done": false,
    "due_date": "2026-12-18",
    "is_overdue": false,
    "position": 3
  },
  "open_count": 3
}
```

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

`dev.cmd` is a thin wrapper around `.venv\Scripts\python.exe manage.py`, so you never have to activate the environment by hand. It also builds the frontend bundle if `static/js/app.js` is missing. Pass any management command to it: `dev.cmd test`, `dev.cmd check`, `dev.cmd shell`.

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
| `DEBUG` | yes | `False` | Must be the string `True` to enable debug; also disables SSL redirect |
| `SECRET_KEY` | yes | unsafe dev key | Generate with `python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"` |
| `DATABASE_URL` | yes | — | `postgresql://…?sslmode=require` for Neon, or a `sqlite:///` URL locally |
| `ALLOWED_HOSTS` | yes | `localhost,127.0.0.1` | Comma-separated |
| `CSRF_TRUSTED_ORIGINS` | production | empty | Comma-separated `https://` origins |
| `RENDER_EXTERNAL_HOSTNAME` | production | — | Injected by Render; appended to allowed hosts and CSRF origins automatically |
| `EMAIL_BACKEND` | no | console backend | Set an SMTP backend to send real password-reset mail |

## Demo account

The seed command creates a ready-made account with two lists covering open, completed and overdue tasks:

```bash
dev.cmd seed_judge      # Windows
python manage.py seed_judge   # macOS / Linux
```

| Email | Password |
|---|---|
| `judge@todoapp.demo` | `JudgeDemoPassword2026!` |

## Project structure

```text
Astute-To-do-list-app/
├── assets/
│   └── banner.svg              # animated README banner (self-hosted)
├── config/                     # Django project: settings, URLs, WSGI/ASGI
├── frontend/src/
│   ├── main.ts                 # dashboard logic, drag & drop, theme
│   ├── api.ts                  # typed fetch wrappers + CSRF handling
│   ├── types.ts                # shared JSON shapes
│   └── input.css               # stylesheet entry
├── tasks/
│   ├── models.py               # TodoList · TodoItem · ListShare
│   ├── views.py                # JSON endpoints with ownership scoping
│   ├── urls.py                 # API routes
│   ├── tests.py                # auth, CRUD, isolation and sharing
│   ├── templates/tasks/        # dashboard shell
│   └── management/commands/    # seed_judge
├── templates/                  # base layout + allauth page overrides
├── static/                     # theme.css, app.css, compiled app.js
├── .github/workflows/ci.yml    # type-check, build, test on Postgres 16
├── build.sh                    # production build for Render
└── dev.cmd                     # Windows shortcut for manage.py commands
```

## Testing

```bash
dev.cmd test        # Windows
python manage.py test     # macOS / Linux
```

Three integration tests cover the behaviours that are easiest to break:

| Test | Asserts |
|---|---|
| `test_anonymous_user_redirected_to_login` | Dashboard **and** API redirect anonymous visitors to `/accounts/login/` |
| `test_list_crud_and_open_count` | Create, rename, add an overdue task, toggle it done, watch `open_count` drop, clear completed |
| `test_cross_user_isolation_and_sharing` | A stranger gets `404` on read, rename, delete and item toggles; after sharing they may edit tasks but still cannot delete the list |

Locally the suite runs against SQLite for speed; CI swaps in PostgreSQL 16 so production-only SQL problems surface before a deploy.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request to `main`:

1. `npm ci` → `tsc --noEmit` → `npm run build` (a type error fails the build, not the browser).
2. `pip install -r requirements.txt`.
3. `python manage.py check` → `python manage.py test` against a `postgres:16` service container.

## Deployment

`build.sh` is the whole deploy contract:

```bash
npm ci && npm run build
pip install -r requirements.txt
python manage.py collectstatic --no-input
python manage.py migrate
```

On Render, set the four required environment variables, let Neon provide `DATABASE_URL` with `?sslmode=require`, and WhiteNoise serves the hashed static files — no separate CDN or static host.

## Security model

| Concern | Mitigation |
|---|---|
| Cross-tenant reads | Every list and item lookup filters by owner or share membership at the queryset level |
| Enumeration | Unauthorised access returns `404`, so record existence is never confirmed |
| CSRF | All mutating endpoints require a token; logout is POST-only |
| Session hijacking surface | `HttpOnly` session cookies, 14-day expiry, refreshed each request |
| Secrets | Loaded from `.env` via `python-dotenv`; `.env`, `db.sqlite3` and build output are gitignored |
| Transport | With `DEBUG=False`, `SECURE_SSL_REDIRECT` and proxy SSL headers are enabled |

## Accessibility

- Modals use `role="dialog"`, `aria-modal`, labelled titles and focus return on close.
- Status changes are announced through an `aria-live="polite"` region.
- Drag-and-drop is an enhancement — filtering, keyboard ordering and buttons still work without it.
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
