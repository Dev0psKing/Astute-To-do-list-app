# Astute plans: Standard vs Pro

Status: draft product plan for implementation. Pro and AI features are planned
or in progress unless a row says they are available now. Prices are in USD.

## Pricing snapshot

| Plan | Price | Notes |
| --- | --- | --- |
| Standard | Free | Core task management, sharing and security for personal use and small boards. |
| Pro | $5 / month or $48 / year | Annual billing gives two months free. Includes a 14-day trial. |
| Support Astute | One-time donation | Optional "Buy me a coffee" tip shown on both plans. Does not unlock Pro and does not change the plan. |
| Team (future) | Per seat | Workspace-owned billing, central admin, SSO/SAML and shared policy controls. |

The donation page and Pro checkout must use hosted payment pages from the
provider. Card data never touches the Django app, and donation links must not
include user identifiers or email addresses.

## Plan rules

- Plan limits and retention apply to the plan at the time of the action. Items
  already in Trash keep the `purge_after` promised when they were deleted, even
  if the owner later downgrades or cancels.
- Content inside a shared board follows the board owner's plan, not the plan of
  an editor or viewer who happens to be a Standard user.
- Existing data is grandfathered. Users over a new limit can read, edit and
  delete what they already have, but cannot create more until they free space
  or upgrade.
- History retention before deploy must not purge data immediately. Backfill a
  grace period so existing trash and activity rows survive long enough for
  users to see the new rules.
- Security and privacy are never paid features: email verification, two-factor
  authentication, new-device alerts, export, permanent deletion and account
  deletion stay free on every plan.
- Archived boards are not the same as Trash. Auto-purge only applies to
  explicitly trashed cards and lists, not to archived boards.
- Feature flags: comments, notifications, audit, templates, calendar, transfer,
  guest links, offline, low-data and i18n are gated by `FEATURE_*` flags for
  release control. Decide which flags are on for Standard and which are
  Pro-only before launch.

## Feature availability

### 1. Core productivity

| Feature | Standard | Pro | Status |
| --- | --- | --- | --- |
| Boards, lists, cards and subtasks | Yes, up to 10 boards | Yes, unlimited | Built, needs limit gate |
| Quick add, drag and keyboard moves | Yes | Yes | Built |
| Priorities, due dates, notes and labels | Yes | Yes | Built |
| Recurring tasks | Yes | Yes | Built |
| Search and command palette | Yes | Yes | Built |
| Themes and accessibility options | Yes | Yes | Built |
| Languages (EN, FR, ES, PT, SW) | Yes | Yes | Built (flag) |
| Installable PWA and offline task workspace | Yes | Yes | Built (flag); saved-device access only |
| Low-data mode | Yes | Yes | Built (flag) |
| Calendar agenda view | Yes | Yes | Built (flag) |
| Deadline reminders and email digest | Yes | Yes | Built |
| Custom reminder timing and multiple reminders per card | No | Yes | New |
| Trash restore | 14 days | 30, 60, 90 or 180 days (user choice) | Restore built, auto-purge and setting new |
| Delete forever and Empty trash | Yes | Yes | Built, always free; archived boards are excluded |

### 2. Collaboration

| Feature | Standard | Pro | Status |
| --- | --- | --- | --- |
| Board sharing (editor or viewer) | Up to 3 collaborators per board | Unlimited | Built, needs limit gate |
| Email invitations | Within the collaborator limit | Unlimited | Built, needs limit gate |
| Single-list shares | Up to 3 active | Unlimited | Built, needs limit gate |
| Comments and @mentions | Yes | Yes | Built (flag) |
| In-app and email notifications | Yes | Yes | Built (flag) |
| Workspaces | 1 personal workspace | Unlimited | Built, needs limit gate |
| Workspace members and roles (owner, admin, member) | No | Unlimited | Built, needs gate |
| Guest links (viewer) | Up to 2 active per board | Unlimited | Built (flag), needs gate |
| Guest links (editor) | No | Yes | Built, needs gate |
| Guest-link password protection | No | Yes | Built, needs gate |
| Guest-link custom expiry | No | Yes | Built, needs gate |
| Ownership transfer | No | Yes | Built (flag), needs gate |

### 3. History, data and insights

| Feature | Standard | Pro | Status |
| --- | --- | --- | --- |
| Export and import JSON | Yes | Yes | Built |
| Activity and audit log | 30 days | 1 year | Built, retention limit new |
| Audit log filtering and export | No | Yes | New |
| Personal productivity insights (completion trends, overdue stats) | No | Yes | New |
| Saved filters and views | No | Yes | New |
| Bulk actions and multi-select | No | Yes | New |
| Board templates | 3 saved plus system templates | Unlimited saved | Built (flag), needs gate |
| File attachments and extra storage | No | Yes, for example 5 GB | Planned |
| Version history and restore older board state | No | Yes | Future |

### 4. AI (Pro)

All AI features are Pro-only. They are opt-in per action, send only the content
needed for that request to the AI provider, and user content is not used to
train models. Users can turn AI features off from account settings.

| Feature | Standard | Pro | Status |
| --- | --- | --- | --- |
| AI card breakdown: turn a card into subtasks and steps | No | Yes | New |
| AI daily plan: prioritisation suggestions from due dates, priorities and overdue cards | No | Yes | New |
| AI quick capture: natural-language card entry (for example "pay rent Friday 5pm P1") | No | Yes | New |
| AI board and list summaries, including a weekly review digest | No | Yes | New |
| AI writing assist in notes and comments (summarise, shorten, improve) | No | Yes | New |
| Ask your boards: natural-language search and answers across boards the user can access | No | Yes | New |
| AI usage allowance | No | Fair-use monthly allowance | New |
| AI settings: enable or disable AI and review what is sent | No | Yes (on by default only after explicit consent) | New |

AI implementation notes:

- Never send data the user cannot already access. Ask-your-boards must apply
  the same permission checks as the normal board and search APIs.
- Keep prompts free of emails, guest tokens, passwords and payment details;
  redact or omit personal data that is not needed for the task.
- Use a server-side provider key stored in environment variables, with request
  rate limits and per-user monthly quotas. Do not expose keys to the browser.
- Label AI output as a suggestion before it edits cards or sends anything. Any
  AI action that changes boards, invites people or sends email needs an
  explicit user confirmation.
- Log AI usage without storing prompt or response bodies longer than needed
  for abuse prevention.

### 5. Integrations and advanced

| Feature | Standard | Pro | Status |
| --- | --- | --- | --- |
| Import from Trello, Todoist or Notion | No | Yes | New |
| Calendar sync (Google, Outlook) | No | Yes | New |
| API tokens and webhooks | No | Yes | New |
| Custom domain and branding for guest links | No | Yes | Future |
| Priority email support | No | Yes | New |
| Early access to new features | No | Yes | Policy |

### 6. Security and account

| Feature | Standard | Pro | Status |
| --- | --- | --- | --- |
| Email verification and password reset | Yes | Yes | Built |
| Two-factor authentication (authenticator app and recovery codes) | Yes | Yes | Built |
| Social sign-in (Google, Microsoft, GitHub) | Yes | Yes | Built |
| New-device login alerts | Yes | Yes | Built |
| Profile, avatar, display name and email management | Yes | Yes | Built |
| Account deletion | Yes | Yes | Built in Profile settings; deletes owned boards and workspaces |
| Device and session list with remote sign-out | No | Yes | New |
| Workspace-enforced 2FA | No | Yes | New, later |
| SSO and SAML | No | No | Team tier later |

## Always free

- Export your own data
- Delete forever and Empty trash
- Account deletion
- 2FA, email verification and login alerts
- Basic trash restore (14 days)
- Core tasks, reminders, search, offline task workspace, themes and languages
- Reporting bugs and sending feedback

## Suggested launch order

1. Trash retention rules, `purge_after`, countdown UI, grace-period backfill
   and the purge cron.
2. Plan limits and feature gates for existing flags, with grandfathering.
3. AI card breakdown and AI writing assist behind a server-side provider key,
   per-user quotas and an AI consent setting.
4. AI daily plan and Ask your boards, reusing the permission checks from the
   normal search and board APIs.
5. Integrations and Team tier after demand is clear.

## Open decisions

- Final Standard limits for boards, collaborators, single-list shares and
  guest links.
- Whether AI runs on a single provider or with a provider fallback, and the
  monthly fair-use allowance.
- Whether "Support Astute" uses the Pro provider's one-time product or a
  separate donation platform that can pay out to the operator's country.
- Exact backup retention after permanent deletion, to be stated in the privacy
  policy.
