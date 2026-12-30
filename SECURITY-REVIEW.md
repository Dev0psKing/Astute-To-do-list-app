# Security review

## Scope and limits

This code-level review covered authentication and email identity, rate limiting,
guest links, browser caching, import attribution, and deployment settings in
preparation for adding payments. It did not inspect the live deployment,
provider dashboards, secrets, proxy configuration, or production logs. No
payment checkout, webhook, or entitlement implementation is present to review.

## Findings and disposition

| Severity | Finding | Disposition |
|---|---|---|
| High | The legacy email migration marked account email addresses verified without proof of mailbox ownership. | Fixed: migration `0019_verify_legacy_email_addresses` is now a no-op, and migration `0020_reverify_primary_email_addresses` clears verification on every currently verified primary email address. Existing users must confirm their primary addresses again. |
| High | Unverified addresses could be used for identity matching, and social login could auto-connect accounts by email. | Fixed: account email verification is mandatory; social sign-in requires a verified provider address or confirmation and does not auto-connect by email. |
| Medium | Rate-limit keys trusted client-supplied `X-Forwarded-For` values. | Fixed: throttling uses the request peer address (`REMOTE_ADDR`), not an untrusted forwarded header. Users behind a shared proxy may share a rate-limit bucket unless the edge is configured appropriately. |
| Medium | Guest-link responses exposed email addresses as display-name fallbacks. | Fixed: guest payloads omit email and no longer use it as a displayed name. |
| Medium | The service worker could persist API responses containing authenticated data. | Fixed: API requests bypass CacheStorage and the cache version was bumped so older caches are removed on activation. |
| Medium | Imported card/subtask data could carry creator attribution supplied by the import payload. | Fixed: imported records are attributed to the importing user. |
| Medium | Production settings could silently fall back to Django's console email backend, leaving verification/reset messages undelivered or potentially visible in logs. | Fixed: settings fail at startup when `DEBUG=False` and the selected backend is the console backend. Production must configure a deliverable backend. |
| Medium, policy-dependent | Avatar retrieval by user ID may make another user's avatar visible. The review did not establish whether avatars are intended to be public. | Open policy check: decide whether avatars are public or owner-only, then enforce and test that policy. |
| Low, defense-in-depth | No Content Security Policy was identified. The review did not demonstrate an injection path that makes this an exploitable vulnerability. | Open hardening recommendation: define and deploy a CSP after checking the app's required scripts, styles, and external resources. |

The review did not demonstrate a CSRF bypass in the guest-link endpoints or
practical token enumeration. Export behavior had no confirmed exploitable
finding in this review; import attribution is covered above.

## Verification performed

- `python manage.py test tasks.tests tasks.tests_gates tasks.tests_community tasks.tests_avatars` - 175 tests passed.
- `python manage.py check` - passed.
- `python manage.py makemigrations --check --dry-run` - no model changes detected.
- Production settings were checked with `DEBUG=False` and no email provider; startup failed closed as intended.
- `git diff --check` - passed.

## Before accepting payments

This review is not approval for live payments. Before launch, implement and
review server-validated entitlements, signed and idempotent webhooks,
server-side price and ownership validation, cancellation/refund transitions,
and sandbox tests for retries and failures. Also confirm in the deployment
environment that migrations have run, email delivery is configured, proxy
peer-IP behavior is correct, and application logs cannot expose sensitive
email links or tokens.
