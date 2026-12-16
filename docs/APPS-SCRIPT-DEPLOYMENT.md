# Step 2: Deploying Google Apps Script as a Web App

1. In the Apps Script editor (after running `setupGovtMatch()`), click **Deploy → New deployment**.
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Configure:
   - **Description**: `GovtMatch Production Backend v1`
   - **Execute as**: **Me** (your spreadsheet owner account)
   - **Who has access**: **Anyone** (required so Cloudflare Workers/Pages Functions can call `doPost(e)` without a Google interactive login).
4. Click **Deploy** and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
5. Set this URL as the `APPS_SCRIPT_URL` secret in Cloudflare Pages.

## Security Model
Even though **Who has access** is set to **Anyone**, `doPost(e)` rejects every request unless it passes:
- `APPS_SCRIPT_SHARED_SECRET` HMAC-SHA256 signature verification (`timestamp.nonce.action.payloadJson`).
- Timestamp freshness within +/- 300 seconds.
- Replay check against `RequestNonces` sheet under `LockService`.
- Explicit action whitelist (`ACTION_HANDLERS`) and server-side administrator verification against `Admins` + `SUPER_ADMIN_EMAIL`.

## Updating Code Later
Whenever you edit `Code.gs`, go to **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy**. Updating an existing deployment keeps the same `/exec` URL.
