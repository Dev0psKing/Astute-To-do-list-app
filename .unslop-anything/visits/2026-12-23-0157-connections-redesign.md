# Connections page redesign (treat, per user-supplied mock)

Scope: templates/socialaccount/connections.html, new
static/css/connections.css, static/css/profile.css shell selectors
(widened to .connections-page). Direction given by the user's mock
image, so no Ask-first wait. Chart respected: flat brand tokens only
(blue banner is --column-todo/--prio-medium, as on Profile).

## Detector (after)
Exit 2 on the two touched files, both triaged and kept:
- tracked-caps-label: mock-explicit "THIRD-PARTY CONNECTIONS" kicker,
  same accepted pattern as Notifications.
- status-dot: the radio ::after dot is the selected state, always
  paired with the Connected pill text and row highlight. Real status.

## Wiring
record before edits; --check exit 0 after edits. allauth form kept
intact: same POST, field name `account`, radio ids, csrf, provider
login URL generation (including the openid branch).

## Verified
- Playwright with temporarily seeded Google+GitHub accounts and
  GitHub/Microsoft SocialApps (local DB only, deleted after):
  desktop matches mock (hero, connected rows with brand marks and
  Connected pills, Connect buttons for GitHub/Google/Microsoft,
  security banner); mobile connected rows, stacked provider buttons,
  and banner verified with no horizontal overflow.
- Real disconnect flow through the new UI: select GitHub row ->
  Disconnect removed only GitHub; disconnecting the last account
  showed the empty state.
- tasks.tests.GoogleSocialAuthTests: 9 tests OK. manage.py check clean.
- Not checked: dark theme (settings shell is fixed navy/cream by
  design), screen-reader pass, real OAuth round-trips.

## Deviations from mock
- Mock shows a per-row Disconnect button. allauth's form is one radio
  group plus a single submit, so rows keep the radio (styled) and one
  Disconnect button in the card footer (renamed from Remove). A
  per-row submit could remove the wrong account if the radio and the
  button disagree.
- Mock sidebar lists both "Connections" and "Third-party accounts";
  the shared settings shell keeps its single Connections item.
- Provider buttons render only for providers allauth reports as
  configured (get_providers). Locally that was Google only until
  temporary apps were seeded for the capture; no dead buttons added.
- "Learn more" links to Security & 2FA (mfa_index), the closest
  existing page; the mock gives no destination.
