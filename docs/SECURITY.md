# Security Architecture

- Browser requests use same-origin Cloudflare Pages Functions. The database is Neon PostgreSQL; credentials stay in server environment secrets.
- Authentication and session checks run on the server. State-changing requests use the application's origin and CSRF checks, and admin APIs require server-side administrator authorization.
- SQL queries use parameters. User-owned exam results require the account owner or a secret guest access token; private responses use `private, no-store` and `noindex` headers.
- Response-sheet retrieval requires HTTPS, an exact administrator-approved hostname and path, approved redirects, HTML content, a size cap, timeout, and rate limit. External HTML is converted to text and is never rendered in the application. The app does not request passwords, OTPs, CAPTCHA solutions, or session cookies.
- Candidate IDs are used only to produce a keyed HMAC fingerprint for opted-in duplicate prevention. Raw IDs, response URLs, and fetched HTML are not stored in result records or analytics.
- Ranking participation is opt-in and can be withdrawn. Answer-key email updates use a separate subscription and the account's email preference.
- Payment orders and webhooks retain their Razorpay signature verification. Email delivery uses the existing queued Resend integration.
- Content Security Policy and other response headers are configured in `public/_headers`.

Review provider terms and the approved hostname/path before enabling automated access to a real response-sheet service. Do not enable an unreviewed provider.
