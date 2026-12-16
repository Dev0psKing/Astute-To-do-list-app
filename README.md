# Todo-List — Full-Stack Task Management Web App

A responsive, multi-user To-Do List web application built with **Django**, **TypeScript**, and **PostgreSQL**. Users can create accounts, organize tasks across multiple lists, set due dates, reorder tasks via drag-and-drop, share lists with collaborators, and switch seamlessly between dark and light themes.

- **Live URL:** `https://atf-to-do-list-app.onrender.com/`
- **Repository:** `https://github.com/Clementmwangi/ATF---To-do-list-app`

---

## Judge Test Account

Use the pre-seeded account below to inspect the app immediately (includes sample lists with open, completed, and overdue items):

- **Email:** `judge@todoapp.demo`
- **Password:** `JudgeDemoPassword2026!`

*(You may also register a brand-new account directly via the Sign Up page.)*

---

## Features Implemented

### Core Requirements
- **Authentication & Session Persistence:** Email/password registration, login, and CSRF-protected logout powered by `django-allauth`, with 14-day persistent sessions and route protection redirecting anonymous visitors to `/accounts/login/`.
- **Validation & Error Feedback:** Clear inline and alert messages for invalid credentials, duplicate email addresses, mismatched passwords, and empty inputs.
- **List Management:** Create lists, inline-rename lists, delete lists with an accessible confirmation dialog, and view live open-task counters per list.
- **Item Management:** Add tasks, inline-edit task text (via button or double-click), toggle completion state (completed items are struck through and sorted to the bottom), and delete items.
- **Server-Side Persistence & Data Isolation:** All lists and items are persisted in PostgreSQL with UUID primary keys and strict query-level ownership/collaborator filtering so users can never read or mutate another user's private data via URL or API tampering.

### Stretch Goals Completed
- **Due Dates & Overdue Highlighting:** Optional due dates on tasks with automatic overdue highlighting for uncompleted past-due items.
- **Drag-and-Drop Reordering:** Reorder tasks smoothly using `SortableJS`, persisting custom positions to PostgreSQL.
- **Filtering & Bulk Cleanup:** Filter any list by **All**, **Open**, or **Done**, plus a one-click **Clear completed** action.
- **List Sharing:** Owners can share lists with other registered users by email for real-time collaboration.
- **Password Reset & OAuth Support:** Built-in password reset flow and optional Google/GitHub sign-in via `django-allauth`.
- **Accessibility & Responsive Design:** Mobile slide-over drawer, desktop split layout, keyboard navigation (`Enter` to save, `Escape` to cancel/close modals), ARIA labels, and `prefers-reduced-motion` support.
- **Dark & Light Mode:** Persistent theme switcher (`localStorage`) with zero-flash initial paint.
- **Automated CI Pipeline:** GitHub Actions workflow running TypeScript type-checking (`tsc --noEmit`), bundle compilation, and Django integration tests against PostgreSQL on every push.

---

## Tech Stack & Hosting

- **Backend:** Python 3.12, Django 5, `django-allauth`, Gunicorn, WhiteNoise
- **Frontend:** TypeScript (`esbuild` bundler), `SortableJS`, semantic CSS custom properties (`theme.css`)
- **Database:** PostgreSQL (hosted on [Neon](https://neon.tech))
- **Hosting & CI:** [Render](https://render.com) (HTTPS web service) & GitHub Actions

---

## Running Locally

### Prerequisites
- Python 3.11+
- Node.js 18+
- A PostgreSQL database URL (local PostgreSQL or a free [Neon](https://neon.tech) database)

### Setup Steps

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Clementmwangi/ATF---To-do-list-app.git
   cd ATF---To-do-list-app
   ```

   2. **Create and activate a Python virtual environment:**
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate  # On Windows: .venv\Scripts\activate
   ```

3. **Install Python and Node dependencies:**
   ```bash
   pip install -r requirements.txt
   npm install
   ```

4. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your values:
   ```bash
   cp .env.example .env
   ```

   ```env
   DEBUG=True
   SECRET_KEY=replace-with-a-random-secret-key
   DATABASE_URL=postgresql://user:password@host:5432/dbname?sslmode=require
   ALLOWED_HOSTS=localhost,127.0.0.1
   ```
   Get DATABASE_URL from neon by creating a new project and toggling pooled connection on
   Get the secret key by running:
   ```bash
   python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
   ```

5. **Build the TypeScript bundle & apply database migrations:**
   ```bash
   npm run build
   python manage.py migrate
   ```

6. **(Optional) Seed the demo account & run tests:**
   ```bash
   python manage.py seed_judge
   python manage.py test
   ```

7. **Start the development server:**
   ```bash
   python manage.py runserver
   ```
   Visit `http://127.0.0.1:8000/` in your browser.

## Running & Testing Locally (Beginner Friendly Guide)

If you have downloaded or cloned the code and want to run and test the full application on your own machine, even with no prior Django or TypeScript experience—follow every step below in order.

### 1. Check Your Prerequisites
Make sure you have the following installed on your computer:
- **Python 3.11 or newer** — Verify by running `python3 --version` (or `python --version` on Windows).
- **Node.js 18+ and npm** — Needed to compile the TypeScript frontend into browser-ready JavaScript. Verify by running `node -v` and `npm -v`.
- **A PostgreSQL Database** — Either a local PostgreSQL installation or a free cloud database from [Neon](https://neon.tech).

---

### 2. Clone the Repository & Open the Project Folder
Open your terminal and run:
```bash
git clone [https://github.com/Clementmwangi/ATF---To-do-list-app.git](https://github.com/Clementmwangi/ATF---To-do-list-app.git)
cd ATF---To-do-list-app
```

---

### 3. Create & Activate an Isolated Python Environment
A virtual environment keeps this project's Python packages separate from the rest of your computer:

- **macOS / Linux:**
  ```bash
  python3 -m venv .venv
  source .venv/bin/activate
  ```
- **Windows (PowerShell):**
  ```powershell
  python -m venv .venv
  .\.venv\Scripts\Activate.ps1
  ```
*(You should now see `(.venv)` at the start of your terminal prompt. Keep this terminal open for all remaining steps.)*

---

### 4. Install Backend (Python) & Frontend (Node) Packages
1. **Install Django and all Python dependencies:**
   ```bash
   pip install -r requirements.txt
   ```
2. **Install TypeScript, `esbuild`, and `SortableJS`:**
   ```bash
   npm install
   ```

---

### 5. Set Up Your Environment Variables (`.env`)
Django reads your secret key and database connection from a hidden `.env` file in the root folder.

1. Copy the example template:
   ```bash
   cp .env.example .env
   ```
   *(On Windows Command Prompt, use `copy .env.example .env`.)*

2. Generate a random Django secret key by running:
   ```bash
   python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
   ```

3. Get a free PostgreSQL URL from [Neon](https://neon.tech) (create a project → copy the connection string with **Pooled connection** toggled on).

4. Open `.env` in any text editor and update it with your values:
   ```env
   DEBUG=True
   SECRET_KEY=paste-your-generated-secret-key-here
   DATABASE_URL=postgresql://user:password@host:5432/dbname?sslmode=require
   ALLOWED_HOSTS=localhost,127.0.0.1
   ```

---

### 6. Build the TypeScript Frontend & Set Up the Database
Before starting the server for the first time, you must compile the TypeScript code into `static/js/app.js` and create the database tables:

1. **Compile TypeScript (`frontend/src/*.ts` → `static/js/app.js`):**
   ```bash
   npm run build
   ```
   *(Note: `static/js/app.js` is excluded from Git and generated locally by this command—without running `npm run build`, buttons and interactive features on the dashboard will not work.)*

2. **Create all database tables (`migrate`):**
   ```bash
   python manage.py migrate
   ```
   *(This applies Django's database schema migrations to your PostgreSQL database, creating the user, session, list, and task tables.)*

---

### 7. Populate Sample Data & Run Automated Tests
1. **Seed the Judge Demo Account (optional, recommended for quick testing):**
   ```bash
   python manage.py seed_judge
   ```
   This creates a ready-to-use account (`judge@todoapp.demo` / `JudgeDemoPassword2026!`) pre-loaded with two lists containing open, completed, and overdue tasks.

2. **Run the automated test suite:**
   ```bash
   python manage.py test
   ```
   This verifies authentication redirects, list/item CRUD operations, overdue date detection, list sharing, and cross-user data isolation.

---

### 8. Start the Local Server & Test in Your Browser
1. **Launch Django's development server:**
   ```bash
   python manage.py runserver
   ```
2. Open **`http://127.0.0.1:8000/`** in your browser.
3. Log in with the seeded account (`judge@todoapp.demo` / `JudgeDemoPassword2026!`) or click **Create one** to register a brand-new account and test creating lists, adding due dates, dragging tasks to reorder them, and toggling dark/light mode.

---

### Troubleshooting Common Setup Issues
- **Interactive buttons or drag-and-drop don't respond:** Make sure you ran `npm run build` so `static/js/app.js` exists, then hard refresh your browser (`Ctrl + Shift + R` or `Cmd + Shift + R`).
- **`OperationalError` or database connection failure:** Double-check that `DATABASE_URL` in `.env` has no extra spaces or quotes around it and ends with `?sslmode=require`.
- **`Command 'python' not found`:** On macOS/Linux, use `python3` instead of `python` whenever `.venv` is not active.
---

