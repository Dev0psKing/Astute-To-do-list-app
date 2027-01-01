<a id="top"></a>

<div align="center">

<img src="assets/banner.svg" alt="Astute banner: a board-first to-do workspace with cream paper cards on navy, a yellow rail, and the stack line Django + TypeScript · Board-first workflow." width="100%" />

<br />

<img src="assets/readme-tagline.svg" alt="Animated Astute feature highlights: boards and cards, priorities and recurring tasks, safe recovery, keyboard search, offline PWA and two-factor authentication." width="100%" />

<br /><br />

<a href="https://github.com/Dev0psKing/Astute-To-do-list-app/actions/workflows/ci.yml"><img src="https://github.com/Dev0psKing/Astute-To-do-list-app/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status" /></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0--only-012A40?style=flat-square&amp;labelColor=F2B50D" alt="License: AGPL-3.0-only" /></a>
<img src="https://img.shields.io/badge/Django-6.1.4-012A40?style=flat-square&amp;logo=django&amp;logoColor=F6F2E7" alt="Django 6.1.4" />
<img src="https://img.shields.io/badge/Python-3.12%2B-03314A?style=flat-square&amp;logo=python&amp;logoColor=F2B50D" alt="Python 3.12+" />
<img src="https://img.shields.io/badge/TypeScript-7.0-012A40?style=flat-square&amp;logo=typescript&amp;logoColor=F6F2E7" alt="TypeScript 7.0" />
<img src="https://img.shields.io/badge/PostgreSQL-16-03314A?style=flat-square&amp;logo=postgresql&amp;logoColor=F6F2E7" alt="PostgreSQL 16" />
<img src="https://img.shields.io/badge/PWA-offline%20ready-F2B50D?style=flat-square&amp;labelColor=012A40" alt="PWA offline ready" />
<img src="https://img.shields.io/badge/2FA-TOTP%20%2B%20recovery%20codes-03314A?style=flat-square&amp;labelColor=012A40" alt="Two-factor authentication: TOTP and recovery codes" />
<img src="https://img.shields.io/badge/UI-board%20palette-F2B50D?style=flat-square&amp;labelColor=012A40" alt="Board palette UI" />

<br /><br />

**Boards, lists and paper cards that make the next step obvious.**

A calm, board-first to-do workspace with real collaboration, keyboard speed, soft-delete safety, JSON backup, two-factor authentication and an offline-aware PWA shell.

[Live demo](https://www.todo.uwabor.me/) · [Product tour](#feature-tour) · [Plans & Pro](#plans-and-pro) · [Quick start](#quick-start) · [Contributing](#contributing) · [API reference](#api-and-routes) · [Help & FAQ](https://www.todo.uwabor.me/docs/)

</div>

> **Live demo:** [astute-to-do-app](https://www.todo.uwabor.me/)
>
> **Demo account:** `judge@todoapp.demo` · **Password:** `JudgeDemoPassword2026!`
>
> The demo workspace is shared and may be reset at any time. Do not store private information in it.

---

<a id="overview"></a>

## Overview

Astute is a full-stack, multi-user to-do workspace built around a simple product idea: a board is the calm home for work, and any card can open into as much structure as it needs. Start with a quick capture in a column, add priority, due date, subtasks or a repeat rule when you are ready, and share either the whole board or a single list without exposing the rest of the board.

The project is a deliberately small, production-shaped system rather than a prototype. It ships 19 feature areas covered in detail below, a public Help & FAQ hub, a Django JSON API with server-side permission checks, a TypeScript frontend bundled with esbuild, PostgreSQL in CI and production, an installable PWA shell, and GitHub Actions checks.

**What is inside**

- **Board-first workspace:** boards, ordered lists and cream paper cards with `All`, `Open` and `Done` filters, search, and manual, priority or due-date sorting.
- **Fast capture and editing:** column quick-add syntax, a full `New card` composer, and a right-hand card drawer where every change saves automatically, including optional plain-text card notes.
- **Real task structure:** three priority levels, one level of subtasks, daily, weekly and monthly recurring tasks, and mouse drag, keyboard or touch moves (press and hold a card on touch screens, or use `Move to list` in the drawer).
- **Beyond the original feature tour:** workspaces, board presets and approval review, labels and assignee filters, card covers, comments and @mentions, notifications, templates, a calendar agenda, guest links, audit history, and board ownership transfer.
- **Collaboration built in:** board owners, editors and viewers, workspace roles, plus single-list guest access with edit rights on that list only. Email invitations let you invite any address, even before that person has an Astute account; they join automatically when they accept the emailed link. Open boards poll for live updates about every 4 seconds while the tab is visible and show active viewers in the board header.
- **Safety and recovery:** undo toasts, a trash modal for archived boards, deleted lists and deleted cards, and JSON export and import for backup and migration.
- **Account and operational maturity:** email-based accounts, TOTP two-factor authentication with recovery codes, layered login throttling, a one-time welcome email, new-device login alerts, per-user deadline reminder preferences with saved timezones, an aggregate members/active-now counter, a protected daily reminder cron, a public database health probe, and a service-worker-backed PWA.
- **Plans and Pro:** a public Standard-versus-Pro preview, with Standard quotas and selected Pro entitlements enforced by the backend. Checkout, donations and draft pricing are not live.
- **Help and feedback:** a public, searchable Help & FAQ hub at `/docs/` that works without an account, plus separate signed-in `Report a bug` and `Send feedback` forms emailed to the team inbox with your account email as Reply-To.

---

<a id="design-language"></a>

## Design language

Astute looks like a well-kept desk: deep navy surfaces, recessed wells, cream paper cards and a single yellow light that tells you where the action is. The README feature visuals are bespoke static SVG illustrations built from the same design tokens and UI patterns as the product, not screen captures.

| Token | Value | Where it lives |
| --- | --- | --- |
| Navy | `#012a40` | Page canvas, top bar, hero surfaces, default theme background |
| Panel | `#03314a` | Raised panels, dialogs, drawers and secondary surfaces |
| Well | `#021f31` | Recessed inputs, dropdowns and dense content areas |
| Cream | `#f6f2e7` | Paper cards and primary text on navy |
| Yellow | `#f2b50d` | Rails, active highlights, focus rings and primary accents |
| Red | `#e14b4f` | Overdue dates, high-priority rails and destructive actions |

- **Typography:** `Bricolage Grotesque` for headings and display labels, `Instrument Sans` for body and UI text, self-hosted as WOFF2 from `static/fonts/` with system fallbacks. GitHub controls Markdown typography; the local SVG artwork carries the product font stack and colors.
- **Motifs:** a subtle dot-grid surface, cream paper cards with priority rails, compact board columns, small keyboard hints and rounded panels.
- **Themes:** navy is the default. A light theme is available from the top bar, the settings shell, the Help & FAQ hub and the command palette, and the choice is saved in `localStorage` under `theme`. See [19 · Themes and accessibility](#feature-19).
- **Feature visuals:** the animated hero and tagline are local SVGs; each of the 19 feature sections below embeds its own illustration from [`assets/features/`](assets/features/). The feature SVGs include `role="img"`, a `<title>` and a `<desc>` for assistive technology.

---

<a id="contents"></a>

## Contents

- [Overview](#overview)
- [Design language](#design-language)
- [Feature tour](#feature-tour) with the [19-feature index](#feature-index)
- [Additional shipped workspace features](#additional-shipped-features)
- [Plans and Pro](#plans-and-pro)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Permissions matrix](#permissions-matrix)
- [API and routes](#api-and-routes)
- [Architecture](#architecture)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Demo account](#demo-account)
- [Project structure](#project-structure)
- [Contributing](#contributing)
- [Testing and CI](#testing-and-ci)
- [Deployment](#deployment)
- [Security model](#security-model)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

<a id="feature-tour"></a>

## Feature tour

Every feature area below has its own board-style visual and practical usage notes. The reference sections after the tour cover shortcuts, permissions, API routes, architecture, setup, deployment and troubleshooting.

<a id="feature-index"></a>

### 19-feature index

| # | Feature area | In one line | Jump |
| --- | --- | --- | --- |
| 01 | Board workspace | Boards, lists, filters, live sync and one calm home for work | [Open](#feature-01) |
| 02 | Card drawer | A right-hand editing surface where changes save automatically | [Open](#feature-02) |
| 03 | Quick add | Capture a card from a column with priority and date codes | [Open](#feature-03) |
| 04 | Priorities, sorting and filtering | High, Medium and Low rails plus three sort and filter modes | [Open](#feature-04) |
| 05 | Subtasks | One-level checklists with progress inside a card | [Open](#feature-05) |
| 06 | Recurring tasks | Daily, weekly and monthly cards that schedule their next turn | [Open](#feature-06) |
| 07 | Drag, keyboard and mobile moves | Move cards by mouse drag, keyboard or touch press-and-hold | [Open](#feature-07) |
| 08 | Sharing and roles | Board members, single-list guests and email invitations | [Open](#feature-08) |
| 09 | Search | Filter the open board locally while searching every accessible board | [Open](#feature-09) |
| 10 | Command palette | Jump to any action from `Ctrl/Cmd+K` | [Open](#feature-10) |
| 11 | Activity log | A newest-first feed of list and card actions you can see | [Open](#feature-11) |
| 12 | Undo, trash and restore | Soft deletes, undo toasts and a grouped trash modal | [Open](#feature-12) |
| 13 | Export and import | Version 1 JSON backups and private, atomic imports | [Open](#feature-13) |
| 14 | Reminders and cron | Due-task email digests from a command or protected endpoint | [Open](#feature-14) |
| 15 | Account and settings | Email, password, connected accounts, help hub and feedback | [Open](#feature-15) |
| 16 | Two-factor authentication | TOTP authenticator setup with one-time recovery codes | [Open](#feature-16) |
| 17 | Login security | Email-only login, throttling, password rules and HTTPS hardening | [Open](#feature-17) |
| 18 | PWA and offline behavior | Installable app with saved boards and queued task edits when offline | [Open](#feature-18) |
| 19 | Themes and accessibility | Persistent light and navy themes plus keyboard and ARIA support | [Open](#feature-19) |

---

<a id="additional-shipped-features"></a>

### Additional shipped workspace features

The 19 illustrated areas above describe the original product tour. The current
app also includes these newer capabilities; they are available when their
deployment feature flags are enabled (the flags default on):

- **Workspaces and board modes:** organize boards into workspaces, choose
  personal or team presets, set board visibility, and optionally enable a
  review flow with pending and approved cards. Workspace member roles are Pro
  gated.
- **Labels and card presentation:** manage board labels, filter by label or
  assignment, customize board and list colors, and add image covers to cards.
- **Team communication and history:** comment on cards, mention teammates,
  receive in-app notifications, and inspect board or workspace audit events.
- **Reusable and date-based planning:** save and apply board templates, browse
  due tasks in the calendar agenda, create guest links, and transfer board
  ownership. Pro gates apply to selected guest-link controls and ownership
  transfer.
- **Personalization and connectivity:** use the English, French, Spanish,
  Portuguese or Swahili interface, enable low-data mode, and reopen recently
  saved boards in the offline workspace. Offline editing is limited to
  supported task changes on that device.

See the [Plans and Pro preview](#plans-and-pro) for the distinction between
currently enforced plan entitlements and features that are still planned.

---

<a id="plans-and-pro"></a>

## Plans and Pro

The public [`/plans/` page](https://www.todo.uwabor.me/plans/) compares the free
Standard plan with the planned Pro offering and the separate Support Astute
contribution. It is a preview, not a checkout page: Pro and donations cannot
currently be purchased. The displayed `$5 / month`, `$48 / year` and
14-day-trial terms are drafts, not active billing terms. The longer plan
outline is also in the [Help & FAQ hub](https://www.todo.uwabor.me/docs/#section-plans)
and [`docs/standard-vs-pro.md`](docs/standard-vs-pro.md).

Some plan rules are already live in the backend. Standard currently has limits
of 10 boards, 3 collaborators per board, 3 active single-list shares, 2 viewer
guest links per board, 1 workspace and 3 saved templates; its Trash retention
is 14 days and activity history is retained for 30 days. Pro entitlements
remove those quotas and enable workspace members, editor guest links,
password-protected or custom-expiry guest links, board ownership transfer,
30/60/90/180-day Trash retention and 365-day activity history. Shared-board
limits and retention follow the board or workspace owner's plan. Until hosted
checkout is implemented, staff assign Pro entitlements manually.

The page also describes proposals that are **not implemented**, including AI
assistance, third-party integrations, saved views, bulk actions, productivity
insights, and custom reminder schedules. Security, privacy, export and account
deletion remain free. Feature availability can also be disabled per deployment
with the documented `FEATURE_*` flags.

---

<a id="feature-01"></a>

### 01 · Board workspace

<img src="assets/features/01-board-workspace.svg" width="100%" alt="Board workspace illustration: Astute sidebar with Product launch and Personal boards, All, Open and Done filters, and To do, Doing and Done columns holding cream paper cards." />

**What it does.** The board is the workspace. A sidebar handles navigation and tools, the header shows the open-card tally, people with access, active viewers and board actions, and ordered lists hold cream paper cards. Boards are the permission boundary above lists. Creating a board creates three starter lists, `To do`, `Doing` and `Done`, so work has somewhere to land immediately. The sidebar groups boards you own under `Boards` and boards shared with you under `Shared with me`, with `Trash`, `Export`, `Import` and `Security` tools below. The active board is saved in `localStorage` under `astute-active-board` and falls back to the first accessible board if that board disappears. At the bottom of the sidebar, an aggregate counter shows `X members · Y active now` and refreshes every 60 seconds; it counts active non-staff accounts outside demo domains and never exposes names. Opening `/?board=<uuid>` selects that board when you can access it and removes the query string from the address bar, so digest emails link straight to the board.

**Live board sync and presence**

- **Polling, not push:** signed-in clients poll `GET /api/boards/<uuid>/sync/?rev=<int>` every 4 seconds while the tab is visible. Polling pauses while the tab is hidden and runs an immediate sync when visibility returns or the window regains focus. Changes from other people appear within a few seconds without a reload; this is short-interval polling, not WebSocket push.
- **Responses:** when nothing changed, the response is `{"changed": false, "revision": <int>, "boards": [board summaries], "presence": [...], "self_id": <int>}` with no `board` key. When the revision changed or `rev` is omitted, the response is the same payload plus `board`, the full board payload including lists, cards/subtasks and its `revision`. A `404` means the board is no longer accessible (revoked, archived or deleted); the client falls back to another accessible board or creates `My board`.
- **Revisions:** every accessible board payload includes a monotonically increasing `revision` integer. It is bumped on mutations to board settings, membership, list shares and invitations, lists, cards and subtasks, moves, restores, clear-completed and reorder.
- **Presence:** the polling GET itself records the caller's presence heartbeat for that board. Presence rows older than `BOARD_PRESENCE_TTL_SECONDS` (default `45`) expire. Each presence entry carries `id`, `user_id`, `name`, `email` and `is_self`; `self_id` identifies the signed-in user. The board header shows active viewers as a compact chip/avatar list such as `N viewing`.
- **Client behavior:** sync responses update sidebar boards and apply remote board snapshots without wiping in-progress edits. Applying a remote snapshot is deferred while the user is editing and catches up after blur or save.
- **Limitations:** changes converge within a few seconds rather than instantly; there are no live cursors and no per-card conflict resolution yet. If two people save the same card at the same time, the last write wins. Background updates defer while you are typing.

**How to use it**

1. Sign in and open the dashboard at `/`. If your account has no accessible board yet, the app creates a starter board named `My board`.
2. Create a board with the `+` button beside `Boards` in the sidebar. Enter a name and choose `Create`; the new board starts with `To do`, `Doing` and `Done`.
3. Switch boards from the sidebar. On mobile, the menu button in the top bar opens the boards sidebar drawer, and the search icon in the top bar opens the header search.
4. Use the toolbar tabs `All`, `Open` and `Done` to filter cards in the current board, or open `Activity` to review recent changes.
5. Board owners can click the board title to rename it, or open the board menu for `Rename board`, `People`, `Activity`, `Export board` and `Archive board`. Owners also see `+ Add list` and each list menu with `Rename list`, `Share this list`, `Clear done cards` and `Delete list`.
6. `+ New card` is shown only when at least one list on the board is editable. On small screens the floating `+ New card` pill opens the same composer for an editable list.

**Permissions at a glance.** Only the board owner sees the board menu, list menus and `+ Add list`. Editors and single-list guests can edit cards only in the lists they can edit; viewers get a read-only board. See the full [permissions matrix](#permissions-matrix).

---

<a id="feature-02"></a>

### 02 · Card drawer

<img src="assets/features/02-card-drawer.svg" width="100%" alt="Card drawer illustration: a Product launch board with the Finalize launch notes card open in a right-hand drawer showing priority, due date, repeat, list and move to trash controls." />

**What it does.** Clicking or tapping a card opens the right-hand card drawer. The drawer is the single place to edit a card in depth: title, completion, priority, due date, repeat rule, list, notes, subtasks and deletion. Changes save automatically as you make them. There is no inline editing on the card itself; cards open in the drawer instead. Cards with notes show a small note icon tag (never the note text itself), and the card `aria-label` includes `Has notes.`.

**Drawer controls**

- **Title:** a growing text area. Press `Enter` to commit the title or `Shift+Enter` for a new line. Clicking away also saves; an empty title is rejected with a toast and the previous value is restored.
- **Mark complete:** toggles the card between open and done. Completed cards show a `Completed` date; editable cards otherwise show `Changes save automatically`.
- **Priority:** a segmented control for `High`, `Medium` and `Low`.
- **Due date:** a date field plus `Today`, `Tomorrow` and `Clear date` quick actions.
- **Repeat:** `Does not repeat`, `Every day`, `Every week` or `Every month`.
- **Move to list:** choose another editable list on the same board. On coarse-pointer (touch) layouts this group is led at the top of the drawer with a short hint about dragging. The selector is disabled when there is no second editable list or the card is read-only, and read-only cards omit the hint.
- **Notes:** an optional plain-text textarea with placeholder `Add context, links or details…` and a 10,000-character counter. Notes save automatically after a short debounce (about 650 ms) and flush immediately when the field blurs, the drawer closes or another card opens. Interior line breaks and trailing line breaks are preserved; line endings are normalized to `\n`; whitespace-only notes become empty. Saving shows `Saving…` then `Saved`; a failed save restores the last server value and shows an error toast. Read-only cards show notes as read-only rather than editable. On coarse-pointer phones the section is collapsible with a `Show notes` / `Hide notes` toggle (with `aria-expanded` and `aria-controls`), collapsed by default when the card has no notes, and the textarea is compact with 16px text to avoid input zoom. Notes-only edits do not add activity-log entries and are limited to plain text (no rich text or Markdown).
- **Subtasks:** progress count, meter, checklist toggles, delete buttons and an `Add a subtask` field with `Add`.
- **Move to trash:** a soft delete with an `Undo` toast. Read-only cards show disabled controls and a view-only note instead.

**How to use it**

1. Click any card on the board, or focus a card and press `Enter` or `Space`.
2. Change the fields you need; each edit is sent to the API and the board refreshes. Notes save on their own after a short pause, on blur, or when you close the drawer. For a new subtask, type and press `Enter` or click `Add`.
3. Close the drawer with the `X` button, the overlay or `Escape`. On a read-only card, ask the board owner for edit access if you need to make changes.

---

<a id="feature-03"></a>

### 03 · Quick add

<img src="assets/features/03-quick-add.svg" width="100%" alt="Quick add illustration: a quick-add input with priority code !1 and date code #tomorrow turning into a cream paper card, beside the full New card composer." />

**What it does.** Each editable list has a quick-add text area with the placeholder `Write a card... !1 high · #today due`. Text is parsed on submit, so you can capture a card without opening a dialog. The full `New card` composer is available when you want every field laid out in one form.

**Quick-add syntax**

| Code | Effect |
| --- | --- |
| `!high`, `!medium`, `!low` or `!1`, `!2`, `!3` | Sets priority High, Medium or Low |
| `#today` | Sets the due date to today |
| `#tomorrow` | Sets the due date to tomorrow |
| `#YYYY-MM-DD` | Sets an explicit due date, for example `#2026-12-20` |

Recognized tokens are stripped from the card title. If no priority code is present, the card gets Medium priority. Press `Enter` to submit; press `Shift+Enter` for a new line. The helper below the field reads `Enter adds · Shift Enter for a new line`.

**Full composer.** The header `+ New card` button, the mobile floating `+ New card` pill and the palette command `New card` open a modal titled `New card` with `Card title` (placeholder `What needs doing?`), `List`, `Due date`, `Priority` (`P1 · High`, `P2 · Medium` default, `P3 · Low`) and `Repeat` (`Does not repeat`, `Every day`, `Every week`, `Every month`). Choose `Add card` to create it or `Cancel` to close.

**How to use it**

- Try `Email venue !1 #tomorrow` for a high-priority card due tomorrow.
- Try `Review copy !high #2026-12-20` for an explicit date.
- Use the composer when you need to choose the list, repeat rule and due date up front. The button is hidden when you have no editable list; viewers cannot add cards.

---

<a id="feature-04"></a>

### 04 · Priorities, sorting and filtering

<img src="assets/features/04-priorities-sorting.svg" width="100%" alt="Priority and sorting illustration: a To do column sorted by priority with High, Medium and Low cards and due tags including Overdue." />

**What it does.** Every card carries a priority from `P1 · High`, `P2 · Medium` or `P3 · Low`, shown as a compact label and a colored rail on the paper card. Cards can also show due-date tags such as `Overdue`, `Today`, `Tomorrow` or a formatted date, a recurrence tag, and a subtask count. The toolbar gives you fast ways to narrow and reorder the board.

- **Filter tabs:** `All`, `Open` and `Done`, each with a live count. The active tab is marked with `aria-pressed`.
- **Sort control:** cycles `Sort: Manual` -> `Sort: Priority` -> `Sort: Due date` -> `Sort: Manual`. Priority sorts from High to Low; due-date sorts earliest first. Both keep done cards last and fall back to manual position for ties.
- **In-board filter:** typing in the header search filters the current board's cards by card title, card notes and subtask text.
- **Defaulting:** creating a card without a valid priority gives it Medium; updating a card with an invalid priority returns a `400` validation error.

**How to use it**

1. Click `All`, `Open` or `Done` to change which cards are visible; click the active tab's peers to switch back.
2. Click the sort button in the toolbar to cycle through Manual, Priority and Due date. Sorting never mutates the stored manual positions, so returning to Manual restores your arrangement.
3. Change a card's priority from the drawer's `Priority` segmented control, the quick-add code or the `New card` composer.
4. Drag and drop is available only in Manual sort with the `All` filter and an empty search query. Other combinations temporarily lock manual dragging to avoid surprises. See [07 · Drag, keyboard and mobile moves](#feature-07).

---

<a id="feature-05"></a>

### 05 · Subtasks

<img src="assets/features/05-subtasks.svg" width="100%" alt="Subtasks illustration: a card drawer with a subtask progress count and meter, checked and unchecked subtasks, and an add subtask field." />

**What it does.** Subtasks break a top-level card into small, checkable pieces. They live inside the card drawer and are deliberately limited to one level. The drawer shows a done/total count, a progress meter and a checklist; the card itself shows a compact subtask count tag when it has subtasks.

**Rules that keep subtasks predictable**

- Only top-level cards can have subtasks. Creating a subtask under another subtask is rejected with `400` and the message `Subtasks can only be one level deep.`
- Recurring subtasks are rejected with `400` and `Recurring tasks must be top-level tasks.` Put the repeat rule on the parent card instead.
- Completing a top-level parent completes its open subtasks. Reopening and editing work as expected.
- Moving a parent card to another list carries its subtasks with it.
- Deleting a parent soft-deletes its open subtasks; restoring the parent restores the deleted subtasks.
- In-board filtering matches subtask text, and global search matches subtask rows and can open the parent card.

**How to use it**

1. Open a card in the drawer and scroll to `Subtasks`.
2. Type the subtask in `Add a subtask` and press `Enter` or click `Add`.
3. Check a subtask's checkbox to mark it done; the count and meter update. Click the `x` beside a subtask to delete it.
4. To complete the whole card, use `Mark complete` or the card checkbox; all remaining subtasks are completed with the parent.

---

<a id="feature-06"></a>

### 06 · Recurring tasks

<img src="assets/features/06-recurring-tasks.svg" width="100%" alt="Recurring tasks illustration: a weekly repeating card being completed and its next occurrence appearing on the board." />

**What it does.** Top-level cards can repeat on a daily, weekly or monthly cadence. Choose a repeat rule in the `New card` composer or the drawer's `Repeat` selector: `Does not repeat` (the default), `Every day`, `Every week` or `Every month`. Cards with a repeat rule show a recurrence tag on the board.

**How the next occurrence works**

- Completing a recurring card for the first time marks that card done and creates a fresh open occurrence at the end of the same list.
- The new card copies the title, priority and repeat rule. It does not copy subtasks.
- Its due date advances from the completed card's due date by 1 day, 7 days or 1 calendar month. If the original card had no due date, the next due date is calculated from today. Monthly dates clamp to the last day of a shorter month.
- Only a fresh completion creates the next occurrence; editing a done card does not create duplicates.
- The completion logs `item.recur` with a detail naming the next due date.
- Recurrence belongs on the top-level card only. A subtask with a repeat rule returns a `400` error.

**How to use it**

1. Open a card and choose a rule in `Repeat`, or pick one when creating a card with `+ New card`.
2. When the work is done, check the card or use `Mark complete` in the drawer. The completed card remains visible as done and the next open occurrence appears with its new due date.
3. Click the new occurrence to open it, edit it or add fresh subtasks for that cycle.

---

<a id="feature-07"></a>

### 07 · Drag, keyboard and mobile moves

<img src="assets/features/07-drag-keyboard-move.svg" width="100%" alt="Drag and keyboard move illustration: cards moving between To do, Doing and Done lists with mouse drag, Ctrl/Cmd arrow and touch press-and-hold cues." />

**What it does.** Cards can move between lists and reorder within a list in three ways, so the board works with a mouse, a keyboard or a touch screen. All three routes use the same server rules: only top-level cards move between lists, cards stay on the same board, you need edit rights on both the source and target lists, and subtasks travel with their parent. Cross-list moves log `item.move`; reordering inside the same list does not.

**Desktop drag and drop**

- Drag the whole card; no separate handle is needed.
- Dragging is enabled only when the sort is `Sort: Manual`, the filter is `All` and the search query is empty. The cursor and sort button reflect this: non-manual sorts and active filters disable drag to keep the visible order truthful.
- Drop within a list to reorder it, or drop on another editable list to move the card. Reordering persists through the move/reorder API rather than relying on DOM order.

**Keyboard**

- Focus a card with `Tab`.
- Press `Ctrl+Left` or `Cmd+Left` to move the focused card to the previous editable list, and `Ctrl+Right` or `Cmd+Right` for the next editable list.
- Press `Enter` or `Space` on a focused card to open its drawer.
- You can also change lists from the drawer's `Move to list` selector.

**Mobile and touch**

- Touch dragging uses a short press-and-hold: hold a card for about 200 ms (`delay: 200`, `delayOnTouchOnly: true`) and then drag it to reorder inside a list or drop it on another editable list. A quick swipe still scrolls the board, and a quick tap opens the card.
- Touch drag follows the same rules as the mouse: only when the sort is `Manual`, the filter is `All` and search is empty, and only between editable lists. The `#touch-move-hint` strip above the board explains the current rule and the drawer fallback, then hides itself when there is no board or editable list to move. Press `Got it` to dismiss it for good in that browser (`localStorage` key `astute.touchMoveHintDismissed`).
- Coarse-pointer screens add a subtle grip marker (`.card-grip`) to editable cards only, and the drawer leads with the `Move to list` group and a short hint about dragging. With a single editable list the board hint strip is reorder-only and the drawer hint notes it is the only list you can edit; read-only cards omit the hint and disable the selector.
- Tap any card to open the drawer and use `Move to list` when a card cannot be dragged, or to move it to a list that is not visible on screen.

**How to use it**

1. For mouse drag, make sure the sort button reads `Sort: Manual`, the filter is `All` and the search field is empty, then drag the card to its new list or position.
2. For keyboard moves, focus the card and use `Ctrl/Cmd+Left` or `Ctrl/Cmd+Right`.
3. For touch, press and hold a card, then drag it to a new position or another editable list; or tap the card and choose a destination in the drawer's `Move to list` selector. You cannot move a card into a read-only list or a list you cannot edit; ask the board owner for access.

---

<a id="feature-08"></a>

### 08 · Sharing and roles

<img src="assets/features/08-sharing-roles.svg" width="100%" alt="Sharing and roles illustration: a Share dialog with board members as Editor or Viewer, an invite form, and a single-list guest access panel." />

**What it does.** Astute has two levels of sharing. Board membership gives someone access to the whole board as an `Editor` or `Viewer`. Single-list sharing gives a guest access to one list without exposing the rest of the board. The board owner keeps full control, including who has access. Owners can invite any email address: if it matches an account's verified email address, access is granted immediately; otherwise Astute creates a pending invitation and sends a branded email that expires after `INVITATION_EXPIRY_DAYS` (default `14`). A raw, unverified account email never grants access. The recipient opens the link, signs up or signs in with a matching verified address and accepts it to join the board or edit the shared list. Pending invitations are listed in the Share dialog and can be revoked before they are accepted.

**Roles**

- **Owner:** full access, including renaming and archiving the board, adding lists, editing list details, clearing done cards, deleting lists, restoring owned lists and boards, inviting members, changing roles, removing members and managing single-list shares.
- **Editor:** a board member who can add and edit cards on all lists of the board, move cards between editable lists and reorder them. Editors cannot manage lists, board settings or access, and do not see the owner-only board and list menus.
- **Viewer:** a read-only board member. Viewers can read the board, cards and activity for visible lists, but their edit controls are disabled and they cannot add cards.
- **Single-list guest:** someone invited to one or more individual lists rather than the board. A list share grants edit rights on that list even when the rest of the board stays private. A guest's `Share` button changes to `List access`, and the dialog shows a guest panel instead of the full member manager.

**Sharing dialogs**

- The owner's Share dialog shows `Board members` with an invite form: email address (placeholder `teammate@example.com`), role selector `Editor` / `Viewer`, and `Invite`. A known account is added directly with a toast such as `Invited teammate@example.com as editor`; an unknown address receives an emailed invitation (`Invitation sent to ...`) and is listed as a `Pending` row under the members with an expiry note and a revoke button. Invalid email input is rejected by server-side validation with a `400` error.
- If the invitation email cannot be delivered, the pending invitation still exists (`pending_invite: true`) and the UI shows an error toast instead of claiming the invite was sent; the owner can re-invite the address to refresh and resend.
- Each non-owner board member row shows their role and a remove button that asks `Remove access?` before revoking board access. Changing the role select updates access immediately. Re-inviting the same pending address refreshes its role, expiry and link instead of creating a duplicate, and retries email delivery.
- The `Single-list access` section lists each list with a people count or `Board only` and a `Manage` button. Opening a list shows its list-scoped invite form (`Share list`), pending email invitations for that list and a remove action that asks `Revoke list access?`; revoked users and revoked invitations lose access immediately. List shares follow the same email validation, account matching and delivery-status rules as board invitations.
- Non-owners can open the dialog to see who has access, but only the owner can change it. Guests see a simple panel explaining which list or lists they can edit.
- Revoking a pending invitation deletes it, so the emailed link stops working (it returns `404`). An accepted invitation is marked with its timestamp and accepting user and can no longer be reused or revoked. Expired invitations stay recorded but their links show an `Invitation expired` page.

**Invitation delivery and email matching**

- **Email validation and account matching:** `POST /api/boards/<uuid>/members/` and `POST /api/lists/<uuid>/share/` validate email format server-side and return `400` for invalid addresses. Accounts are matched case-insensitively using verified django-allauth `EmailAddress` rows only, including primary and secondary verified addresses. A matching `User.email` without a verified row is not trusted. The same verified-address matching is used to reject self-invites.
- **Immediate access vs. email:** existing accounts continue to be added directly with no invitation email, and they see the new board or list appear through live sync. Unknown addresses create a pending invitation and an email is attempted.
- **Delivery status fields:** both endpoints return `invitation_sent`, `email_sent` and `pending_invite`. `invitation_sent` is `true` only when a pending email invitation was created and the email backend accepted the message. If email delivery fails, the pending invitation still exists (`pending_invite: true`) and the UI shows an error toast instead of claiming success; re-inviting refreshes and resends it.
- **Accepting invitations:** `/invite/<token>/` accepts a signed-in account when the invited address matches any verified django-allauth email address on that account. The link stays single-use and bound to the invited address, and expiry and revocation rules are unchanged.

**How to use it**

1. As the board owner, click `Share` in the board header or choose `People` from the board menu.
2. Invite someone by email as `Editor` or `Viewer`; change the role select or remove a member when needed. If the address has no matching account, Astute emails them an invitation that stays valid for 14 days.
3. Under `Single-list access`, choose `Manage` next to a list, enter the guest's email and click `Share list`. Use the remove button on a guest row to revoke that list share or on a pending row to cancel the invitation.
4. As the invited person, open the link in the invitation email. Create an account or sign in with the invited address (or any verified email on your account that matches the invitation), then press `Accept invitation`. The board or shared list appears in your sidebar right away. If you were already signed in as a different email, the page offers to sign out first.
5. If an invitation email did not arrive, check the pending row in the Share dialog and re-invite the address; the pending invitation still exists after a failed send. If an invitation link has expired, ask the owner to invite the address again; re-inviting issues a fresh link and expiry. See the [permissions matrix](#permissions-matrix) for the full capability comparison.

---

<a id="feature-09"></a>

### 09 · Search

<img src="assets/features/09-search.svg" width="100%" alt="Search illustration: a focused search box with the query launch and results across Product launch and Personal boards, plus a side panel explaining global API search and local board filtering." />

**What it does.** The header search box has a placeholder that reads `Search cards on this board...`, and it does two complementary jobs while you type.

1. **In-board filtering:** the currently open board filters its cards immediately by card title, card notes and subtask text. This is local to the loaded board and works with the `All`, `Open` and `Done` filters and sorting.
2. **Global server search:** a debounced request to `GET /api/search/?q=...` searches across all active lists and boards you can access. The API matches card text, card notes and subtask rows, excludes deleted and archived content, orders results by done state, priority and creation date, and returns at most 50 matches. An empty query returns an empty result set. The server-side list filter `GET /api/lists/?q=...` matches list titles, card text and card notes.

Results in the dropdown include their board and list context. Choosing a result switches to that board, opens the card drawer and flashes the card; if the hit is a subtask, the parent card opens. Use `ArrowDown` and `ArrowUp` to move through results, `Enter` to open the highlighted result, and `Escape` to clear and close the dropdown.

**How to use it**

1. Click the search field in the top bar or press the palette command `Search cards`.
2. Type a phrase. The open board narrows as you type, while the dropdown fills with cross-board matches.
3. Pick a result with the mouse or `Enter` to jump straight to the card. Clear the field or press `Escape` to remove the in-board filter and close the dropdown.
4. On mobile, the search icon in the top bar opens the search field.

**Tip:** because an active search query locks manual drag-and-drop on the board, clear the search before dragging cards. See [07 · Drag, keyboard and mobile moves](#feature-07).

---

<a id="feature-10"></a>

### 10 · Command palette

<img src="assets/features/10-command-palette.svg" width="100%" alt="Command palette illustration: a Ctrl K palette open over a board with commands for creating, filtering, sorting, navigation and tools." />

**What it does.** The command palette is a keyboard-first launcher for nearly everything in the workspace. Open it with `Ctrl+K` or `Cmd+K`, or click the `Ctrl K` button in the header. Type to filter commands by label or hint, use `ArrowUp` and `ArrowDown` to move through matches, `Enter` to run the highlighted command and `Escape` to close. Navigation wraps at the ends of the list, and closing the palette returns focus to the element that opened it.

**Command groups**

- **Create:** `New card`, `New list` (only when you can manage the board), `New board`.
- **Find and view:** `Search cards`, `Show all cards`, `Show open cards`, `Show done cards`.
- **Sort:** `Sort by manual`, `Sort by priority`, `Sort by due date`.
- **Board:** `Board activity`, `Share board`, `Export this board`, `Jump to <list>` for every list on the active board, and `Go to <board>` for every other accessible board.
- **Tools:** `Open trash`, `Export everything`, `Import from JSON`, `Toggle theme`, `Security and two-factor`.

`Share board` appears whenever a board is selected, including read-only boards. With an empty search term the palette shows the first 18 commands; with a typed term it shows up to 24 matching commands. The placeholder reads `Type a command...` and the footer reads `↑ ↓ navigate · Enter run · Esc close`.

**How to use it**

1. Press `Ctrl+K` or `Cmd+K` anywhere in the app, or click `Ctrl K` in the header.
2. Type a fragment such as `trash`, `theme` or `New card`, highlight the command and press `Enter`.
3. Press `Escape` to close without running anything. Use the palette as a fast path to actions that are otherwise in the sidebar, board menu or toolbar.

---

<a id="feature-11"></a>

### 11 · Activity log

<img src="assets/features/11-activity-log.svg" width="100%" alt="Activity log illustration: an Activity dialog showing a newest-first board feed with list and card actions performed by team members." />

**What it does.** Astute keeps a human-readable activity feed for work on lists and cards. Open the `Activity` dialog from the toolbar `Activity` button, the board menu's `Activity` entry or the palette command `Board activity`. The dialog shows the newest 100 entries across the lists you can see on the current board, with the actor's email, a plain-language detail, a relative timestamp and the list title. The board feed also includes a synthetic `board.create` entry for the board itself. If the actor's account has been deleted, their name is shown as `A deleted user`.

**Logged actions**

| Action key | What creates it |
| --- | --- |
| `list.create` | Creating a list, including the starter lists on a new board |
| `list.rename` | Renaming a list when the title actually changes |
| `list.delete` | Deleting a list |
| `list.restore` | Restoring a list from trash |
| `list.share` | Newly sharing a list with a user |
| `list.unshare` | Revoking a list share |
| `list.import` | Importing lists from JSON |
| `item.create` | Adding a card or subtask |
| `item.update` | Editing card fields or toggling completion |
| `item.delete` | Moving a card to trash |
| `item.restore` | Restoring a card from trash |
| `item.move` | Moving a card to a different list on the board |
| `item.recur` | Completing a recurring card and scheduling its next occurrence |
| `items.clear` | Clearing completed cards from a list |

**What is not logged.** Board renames, board archive/restore and member or role changes are not written to the activity feed, and same-list card reordering does not create an entry. Activity details are truncated to 255 characters. The board activity API returns the newest 100 visible entries, and each list also exposes its own feed at `GET /api/lists/<uuid>/activity/`.

**How to use it**

1. Click `Activity` in the board toolbar, choose `Activity` from the board menu, or run `Board activity` in the palette.
2. Read the newest events at the top. Guests only see activity for lists visible to them, and viewers see activity for lists they can read.
3. Close the dialog with the `X` button, the overlay or `Escape`. Treat the feed as a helpful product audit trail, not as a tamper-evident compliance log.

---

<a id="feature-12"></a>

### 12 · Undo, trash and restore

<img src="assets/features/12-undo-trash.svg" width="100%" alt="Undo and trash illustration: a Trash dialog with archived boards, deleted lists and deleted cards beside an Undo toast for clearing done cards." />

**What it does.** Deleting in Astute is reversible. Cards, lists and archived boards are soft-deleted into the trash rather than removed immediately, and common destructive actions raise an undo toast. The trash modal's lead text reads: `Deleted cards, lists and archived boards stay here until you restore them.`

**How items reach the trash**

- **Cards:** open a card and choose `Move to trash` in the drawer. Deleting a parent card soft-deletes its open subtasks too.
- **Lists:** owners use the list menu's `Delete list` and confirm with `Delete list`.
- **Boards:** owners use the board menu's `Archive board` and confirm with `Archive board`.
- **Clear done cards:** owners use the list menu's `Clear done cards`. Completed top-level cards and completed subtasks under them are soft-deleted, and the API returns the deleted card ids as `deleted_ids`.

Each of these actions shows a toast with an `Undo` button. Toasts appear in `#toast`, a `role="status" aria-live="polite"` region, and the `Undo` button restores the affected items through the restore endpoints. Clearing done cards restores each deleted card id; restoring a parent card also restores its deleted subtasks.

**The Trash dialog**

Open it from the sidebar `Trash` button or the palette command `Open trash`. It is split into `Archived boards`, `Lists` and `Cards`:

- **Archived boards:** archived boards you own, with their list count and how long ago they were archived; choose `Restore`.
- **Lists:** deleted lists you own on active boards; choose `Restore` to put the list back on its board.
- **Cards:** deleted cards in active lists and boards where you are the list owner, board owner, list share recipient or a board editor. Viewers are excluded from seeing deleted cards. Choose `Restore` to bring the card back.

The trash API returns at most the newest 200 entries. Successful restores show the toasts `Board restored`, `List restored` or `Card restored`.

**How to use it**

1. Delete a card, list or board as usual, then click `Undo` in the toast if it was a mistake.
2. For anything you did not undo immediately, open `Trash` from the sidebar or palette, find the item under its group and click `Restore`.
3. If you are a viewer or cannot see deleted cards, ask the board owner or list owner to restore the item. Archived boards and deleted lists are restored by their owner.

---

<a id="feature-13"></a>

### 13 · Export and import

<img src="assets/features/13-export-import.svg" width="100%" alt="Export and import illustration: an Export JSON panel with everything and single-board download actions and sample version 1 JSON, beside an Import JSON file picker preview, confirmation details and caps." />

**What it does.** Export gives you a portable JSON backup of your owned work. Import adds an Astute JSON export back as private copies under your account without touching existing boards. The UI uses a file picker for import; there is no drag-and-drop drop zone.

**Export**

- **Export everything:** click `Export` in the sidebar or run `Export everything` in the palette. The app downloads `astute-export-YYYY-MM-DD.json` and shows the toast `Exported every board as JSON`. The backing endpoint is `GET /api/export/`, which returns an attachment named `todo-export-YYYY-MM-DD.json`.
- **Export this board:** open the board menu and choose `Export board`, or run `Export this board` in the palette. The download is `astute-<slug>-YYYY-MM-DD.json` and contains only that board.
- **Scope:** export includes only boards and lists you own that are active, plus active cards and subtasks. Archived boards, deleted lists and deleted cards are excluded.

**Version 1 document shape**

Exports include `version: 1`, `application: "Astute Todo-List"`, `exported_at`, a `boards` array and a flat `lists` mirror. Each board has an `id`, `name` and `lists`; each list has a `title` and `items`; each item has `text`, `notes`, `is_done`, `due_date`, `priority`, `recurrence` and `subtasks`, where each subtask has `text`, `notes`, `is_done`, `due_date` and `priority`.

```json
{
  "version": 1,
  "application": "Astute Todo-List",
  "exported_at": "2026-12-16T09:00:00+00:00",
  "boards": [
    {
      "id": "2a9f0a5e-8d3f-4a1f-9f2b-9a1d0c8e7b11",
      "name": "Product launch",
      "lists": [
        {
          "title": "Product Launch Checklist",
          "items": [
            {
              "text": "Finalize README documentation & demo account",
              "notes": "Mention the public Help & FAQ hub\nand refreshed demo account",
              "is_done": false,
              "due_date": "2026-12-18",
              "priority": 2,
              "recurrence": "none",
              "subtasks": [
                {
                  "text": "Add live demo link",
                  "notes": "",
                  "is_done": true,
                  "due_date": null,
                  "priority": 2
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  "lists": [
    {
      "title": "Product Launch Checklist",
      "items": [
        {
          "text": "Finalize README documentation & demo account",
          "notes": "Mention the public Help & FAQ hub\nand refreshed demo account",
          "is_done": false,
          "due_date": "2026-12-18",
          "priority": 2,
          "recurrence": "none",
          "subtasks": [
            {
              "text": "Add live demo link",
              "notes": "",
              "is_done": true,
              "due_date": null,
              "priority": 2
            }
          ]
        }
      ]
    }
  ]
}
```

**How to use it**

1. Click `Import` in the sidebar or run `Import from JSON` in the palette. This opens a hidden file picker that accepts `.json` files; choose an Astute JSON export.
2. The client validates the file before sending it. Invalid JSON shows `That file is not valid JSON.`; an unrelated object shows `That file does not look like an Astute export.`; a file with no lists shows `No lists were found in that file.`
3. A confirmation dialog titled `Import this file?` shows the counts and the message `This adds X list(s) across Y board(s) to your workspace. Existing boards stay untouched.` The confirm button is `Import`.
4. On success Astute shows `Imported X list(s) and Y card(s)` and refreshes the workspace. Imported content is created as private copies under your account and does not inherit shares from the file.

**Server rules and limits**

- The importer reads the `boards` array first; if that yields no lists, it falls back to the flat `lists` mirror. Legacy flat-list files are placed on your default board (the oldest active board you own, or a new `My board` if needed).
- The whole import runs in a database transaction: either the file is imported or nothing is written.
- Only the first 100 boards, the first 1,000 cards per list and the first 100 subtasks per card are kept. More than 200 lists in total returns `400` with `Too many lists (maximum 200).`; an empty file returns `400` with `No lists found in that file.`
- Invalid priorities default to Medium, invalid recurrences default to `none`, and invalid or missing due dates become `null`. Missing or non-string `notes` are ignored as empty text; line endings are normalized and notes longer than 10,000 characters are truncated to 10,000. Older exports without `notes` import cleanly.
- Import creates `list.import` activity entries on the new lists and returns `imported_lists` and `imported_items` counts.

---

<a id="feature-14"></a>

### 14 · Reminders and cron

<img src="assets/features/14-reminders-cron.svg" width="100%" alt="Reminders and cron illustration: a grouped due-task email digest next to the send_due_reminders command and the protected cron endpoint." />

**What it does.** Astute can send each person a daily digest of open tasks that are due soon or already overdue, in their own timezone and with their own look-ahead window. You can run the digest as a management command or let the Vercel Cron endpoint call it daily. The command is `send_due_reminders`, and the HTTP entry point is `GET /api/cron/reminders`. Each signed-in user can manage reminder preferences at `/accounts/notifications/`.

**Who receives what**

- The command selects open, non-deleted cards with a due date on active lists and active boards. Overdue cards are always included; done cards, deleted cards, deleted lists and archived boards are excluded. Cards with no due date are never included.
- For each task, recipients are the list owner, the board owner, all users with a list share on that list and all board members, deduplicated per user and task. Only active users with an email address are included.
- Each recipient's `NotificationPreference` controls whether `deadline_reminders` are on (default on), how many `reminder_lead_days` ahead to look (default `1`, allowed `0` to `14`) and which IANA `timezone` defines "today" for them (default `UTC`). Unknown timezones fall back to the project `TIME_ZONE` (UTC).
- A card is included for a recipient when its due date is on or before that recipient's local today plus their lead days. A digest is grouped by board, lists each card with its list name, due date and an overdue marker, links each board to `/?board=<uuid>`, and includes a signed opt-out link.
- Each user receives at most one digest per local calendar date: `last_digest_sent_at` is checked in their timezone before sending, and is updated only after a digest is sent. Users with nothing due or reminders turned off get no email.

**Command usage**

```bash
# Preview digests on the console without sending anything
python manage.py send_due_reminders --dry-run

# Override every user's saved lead days for this run (three days ahead)
python manage.py send_due_reminders --days 3

# Send the digests through the configured email backend
python manage.py send_due_reminders
```

- Without `--days`, each user's saved `reminder_lead_days` applies. Passing `--days N` overrides all users' lead days for that run and is clamped to a minimum of `0`.
- `--dry-run` prints each preview with a `--- user@example.com ---` header, subject and text body, then reports `Previewed X reminder email(s) covering Y task(s).` A real run reports `Sent X reminder email(s) covering Y task(s).`
- Emails are sent as plain text plus an HTML alternative. The default email backend is Django's console backend, so development digests print in the terminal. Set `RESEND_API_KEY` (HTTPS API, recommended on Vercel) or the SMTP `EMAIL_*` variables with `DEFAULT_FROM_EMAIL` to deliver real mail. See [Email delivery and password resets](#email-delivery) and [Environment variables](#environment-variables).

**Cron endpoint**

- `GET /api/cron/reminders` requires no login session. It requires `Authorization: Bearer <CRON_SECRET>` using the value of the `CRON_SECRET` environment variable.
- If `CRON_SECRET` is unset or the header does not match, the endpoint returns `401` with `{"error":"Not found."}`.
- On success it calls `send_due_reminders` with no `--days` override, so each user's saved lead days and timezone apply, and returns `{"status":"ok"}`.
- `GET /api/cron/maintenance` uses the same bearer secret and runs `purge_expired_data`, which permanently deletes expired Trash content and activity history.
- `vercel.json` schedules reminders at `0 8 * * *` and retention cleanup at `30 8 * * *` (08:00 and 08:30 UTC). Vercel Hobby projects run each cron once daily.

**How to use it**

1. Configure Resend or SMTP email variables in production, set `SITE_URL` to the public site URL (for example `https://www.todo.uwabor.me`), and set a header-safe `CRON_SECRET` in the deployment environment.
2. Test locally with `python manage.py send_due_reminders --dry-run` to see exactly who would receive which tasks.
3. Each user can change reminder on/off, lead days, timezone and new-device login alerts at `/accounts/notifications/`, or use an unsubscribe link in any optional email.
4. Trigger reminders manually with `curl -H "Authorization: Bearer $CRON_SECRET" https://your-app.example/api/cron/reminders`; retention cleanup can be run with `python manage.py purge_expired_data` or `GET /api/cron/maintenance`.

---

<a id="feature-15"></a>

### 15 · Account and settings

<img src="assets/features/15-account-settings.svg" width="100%" alt="Account settings illustration: a settings shell with Email addresses, Password, Connections and Security and 2FA navigation, profile controls and theme toggle." />

**What it does.** Account management is powered by `django-allauth` and presented in a board-styled settings shell. Sign-in is email-based with a unique email address, and signup asks for a display name, email and a password twice. Email verification is mandatory before password sign-in; configure a working email backend so users can receive 6-digit verification codes. Codes expire after 15 minutes, allow three attempts, and can be resent or changed a limited number of times. Social providers cannot authenticate into or connect to an existing account based only on an email match. Password validation requires at least 8 characters and rejects common, numeric and similarity-based passwords. Sessions last 14 days. Logout is POST-only and CSRF protected.

**Settings shell and routes**

The settings layout has navigation for `Profile`, `Email addresses`, `Password`, `Connections`, `Security & 2FA`, `Notifications` and `Help & FAQ`, plus a theme toggle and a POST logout form. The avatar menu adds `Help & FAQ`, `Report a bug` and `Send feedback`, and the public Help & FAQ page shows `Open boards` when you are signed in or `Sign in` / `Create account` when you are not.

| Route | Purpose |
| --- | --- |
| `/accounts/login/` | Email and password sign-in, with a `Forgot password?` path |
| `/accounts/signup/` | Create an account with a display name, email and password |
| `GET`, `POST /accounts/profile/` | Update the display name shown on invitations and shared boards; a blank name falls back to the account email (login required) |
| `/accounts/logout/` | Logout flow; POST performs the logout |
| `/accounts/email/` | Manage email addresses |
| `/accounts/password/change/` | Change the current password |
| `/accounts/password/reset/` | Request a password reset email |
| `/accounts/3rdparty/` | Manage connected Google, Microsoft and GitHub accounts |
| `/accounts/2fa/` | Security and two-factor settings |
| `/accounts/2fa/totp/activate/` | Activate an authenticator app |
| `/accounts/2fa/recovery-codes/` | View or manage recovery codes |
| `/accounts/2fa/recovery-codes/generate/` | Generate a new recovery code set |
| `/accounts/notifications/` | Manage optional emails, reminder lead days and timezone |
| `/accounts/notifications/unsubscribe/?token=...` | Signed opt-out page; GET asks for confirmation, POST turns the chosen emails off |

The login page heading is `Pick up where you left off.`, the signup page heading is `Plan with clarity. Get things done.` and the password reset page heading is `Forgot it? It happens.` Google, Microsoft and GitHub providers are installed in the Django project, but a button appears on the auth pages only after that provider has OAuth credentials: Google reads `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the environment (or a database SocialApp record), while Microsoft uses a SocialApp record created with `scripts/setup_social_login.py` or Django admin. Email and password accounts work without any social provider setup.

**Emails and unsubscribe links**

- **Welcome email:** a one-time message sent when a new account signs up through allauth. It introduces the board workspace, links to the app and notification settings, and includes an opt-out link. Sending is best-effort and never blocks signup.
- **Collaboration invitations:** sent when an owner invites an address with no matching verified account to a board (`Editor` or `Viewer`) or a single list. Existing accounts are matched case-insensitively across verified django-allauth `EmailAddress` rows only and added directly without an email; an unverified `User.email` instead receives a pending invitation. The email names the inviter, target and role, and links to `/invite/<token>/`. Because the recipient has no account or notification preferences yet, invitation emails carry no unsubscribe link; the link is single-use, bound to the invited address and expires after `INVITATION_EXPIRY_DAYS` (default `14`). Accepting at `/invite/<token>/` works when the invited address is any verified django-allauth email on the signed-in account. Re-inviting the same pending address refreshes the role, link and expiry and retries delivery. Invite responses include `invitation_sent` (true only when a pending email invitation was created and the email backend accepted it), `email_sent` and `pending_invite`; if delivery fails, the pending invitation still exists (`pending_invite: true`) and the UI shows an error toast rather than claiming the invite was sent.
- **New-device login alerts:** sent when an account signs in from a browser not seen before, unless the user turns them off. See [17 - Login security](#feature-17).
- **Deadline reminders:** the daily digest controlled by the user's lead days and timezone. See [14 - Reminders and cron](#feature-14).
- **Service messages:** password resets, account-security emails and collaboration invitations are always sent and are not controlled by notification toggles.
- All optional emails are sent as plain text plus HTML with an unsubscribe link built from `SITE_URL`. Unsubscribe tokens are signed with Django's signer (`astute.notifications.unsubscribe` salt, kinds `all`, `deadline` and `login`) and expire after `UNSUBSCRIBE_TOKEN_MAX_AGE_DAYS` (default `90`). The unsubscribe page works without signing in: a GET shows what will be turned off, and a POST applies it. No other preference can be changed from an unsubscribe token.
- **Notification preferences:** the `/accounts/notifications/` page saves `deadline_reminders`, `login_alerts`, `reminder_lead_days` (`0` to `14`) and an IANA `timezone` choice into the user's `NotificationPreference` row. The default preference row is created on first use with both emails on, one day ahead and `UTC`.

**Help hub, bug reports and feedback**

- **Public Help & FAQ (`/docs/`):** works without signing in. The page covers `Getting started`, `Quick add & cards`, `Moving cards`, `Priorities, sorting & search`, `Sharing & roles`, `Reminders & email`, `Account & 2FA`, `Install & offline`, `Export, import & trash`, ten `<details>` FAQ answers and a `Still need help?` contact section. Search filters every guide and FAQ answer as you type (all space-separated words must match; matched FAQ answers auto-open), reports `Showing X of 11 help topics...` or a no-results panel, and supports `Escape` to clear. On tablet and phone widths the contents becomes a sticky horizontal chip bar with scroll-spy; fluid type and 44px coarse-pointer targets keep it comfortable. The hub loads its own `css/docs.css` tokens mirroring the board palette (including light mode via the shared `theme` key) and links to sign in or open boards in its header and footer. Login and signup pages link to it as `Help & FAQ`.
- **Bug reports (`/feedback/bug/`):** signed-in only; asks for a subject, description and optional board/page, stores a `FeedbackReport` with `kind="bug"` and emails `FEEDBACK_EMAIL` with subject `[Astute Bug] <subject>` and the sender as `Reply-To`. The success notice says the report was sent to the Astute team.
- **Send feedback (`/feedback/feedback/`):** separate signed-in form for ideas and general notes; stores a `FeedbackReport` with `kind="feedback"` and emails `FEEDBACK_EMAIL` with subject `[Astute Feedback] <subject>` and the sender as `Reply-To`. Kept distinct from bug reports so each note reaches the right inbox.
- **Shared safety rails:** both forms share one per-user cache throttle (`FEEDBACK_RATE_LIMIT`, default 5 submissions per `FEEDBACK_RATE_WINDOW`, default 600 seconds), return HTTP `429` with a notice when exceeded without storing or emailing, carry a hidden honeypot (`website`) rejected on submission, and record `emailed_at` only when the email backend accepts the message. The sender email is snapshotted on the record, so the report stays meaningful if the account is deleted.

**How to use it**

1. Open the avatar menu in the top bar and choose `Security & two-factor`, click `Security` in the sidebar tools, or run `Security and two-factor` in the command palette.
2. Use the settings navigation to update your profile name, email or password, review connected accounts or manage two-factor authentication (see [16 · Two-factor authentication](#feature-16)).
3. Open `Notifications` in the settings navigation (or the avatar menu) to turn optional emails on or off, choose how many days ahead deadline reminders look and pick your timezone.
4. Open `Help & FAQ` in the avatar menu, settings navigation or footer links to read the public help hub at `/docs/`, or choose `Report a bug` / `Send feedback` from the avatar menu or the hub's `Still need help?` cards when signed in.
5. Use the top-bar theme button to switch between the default navy theme and the light theme; the choice is remembered in this browser.
6. To sign out, open the avatar menu and click `Log out` (this submits a POST form). Visiting `/` while signed out redirects to `/accounts/login/`.
7. If a feedback submission says you have sent several messages recently, wait for `FEEDBACK_RATE_WINDOW` (10 minutes by default) before trying again.

---

<a id="feature-16"></a>

### 16 · Two-factor authentication

<img src="assets/features/16-two-factor.svg" width="100%" alt="Two-factor authentication illustration: Security and two-factor settings showing an active authenticator app card with Deactivate, a QR setup mock, six verification boxes and a recovery codes panel with View, Download and Generate new codes actions." />

**What it does.** Astute supports time-based one-time passwords (TOTP) from authenticator apps plus one-time recovery codes. The supported MFA types are `totp` and `recovery_codes`, the TOTP issuer is `Todo-List`, and codes are the standard 6 digits with a 30-second period. New recovery code sets contain 10 eight-digit codes by default. Email verification is mandatory, and `MFA_ALLOW_UNVERIFIED_EMAIL = False` prevents unverified addresses from being used as account identities.

**Enabling two-factor authentication**

1. Sign in and open `Security & 2FA` from the avatar menu, sidebar `Security` link, or palette command `Security and two-factor`.
2. Choose to activate the authenticator app. Allauth requires reauthentication before this sensitive change, so re-enter your password if prompted.
3. Scan the QR code or enter the setup key into your authenticator app, then enter the 6-digit code on the activation form to confirm. Once active, the Security page shows the authenticator app as enabled with a `Deactivate` action.
4. Open the recovery codes page. The page shows the unused codes, how many remain and a status of `N left` or `Used up`. Use `View` to reveal codes when hidden, `Download codes` to save them, and `Generate new codes` to replace the set. Each recovery code can be used once.
5. Store the recovery codes somewhere safe and offline. If you lose access to the authenticator app, use a recovery code at the login challenge.

**Signing in with two-factor authentication**

After your email and password are accepted, Astute shows the `Two-factor authentication` challenge page asking for an authenticator or recovery code. Enter the current 6-digit TOTP code or one unused recovery code to finish signing in. If you need to turn 2FA off while signed in, open `Security & 2FA`, choose `Deactivate` for the authenticator app and confirm with your password if asked.

**How to use it**

- Enable TOTP from `/accounts/2fa/`, complete the QR/key step in your authenticator app and save recovery codes before leaving the recovery codes page.
- Download or view codes again later from `/accounts/2fa/recovery-codes/`; generating new codes invalidates the old set.
- Use the recovery codes page to monitor remaining codes and generate a fresh set after using several.

---

<a id="feature-17"></a>

### 17 · Login security

<img src="assets/features/17-login-security.svg" width="100%" alt="Login security illustration: a sign-in screen with email-only login, a rate-limit shield and production HTTPS hardening notes." />

**What it does.** Login security is layered across Django, allauth and a small custom middleware. Email and password are required to sign in, login is email-only, signup validates passwords with Django's configured validators, and account sessions are protected by secure cookies and POST-only logout in production.

**Failed-login throttling**

- A custom `LoginRateLimitMiddleware` only inspects `POST /accounts/login/`. It keys by the first `X-Forwarded-For` address when present, otherwise `REMOTE_ADDR`, using `login-throttle:<ip>`.
- Once the cached count reaches `LOGIN_RATE_LIMIT` (default `10`), further POSTs to the login URL receive the styled `tasks/rate_limited.html` page with status `429` before the auth view runs, so the password is not even checked until the window expires.
- A login response with status `301` or `302` clears the counter. Any other response increments the cached count with a TTL of `LOGIN_RATE_WINDOW` seconds (default `300`).
- Locally the cache is per-process `LocMemCache`. On Vercel (or when `USE_DB_CACHE=True`) Astute switches to `DatabaseCache` in the `django_cache` table; the Vercel build command runs `createcachetable` so the counter is shared across function instances.

**Allauth layered limits**

Django allauth adds its own defaults on top of the custom login throttle:

| allauth scope | Default limit |
| --- | --- |
| `login_failed` | 10 per minute per IP plus 5 per 300 seconds per key |
| `login` | 30 per minute per IP |
| `signup` | 20 per minute per IP |
| `reset_password` | 20 per minute per IP plus 5 per minute per key |
| `change_password` | 5 per minute per user |
| `reauthenticate` | 10 per minute per user |

**New-device login alerts**

- `PresenceMiddleware` issues a long-lived `astute_device` cookie (HttpOnly, SameSite=Lax, Secure over HTTPS and valid for two years) to every first-time browser. On sign-in, the cookie value is hashed with SHA-256 and stored as a `KnownDevice` row for the user with the user agent, IP address and last-seen timestamp.
- The first device ever recorded for an account is silent: no email is sent. When a later sign-in arrives with a fingerprint not previously stored for that user, the device is recorded and a login alert is sent if `login_alerts` is enabled and the user has an email address. Clearing cookies or using another browser therefore looks like a new device.
- The alert is sent as plain text plus HTML and lists the local sign-in time in the user's saved timezone, a short browser/platform label, the user agent and the IP address. It links to `/accounts/2fa/`, `/accounts/notifications/` and a signed unsubscribe link for login alerts.
- Alert delivery is best-effort: a mail failure is logged and never interrupts sign-in. If you do not recognise a sign-in, change your password and review your security settings.

**Production hardening**

When `DEBUG=False` (the default when `DEBUG` is not the literal string `True`), `config/settings.py` enables `SECURE_SSL_REDIRECT`, secure session and CSRF cookies, `SECURE_PROXY_SSL_HEADER` for `X-Forwarded-Proto: https`, and HSTS for 31,536,000 seconds with `includeSubDomains` and `preload`. The app also includes Django's CSRF middleware, clickjacking protection and WhiteNoise static serving. Password reset and reminder emails use Django's email backend; the default console backend prints them locally, so configure Resend or SMTP in production.

**How to use it**

- Keep `DEBUG=True` for local HTTP development and `DEBUG=False` in production behind HTTPS.
- If a user hits the 429 page, wait for `LOGIN_RATE_WINDOW` seconds before retrying, or review the limit values if your deployment needs different thresholds.
- Configure `SECRET_KEY`, `ALLOWED_HOSTS`, `DATABASE_URL` and `CRON_SECRET` per environment; see [Environment variables](#environment-variables) and [Deployment](#deployment).
- Treat the public demo credentials as public: never reuse them for a real account and never store private data in the demo workspace.

---

<a id="feature-18"></a>

### 18 · PWA and offline behavior

<img src="assets/features/18-pwa-offline.svg" width="100%" alt="PWA and offline illustration: an installable Astute app with saved boards, locally queued task edits, reconnect and sync, and a service worker that never caches API responses." />

**What it does.** Astute is installable as a progressive web app with a web manifest, platform-friendly icons and a service worker served from the site root. On a device that has signed in and opened boards online, it also provides a local workspace for recently used boards and queues supported task edits until the account can be revalidated online.

**Manifest and service worker**

- `GET /manifest.webmanifest` serves the manifest with name and short name `Astute`, `id`, `start_url` and `scope` set to `/`, `display: standalone`, `orientation: any`, theme and background color `#091727`, and PNG plus SVG icons for standard and maskable use.
- `GET /sw.js` serves the service worker with `Service-Worker-Allowed: /` and `Cache-Control: no-cache`. The page registers `/sw.js` on window load.
- The cache name is `todo-shell-v20`. Install precaches `/static/offline.html` and `/static/offline-app.js`, then calls `skipWaiting`; activate removes old caches (including API responses cached by older workers) and calls `clients.claim`.
- `/static/offline-app.js` is outside the immutable `/static/js/*` cache rule and is served with `max-age=0, must-revalidate`, so new offline UI bundles are revalidated.
- The worker only handles same-origin `GET` requests. It skips everything under `/accounts/` and `/sw.js`; API responses are fetched directly and are never persisted by the worker.

**Caching strategies**

| Request type | Strategy | Offline behavior |
| --- | --- | --- |
| Page navigations | Network first | Falls back to `/static/offline.html`, which opens the saved local workspace when available |
| `/static/*` assets | Hashed files cache-first; unhashed files network-first | Hashed build assets are served from cache without waiting on the network; unhashed files fetch fresh copies online and fall back to the cache when offline |
| `/api/*` GET reads | Network only | API data is never stored by the service worker; task edits are separately kept in a user-scoped local queue |
| Non-GET requests | Not intercepted by the worker | Supported task edits and new tasks queue in local storage and sync through authenticated API requests after reconnect |

The offline workspace can reopen cached boards, add tasks to editable lists, mark tasks complete, and edit task names and notes. It keeps at most five board snapshots and 100 queued changes per user. If local storage is unavailable or full, a new change is not reported as saved. Server-side access is checked again during sync; rejected changes remain queued for review instead of being silently discarded. Account authentication, collaboration features and other unsupported operations still require a connection.

**How to use it**

1. Serve the app over HTTPS or from `localhost` (service workers require a secure context), sign in, open a board, and let the worker install before using your browser's install or `Add to home screen` action. Install options vary by OS and browser; iOS uses Safari's Share menu.
2. Go offline and open or reload Astute. Saved boards remain available; supported edits queue on that device. Use `Reconnect and sync` when back online.
3. Offline access is local access to a previously saved workspace, not a way to verify a password or sign in on a new device. Shared-device mode disables local workspace storage. Clear saved data before handing the browser profile to another person.
4. In DevTools inspect the `todo-shell-v20` cache and the service worker under Application, or simulate offline mode in Network. The worker cache holds only the fallback shell and static assets, never authenticated API responses.

---

<a id="feature-19"></a>

### 19 · Themes and accessibility

<img src="assets/features/19-themes-accessibility.svg" width="100%" alt="Themes and accessibility illustration: navy and light theme previews with board color tokens, a keyboard focus ring, reduced motion and live region notes." />

**What it does.** Astute ships with the signature navy board theme as the default and a light theme for bright environments. The interface also includes purposeful accessibility support across keyboard, screen reader, focus and motion preferences.

**Themes**

- The top-bar theme button, the button in the settings shell and the Help & FAQ top bar toggle between navy and light. The palette command `Toggle theme` does the same.
- The choice is stored in `localStorage` under `theme` (`light` or `dark`). A small pre-paint script in `templates/base.html` applies the `light` or `dark` class before the page renders, avoiding a flash of the wrong theme.
- Theme buttons update their accessible label between `Switch to light mode` and `Switch to dark mode`, and the active theme icon matches the current mode.

**Accessibility features**

- **Keyboard coverage:** cards are focusable and open with `Enter` or `Space`; `Ctrl/Cmd+Left/Right` moves a focused card; the command palette and search results support arrow keys, `Enter` and `Escape`; modals, the drawer, menus and the mobile list tabs can be operated from the keyboard.
- **Visible focus:** focus-visible outlines use a high-contrast yellow ring in navy mode and a navy ring in light mode, and are never removed from interactive controls.
- **ARIA and semantics:** dialogs use `role="dialog"`, `aria-modal="true"` and labelled headings; toggle controls use `aria-pressed`; the active sidebar board, settings navigation and help contents use `aria-current`; toasts use `role="status" aria-live="polite"`; hidden labels use an `.sr-only` utility; icons are hidden from assistive tech where decorative. The Help & FAQ hub uses a skip link, native `<details>`/`<summary>` FAQ rows and a live search status region.
- **Reduced motion:** CSS includes `prefers-reduced-motion: reduce` rules that disable animations and transitions, and the board view checks the same preference before smooth scrolling or haptic feedback.
- **Touch and pointer alternatives:** press-and-hold touch dragging, the dismissible touch hint strip, the drawer's `Move to list` selector and the subtle card grip complement desktop drag-and-drop and keyboard moves. On phones, the top-bar menu button opens the boards sidebar drawer and the top-bar search icon focuses card search.
- **Text alternatives in docs:** the banner and all 19 feature visuals are SVG images with `role="img"`, `<title>`, `<desc>` and descriptive `alt` attributes in this README.

**How to use it**

1. Click the sun or moon icon in the top bar, or use the settings theme toggle, to switch themes; reload to confirm the preference persists.
2. Navigate the board with `Tab`, open cards with `Enter`, move cards with `Ctrl/Cmd+Left/Right`, and open the palette with `Ctrl/Cmd+K`.
3. If you extend the UI, follow the existing patterns: label icon buttons, keep `aria-pressed` and `aria-current` in sync, preserve visible focus rings and respect `prefers-reduced-motion`.

---

<a id="keyboard-shortcuts"></a>

## Keyboard shortcuts

| Shortcut | Where | Action |
| --- | --- | --- |
| `Ctrl+K` / `Cmd+K` | Anywhere in the app | Open or close the command palette |
| `ArrowDown` / `ArrowUp` | Command palette, search dropdown | Move the highlighted command or result |
| `Enter` | Command palette or search dropdown | Run the highlighted item or open the highlighted result |
| `Enter` | Quick-add field | Submit the card |
| `Shift+Enter` | Quick-add field, card title in drawer | Insert a new line instead of submitting |
| `Enter` | Card drawer title | Commit the title and leave the field |
| `Enter` / `Space` | Focused card on the board | Open the card drawer |
| `Ctrl+Left` / `Ctrl+Right` | Focused card on the board | Move the card to the previous or next editable list |
| `Cmd+Left` / `Cmd+Right` | Focused card on macOS | Move the card to the previous or next editable list |
| `Escape` | Anywhere | Close the palette, drawer or open modal, then menus and the mobile sidebar |
| `Escape` | Search field or rename field | Clear and close search, or cancel a rename |

**Touch and pointer equivalents:** press and hold a card for about 200 ms on a touch screen and drag it to reorder or move between editable lists (only when sorting is Manual, filtering is All and search is empty); or tap the card and use `Move to list` at the top of the drawer. On desktop, drag the whole card when those same conditions hold.

---

<a id="permissions-matrix"></a>

## Permissions matrix

| Capability | Board owner | Board editor | Board viewer | Single-list guest |
| --- | --- | --- | --- | --- |
| View the board | All lists | All lists | All lists | Shared list or lists only |
| Add and edit cards | All lists | All lists | No, read only | Shared list or lists only |
| Move and reorder cards | All editable lists | Editable lists on the board | No | Shared editable lists |
| Subtasks and repeat rules | Yes | Yes | No | Yes, on shared editable lists |
| Create, rename, delete or restore lists | Yes | No | No | No |
| Clear done cards | Yes | No | No | No |
| Rename or archive the board | Yes | No | No | No |
| Invite or remove board members, change roles | Yes | No | No | No |
| Manage single-list shares | Yes | No | No | No |
| View activity | Visible lists on the board | Visible lists on the board | Visible lists on the board | Shared list or lists only |
| Trash visibility | Archived owned boards, deleted owned lists, deleted cards in accessible lists | Deleted cards in accessible board lists | No deleted cards | Deleted cards in shared lists |
| Receive due reminders | Yes | Yes | Yes | Yes |
| Report a bug or send feedback | Yes | Yes | Yes | Yes |

- Access is checked on the server for every request. A resource you cannot access returns `404`; an action you can see but are not allowed to perform (read-only edit, owner-only management) returns `403`.
- The Help & FAQ hub at `/docs/` is public and read-only; bug reports and feedback forms are available to any signed-in account, including viewers and single-list guests, because they only store and email the sender's own message.
- A single-list share grants card editing on that list even if the user also has a read-only board role; board management stays with the owner.
- Board owners and list owners can invite any email address after server-side email format validation (`400` on invalid input). Only verified django-allauth `EmailAddress` records are matched for immediate access; an unverified `User.email` gets a pending `Invitation` email that expires after `INVITATION_EXPIRY_DAYS` (default `14`). Invite responses include `invitation_sent`, `email_sent` and `pending_invite`; if delivery fails the pending invitation still exists and the UI reports an error. Accepting an invitation requires signing in as an account with a verified email address matching the invited address (case-insensitive), and the invitation single-use link stops working once accepted or revoked.
- Live board sync and viewer presence follow the same access rules: the sync endpoint records a presence heartbeat only for boards the caller can access, returns `404` once access is revoked or the board is archived/deleted, and the board header's active-viewer list includes only other users currently allowed to view that board.

---

<a id="api-and-routes"></a>

## API and routes

All application routes are mounted from `tasks/urls.py` plus Django admin and `django-allauth`. JSON endpoints under `/api/` authenticate with the Django session cookie and expect the CSRF token on unsafe methods, which the frontend sends from the `<meta name="csrf-token">` value. Errors are JSON with an `error` message: `400` for validation failures, `403` for read-only or owner-only actions, `404` for missing or inaccessible objects, and `401`/`429` for cron auth and login throttling.

### Pages, auth and operations

| Method and route | Description |
| --- | --- |
| `GET /` | Main dashboard; requires login and redirects to `/accounts/login/` when signed out |
| `GET /docs/` | Public Help & FAQ hub; no login required, searchable guides and FAQ answers, light/dark theme, links to sign-in/sign-up when signed out or `Open boards` when signed in |
| `GET /plans/` | Public Standard, planned Pro and Support Astute preview; no checkout or contribution flow |
| `GET`, `POST /feedback/bug/` | Signed-in bug report form; on valid POST stores a `FeedbackReport` (`kind="bug"`) and emails `FEEDBACK_EMAIL` with subject `[Astute Bug] <subject>` and the sender as `Reply-To`; redirects to the dashboard with a success notice. Honeypot-filled posts are rejected and the shared per-user throttle returns `429` without storing or emailing |
| `GET`, `POST /feedback/feedback/` | Signed-in feedback form, separate from bugs; stores `kind="feedback"` and emails `FEEDBACK_EMAIL` with subject `[Astute Feedback] <subject>`; shares the same honeypot and throttle |
| `/accounts/login/`, `/accounts/signup/` | allauth sign-in and sign-up pages, each linking to the public `/docs/` hub |
| `GET`, `POST /accounts/confirm-email/` | Email verification code page for signup, unverified sign-in and adding an email address; accepts a 6-digit code (15-minute expiry, 3 attempts), allows two resends and two email changes, returns the styled `429` page when rate limited, and sends `Cache-Control: no-store` |
| `POST /accounts/logout/` | CSRF-protected logout; GET does not log the user out |
| `/accounts/email/`, `/accounts/password/change/`, `/accounts/password/reset/` | Email and password management |
| `GET`, `POST /accounts/profile/` | Update the display name shown on invitations and shared boards; blank falls back to the account email (login required) |
| `/accounts/3rdparty/` | Connected social accounts |
| `/accounts/2fa/` and `/accounts/2fa/totp/activate/`, `/accounts/2fa/recovery-codes/`, `/accounts/2fa/recovery-codes/generate/` | Security and two-factor pages; allauth also provides its authenticate/challenge and recovery code download routes |
| `/accounts/notifications/` | Notification preferences: deadline reminders, login alerts, reminder lead days and timezone (login required) |
| `/accounts/notifications/unsubscribe/?token=...` | Signed-token opt-out page for optional emails; works without login, GET confirms and POST applies |
| `GET`, `POST /accounts/delete/` | Reauthenticated account deletion, including boards and workspaces owned by the account |
| `/invite/<token>/` | Invitation landing page and acceptance form for emailed board and list invitations; GET shows the invite and signup/login paths, POST accepts it for the matching signed-in email |
| `/admin/` | Django admin for staff accounts |
| `GET /health` | Public database health probe; `200 {"status":"ok","database":"ok"}` or `503 {"status":"error","database":"unavailable"}` |
| `GET /api/cron/reminders` | Bearer-protected cron target; returns `{"status":"ok"}` or `401 {"error":"Not found."}` |
| `GET /api/cron/maintenance` | Bearer-protected daily Trash and activity retention cleanup |
| `GET`, `POST /insights/` | Private owner analytics dashboard: login required, and only accounts in `OWNER_EMAILS` or staff may open it (everyone else gets `404`). Shows real members vs test/QA/demo accounts, cached vs live public counter, 14-day signups, presence activity, recent real members and workspace totals. `POST` clears the `astute:public-stats:v1` cache and redirects back; responses are `no-store` and marked `noindex` |
| `GET /manifest.webmanifest` | PWA manifest |
| `GET /sw.js` | Service worker with root scope header and `no-cache` |

### JSON API

| Method(s) | Route | Purpose |
| --- | --- | --- |
| `GET`, `POST` | `/api/boards/` | List accessible active boards, or create a board with its starter lists |
| `GET`, `PATCH`, `DELETE` | `/api/boards/<uuid>/` | Fetch a board (including its current `revision`), rename it (owner), or archive it (owner) |
| `GET` | `/api/boards/<uuid>/sync/?rev=<int>` | Live polling sync: records the caller's presence heartbeat and returns `changed`, `revision`, accessible `boards` summaries, `presence` viewers and `self_id`; when `rev` is omitted or stale the response also includes the full `board` payload (no `board` key when unchanged); `404` when the board is no longer accessible |
| `POST` | `/api/boards/<uuid>/restore/` | Restore an archived board (owner) |
| `GET` | `/api/boards/<uuid>/activity/` | Newest 100 visible activity entries plus the synthetic `board.create` entry |
| `POST` | `/api/boards/<uuid>/members/` | Invite an email address with role `editor` or `viewer` (owner); validates email format (`400` invalid), matches only verified allauth `EmailAddress` rows and adds those accounts directly, or creates a pending email invitation for unverified/unknown addresses; response includes `invitation_sent`, `email_sent` and `pending_invite` |
| `PATCH`, `DELETE` | `/api/boards/<uuid>/members/<int:user_id>/` | Change a member's role or remove their board access (owner) |
| `GET`, `POST` | `/api/lists/` | List accessible active lists, or create a list on a board |
| `PATCH`, `DELETE` | `/api/lists/<uuid>/` | Rename or soft-delete a list (owner) |
| `POST` | `/api/lists/<uuid>/share/` | Share a list by email (owner); validates email format (`400` invalid), matches only verified allauth `EmailAddress` rows and adds those accounts directly, or creates a pending email invitation for unverified/unknown addresses; response includes `invitation_sent`, `email_sent` and `pending_invite` |
| `DELETE` | `/api/lists/<uuid>/share/<int:user_id>/` | Revoke a user's list share (owner) |
| `DELETE` | `/api/invitations/<uuid>/` | Revoke a pending email invitation before it is accepted (owner) |
| `POST` | `/api/lists/<uuid>/restore/` | Restore a deleted list (owner) |
| `GET` | `/api/lists/<uuid>/activity/` | Recent activity for one list |
| `POST` | `/api/lists/<uuid>/clear-completed/` | Soft-delete completed cards and return `deleted_ids` |
| `POST` | `/api/lists/<uuid>/reorder/` | Persist card order; body `{"ordered_ids": ["<item-uuid>", "..."]}` |
| `POST` | `/api/lists/<uuid>/items/` | Create a top-level card or subtask; optional plain-text `notes` |
| `PATCH`, `DELETE` | `/api/items/<uuid>/` | Edit a card (including `notes`), toggle completion, or soft-delete it |
| `POST` | `/api/items/<uuid>/move/` | Move or reorder a top-level card within the board; body `{"list_id": "<list-uuid>", "position": 0}` with `position` optional |
| `POST` | `/api/items/<uuid>/restore/` | Restore a soft-deleted card and its deleted subtasks |
| `GET` | `/api/search/?q=...` | Search accessible active cards and subtasks by text and notes; max 50 results; empty query returns empty |
| `GET` | `/api/trash/` | Archived owned boards, deleted owned lists and deleted cards visible to you, up to 200 newest entries |
| `GET` | `/api/stats/` | Signed-in aggregate community counts, `{"members": n, "active_now": n}`, cached for 60 seconds; excludes staff, inactive accounts and `@todoapp.demo` addresses, and never returns names |
| `GET` | `/api/export/` | Download owned active data as version 1 JSON attachment |
| `POST` | `/api/import/` | Import version 1 JSON as private copies; atomic and capped |
| `GET`, `POST` | `/api/workspaces/` | List or create workspaces |
| `GET`, `PATCH`, `DELETE` | `/api/workspaces/<uuid>/` | Read, rename or archive a workspace |
| `POST` | `/api/workspaces/<uuid>/members/` | Add a workspace member and role (Pro-gated) |
| `PATCH`, `DELETE` | `/api/workspaces/<uuid>/members/<user_id>/` | Change a workspace member's role or remove them |
| `GET` | `/api/workspaces/<uuid>/audit/`, `/api/boards/<uuid>/audit/` | Read visible workspace or board audit history |
| `GET`, `POST` | `/api/items/<uuid>/comments/` | Read or add card comments, including @mentions |
| `PATCH`, `DELETE` | `/api/comments/<uuid>/` | Edit or delete a comment |
| `GET` | `/api/notifications/` | List in-app notifications |
| `POST` | `/api/notifications/read-all/`, `/api/notifications/<id>/read/` | Mark notifications as read |
| `GET`, `POST` | `/api/boards/<uuid>/labels/` | List or create board labels |
| `PATCH`, `DELETE` | `/api/labels/<uuid>/` | Update or delete a label |
| `GET`, `POST` | `/api/templates/` | List or save board templates |
| `DELETE` | `/api/templates/<uuid>/` | Delete a saved template |
| `POST` | `/api/templates/<uuid>/apply/` | Create a board from a template |
| `GET` | `/api/calendar/` | Read the calendar agenda |
| `POST` | `/api/boards/<uuid>/transfer/` | Transfer board ownership (Pro-gated) |
| `GET`, `PATCH` | `/api/me/preferences/` | Read or update personal preferences and plan summary |
| `GET`, `POST` | `/api/boards/<uuid>/guest-links/` | List or create board guest links; Pro gates editor, password and custom-expiry options |
| `DELETE` | `/api/guest-links/<uuid>/` | Revoke a guest link |
| `GET` | `/guest/<token>/` | Public guest-link page, scoped to the shared board or list |
| `GET`, `POST` | `/api/guest/<token>/` | Read a guest-link workspace or unlock a protected link |
| `POST` | `/api/guest/<token>/items/` | Add a card through an editor guest link |
| `PATCH` | `/api/guest/<token>/items/<uuid>/` | Update a card through an editor guest link |
| `GET`, `POST` | `/api/guest/<token>/items/<uuid>/comments/` | Read or add comments through a guest link |
| `GET`, `POST`, `DELETE` | `/api/items/<uuid>/cover/` | Read, upload or remove a card cover |
| `GET` | `/api/avatars/<user_id>/` | Read a profile avatar |

### Request conventions

- **Identifiers:** boards, lists, items and activity entries use UUID strings in URLs and payloads.
- **Priority:** `1` is High, `2` is Medium and `3` is Low. On item creation, a missing or invalid priority defaults to Medium; on patch, an invalid priority returns `400`.
- **Recurrence:** `none`, `daily`, `weekly` or `monthly`. On item creation, a missing or invalid recurrence defaults to `none`; on patch, an invalid value returns `400`. Recurrence on a subtask returns `400` with `Recurring tasks must be top-level tasks.`
- **Notes:** `notes` is optional plain text up to 10,000 characters. `\r\n` and `\r` are normalized to `\n`; whitespace-only notes are stored as `""`; non-empty notes keep their internal and trailing line breaks. On create/update, non-string values (other than `null`, which clears the field) and values over 10,000 characters return `400`. Notes are returned in item payloads and included in JSON export/import; recurring cards copy notes to the next occurrence; notes-only edits are silent in the activity log.
- **Subtasks:** create with `parent_id` pointing to a top-level active card in the same list. Nesting deeper than one level returns `400` with `Subtasks can only be one level deep.` and a missing parent returns `404`.
- **Dates:** `due_date` uses `YYYY-MM-DD`; send `null` or an empty value to clear it. Invalid due dates return `400` on edit.
- **Moves:** `POST /api/items/<uuid>/move/` accepts a destination `list_id` on the same board and optional non-negative `position`; negative positions clamp to `0`. Both source and destination must be editable by the caller, and only top-level cards move between lists. Subtasks move with their parent.
- **Create board/list defaults:** creating a board creates `To do`, `Doing` and `Done` lists. `POST /api/lists/` without a `board_id` targets the oldest active board you own, creating `My board` if needed for legacy clients.
- **Completing cards:** completing a parent completes open subtasks; completing a recurring top-level card creates the next occurrence. Deleting a parent soft-deletes open subtasks; restoring a parent restores deleted subtasks.
- **Live sync and revisions:** every accessible board payload includes a monotonically increasing `revision` integer bumped on mutations to board settings, membership, list shares and invitations, lists, cards and subtasks, moves, restores, clear-completed and reorder. Clients poll `GET /api/boards/<uuid>/sync/?rev=<int>` about every 4 seconds while the tab is visible (paused when hidden, immediate sync on visibility regain/focus). When unchanged the response has `changed: false`, `revision`, accessible `boards` summaries, `presence` and `self_id` and no `board` key; when changed or `rev` is omitted it also includes the full `board` payload. A `404` tells the client the board is no longer accessible. This is polling, not WebSocket push.
- **Presence:** the sync GET records the caller's presence heartbeat for that board. Each `presence` entry has `id`, `user_id`, `name`, `email` and `is_self`; rows older than `BOARD_PRESENCE_TTL_SECONDS` (default `45`) expire. The board header displays active viewers as `N viewing` avatars/chip, and remote snapshots are applied without wiping in-progress edits (deferred while typing, caught up after blur/save).
- **Invitation delivery and email matching:** `POST /api/boards/<uuid>/members/` and `POST /api/lists/<uuid>/share/` return `400` for invalid email format and include `invitation_sent`, `email_sent` and `pending_invite` in the response. Existing accounts are matched case-insensitively across verified django-allauth `EmailAddress` rows (including primary and secondary verified addresses), added directly without an invitation email, and see the new board or list via live sync. An unverified `User.email` is not an identity match and receives a pending invitation. The same verified matching is used for self-invite rejection and accepting invitations at `/invite/<token>/`. If email delivery fails, the pending invitation still exists (`pending_invite: true`) and the UI shows an error toast instead of claiming success; re-inviting refreshes and resends it.
- **Live sync limitations:** updates converge within a few seconds; there are no live cursors or per-card conflict resolution yet, so two people saving the same card simultaneously resolve last-write-wins, and background updates defer while you are editing.
- **Import and export contracts:** see the document shape and limits in [13 · Export and import](#feature-13). Export never includes archived boards, deleted lists or deleted cards.

---

<a id="architecture"></a>

## Architecture

### Stack

| Layer | Technology | Notes |
| --- | --- | --- |
| Backend | Django 6.1.4 on Python 3.12+ | Function-based JSON views, explicit permission helpers, Django templates for the app shell and account pages |
| Frontend | TypeScript 7.0.2, esbuild, SortableJS | No SPA framework; TypeScript modules render the board, drawer, modals and palette; `npm run build` bundles and minifies `frontend/src/main.ts` to `static/js/app.js` |
| Styling | Hand-authored CSS with board tokens | `static/css/theme.css`, `board.css`, `settings.css`, `docs.css` and compiled Tailwind `app.css`; the Help & FAQ hub has its own docs-prefixed tokens mirroring the board palette; fonts from Google Fonts with fallbacks |
| Data | PostgreSQL 16 in production and CI; SQLite for local tests | `dj-database-url` parses `DATABASE_URL`; server-side cursors are disabled for PgBouncer-style pools such as Neon |
| Auth | `django-allauth` 65.23.1, `fido2`, `qrcode` | Email/password login, optional Google/Microsoft/GitHub OAuth providers, MFA TOTP and recovery codes, layered rate limits |
| Static and PWA | WhiteNoise, `CompressedManifestStaticFilesStorage`, service worker | Hashed compressed static files when `DEBUG=False`; plain storage in development; manifest and service worker served at the root |
| Delivery | Vercel WSGI function and cron; generic `build.sh` | Build runs frontend build, collectstatic, createcachetable and migrate; cron calls the reminder endpoint daily at 08:00 UTC |
| Quality | Django test suite, GitHub Actions | Node 20 build and type check, Python 3.12 checks and tests against a PostgreSQL 16 service |

### Repository structure

```text
.
├── config/             Django settings, URLs and WSGI/ASGI entry points
├── tasks/              Main Django app: models, views, migrations and tests
├── frontend/src/       TypeScript application source
├── templates/          Django HTML templates
├── static/             Source CSS, icons, fonts and browser assets
├── assets/             README artwork and project visuals
├── locale/              Translation catalogs
├── scripts/             Build and maintenance utilities
├── tests-e2e/           Browser end-to-end tests
├── tests-perf/          Performance checks and baselines
├── docs/
│   ├── architecture/    Product and implementation specifications
│   └── security/        Security review and hardening notes
├── .github/workflows/   CI automation
└── manage.py            Django management entry point
```

Dependency manifests and deployment configuration stay at the repository root so the standard Python, Node and Vercel tools can discover them. Local environments and generated output (`.venv/`, `node_modules/`, `staticfiles/`, and `.vercel/`) are ignored and are not part of the tracked repository.

See the [architecture specifications](docs/architecture/) and [security review](docs/security/security-review.md).

### Runtime flow

```mermaid
flowchart LR
    Browser["Browser or installed PWA<br/>TypeScript UI and service worker"] -->|"HTTPS JSON and CSRF"| Django["Django on Vercel<br/>views, permissions, allauth"]
    Django --> DB[("PostgreSQL 16<br/>SQLite for local tests")]
    WhiteNoise["WhiteNoise static files"] --> Browser
    Cron["Vercel Cron 08:00 UTC"] -->|"Bearer CRON_SECRET"| Django
    Django --> Email["SMTP or console email backend"]
```

### Live collaboration and state

Live collaboration is polling-based rather than WebSocket push. While the tab is visible, the signed-in client calls `GET /api/boards/<uuid>/sync/?rev=<int>` about every 4 seconds; polling pauses while hidden and syncs immediately when visibility returns or the window regains focus. Board payloads carry a monotonically increasing `revision` integer bumped on board, membership, invitation, list, card/subtask, move, restore, clear-completed and reorder mutations. The sync endpoint returns `404` once a board is no longer accessible, records the caller's presence heartbeat for that board, and expires presence rows after `BOARD_PRESENCE_TTL_SECONDS` (default `45`). The client shows active viewers in the board header, refreshes sidebar boards, and defers applying remote snapshots while the user is editing, catching up after blur or save. Changes converge within a few seconds; there are no live cursors or per-card conflict resolution yet, so simultaneous saves to the same card resolve last-write-wins.

### Data model

`tasks/models.py` defines twelve models: `Board`, `BoardMember`, `BoardPresence`, `TodoList`, `ListShare`, `Invitation`, `TodoItem`, `ActivityLog`, `NotificationPreference`, `KnownDevice`, `UserPresence` and `FeedbackReport`. Boards soft-archive with `archived_at` and carry a monotonically increasing `revision` integer bumped on collaboration-visible mutations for live sync, lists and items soft-delete with `deleted_at`, `TodoItem.notes` stores optional plain-text card notes (blank by default), and activity entries belong to a list with an optional actor so deleted users leave a null actor. `NotificationPreference` is one row per user holding the two email toggles, reminder lead days (`0` to `14`), IANA timezone and last digest timestamp. `KnownDevice` stores SHA-256 fingerprints of the `astute_device` cookie with browser, IP and last-seen time, unique per user and fingerprint. `BoardPresence` stores one last-sync heartbeat per user and board, used for the board header's active viewers and expired after `BOARD_PRESENCE_TTL_SECONDS` (default `45`). `UserPresence` stores only a user's last-seen timestamp, used solely for aggregate active-now counts. `Invitation` stores a pending email invitation to a board or one list with a unique URL-safe 64-character token, role, inviter, expiry and optional acceptance timestamp and accepting user; partial unique constraints allow one pending invitation per board or list and email address. `FeedbackReport` stores each signed-in bug report or feedback submission with `kind` (`bug` or `feedback`), a nullable `user` (`SET_NULL`), a snapshot of the sender `email`, `subject`, `message`, optional `page_url`, `created_at` and `emailed_at` (set only after the team email is accepted).

```mermaid
erDiagram
    USER ||--o{ BOARD : owns
    USER ||--o{ BOARD_MEMBER : joins
    BOARD ||--o{ BOARD_MEMBER : has
    USER ||--o{ BOARD_PRESENCE : views
    BOARD ||--o{ BOARD_PRESENCE : viewed_by
    BOARD ||--o{ TODO_LIST : groups
    USER ||--o{ TODO_LIST : owns
    TODO_LIST ||--o{ LIST_SHARE : shared
    USER ||--o{ LIST_SHARE : receives
    TODO_LIST ||--o{ TODO_ITEM : holds
    TODO_ITEM |o--o{ TODO_ITEM : parent_of
    TODO_LIST ||--o{ ACTIVITY_LOG : logs
    USER |o--o{ ACTIVITY_LOG : acts
    USER ||--o| NOTIFICATION_PREFERENCE : configures
    USER ||--o{ KNOWN_DEVICE : signs_in_on
    USER ||--o| USER_PRESENCE : seen
    BOARD ||--o{ INVITATION : invites_to
    TODO_LIST ||--o{ INVITATION : invites_to
    USER ||--o{ INVITATION : sends
    USER |o--o{ FEEDBACK_REPORT : submits

    BOARD {
        uuid id PK
        string name
        uuid owner_id FK
        datetime archived_at
        datetime created_at
        int revision
    }
    BOARD_MEMBER {
        int id PK
        uuid board_id FK
        int user_id FK
        string role
    }
    BOARD_PRESENCE {
        int id PK
        uuid board_id FK
        int user_id FK
        datetime last_seen_at
    }
    TODO_LIST {
        uuid id PK
        string title
        uuid board_id FK
        uuid owner_id FK
        datetime deleted_at
    }
    LIST_SHARE {
        int id PK
        uuid todo_list_id FK
        int user_id FK
    }
    TODO_ITEM {
        uuid id PK
        uuid todo_list_id FK
        uuid parent_id FK
        string text
        text notes
        bool is_done
        date due_date
        int priority
        string recurrence
        datetime completed_at
        datetime deleted_at
        int position
    }
    ACTIVITY_LOG {
        uuid id PK
        uuid todo_list_id FK
        int actor_id FK
        string action
        string detail
        datetime created_at
    }
    NOTIFICATION_PREFERENCE {
        int id PK
        int user_id FK
        bool deadline_reminders
        bool login_alerts
        int reminder_lead_days
        string timezone
        datetime last_digest_sent_at
    }
    KNOWN_DEVICE {
        int id PK
        int user_id FK
        string fingerprint
        string user_agent
        string ip_address
        datetime first_seen_at
        datetime last_seen_at
    }
    USER_PRESENCE {
        int id PK
        int user_id FK
        datetime last_seen_at
    }
    INVITATION {
        uuid id PK
        string email
        uuid board_id FK
        uuid todo_list_id FK
        string kind
        string role
        int invited_by_id FK
        string token
        datetime created_at
        datetime expires_at
        datetime accepted_at
        int accepted_by_id FK
    }
    FEEDBACK_REPORT {
        int id PK
        string kind
        int user_id FK
        string email
        string subject
        text message
        string page_url
        datetime created_at
        datetime emailed_at
    }
```

### Code map

- **Backend app (`tasks/`):** `models.py` defines the schema; `views.py` contains board, list, item, search, trash, export, import, activity, live board sync, stats, notification settings, unsubscribe, invitation acceptance/revocation, health, cron, PWA, owner analytics, public help hub, profile and feedback handlers plus permission helpers; `analytics.py` computes the owner-only `/insights/` breakdown and access check; `accounts.py` holds the display-name helpers (`clean_name`, `split_name`, `join_name`, `user_full_name`, `user_display_name`); `middleware.py` implements the login throttle and `PresenceMiddleware`; `notifications.py` handles preferences, signed unsubscribe tokens, device fingerprints, welcome/login alert/invitation/feedback emails, digest rendering and signals; `presence.py` tracks throttled presence and cached aggregate stats; `forms.py` holds `NotificationPreferenceForm`, `SignupForm`, `ProfileNameForm` and the feedback forms (`_FeedbackForm`, `BugReportForm`, `FeedbackForm`, including the hidden honeypot); `email_backends.py` adds the Resend HTTPS backend; `admin.py` registers the models including `FeedbackReport`; `urls.py` maps every route; `management/commands/` holds `seed_judge`, `send_due_reminders` and `send_test_email`; `tests.py` holds the test suite.
- **Frontend (`frontend/src/`):** `main.ts` bootstraps modules and global keys; `state.ts` stores UI state and the saved board key; `controller.ts` loads data, applies `?board=` deep links and refreshes the app; `api.ts` wraps fetch calls including the stats and invitation endpoints; `boardView.ts` renders lists and cards and handles drag, keyboard, press-and-hold touch moves, the dismissible touch hint strip, local search including notes, and quick add; `cardView.ts` renders card markup and labels including the touch grip marker and note icon tag; `drawer.ts` renders the card drawer with the `Move to list` group, touch hint and debounced auto-saving notes section; `modals.ts` handles sharing, pending invitations, activity, trash, the composer and confirms; `palette.ts` builds commands; `search.ts` handles local and global search; `transfer.ts` handles export and import; `sidebar.ts` renders board navigation, theme state and the refreshed sidebar stats counter; `dom.ts` provides escaping, icons (including the grip icon), toasts, dialogs and time formatting.
- **Templates:** `templates/base.html` is the HTML shell with manifest, icons, fonts, pre-paint theme script and service worker registration; `tasks/templates/tasks/dashboard.html` holds the board shell, `#touch-move-hint` strip and modal markup; `docs.html` is the public Help & FAQ hub with its search, FAQ filtering, contents scroll-spy and theme toggle script; `report_bug.html` and `send_feedback.html` are the signed-in feedback forms; `profile_settings.html` renders the profile name form; `insights.html` renders the private owner analytics dashboard; `notification_settings.html`, `notification_unsubscribe.html`, `invitation.html` and `email/{welcome,login_alert,due_digest,invitation,feedback_report,feedback_message}.{txt,html}` render notification preferences, invitations and emails; `templates/settings_base.html` and the `account/`, `mfa/` and `socialaccount/` templates style the settings and auth flows.
- **Static assets (`static/`):** `css/` holds the styles (`theme.css`, `board.css`, `settings.css`, `docs.css`, compiled Tailwind `app.css`); `js/sw.js` is hand-written and served by a view; `js/app.js` is the generated esbuild bundle and is ignored by git; `offline.html` is precached; `icons/` holds the maskable and standard SVG icons.
- **Docs and visuals (`assets/`):** `banner.svg` and `features/*.svg` are the board-palette illustrations embedded in this README.

---

<a id="quick-start"></a>

## Quick start

### Prerequisites

- Python 3.12 or newer
- Node.js 20 recommended (the CI baseline) with npm
- Git
- PostgreSQL 16 for a production-like local setup, or a SQLite URL for a zero-config local database

### 1. Clone and install the backend

```bash
git clone https://github.com/Dev0psKing/Astute-To-do-list-app.git
cd Astute-To-do-list-app
```

On Windows PowerShell:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

On macOS or Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

### 2. Create the environment file

Copy `.env.example` to `.env` and adjust it. The example targets PostgreSQL; for a quick local run you can use a SQLite URL instead. Keep `DEBUG=True` for local HTTP development.

```powershell
Copy-Item .env.example .env
```

Example local values:

```dotenv
DEBUG=True
SECRET_KEY=local-dev-secret-change-me
DATABASE_URL=sqlite:///db.sqlite3
ALLOWED_HOSTS=localhost,127.0.0.1
```

To use PostgreSQL locally, set a URL such as `postgresql://user:password@localhost:5432/astute`. `load_dotenv()` reads `.env` automatically, and `.env` is ignored by git.

### 3. Build the frontend

```bash
npm ci
npx tsc --noEmit
npm run build
```

`npm run build` runs `build:ts` and writes the bundled, minified `static/js/app.js` from `frontend/src/main.ts` using esbuild. There is no CSS build step in the npm scripts; the stylesheets are already present under `static/css/`.

### 4. Migrate the database and seed the demo account (optional)

```bash
python manage.py migrate
python manage.py seed_judge
```

`seed_judge` creates or resets the demo account and its sample boards. It is safe to rerun; see [Demo account](#demo-account). Create a staff account for `/admin/` with `python manage.py createsuperuser` if you want to use Django admin or configure OAuth providers.

### 5. Run the development server

```bash
python manage.py runserver
```

Open `http://127.0.0.1:8000/`. Signed-out visitors are redirected to `/accounts/login/`; create an account at `/accounts/signup/` or use the seeded demo credentials.

### Windows shortcut

`dev.cmd` wraps the project virtualenv. From a Command Prompt in the repository root:

```bat
dev
dev check
dev migrate
dev seed_judge
dev test
dev shell
```

With no arguments it runs `manage.py runserver`. If `static/js/app.js` is missing, it runs `npm run build` first and exits with an error if that build fails.

---

<a id="environment-variables"></a>

## Environment variables

Settings are read from the process environment and from `.env` via `python-dotenv`.

| Variable | Default or example | Purpose |
| --- | --- | --- |
| `DEBUG` | `False`; only the literal string `True` enables debug mode | Local development sets `True`; production leaves it false and activates HTTPS, secure cookie and HSTS settings |
| `SECRET_KEY` | Required when `DEBUG=False`; a random temporary key is generated when unset in development | Django cryptographic signing and session protection |
| `DATABASE_URL` | PostgreSQL URL in `.env.example`, e.g. `postgresql://user:password@host:5432/dbname?sslmode=require` | Parsed by `dj-database-url`; SQLite URLs such as `sqlite:///db.sqlite3` work locally; tests override to SQLite unless `CI` is set |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated hostnames accepted by Django |
| `CSRF_TRUSTED_ORIGINS` | empty | Comma-separated trusted origins; Vercel hostnames are appended automatically as `https://...` |
| `LOGIN_RATE_LIMIT` | `10` | Number of non-redirect login POST responses per IP before the middleware returns `429` |
| `LOGIN_RATE_WINDOW` | `300` | Seconds the login throttle counter lives in the cache |
| `GOOGLE_CLIENT_ID` | empty | Google OAuth 2.0 Web application client ID; with `GOOGLE_CLIENT_SECRET` set, the "Continue with Google" buttons appear on the sign-in and sign-up pages without a database SocialApp record |
| `GOOGLE_CLIENT_SECRET` | empty | Google OAuth 2.0 client secret paired with `GOOGLE_CLIENT_ID`; register `<origin>/accounts/google/login/callback/` as an authorized redirect URI in Google Cloud Console for every host you use |
| `CRON_SECRET` | empty | Bearer secret for reminder and retention cron endpoints; when empty or mismatched they return `401 {"error":"Not found."}` |
| `USE_DB_CACHE` | unset; `True` selects database cache | Uses `DatabaseCache` in table `django_cache` outside Vercel; run `python manage.py createcachetable` first |
| `SITE_NAME` | `Astute` | Brand name used in email subjects, welcome/login/digest templates and the default account email subject prefix |
| `SITE_URL` | `https://www.todo.uwabor.me` | Absolute base URL for links in emails: welcome, login alerts, invitations, digests (`/?board=<uuid>`) and unsubscribe pages. Trailing slashes are trimmed; set it to the public URL in every deployed environment |
| `UNSUBSCRIBE_TOKEN_MAX_AGE_DAYS` | `90` | Days a signed unsubscribe link stays valid before the page reports it expired |
| `INVITATION_EXPIRY_DAYS` | `14` | Days an emailed collaboration invitation stays pending and its link usable before it expires |
| `BOARD_PRESENCE_TTL_SECONDS` | `45` | Seconds after a user's last board sync heartbeat before they stop appearing in that board's active-viewers header |
| `STATS_ACTIVE_WINDOW_MINUTES` | `5` | Minutes after a presence heartbeat a signed-in user still counts as active now |
| `STATS_CACHE_TTL` | `60` | Seconds the aggregate `members` and `active_now` counts are cached |
| `PRESENCE_THROTTLE_SECONDS` | `60` | Minimum seconds between presence writes for the same user |
| `STATS_EXCLUDED_EMAIL_DOMAINS` | `todoapp.demo` | Comma-separated email domains excluded from the public counts, in addition to staff and inactive accounts |
| `OWNER_EMAILS` | `legendarycolins@yahoo.com` | Comma-separated emails allowed to open the private `/insights/` owner analytics dashboard, matched against verified django-allauth `EmailAddress` records, in addition to staff accounts (`is_staff`) |
| `ANALYTICS_TEST_EMAIL_DOMAINS` | `example.com,example.org,example.net` | Comma-separated domains classified as test/QA accounts in the `/insights/` breakdown; classification only, so add a domain to `STATS_EXCLUDED_EMAIL_DOMAINS` too if it should stop counting publicly |
| `FEEDBACK_EMAIL` | `legendarycolins@yahoo.com` | Inbox that receives bug report and feedback emails from `/feedback/bug/` and `/feedback/feedback/`; the message's Reply-To is the sender's account email |
| `FEEDBACK_RATE_LIMIT` | `5` | Shared per-user submission cap across both feedback forms within `FEEDBACK_RATE_WINDOW` |
| `FEEDBACK_RATE_WINDOW` | `600` | Seconds the shared feedback throttle window lasts; over-limit POSTs return `429` without storing or emailing |
| `ACCOUNT_EMAIL_SUBJECT_PREFIX` | `[Astute] ` | Prefix for allauth account email subjects; a trailing space is added automatically |
| `EMAIL_BACKEND` | Auto: Resend if `RESEND_API_KEY` is set, SMTP if `EMAIL_HOST` is set, otherwise console in development | Explicit Django email backend path overrides auto-selection; startup fails with the console backend when `DEBUG=False` |
| `RESEND_API_KEY` | empty | Resend API key; setting it selects `tasks.email_backends.ResendEmailBackend` automatically (HTTPS API, recommended on Vercel) |
| `DEFAULT_FROM_EMAIL` | `Astute <noreply@todoapp.local>` | Sender for password resets, account emails and reminders; use a verified sender/domain in production |
| `EMAIL_HOST` | unset/`localhost` | SMTP host; setting it selects Django's SMTP backend automatically |
| `EMAIL_PORT` | `587` | SMTP port; use `465` with SSL or `587` with STARTTLS |
| `EMAIL_HOST_USER` | empty | SMTP username |
| `EMAIL_HOST_PASSWORD` | empty | SMTP password or provider API key |
| `EMAIL_USE_TLS` | `True` unless `EMAIL_USE_SSL` is enabled or `EMAIL_PORT=465` | STARTTLS toggle; accepts `true`/`1`/`yes`/`on` |
| `EMAIL_USE_SSL` | `True` when `EMAIL_PORT=465`, otherwise `False` | Implicit SSL toggle; disable TLS when using SSL |
| `EMAIL_TIMEOUT` | `10` | Seconds before SMTP or Resend requests time out |
| `VERCEL` | injected by Vercel when present | Switches the cache to `DatabaseCache`; database connections still reuse warm serverless instances with `CONN_HEALTH_CHECKS` |
| `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL` | injected by Vercel | Each value is appended to `ALLOWED_HOSTS` and as `https://<host>` to `CSRF_TRUSTED_ORIGINS` |

**Testing overrides:** when `manage.py test` is run without the `CI` environment variable, the test database is always overridden to SQLite at `test_db.sqlite3`. With `CI=true` the suite uses `DATABASE_URL`; GitHub Actions points it at the PostgreSQL 16 service database `todo_test`.

<a id="email-delivery"></a>

### Email delivery and password resets

Astute sends email for the "Forgot password?" flow (`/accounts/password/reset/`), account email management, the one-time signup welcome email, collaboration invitations, new-device login alerts, the daily due-task digest, and signed-in bug reports and feedback messages. Optional emails (welcome, login alerts and reminders) include plain-text and HTML bodies, link to `/accounts/notifications/` and carry signed unsubscribe links that use `SITE_URL`. Password resets, account-security mail, one-time invitation emails (sent to recipients who have no account or preferences yet) and feedback team notifications are service messages and are always sent. Collaboration invite API responses report `invitation_sent`, `email_sent` and `pending_invite`: a failed send leaves the pending invitation in place (`pending_invite: true`) and surfaces an error toast so the owner can re-invite and resend. Bug-report and feedback messages go to `FEEDBACK_EMAIL` (default `legendarycolins@yahoo.com`) as plain text plus HTML with the sender's account email as `Reply-To`, so replying answers the person directly; they do not include unsubscribe links. With no provider settings, Django's console backend prints messages to the terminal, so nothing leaves the machine. Configure one provider in `.env` (local) or in the deployment environment:

**Option A: Resend HTTPS API (recommended on Vercel)**

1. Create a [Resend](https://resend.com) account and verify a sending domain. For a quick test without a domain, `onboarding@resend.dev` only delivers to the Resend account owner's email address.
2. Set `RESEND_API_KEY` and `DEFAULT_FROM_EMAIL` (for example `Astute <noreply@your-domain.com>`). The Resend backend is selected automatically; `EMAIL_BACKEND` is not needed.
3. Verify delivery with `python manage.py send_test_email you@example.com`, then open `/accounts/password/reset/` and request a reset for a real account.

**Option B: SMTP (Gmail, Brevo, SendGrid, Mailgun, etc.)**

Set `EMAIL_HOST`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` and `DEFAULT_FROM_EMAIL`. Port `587` uses STARTTLS by default; port `465` uses SSL automatically. Gmail example with a 16-character app password (2-Step Verification required):

```dotenv
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_HOST_USER=you@gmail.com
EMAIL_HOST_PASSWORD=your-16-character-app-password
EMAIL_USE_TLS=True
EMAIL_USE_SSL=False
DEFAULT_FROM_EMAIL=Astute <you@gmail.com>
```

On Vercel, add the variables under **Project → Settings → Environment Variables** for Production and redeploy so the functions pick them up. `DEFAULT_FROM_EMAIL` must use a Resend-verified domain or an SMTP-verified sender or the provider rejects the message. Password reset links are built from the request's HTTPS host, so request the reset from the production URL when testing production email. Check spam or promotions once if a delivered test message is not in the inbox.

---

<a id="demo-account"></a>

## Demo account

The live demo is at [todo.uwabor.me](https://www.todo.uwabor.me/) and the local seed command is `python manage.py seed_judge`.

| Field | Value |
| --- | --- |
| Email | `judge@todoapp.demo` |
| Password | `JudgeDemoPassword2026!` |
| Username | `judge_demo` |
| Seed command | `python manage.py seed_judge` |

`seed_judge` resets the demo user's password, removes that user's existing lists and boards, and recreates the sample content so reruns are idempotent. It does not clear two-factor authentication settings on the account.

**Seeded workspace**

- **Board `Product launch`**, list `Product Launch Checklist`:
  - Done: `Review deployment security & HTTPS headers`
  - Open, due in 2 days: `Finalize README documentation & demo account`
  - Open, overdue by 1 day: `Fix overdue mobile Safari layout bug`
- **Board `Personal`**, list `Weekend Errands`:
  - Open: `Buy coffee beans and oat milk`
  - Done: `Book dentist appointment`

Due dates are relative to the day the command runs. The live demo credentials are public and shared; anyone can edit the demo workspace, so never use it for private tasks or real credentials.

---

<a id="project-structure"></a>

## Project structure

```text
Astute-To-do-list-app/
├── .github/workflows/ci.yml        # Node 20 build/type-check + Python 3.12 tests on Postgres 16
├── assets/
│   ├── banner.svg                  # README hero banner
│   └── features/                   # 19 bespoke board-style SVG feature illustrations
├── config/                         # Django project: settings.py, urls.py, wsgi.py, asgi.py
├── frontend/src/                   # TypeScript source modules + input.css
├── tasks/
│   ├── management/commands/
│   │   ├── seed_judge.py           # Demo account and sample boards
│   │   └── send_due_reminders.py   # Due-task email digest command
│   ├── migrations/                 # Schema, soft-delete/board, notification/presence, invitation and feedback report migrations
│   ├── templates/tasks/            # dashboard, rate_limited, notification settings/unsubscribe, profile, docs hub, feedback and invitation/email templates
│   ├── accounts.py                 # Display-name helpers (clean/split/join name, user display name)
│   ├── admin.py                    # Django admin registrations including FeedbackReport
│   ├── apps.py                     # Connects notification signals
│   ├── email_backends.py           # Resend HTTPS email backend
│   ├── forms.py                    # Notification, signup, profile and bug/feedback forms (with honeypot)
│   ├── middleware.py               # LoginRateLimitMiddleware and PresenceMiddleware
│   ├── models.py                   # Board, BoardMember, BoardPresence, TodoList, ListShare, Invitation, TodoItem, ActivityLog, NotificationPreference, KnownDevice, UserPresence, FeedbackReport
│   ├── notifications.py            # Preferences, unsubscribe tokens, invitation/welcome/device-alert/digest/feedback emails
│   ├── presence.py                 # Throttled presence and aggregate stats
│   ├── tests.py                    # Django test suite
│   ├── urls.py                     # App, API, stats, notifications, invitations, help/feedback, cron and PWA routes
│   └── views.py                    # Permissions, JSON API, help hub, feedback and page views
├── static/
│   ├── css/                        # theme.css, board.css, settings.css, docs.css, app.css
│   ├── icons/                      # icon.svg and icon-maskable.svg
│   ├── js/
│   │   ├── sw.js                   # Service worker (todo-shell-v20)
│   │   └── app.js                  # Generated esbuild bundle, gitignored
│   ├── offline-app.js              # Generated offline workspace bundle
│   └── offline.html                # Precached offline fallback page
├── templates/                      # base.html, settings shell, auth/MFA/social templates
├── build.sh                        # Generic platform build script
├── dev.cmd                         # Windows virtualenv wrapper
├── manage.py
├── package.json / package-lock.json
├── requirements.txt
├── tsconfig.json
└── vercel.json                     # Vercel build command, WSGI duration and cron schedule
```

`staticfiles/`, `db.sqlite3`, `.env*`, `node_modules/`, `.venv/` and `static/js/app.js` are ignored by git; `.env.example` documents the expected environment keys.

---

<a id="contributing"></a>

## Contributing

Astute is a public project, and contributions are welcome. For substantial changes, open an [issue](https://github.com/Dev0psKing/Astute-To-do-list-app/issues) first so the scope can be discussed. Pull requests should explain the user-visible change, include focused tests for behavior changes, and include before/after screenshots for UI changes where practical.

Use the [Quick start](#quick-start) to set up a local environment, then run the checks in [Testing and CI](#testing-and-ci) before opening a pull request against `main`. Never include production credentials, private user data, or secrets in commits or screenshots.

<a id="testing-and-ci"></a>

## Testing and CI

### Run checks locally

```bash
python manage.py check
python manage.py test
npx tsc --noEmit
npm run build
```

- The Django test suite covers the app's behavior end to end. Locally it uses the SQLite test database override (`test_db.sqlite3`) unless `CI` is set in the environment.
- `manage.py test` exercises the app with DEBUG-style local settings, prints the discovered test count, and ends with the test summary.
- `npx tsc --noEmit` type-checks the TypeScript modules without emitting files, and `npm run build` verifies that esbuild produces the browser bundle.

### What CI runs

The workflow in `.github/workflows/ci.yml` runs on pushes and pull requests targeting `main`:

1. Checkout, set up Node.js 20 with npm caching, then run `npm ci`, `npx tsc --noEmit` and `npm run build`.
2. Set up Python 3.12, install `requirements.txt` and start a PostgreSQL 16 service container with database `todo_test`.
3. Run `python manage.py check` and `python manage.py test` with `DEBUG=True`, `SECRET_KEY=ci-test-secret-key`, `DATABASE_URL=postgres://postgres:postgres@localhost:5432/todo_test?sslmode=disable` and `ALLOWED_HOSTS=localhost,127.0.0.1`.

The test suite covers the core board/list/card behavior, permissions and sharing, card notes (validation, normalization, silent activity behavior, viewer access, search matching, recurrence copying and export/import round trips), live board sync polling and revision bumps, board presence expiry, email invitations (delivery status fields, failed-email handling, signup/login acceptance, single-list guest acceptance, verified allauth email matching, expiry, revocation and re-invite refresh), trash and restore, import/export rules, welcome and new-device login emails, notification preferences and signed unsubscribe links, aggregate stats and throttled presence, personalized reminder digests and cron behavior, health and PWA endpoints, login throttling and security configuration, the public Help & FAQ hub and its menu links, and both feedback flows (stored records, team emails with Reply-To, validation, honeypot rejection, shared throttling, failed-email handling and the sender email snapshot after account deletion).

---

<a id="deployment"></a>

## Deployment

### Vercel

The repository includes `vercel.json`, so importing the repository into Vercel gives you the production build and daily cron out of the box.

1. **Create the project** in Vercel from the [GitHub repository](https://github.com/Dev0psKing/Astute-To-do-list-app) and provision a PostgreSQL database (for example Neon or Vercel Postgres). Use a pooled connection string that works with `DISABLE_SERVER_SIDE_CURSORS = True`.
2. **Set environment variables** for Production and Preview (Preview needs the same `DATABASE_URL` and `SECRET_KEY`: its build runs the same `createcachetable` and `migrate` steps, and its runtime shares the database cache and sessions. A preview built without them now falls back to a throwaway SQLite file so the build still passes, but the preview cannot serve real data):
   - `SECRET_KEY`: a long random secret.
   - `DATABASE_URL`: your PostgreSQL URL, for example `postgresql://user:password@host:5432/dbname?sslmode=require`.
   - `CRON_SECRET`: a header-safe random secret, 16 or more characters.
   - `DEBUG`: leave unset or set `False`.
   - `ALLOWED_HOSTS`: optional; Vercel's `VERCEL_URL`, `VERCEL_BRANCH_URL` and `VERCEL_PROJECT_PRODUCTION_URL` are appended automatically, and custom domains should be added here.
   - Email: set `RESEND_API_KEY` and `DEFAULT_FROM_EMAIL` (Resend HTTPS API, recommended), or set `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`/`EMAIL_USE_SSL` and `DEFAULT_FROM_EMAIL` for SMTP. See [Email delivery and password resets](#email-delivery).
   - Social sign-in (optional): for Google, create an OAuth 2.0 Web application client in Google Cloud Console with authorized redirect URIs `https://<host>/accounts/google/login/callback/` (add `http://localhost:8000/accounts/google/login/callback/` for local development and the preview callback URI if you test previews), then set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for Production and Preview. For Microsoft, or to keep credentials in the database instead, run `python scripts/setup_social_login.py` with `DATABASE_URL` pointing at the target database; the script prompts in your terminal, hides the secret while typing, and never prints it. Django admin → Social applications works too. Buttons on the auth pages appear only for providers with credentials configured; when both an environment Google client and a database Google SocialApp exist, the environment values win.
   - `SITE_URL`: public site origin, e.g. `https://www.todo.uwabor.me`, so email links point at the custom domain rather than a preview host.
   - Feedback: optionally set `FEEDBACK_EMAIL` (defaults to `legendarycolins@yahoo.com`) and the shared `FEEDBACK_RATE_LIMIT` / `FEEDBACK_RATE_WINDOW` throttle values for bug reports and feedback; delivery uses the same Resend or SMTP provider.
3. **Understand the build command:** `vercel.json` runs `npm ci && npm run build && python manage.py collectstatic --noinput && python manage.py createcachetable && python manage.py migrate --noinput`. It bundles the frontend, collects compressed static files for WhiteNoise, creates the `django_cache` table used by the login throttle and migrates the database.
4. **Runtime settings:** the WSGI entry point `config/wsgi.py` has `maxDuration: 60` and is pinned to `iad1`. `DEBUG=False` enables HTTPS redirects, secure cookies, proxy SSL handling and HSTS. Vercel sets `VERCEL`, which switches the cache to `DatabaseCache`; PostgreSQL connections use `conn_max_age=600` with `CONN_HEALTH_CHECKS` so warm function instances reuse connections safely. Hashed static assets under `/static/css/`, `/static/js/`, `/static/icons/`, `/static/account/`, `/static/admin/` and `/static/mfa/` are served with immutable caching headers, and the function bundle excludes non-runtime files while keeping `staticfiles/staticfiles.json`.
5. **Cron:** `vercel.json` schedules reminders at `0 8 * * *` and retention cleanup at `30 8 * * *` (UTC). Vercel sends `Authorization: Bearer $CRON_SECRET` and Hobby projects run each cron once daily.
6. **Verify:** request `GET /health` and expect `200 {"status":"ok","database":"ok"}`. Then open the app, sign in or seed a demo account, and confirm `https://` redirects and session cookies behave as expected.

### Generic platforms with `build.sh`

`build.sh` provides a portable build sequence for other hosts:

```bash
bash build.sh
```

It runs `npm ci`, `npm run build`, `pip install -r requirements.txt`, `python manage.py collectstatic --no-input` and `python manage.py migrate`. Start the app with a WSGI server; `gunicorn` is already in `requirements.txt`, for example `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT`. Set `DEBUG=False`, a strong `SECRET_KEY`, `DATABASE_URL`, `ALLOWED_HOSTS` and your email variables, and run `python manage.py createcachetable` once if you use `USE_DB_CACHE=True`. Health probes should target `/health`.

### Production checklist

- [ ] `DEBUG` is `False` (or unset) and the app is served over HTTPS.
- [ ] `SECRET_KEY` is strong and stored only in the platform's environment settings.
- [ ] `DATABASE_URL` points to a reachable PostgreSQL database and migrations ran during the build or release step.
- [ ] `ALLOWED_HOSTS` covers your custom domain, and `CSRF_TRUSTED_ORIGINS` covers any non-Vercel proxy origin.
- [ ] `CRON_SECRET` is set in the deployment and any external scheduler; reminder and retention calls use the matching Bearer header.
- [ ] `SITE_URL` is set to the public URL (for example `https://www.todo.uwabor.me`) so welcome, login-alert, invitation, reminder and unsubscribe links open the live site.
- [ ] Email delivery is configured (`RESEND_API_KEY` + `DEFAULT_FROM_EMAIL`, or SMTP variables) if password resets, invitations, reminders, bug reports or feedback should leave the server; verify with `python manage.py send_test_email you@example.com`, submit one signed-in bug report and feedback message (sent to `FEEDBACK_EMAIL`, default `legendarycolins@yahoo.com`) and preview digests with `send_due_reminders --dry-run` first.
- [ ] A staff account exists for `/admin/` if you need to configure OAuth providers or inspect data.
- [ ] The `/health` endpoint is wired to your uptime monitor.
- [ ] `seed_judge` was not run on a production database unless you intentionally want public demo credentials there.

---

<a id="security-model"></a>

## Security model

### Authentication and sessions

- `django-allauth` handles email-based sign-in, signup, password change and reset, social connections and MFA. Email addresses are unique, signup requires email plus a repeated password, and password validation requires at least 8 characters and rejects common, numeric and similarity-based passwords.
- Email ownership is required before an address is used as an identity: password accounts must confirm by email, and social accounts must provide a verified provider address or confirm it. Social sign-in never auto-connects to an existing account by email. Migration `0020` also marks existing primary email addresses unverified, so current users must confirm ownership again. Configure a working email backend and sender.
- Sessions last 14 days (`SESSION_COOKIE_AGE = 1209600`) and are saved on every request (`SESSION_SAVE_EVERY_REQUEST = True`). Logout requires POST and is CSRF protected (`ACCOUNT_LOGOUT_ON_GET = False`).
- TOTP two-factor authentication is available from `/accounts/2fa/` with 6-digit 30-second codes and one-time recovery codes. Sensitive changes require reauthentication by default in allauth.

### Authorization

- Every board, list, item, search, trash, export and import handler checks access on the server; UI hiding is never the only control.
- Board owners control membership and list shares. Editors can work with cards on board lists; viewers are read-only; single-list guests can edit cards only on lists shared with them. Email invitations use a random 64-character URL-safe token, expire after `INVITATION_EXPIRY_DAYS` (default `14`), are accepted only by a signed-in account with a verified address matching the invited address, and can be revoked by the owner before acceptance. Only verified django-allauth `EmailAddress` records are matched for immediate access; an unverified `User.email` never grants access. Invite responses report `invitation_sent`, `email_sent` and `pending_invite` so a failed send leaves the pending invitation in place (`pending_invite: true`) without being reported as sent. The invitation landing page treats a posted link as a normal form with CSRF protection and never reveals whether another account exists.
- Live board sync enforces the same board access checks: `GET /api/boards/<uuid>/sync/` returns `404` for boards the caller cannot access and records presence only for accessible boards. Presence entries are limited to the board's active viewers and expire after `BOARD_PRESENCE_TTL_SECONDS` (default `45`).
- Inaccessible objects return `404` rather than leaking their existence; read-only or owner-only actions return `403` with a JSON error.
- `/insights/` is a server-rendered, owner-only dashboard: anonymous visitors are redirected to sign-in, signed-in non-owners get `404`, and access requires either a verified django-allauth `EmailAddress` matching `OWNER_EMAILS` or `is_staff`. Responses are sent with `no-store` caching headers, the page carries `noindex, nofollow`, and it is never cached by the service worker. The dashboard only reads data; its sole action is a CSRF-protected POST that clears the public counter cache.
- Exports only include boards and lists the caller owns and that are active. Imports create fresh private copies owned by the importer in a single transaction, attribute imported cards to the importer rather than trusting supplied creator emails, and never alter existing boards.
- `/docs/` is a public, read-only HTML help hub: it renders no account data beyond header/footer links chosen by session state, and works without signing in.
- `/feedback/bug/` and `/feedback/feedback/` require login; anonymous GET or POST requests redirect to `/accounts/login/`. Each form is CSRF-protected, carries a hidden `website` honeypot rejected server-side, and shares a per-user cache throttle (`FEEDBACK_RATE_LIMIT` submissions per `FEEDBACK_RATE_WINDOW`, default 5 per 600 seconds) that returns HTTP `429` without storing a record or sending email when exhausted. Valid submissions store a `FeedbackReport` with the sender's email snapshot and email `FEEDBACK_EMAIL` with `Reply-To` set to the sender; deleting an account nulls `FeedbackReport.user` (`SET_NULL`) but keeps the record's email and message. `emailed_at` is set only when the email backend accepts the message.

### Request and browser protections

- Django CSRF middleware protects unsafe requests; the TypeScript client sends the CSRF token from the page meta tag.
- Clickjacking protection is enabled through `XFrameOptionsMiddleware`, and static files are served by WhiteNoise with manifest storage in production.
- When `DEBUG=False`, the app enforces HTTPS redirects, secure session and CSRF cookies, recognizes `X-Forwarded-Proto` from a TLS-terminating proxy and sends HSTS headers for one year with subdomains and preload.
- Login POSTs are throttled by `LoginRateLimitMiddleware` using `REMOTE_ADDR`; it deliberately ignores client-supplied `X-Forwarded-For`. Configure a trusted proxy to set `REMOTE_ADDR` to the normalized client address, or users behind one proxy may share a rate-limit bucket. Allauth's layered limits also apply.
- The cron endpoint fails closed: an unset `CRON_SECRET` or a mismatched Authorization header returns `401 {"error":"Not found."}` without running the command.
- The service worker does not cache `/accounts/*`, `/api/*` or `/sw.js`. API data is not persisted in Cache Storage. Offline board snapshots and queued task edits live in user-scoped browser storage, are disabled in shared-device mode, and are cleared on logout or through the offline-data controls. Activating the new worker deletes old caches so responses saved by older workers are removed.
- `/health` is public and only reports a database ping. `/admin/` is the standard Django admin protected by staff authentication.

### Operational hygiene

- Keep `.env` and secrets out of version control; `.env*` is ignored.
- Back up PostgreSQL at the infrastructure level. User-facing JSON export is a personal backup and migration tool, not a substitute for database backups or point-in-time recovery.
- The seeded demo account uses public credentials. Never enable it on a real workspace with private data, and use separate strong credentials for real users.
- Serve the app over HTTPS (or `localhost`) so secure cookies and the service worker work as intended.

---

<a id="troubleshooting"></a>

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Local app redirects to HTTPS or cookies do not stick | `DEBUG` is not the literal string `True` | Set `DEBUG=True` in `.env`, restart the server, and use `http://127.0.0.1:8000/` |
| New Gate 2-5 controls or features are missing in local dev | The server is running with `DEBUG=False`/a `FEATURE_*=False` override, an old `app.js` bundle, or an earlier service-worker cache | Confirm `DEBUG=True` in `.env` and no `FEATURE_*` override, restart the server and run `npm run build` (or start with `dev.cmd`, which rebuilds first), then hard-reload or unregister the worker and clear site data once so the cache refresh is picked up |
| UI has no styles or `static/js/app.js` returns 404 | Frontend bundle was not built, or `DEBUG=False` has no collected static files | Run `npm ci && npm run build`; with `DEBUG=False` run `python manage.py collectstatic --noinput`; `dev.cmd` rebuilds the bundle when starting the dev server |
| Login page shows `429` | The custom login throttle or an allauth rate limit was reached | Wait `LOGIN_RATE_WINDOW` seconds (default 300) or review `LOGIN_RATE_LIMIT`; ensure `django_cache` exists with `python manage.py createcachetable` when using the database cache |
| Password reset or reminder email does not arrive | Default console backend, missing provider variables, or unverified sender/domain | Set `RESEND_API_KEY` + `DEFAULT_FROM_EMAIL` or the SMTP `EMAIL_*` variables; verify the sender/domain with the provider and run `python manage.py send_test_email you@example.com`; preview digests with `python manage.py send_due_reminders --dry-run` |
| Collaboration invitation email does not arrive | Recipient not found in the mailbox, console backend or unconfigured provider, or the invite was revoked or expired | Check the pending/expired row in the Share dialog (a failed send still keeps `pending_invite: true`) and re-invite the address to resend and refresh the link; configure a provider and verify `DEFAULT_FROM_EMAIL`; check spam |
| Live board updates take a few seconds or do not appear | Live sync is 4-second polling, not WebSocket push, and pauses while the tab is hidden or while you are editing | Keep the tab visible and blur or save any field you are editing so deferred remote snapshots can apply; expect changes to converge within a few seconds, and remember simultaneous saves to the same card resolve last-write-wins |
| Cron call returns `401 {"error":"Not found."}` | `CRON_SECRET` is unset or the Bearer header does not match | Set the same header-safe secret in the app environment and caller, then send `Authorization: Bearer <secret>` |
| Import reports an error or nothing is added | File is not valid JSON, not an Astute export, has zero lists, or exceeds 200 lists | Use an Astute JSON export with at least one list and at most 200 lists; other existing boards remain untouched |
| Enabling 2FA asks for the password again | Allauth requires reauthentication for sensitive changes | Re-enter the account password to continue; verify your account email before enabling MFA |
| PWA does not install or offline reload shows a browser error | The app is not on HTTPS or `localhost`, or the service worker has not installed yet | Serve over HTTPS or `localhost`, load once, then install; clear old site data and reload if a previous worker cache is stale |
| Bug report or feedback does not arrive | Missing provider configuration, wrong `FEEDBACK_EMAIL`, or the shared throttle returned `429` | Configure `RESEND_API_KEY` + `DEFAULT_FROM_EMAIL` or SMTP, check `FEEDBACK_EMAIL` (default `legendarycolins@yahoo.com`) and spam, and inspect `FeedbackReport.emailed_at` in `/admin/`; after a `429`, wait `FEEDBACK_RATE_WINDOW` seconds (default 600) before resubmitting |
| Dragging cards does nothing | Sort is not Manual, a filter or search query is active, or the list is read-only | Reset to `Sort: Manual`, `All` and an empty search query; use the drawer `Move to list` selector or `Ctrl/Cmd+Left/Right`; on touch, press and hold a card briefly before dragging |
| Touch drag hint or grip does not appear | The device does not report a coarse pointer, the board has no editable lists, or the hint was dismissed | Open an editable board on a phone or tablet; clear the `astute.touchMoveHintDismissed` `localStorage` key to show the hint again; the drawer `Move to list` selector still works either way |
| Clicking a card does not let you edit inline | Card editing lives in the drawer by design | Click the card to open the drawer and edit there; viewers need edit access from the board owner |
| Google or Microsoft buttons do not appear | Providers are installed but have no OAuth credentials configured | Set both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` and redeploy, or add a SocialApp for the current site with `python scripts/setup_social_login.py` / Django admin; email/password login works without them |
| Google sign-in shows `redirect_uri_mismatch` or returns to the sign-in error page | The callback URL registered in Google Cloud Console does not exactly match the host in the browser | Add `<origin>/accounts/google/login/callback/` (for example `https://www.todo.uwabor.me/...` and `http://localhost:8000/...`) under Authorized redirect URIs for the OAuth client, then try again |
| Google sign-in cannot connect to an existing account | Social providers do not auto-connect to existing accounts by email | Sign in to the existing account and connect the provider from `/accounts/3rdparty/`; verify email ownership before password sign-in |
| A restored parent card is missing subtasks after restore | Only deleted subtasks under a restored parent are restored; subtasks deleted separately remain in trash | Restore the separate subtask or check the card's subtask list; deleting and restoring the parent handles its open subtasks together |

---

<a id="license"></a>

## License

Astute's original code and artwork are licensed under the GNU Affero General Public License v3.0 only. See [`LICENSE`](LICENSE). The npm package metadata uses the matching SPDX identifier, `AGPL-3.0-only`.

The bundled Bricolage Grotesque and Instrument Sans font files remain under the SIL Open Font License 1.1; they are not relicensed by the project license. Keep their notices in [`OFL-BricolageGrotesque.txt`](static/fonts/OFL-BricolageGrotesque.txt) and [`OFL-InstrumentSans.txt`](static/fonts/OFL-InstrumentSans.txt). Third-party package dependencies likewise retain their upstream licenses and notices.

---

<div align="center">

<sub><strong>Astute</strong> · Boards, lists and paper cards on a calm navy surface.</sub>

<br />

<sub><a href="#top">Back to top</a> · <a href="#feature-tour">Feature tour</a> · <a href="https://github.com/Dev0psKing/Astute-To-do-list-app">GitHub</a></sub>

</div>
