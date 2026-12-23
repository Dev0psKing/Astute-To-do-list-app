# Notifications page redesign (treat, per user-supplied mock)

Scope: tasks/templates/tasks/notification_settings.html, new
static/css/notifications.css, static/css/profile.css shell selectors
(widened to .notifications-page), tasks/views.py reset handling.
Direction was given by the user's mock image, so no Ask-first wait.
Chart respected: flat brand tokens only, no gradients, no external palette.

## Detector (after)
Exit 2 on the two touched files. One triaged hit, accepted:
- tracked-caps-label notifications.css kicker: mock-explicit "NOTIFICATIONS"
  label, same pattern as the existing SETTINGS sidebar heading. Accepted.
An em-dash hit in the copied Pro note was fixed in the new copy (period).
Pre-existing hits elsewhere (tracked caps, pulses in profile.css) unchanged.

## Wiring
record before edits; --check exit 0 after edits. All form fields and ids
kept; timing inputs are now hand-rendered with the same ids/names so
hints and errors link via aria-describedby.

## Verified
- Full tasks.tests + tasks.tests_gates: 134 tests OK. Targeted
  notification-settings tests re-run after final copy edit: OK.
- Playwright (desktop 1440, mobile 390): save persists toggle + lead days,
  invalid lead days shows linked error with aria-invalid, Reset to
  defaults restores all-on / 1 day / UTC, keyboard Space toggles a switch.
- Screenshots checked top and scrolled bottom on both viewports: hero,
  switch rows, timing card, and footer match the mock layout; no
  horizontal overflow. Not checked: dark theme (settings shell is
  fixed navy/cream by design, as on Profile/Email), screen-reader pass.

## Deviations from mock
- Mock rows with no backend field (Board invitations, Activity updates,
  Product news, in-app badge/recent activity) were not faked. The five
  real email toggles keep their existing names, and Reminder timing
  (lead days, timezone) is the second card where the mock shows in-app
  notifications.
- Footer says "Your choices apply after you save" with a real Save button
  instead of the mock's "Changes save automatically", because the form
  saves on submit. Reset to defaults is real and implemented in the view.
- Title pill from the mock was skipped to keep the shared settings shell
  identical across pages.
