# Astute Community Suite - Build Plan

## Mission

Make Astute the best free board workspace for community groups that cannot pay for Trello.
The goal is not feature parity with Trello's paid tiers. The goal is to remove the
weaknesses that hurt low-resource communities:

- member and board caps
- per-seat pricing
- no list-level privacy
- no data ownership
- weak offline/low-data behavior
- no workspace/organization layer
- no unlimited labels or multiple assignees
- no comments, templates, calendar, or ownership continuity

## Deadline delivery

The deadline slice is **Gate 0 + Gate 1**:

- Workspaces (hybrid access)
- Unlimited labels per board, custom colors, multiple labels per card
- Multiple assignees per card
- Label/assignee filters and "assigned to me"
- Export/import v2
- Permission tests, API tests, and manual QA

Gates 2-5 are implemented on `feature/community-suite` on top of the Gate 0
seams and ship behind feature flags. Each flag defaults **off in production**
and **on in DEBUG and the test runner**. See [Feature flags and rollout](#feature-flags-and-rollout)
for enabling, disabling and rollback.

## Architecture rules (non-negotiable)

1. **Schema-first.** All new tables/fields land in additive migrations. One migration
   owner. Feature agents do not create migrations.
2. **Central permissions.** `tasks/permissions.py` is the only place that answers
   workspace/board/list role questions. No inline owner checks in new code.
3. **Contracts-first.** Payload shapes and TypeScript types are frozen before UI work.
4. **No hotspot edits by feature agents.** Shared files get fixed slot calls in Gate 0.
   Feature code lives in its own module.
5. **Additive API.** Never rename or remove an existing response key. Add new keys and
   endpoints. Export/import is versioned.
6. **Feature flags.** Risky features default off in production. Main stays deployable.
7. **One program, gated merges.** Not one big-bang branch. Each gate must be green
   before the next gate starts.
8. **Max three coding agents at once.** Integration is the bottleneck, not generation.

## Data model

### New models

- `Workspace`: UUID, name, owner, created_at, archived_at.
- `WorkspaceMember`: workspace, user, role (`admin`/`member`), created_at.
- `Label`: UUID, board, name, hex color, position, created_by, created_at.
- `CardLabel`: item, label, unique together.
- `CardAssignee`: item, user, assigned_by, created_at, unique together.
- `Comment` (Gate 2): UUID, item, author, author email/name snapshot, body,
  created_at, edited_at, deleted_at.
- `Notification` (Gate 2): recipient, actor, kind, board/list/item/comment refs,
  message, read_at, created_at.
- `AuditEvent` (Gate 2): workspace, board, actor, action, target_type, target_id,
  detail JSON, created_at; indexed by workspace/board and recency.
- `BoardTemplate` (Gate 3): workspace, name, description, structure JSON,
  is_system, created_by, created_at; indexed by workspace/is_system.
- `GuestLink` (Gate 4): token, board, optional list, role (`viewer`/`editor`),
  expiry, password hash, created_by, revoked_at, created_at.
- `UserPreference` (Gate 4): user one-to-one, `data_saver` boolean,
  `shared_device` boolean, `language` (default `en`), updated_at.

### Changed models

- `Board`: add `workspace` FK (nullable for backfill), `visibility`
  (`private`/`workspace`).
- `BoardMember`: add `admin` role (co-owner). Owner remains `Board.owner`.
- `Invitation`: board becomes nullable, add workspace FK, add `workspace` kind (Gate 2).
- `NotificationPreference`: add `assignment_emails`, `comment_emails` and
  `mention_emails` toggles (Gate 2).
- Gate 2-5 schema lands in additive migration
  `tasks/migrations/0011_community_suite_gates_2_5.py`, which depends on
  `0010_backfill_workspaces` and contains no data migration.

### Backfill

Create one workspace per existing board owner, make the owner a workspace admin,
and attach their existing boards. Existing boards default to `private`; no access
changes for existing members or guests.

## Permission matrix (hybrid workspaces)

| Role | Workspace settings | Board settings | Board content | Labels | Comments |
|---|---|---|---|---|---|
| Workspace owner/admin | manage members, archive boards | manage workspace boards | only if board role | only if board role | only if board role |
| Workspace member | none | none | view workspace-visible boards | read | no, until board member |
| Board owner | none | full | full | manage | full |
| Board admin (co-owner) | none | full | full | manage | full |
| Board editor | none | none | edit | assign | write |
| Board viewer | none | none | read | read | write |
| List guest | none | none | edit shared list only | assign on shared list | write on shared list |
| Guest link viewer | none | none | read link target | read | no |
| Guest link editor | none | none | edit link target | assign | write |

Access rule: workspace membership grants **view** access to `workspace`-visible
boards only. Editing always requires board membership or a list share.

### Gate 2-5 permission helpers (`tasks/permissions.py`)

- `can_manage_board`: board owner, board admin, or workspace owner/admin.
- `can_manage_board_lists` / `can_manage_board_labels` / `can_manage_guest_links`:
  board owner or board admin only (a workspace admin without a board role does
  not gain content rights).
- `can_comment_on_item`: board members (owner/admin/editor/viewer) and list
  guests on their shared list. Workspace-only viewers cannot comment.
- `can_edit_comment`: live comment author only.
- `can_delete_comment`: live comment author or board owner/admin (moderation).
- `can_view_board_audit`: board owner, board admin, or workspace owner/admin.
- `can_view_workspace_audit`: workspace owner or workspace admin.
- `can_transfer_board`: current `Board.owner` only.
- `can_manage_template`: system templates are always read-only; workspace
  templates require workspace owner/admin; personal templates require creator.
- `can_be_assigned`: excludes workspace-only viewers.

## API contracts (Gate 1)

All new endpoints require authentication unless noted.

### Workspaces

- `GET /api/workspaces/` -> `{ workspaces: [{ id, name, role, is_owner, boards_count }] }`
- `POST /api/workspaces/` `{ name }` -> `{ workspace }`
- `PATCH /api/workspaces/<uuid>/` `{ name }` -> `{ workspace }`
- `DELETE /api/workspaces/<uuid>/` -> archive (owner/admin only)
- `POST /api/workspaces/<uuid>/members/` `{ email, role }` -> `{ member }`
- `PATCH /api/workspaces/<uuid>/members/<int:user_id>/` `{ role }`
- `DELETE /api/workspaces/<uuid>/members/<int:user_id>/`

### Boards

Existing board payload adds:

```json
{
  "workspace": { "id": "...", "name": "..." },
  "visibility": "private"
}
```

- `POST /api/boards/` accepts `{ name, workspace, visibility }`.
- `PATCH /api/boards/<uuid>/` accepts `{ name, visibility }`.

### Labels

- `GET /api/boards/<uuid>/labels/` -> `{ labels: [...] }`
- `POST /api/boards/<uuid>/labels/` `{ name, color }` -> `{ label }`
- `PATCH /api/labels/<uuid>/` `{ name?, color?, position? }` -> `{ label }`
- `DELETE /api/labels/<uuid>/` -> deletes label and card links

### Items

Existing item payload adds:

```json
{
  "labels": [{ "id": "...", "name": "Food", "color": "#e14b4f" }],
  "assignees": [{ "id": 1, "name": "Ama", "email": "ama@example.org" }]
}
```

- `POST /api/lists/<uuid>/items/` accepts `label_ids`, `assignee_ids`.
- `PATCH /api/items/<uuid>/` accepts `label_ids`, `assignee_ids`.

### Export/import

Export `version: 2` adds workspace name/visibility, labels, card labels, and
assignee emails. Import accepts v1 and v2. A v1 file is imported into a default
"Imported" workspace. No data loss for existing fields.

## API contracts (Gates 2-5)

All endpoints below return `404 {"error": "Not found."}` while their feature flag
is off. Endpoints marked public do not require authentication.

### Gate 2 - Communication

**Comments** (`FEATURE_COMMENTS`):

- `GET /api/items/<uuid>/comments/` -> `{ comments: [{ id, item_id, author,
  author_name, author_email, body, created_at, edited_at, deleted_at,
  is_deleted, can_edit, can_delete }], can_comment }`.
- `POST /api/items/<uuid>/comments/` `{ body }` -> `201 { comment }`. Body is
  trimmed, required and capped at 4000 characters. Rate/role failures return
  `403`.
- `PATCH /api/comments/<uuid>/` `{ body }` -> `{ comment }` (author only; sets
  `edited_at`).
- `DELETE /api/comments/<uuid>/` -> `{ deleted: true, type: "comment", id }`
  (soft delete; author or board owner/admin).
- Mentions use `@email` or `@Display Name` for users with access to the card's
  board/list. Mentioned users and card assignees receive notifications (respecting
  `mention_emails`, `comment_emails` and `assignment_emails` preferences).
- Deleted comments are excluded from reads. Comment actions write
  `comment.create`, `comment.update` and `comment.delete` audit events and bump
  the board revision.

**Notifications** (`FEATURE_NOTIFICATIONS`):

- `GET /api/notifications/?unread=1&limit=50` -> `{ notifications: [{ id, kind,
  message, read_at, is_read, created_at, actor, board_id, list_id, item_id,
  comment_id }], unread_count }`. `unread=1` filters unread rows; `limit` is
  clamped to `1..100`.
- `POST /api/notifications/<int:id>/read/` -> `{ notification, unread_count }`.
- `POST /api/notifications/read-all/` -> `{ updated, unread_count: 0 }`.

**Audit** (`FEATURE_AUDIT`):

- `GET /api/boards/<uuid>/audit/` -> `{ events }` newest-first, capped at 200.
- `GET /api/workspaces/<uuid>/audit/` -> `{ events }` newest-first, capped at 200.
- Event shape: `{ id, action, actor, workspace_id, board: { id, name } | null,
  target_type, target_id, detail, created_at }`.
- Audit hooks cover workspace/board/list/item/label/comment/guest-link/template
  actions, invitation lifecycle, and ownership transfer. The feed is an
  operational trail, not a tamper-evident compliance log.

### Gate 3 - Planning and reuse

**Templates** (`FEATURE_TEMPLATES`):

- `GET /api/templates/[?workspace=<uuid>]` -> `{ templates: [{ id, name,
  description, structure, is_system, workspace, created_at, can_delete }] }`.
  Any authenticated user can list system templates plus templates they own or
  that belong to workspaces they can access. The three built-ins (`Simple
  project`, `Weekly team check-in`, `Community event planning`) are seeded
  lazily and are read-only. `structure` is `{ labels: [{ name, color }], lists:
  [{ title, items: [{ text, notes, priority, recurrence, due_offset_days,
  labels }] }] }`.
- `POST /api/templates/` accepts either `{ name, description?, board_id }` to
  snapshot a board (requires board owner/admin) or
  `{ name, description?, structure, workspace? }` to store a template. Passing a
  workspace requires workspace owner/admin; otherwise the template is personal.
  Returns `201 { template }`.
- `POST /api/templates/<uuid>/apply/`:
  - `{ board_id }` appends labels/lists/cards to an existing board (board
    owner/admin only) -> `200 { template, board, created: false, applied: {
    labels_created, lists_created, items_created } }`.
  - `{ name?, workspace?, visibility? }` creates a new private or
    workspace-visible board owned by the caller -> `201` with the same keys and
    `created: true`.
- `DELETE /api/templates/<uuid>/` -> `{ deleted: true, type: "template", id }`.
  Built-ins return `403`; personal templates are deletable by their creator and
  workspace templates by a workspace owner/admin.
- Limits: up to 100 labels and 100 lists per template, 500 cards per list,
  due offsets within `-365..3650` days. Template actions write `template.create`,
  `template.apply` and `template.delete` audit events.

**Calendar / agenda** (`FEATURE_CALENDAR`):

- `GET /api/calendar/?start=YYYY-MM-DD&end=YYYY-MM-DD` -> `{ start, end, items:
  [{ id, text, is_done, is_overdue, due_date, priority, priority_label, board:
  { id, name }, list: { id, title }, labels: [{ id, name, color }] }] }`.
- Defaults are today through today + 30 days. Ranges are inclusive, must have
  `end >= start`, and are capped at 366 days (`400` otherwise).
- Only due-dated, non-deleted cards on active lists/boards the caller can access
  are returned; done and overdue cards are included and flagged.

**Ownership transfer** (`FEATURE_TRANSFER`):

- `POST /api/boards/<uuid>/transfer/` `{ email }` (current board owner only).
  Unknown accounts return `404`; empty email, self-transfer or a non-owner caller
  return `400`/`403`.
- An atomic transaction sets the target as `Board.owner`, removes the target's
  old `BoardMember` row, makes the previous owner a board `BoardMember` admin,
  bumps the board revision, records `board.transfer` audit, and notifies the new
  owner.
- Response: `{ transferred: true, board, new_owner: { id, name, email } }`.
  The returned board payload reflects the previous owner's new admin role.

### Gate 4 - Resilience and access

**Preferences** (`FEATURE_LOW_DATA`, `FEATURE_I18N` or `FEATURE_OFFLINE`; available
when any one is on):

- `GET /api/me/preferences/` -> `{ preferences: { data_saver, shared_device,
  language, languages: [{ code, name }] } }`.
- `PATCH /api/me/preferences/` accepts any non-empty subset of `data_saver`
  (bool), `shared_device` (bool) and `language` (`en`, `fr`, `es`, `pt`, `sw`).
  Invalid types/codes or an empty payload return `400`.
- `UserLanguageMiddleware` activates the saved language for authenticated
  requests; `templates/base.html` renders `<html lang="...">`. `LANGUAGES` and
  `LOCALE_PATHS = [BASE_DIR / "locale"]` are configured; translation catalogs are
  not yet shipped.

**Guest links** (`FEATURE_GUEST_LINKS`):

- `GET /api/boards/<uuid>/guest-links/` -> `{ guest_links: [{ id, token, url,
  board_id, list, role, expires_at, has_password, revoked_at, created_at,
  is_expired, is_active }] }` (board owner/admin only).
- `POST /api/boards/<uuid>/guest-links/` accepts `{ role: "viewer"|"editor",
  list_id?, expires_at? | expires_in_days? (1..3650), password? }` -> `201
  { guest_link }`. `editor` links must target a single list; optional passwords
  are hashed and capped at 128 characters.
- `DELETE /api/guest-links/<uuid>/` -> `{ revoked: true, type: "guest_link", id }`
  (sets `revoked_at`, idempotent; board owner/admin only).
- Public guest surface:
  - `GET/POST /guest/<token>/` renders the guest page; POST unlocks a
    password-protected link (session key, cache-backed rate limit using
    `GUEST_LINK_RATE_LIMIT` and `GUEST_LINK_RATE_WINDOW`).
  - `GET /api/guest/<token>/` returns the board/lists/cards allowed by the link.
  - `POST /api/guest/<token>/items/`, `PATCH/DELETE
    /api/guest/<token>/items/<uuid>/` and `GET/POST
    /api/guest/<token>/items/<uuid>/comments/` implement editor writes and
    comments within the link's scope (editor links require a list target).
- Revoked, expired, archived-board or missing links return `404`/`410` responses.
  Guest link creation/revocation writes `guest_link.create` / `guest_link.revoke`
  audit events.

## Frontend architecture

The shipped bundle is a single dependency-free esbuild module graph in
`frontend/src/`, bundled into `static/js/app.js` (plus a small standalone
`static/js/guest.js` for the public guest page). TypeScript is strict; no
packages were added beyond esbuild, sortablejs and TypeScript.

- Core existing modules: `state.ts`, `api.ts`, `types.ts`, `controller.ts`,
  `dom.ts`, `boardView.ts`, `drawer.ts`, `modals.ts`, `sidebar.ts`, `features.ts`.
- Gate 2-5 feature modules:
  - `flags.ts` - reads the ten `data-feature-*` attributes from `#app` and the
    per-device low-data switch (`localStorage` key `astute-low-data`).
  - `comments.ts` - drawer comments list, composer with preserved drafts, edit,
    delete, mention rendering and soft-delete refresh.
  - `notifications.ts` - topbar bell, unread badge, panel, mark-one/mark-all read,
    low-data/offline polling suppression.
  - `audit.ts` - board and workspace audit modals.
  - `templates.ts` - templates modal (browse, save board, apply to board, use as
    new board, delete).
  - `calendar.ts` - calendar/agenda modal with date-range filtering and open-card
    navigation.
  - `guestLinks.ts` - guest link create/copy/revoke modal.
  - `ownership.ts` - owner-only transfer modal.
  - `preferences.ts` - preferences modal (data saver, shared device, language).
  - `offline.ts` - offline snapshot cache, bounded/coalesced write queue, online
    replay and offline banner.
- Shared-file seams:
  - `main.ts` initializes flags first, awaits saved preferences before
    bootstrap/sync, persists offline state on render, and handles
    `astute:offline-flushed`.
  - `drawer.ts` mounts the comments section only when `data-feature-comments="1"`.
  - `boardView.ts` shows board-menu template/guest-link/audit/transfer actions
    according to feature flags and role.
  - `modals.ts` uses one delegated `[data-close-modal]` listener so dynamically
    rendered dialogs close correctly.
  - `sidebar.ts` hides stats polling under low-data mode or offline.
- Dashboard markup exposes all ten flags as `data-feature-<key>="1|0"` on `#app`
  and gates controls/modals server-side with `{% if features.X %}`. Every new
  modal has a labelled close control and keyboard/focus handling through
  `dom.ts`.
- All Gate 2-5 CSS lives at the end of `static/css/features.css`; `board.css` is
  unchanged for these gates. Mobile overrides include bottom-sheet-style panels,
  44px touch targets, `prefers-reduced-motion` support and coarse-pointer sizing.

### Offline and low-data behavior

- Cache key `astute-offline-cache-v1` stores boards, workspaces and up to five
  recent full boards, keyed by user id; active board stays in
  `astute-active-board`.
- Queue key `astute-offline-queue-v1` holds at most 100 coalesced PATCH payloads
  keyed by `itemId`. Supported offline updates: `is_done`, `text`, `notes`,
  `due_date`, `priority`, `recurrence`.
- Both are disabled and cleared when shared-device mode is on
  (`astute-shared-device = "1"`), and disabled entirely when `FEATURE_OFFLINE` is
  off. Online replay sends sequential PATCH requests with the CSRF meta token,
  drops permanent `400/403/404/409/410/422` failures, and emits
  `astute:offline-flushed` for the success toast and refresh.
- Low-data mode stretches board sync from 4s to 15s and skips stats/notification
  polling. It can be toggled from Preferences (saved server-side as
  `data_saver`) and is mirrored to `localStorage`.

## Gates

### Gate 0 - Foundation (complete)

- Schema + backfill migration.
- `tasks/permissions.py`, `tasks/payloads.py`.
- New API module seam and URL registry.
- Frontend contracts, feature modules, slots, render scopes.
- Feature flags and test scaffolding.
- Existing 92 tests green, type check, migration check.

### Gate 1 - Core collaboration (deadline slice, complete)

- Workspaces hybrid.
- Unlimited labels.
- Multiple assignees.
- Filters.
- Export/import v2.
- Permission matrix tests and E2E for the three features.

### Gate 2 - Communication (implemented behind flags)

- Comments + @mentions: model, REST endpoints, soft delete, edit history,
  mention matching, drawer UI with draft preservation, audit hooks.
- In-app notifications: bell/badge/panel, unread filter, mark read/all,
  notification preferences (`assignment_emails`, `comment_emails`,
  `mention_emails`), email notifications for assignment/mention/comment events.
- Audit feed: `AuditEvent`, board and workspace audit endpoints/modals, hooks
  across workspace/board/list/item/label/comment/guest-link/template/invite
  actions.
- Flagged by `FEATURE_COMMENTS`, `FEATURE_NOTIFICATIONS`, `FEATURE_AUDIT`.

### Gate 3 - Planning and reuse (implemented behind flags)

- Board/workspace templates: lazy system seeds, snapshot a board, validated
  structure creation, apply to an existing board or create a new board, delete
  owned templates, templates modal and workspace modal entry.
- Calendar/agenda: due-date range endpoint with validation, calendar modal with
  date filters, open-card navigation and done/overdue styling.
- Ownership transfer: owner-only transfer flow, former owner becomes board admin,
  atomic revision/handoff, audit and notification.
- Flagged by `FEATURE_TEMPLATES`, `FEATURE_CALENDAR`, `FEATURE_TRANSFER`.

### Gate 4 - Resilience and access (implemented behind flags)

- Low-data mode: server preference + localStorage mirror, slower board sync,
  stats/notification polling paused, lower-bandwidth UI behavior.
- Offline reads/writes: per-user localStorage cache and bounded write queue,
  online replay with conflict/drop handling, offline banner, shared-device
  clearing.
- Guest links: email-less viewer/editor links with optional list scope,
  expiry, password unlock + throttling, public guest page and scoped guest APIs.
- Localization infrastructure: supported language preference (`en`, `fr`, `es`,
  `pt`, `sw`), `UserLanguageMiddleware`, localized `<html lang>`, `LOCALE_PATHS`
  ready for catalogs.
- Flagged by `FEATURE_LOW_DATA`, `FEATURE_OFFLINE`, `FEATURE_GUEST_LINKS`,
  `FEATURE_I18N`; `/api/me/preferences/` is available when any of the three
  resilience flags is on.

### Gate 5 - Hardening and docs (implemented; rollout pending)

- Permission matrix tests and API tests in `tasks/tests_gates.py`; existing
  regression suite remains green.
- Security checks: owner/admin role checks centralized in `permissions.py`,
  guest link tokens and password hashing, rate limiting, feature-flag 404s,
  input validation/caps, soft deletes for comments, escaped UI rendering.
- Accessibility and mobile: labelled icons, dialog `aria-modal`/labelledby,
  focus restore/trap through `dom.ts`, `aria-live` errors/statuses, keyboard
  paths, reduced-motion and ≤760px/coarse-pointer CSS overrides.
- Docs: this file documents API contracts, permissions, flags, offline behavior
  and rollback.
- Rollout: enable flags in staging, verify, then production. Production defaults
  remain off until that step is completed.

## Feature flags and rollout

| Setting | Short key / UI attr | Off behavior |
|---|---|---|
| `FEATURE_COMMENTS` | `comments` | Comment endpoints `404`; drawer comments section and comment audit hooks inactive |
| `FEATURE_NOTIFICATIONS` | `notifications` | Notification endpoints `404`; bell/panel not rendered |
| `FEATURE_AUDIT` | `audit` | Audit endpoints `404`; audit menu buttons/modals not rendered |
| `FEATURE_TEMPLATES` | `templates` | Template endpoints `404`; templates modal/menu/workspace button hidden |
| `FEATURE_CALENDAR` | `calendar` | Calendar endpoint `404`; calendar button/modal hidden |
| `FEATURE_TRANSFER` | `transfer` | Transfer endpoint `404`; transfer menu/modal hidden |
| `FEATURE_GUEST_LINKS` | `guest_links` | Guest-link management + public guest routes `404`; guest link menu/modal hidden |
| `FEATURE_OFFLINE` | `offline` | Offline cache/queue/replay and offline banner disabled |
| `FEATURE_LOW_DATA` | `low_data` | Low-data preference hidden; normal sync/polling remains |
| `FEATURE_I18N` | `i18n` | Language preference hidden; server/request language defaults remain |

- Configuration is in `config/settings.py`. Each flag is read from an
  environment variable (`FEATURE_COMMENTS`, `FEATURE_NOTIFICATIONS`, ...) via
  `_env_bool(..., _flag_default)`, where `_flag_default = DEBUG or "test" in
  sys.argv`. In production (`DEBUG=False`, no test runner) all ten default to
  `False` unless explicitly set truthy.
- `tasks/features.py` maps short keys to settings and exposes
  `feature_required(setting_name)`. Disabled API views return
  `404 {"error": "Not found."}`. Dashboard rendering uses `feature_flags()` and
  always emits all ten `data-feature-*="1|0"` attributes on `#app`; the
  TypeScript bundle reads them through `flag.ts` (`featureOn`).
- `FEATURE_OFFLINE`, `FEATURE_LOW_DATA` and `FEATURE_I18N` share the
  `/api/me/preferences/` gate: the endpoint and Preferences UI are available if
  **any** one of them is on.

### Rollout

1. Deploy the branch with all flags unset/false in production. Migration `0011`
   is additive; the app behaves like the Gate 0+1 build, and all Gate 2-5
   controls are absent while endpoints return `404`.
2. In staging set only the flags to validate, for example
   `FEATURE_COMMENTS=True FEATURE_NOTIFICATIONS=True FEATURE_AUDIT=True
   FEATURE_TEMPLATES=True FEATURE_CALENDAR=True FEATURE_TRANSFER=True
   FEATURE_GUEST_LINKS=True FEATURE_OFFLINE=True FEATURE_LOW_DATA=True
   FEATURE_I18N=True`, and run the verification suite plus manual QA.
3. Enable flags in production incrementally (start with communication and
   planning, then resilience/guest links once staging is verified).

### Rollback

- **Fast rollback (recommended):** set the affected environment flag(s) to
  `false` (or remove them) and restart/redeploy. The API returns `404`, the
  dashboard omits the controls, and `#app` reports `data-feature-*="0"`. No data
  is deleted; re-enabling restores access to existing comments, templates,
  notifications, audit events, guest links and preferences.
- **Frontend-only rollback:** the previous `static/js/app.js` bundle and
  templates are backward compatible with the additive schema, but keeping the
  flags off is sufficient and avoids stale markup.
- **Destructive schema rollback (last resort only):** take a database backup,
  disable all Gate 2-5 flags, revoke/stop using public guest links, then run
  `python manage.py migrate tasks 0010_backfill_workspaces`. This reverses
  migration `0011` and **drops** the Gate 2-5 tables/fields and their data. Do not
  use this for a normal incident when a flag can be turned off instead.
- **Phase 2 (0016–0018) schema rollback - PostgreSQL-verified procedure:**
  verified 2026-12-21 on a disposable local PostgreSQL 18 cluster (not
  staging) with synthetic pin/approval data. Steps: (1) take and test-restore
  a database backup - required, rollback is destructive; (2) export
  `tasks_itempin`/`tasks_boardpinversion` rows plus each board's
  `preset_type`/`review_enabled` and each item's
  `approval_status`/`approval_by_id`/`approval_at` if the data must survive;
  (3) run `python manage.py migrate tasks 0015_todoitem_cover_content_type_todoitem_cover_image_and_more`
  (Django reversal only - never hand-written SQL); (4) verify core board/list/
  item rows are intact; (5) to re-enable, run
  `python manage.py migrate tasks 0018_phase2_approval_state` and restore the
  exported values via ORM/API. Expected loss without step 2 (verified):
  all pins and pin versions, board preset/review assignments (reset to
  `team`/off), and approval states (reset to `none`). Core task data is
  unaffected. Production release remains blocked until this procedure is
  re-verified against the staging PostgreSQL database with a tested restore.
- Shared-device mode is a user-controlled privacy action: enabling it clears the
  browser's offline cache/queue and blocks future local offline persistence; it
  does not delete server data.

### Phase 2/3 production release validation (2026-12-21)

Release: PR #1 merged to `main` as `010379f` (Layer 2 baseline `afc16d1` +
`33e6f6f` + `66b58fc`). CI on the PR head: `test` job **success**,
Vercel Preview Comments success.

Post-merge validation on the merged tree:

- TypeScript `tsc --noEmit` PASS; `npm run build` PASS;
  `makemigrations --check --dry-run` clean; Playwright harness
  `npm run test:e2e` **S1–S5 PASS (31/31)**. Full Django suite (218 tests:
  199 pre-existing + 19 new Layer 2 contract tests) passed pre-merge on the
  identical code tree and in CI on the PR head.
- Disposable PostgreSQL 18.4 (local cluster, **not staging** - staging access
  remains unavailable): full `migrate` applies 0016–0018 cleanly;
  information_schema audit confirms types/FKs/uniques/indexes (no DB CHECK
  on choice fields - API-layer validation by design); EXPLAIN uses the pin
  `(user,board)` index.
- Backup/restore: `pg_dump -Fc` of the seeded disposable DB restored into a
  fresh database reproduces identical state (users/boards/items/pins,
  pin version, preset/review values, approval stamp).
- Rollback: `migrate tasks 0015...` then re-forward to `0018` verified with
  synthetic data - core rows intact, Phase 2 feature data reset to defaults
  (`team`/review-off/`none`, pins empty), exactly as documented above.
- Deployment: merging to `main` triggers the Vercel production build, whose
  buildCommand runs `migrate --noinput` against production PostgreSQL.
  Post-deploy, https://www.todo.uwabor.me/ serves the new bundle:
  `/static/js/app.<hash>.js` is byte-identical to the locally built Layer 3
  bundle and the served `features.css` contains the IDENT-4
  `.card-assignees .avatar-more{pointer-events:none}` rule. Direct inspection
  of the production database schema was not possible (no access); migration
  success is evidenced by the completed production build. Authenticated
  in-app verification (pins/presets/approval/drag/revocation against live
  accounts) was not performed - no production test credentials available.

Outstanding risks: staging PostgreSQL validation still pending (disposable
PG18 used instead); `preset_type` and `(todo_list, approval_status)` indexes
have no production query justifying them yet; production backup/restore must
still be drill-tested against the real production database before any future
destructive rollback.

## Verification

Run before every gate merge:

```powershell
npx tsc --noEmit
npm run build
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py test
```

Gate 2-5 coverage lives in `tasks/tests_gates.py` (comments/mentions,
notifications, audit, templates, calendar, ownership transfer, preferences/i18n,
guest links and public guest access, dashboard flag rendering) alongside
`tasks/tests_community.py` for Gate 0/1 regression coverage.

Postgres parity in CI. Manual QA: workspace creation/membership, private vs
workspace visibility, label create/assign/filter, assignee assign/filter, export
and re-import, mobile drawer, keyboard access, comment/mention flow, notification
bell and unread counts, audit modal, template save/apply/new-board flow, calendar
range/open card, owner transfer and former-owner admin access, guest link
viewer/editor/password/expiry/revoke, low-data mode, offline banner/cache/replay,
and no cross-workspace or guest-link scope leaks.

## Deadline scope statement

The deadline slice was intentionally narrow: **workspaces, labels, assignees,
filters, export/import v2, tests**. Gates 2-5 have since been implemented on
`feature/community-suite` behind default-off production flags with additive
migrations, centralized permissions, API contracts, tests and rollback
documentation. Production rollout remains an explicit flag-enablement step; any
flag can be turned off to return to the Gate 0+1 behavior without deleting data.
