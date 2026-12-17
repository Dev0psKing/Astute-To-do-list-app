# Astute Community Suite — Build Plan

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

Gates 2–5 are documented below and must not be merged half-finished. Every later
feature ships behind a flag and on top of the Gate 0 seams.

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
- `Comment` (Gate 2): UUID, item, author, body, created_at, edited_at, deleted_at.
- `Notification` (Gate 2): recipient, actor, kind, board/list/item/comment refs, read_at.
- `AuditEvent` (Gate 2): workspace, board, actor, action, target, detail.
- `BoardTemplate` (Gate 3): workspace, name, structure JSON, is_system.
- `GuestLink` (Gate 4): token, board/list, role, expiry, password hash, revoked_at.

### Changed models

- `Board`: add `workspace` FK (nullable for backfill), `visibility`
  (`private`/`workspace`).
- `BoardMember`: add `admin` role (co-owner). Owner remains `Board.owner`.
- `Invitation`: board becomes nullable, add workspace FK, add `workspace` kind (Gate 2).
- `NotificationPreference`: add comment/assignment/mention toggles (Gate 2).
- `User` preference: data saver, language, shared-device mode (Gate 4).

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

## API contracts (Gate 1)

All new endpoints require authentication unless noted.

### Workspaces

- `GET /api/workspaces/` → `{ workspaces: [{ id, name, role, is_owner, boards_count }] }`
- `POST /api/workspaces/` `{ name }` → `{ workspace }`
- `PATCH /api/workspaces/<uuid>/` `{ name }` → `{ workspace }`
- `DELETE /api/workspaces/<uuid>/` → archive (owner/admin only)
- `POST /api/workspaces/<uuid>/members/` `{ email, role }` → `{ member }`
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

- `GET /api/boards/<uuid>/labels/` → `{ labels: [...] }`
- `POST /api/boards/<uuid>/labels/` `{ name, color }` → `{ label }`
- `PATCH /api/labels/<uuid>/` `{ name?, color?, position? }` → `{ label }`
- `DELETE /api/labels/<uuid>/` → deletes label and card links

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

## Frontend architecture

- `frontend/src/core/` — state, api, types, render bus, dom.
- `frontend/src/features/workspaces/` — sidebar groups, workspace modal.
- `frontend/src/features/labels/` — manager, picker, card chips, filter.
- `frontend/src/features/assignees/` — picker, avatars, filter.
- `frontend/src/features/comments/` — Gate 2.
- `frontend/src/features/notifications/` — Gate 2.
- `frontend/src/features/templates/` — Gate 3.
- `frontend/src/features/calendar/` — Gate 3.
- `frontend/src/features/offline/` — Gate 4.
- `frontend/src/features/i18n/` — Gate 4.

Shared files get fixed slot calls only:

- `cardView.ts` → `renderCardMeta(item)` for label/assignee chips.
- `drawer.ts` → `renderLabelsField(item)`, `renderAssigneesField(item)`.
- `sidebar.ts` → `renderWorkspaceGroups(boards)`.
- `boardView.ts` → `renderToolbarExtras()`, `renderBoardFilters()`.
- `main.ts` → `initFeatures()`.
- `types.ts` / `api.ts` → foundation-owned contracts.

New styles go in `static/css/features.css`, not the 86 KB `board.css`.

## Gates

### Gate 0 — Foundation

- Schema + backfill migration.
- `tasks/permissions.py`, `tasks/payloads.py`.
- New API module seam and URL registry.
- Frontend contracts, feature modules, slots, render scopes.
- Feature flags and test scaffolding.
- Existing 92 tests green, type check, migration check.

### Gate 1 — Core collaboration (deadline slice)

- Workspaces hybrid.
- Unlimited labels.
- Multiple assignees.
- Filters.
- Export/import v2.
- Permission matrix tests and E2E for the three features.

### Gate 2 — Communication

- Comments + @mentions.
- In-app notifications + email toggles.
- Audit feed.

### Gate 3 — Planning and reuse

- Board/workspace templates.
- Calendar/agenda view.
- Ownership transfer and co-owners.

### Gate 4 — Resilience and access

- Low-data mode.
- Offline reads.
- Limited offline writes.
- Guest links (email-less access).
- Localization infrastructure.

### Gate 5 — Hardening

- Security review, query budgets, accessibility, mobile QA.
- Docs, permissions matrix, API contracts, migration/rollback guide.
- Enable flags in staging, then production.

## Verification

Run before every gate merge:

```powershell
npx tsc --noEmit
npm run build
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py test
```

Postgres parity in CI. Manual QA: workspace creation/membership, private vs
workspace visibility, label create/assign/filter, assignee assign/filter, export
and re-import, mobile drawer, keyboard access, and no cross-workspace leaks.

## Deadline scope statement

The deadline slice is intentionally narrow: **workspaces, labels, assignees,
filters, export/import v2, tests**. Comments, notifications, templates, calendar,
transfer, offline, guest links, and localization are documented and scaffolded,
not shipped half-finished. This is the honest way to meet a few-hour deadline
without breaking the app.
