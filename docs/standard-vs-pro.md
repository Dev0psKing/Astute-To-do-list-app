# Astute plans: Standard vs Pro

Status: Standard quotas, Pro entitlements and retention rules are enforced.
Staff assign Pro in Django admin until hosted checkout is implemented. Other
Pro and AI features remain planned or in progress unless a row says otherwise.
Prices are in USD.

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
- Feature flags control release availability, not plan entitlement. The
  `FEATURE_*` flags currently default on in every environment and can be
  disabled per deployment; plan limits and Pro gates still apply when enabled.

## Feature availability

### 1. Core productivity

| Feature | Standard | Pro | Status |
| --- | --- | --- | --- |
| Boards, lists, cards and subtasks | Yes, up to 10 boards | Yes, unlimited | Built, quota enforced |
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
| Trash restore | 14 days | 30, 60, 90 or 180 days (user choice) | Built, expiry shown and scheduled purge |
| Delete forever and Empty trash | Yes | Yes | Built, always free; archived boards are excluded |

### 2. Collaboration

| Feature | Standard | Pro | Status |
| --- | --- | --- | --- |
| Board sharing (editor or viewer) | Up to 3 collaborators per board | Unlimited | Built, quota enforced on invite and acceptance |
| Email invitations | Within the collaborator limit | Unlimited | Built, quota enforced |
| Single-list shares | Up to 3 active | Unlimited | Built, quota enforced on share and acceptance |
| Comments and @mentions | Yes | Yes | Built (flag) |
| In-app and email notifications | Yes | Yes | Built (flag) |
| Workspaces | 1 personal workspace | Unlimited | Built, quota enforced on create and import |
| Workspace members and roles (owner, admin, member) | No | Unlimited | Built, Pro-gated by workspace owner's plan |
| Guest links (viewer) | Up to 2 active per board | Unlimited | Built (flag), quota enforced |
| Guest links (editor) | No | Yes | Built, Pro-gated |
| Guest-link password protection | No | Yes | Built, Pro-gated |
| Guest-link custom expiry | No | Yes | Built, Pro-gated |
| Ownership transfer | No | Yes | Built (flag), Pro-gated |

### 3. History, data and insights

| Feature | Standard | Pro | Status |
| --- | --- | --- | --- |
| Export and import JSON | Yes | Yes | Built |
| Activity and audit log | 30 days | 1 year | Built, expiry filtering and scheduled purge |
| Audit log filtering and export | No | Yes | New |
| Personal productivity insights (completion trends, overdue stats) | No | Yes | New |
| Saved filters and views | No | Yes | New |
| Bulk actions and multi-select | No | Yes | New |
| Board templates | 3 saved plus system templates | Unlimited saved | Built (flag), quota enforced |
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

1. Configure hosted checkout and connect successful payments to staff-managed
   plan entitlements.
2. AI card breakdown and AI writing assist behind a server-side provider key,
   per-user quotas and an AI consent setting.
3. AI daily plan and Ask your boards, reusing the permission checks from the
   normal search and board APIs.
4. Integrations and Team tier after demand is clear.

## Open decisions

- Whether AI runs on a single provider or with a provider fallback, and the
  monthly fair-use allowance.
- Whether "Support Astute" uses the Pro provider's one-time product or a
  separate donation platform that can pay out to the operator's country.
- Exact backup retention after permanent deletion, to be stated in the privacy
  policy.
