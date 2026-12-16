# Performance, Limitations & Future Database Migration Plan

## Current Scale & Known Google Sheets / Apps Script Limits
- Google Sheets + Apps Script is well suited for launch scale (hundreds to low thousands of users and dozens/hundreds of active notifications).
- **Apps Script Execution Quota**: Individual script executions are capped at 6 minutes (`processEmailQueue()` enforces a 4.5-minute `MAX_EXECUTION_MS` safety exit).
- **MailApp Daily Quota**: Consumer Gmail accounts allow ~100 recipients/day; Google Workspace accounts allow ~1,500/day. Configure `EMAIL_PROVIDER=brevo` or `resend` in Script Properties when volume grows.
- **Public Caching**: `GET /api/jobs` sets `Cache-Control: public, max-age=120` for unauthenticated traffic while private profile/dashboard routes strictly enforce `private, no-store`.

## Migration Path to Cloudflare D1 or PostgreSQL
Because all database operations are isolated behind `callAppsScript(env, action, payload, actor)` in `functions/_shared/appsScriptClient.js` and the eligibility engine in `functions/_shared/eligibility.js` is pure JavaScript:
1. Provision Cloudflare D1 (SQLite) or external PostgreSQL (Hyperdrive).
2. Create equivalent tables matching `docs/DATABASE-SCHEMA.md` (already normalized with UUID keys).
3. Replace or route `callAppsScript(...)` in `functions/_shared/appsScriptClient.js` to a `d1Client.js` adapter mapping the exact same action names (`listPublicJobs`, `getUserFullProfile`, `activatePaymentAndSubscription`, etc.).
4. Export existing Google Sheets tabs as CSV and import into D1/PostgreSQL with zero frontend or eligibility-engine changes.
