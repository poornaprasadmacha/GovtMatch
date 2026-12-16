# GovtMatch by CEERAS — Google Apps Script Backend

## Files
- `Code.gs` — Consolidated paste-ready Google Apps Script backend containing database setup (`setupGovtMatch()`), HMAC-signed API handlers, deterministic triggers, email automation, and audit logging.
- `appsscript.json` — Minimal OAuth scope manifest (`Asia/Kolkata`, `V8` runtime).

## Quick Setup
1. Create a blank Google Spreadsheet.
2. Open **Extensions → Apps Script**.
3. Copy the full contents of `Code.gs` into `Code.gs`.
4. Open **Project Settings → Script Properties** and add:
   - `APPS_SCRIPT_SHARED_SECRET` (strong random 64-char hex string matching Cloudflare)
   - `SUPER_ADMIN_EMAIL` (your Google account email for initial Super Admin access)
   - `APP_URL` (`https://govtmatch.ceeras.in`)
   - `TIMEZONE` (`Asia/Kolkata`)
   - `EMAIL_PROVIDER` (`mailapp`, or `brevo` / `resend`)
   - `SENDER_EMAIL` (`noreply@govtmatch.ceeras.in`)
5. Run `setupGovtMatch()` from the editor toolbar and approve permissions.
6. Click **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone** (protected by HMAC-SHA256 + timestamp + nonce replay guard)
7. Copy the `/exec` Web App URL into Cloudflare's `APPS_SCRIPT_URL` secret.

See `docs/GOOGLE-SHEETS-SETUP.md` and `docs/APPS-SCRIPT-DEPLOYMENT.md` for full step-by-step instructions.
