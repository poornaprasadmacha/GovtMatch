# Security Architecture

1. **Zero Direct Browser-to-Apps-Script Access**: The browser talks strictly to same-origin Cloudflare Pages Functions (`/api/*`). `APPS_SCRIPT_URL` and `APPS_SCRIPT_SHARED_SECRET` stay exclusively in server environment secrets.
2. **Signed Server-to-Server Envelope**: Cloudflare signs `timestamp.nonce.action.payloadJson` with HMAC-SHA256. Apps Script validates the signature in constant time, enforces a +/- 300s timestamp window, and checks `RequestNonces` under `LockService` to block replay attacks.
3. **Cryptographic Google ID Token Verification**: `verifyGoogleIdToken()` fetches Google's JWKS and verifies RS256 signatures, `iss`, `aud`, `exp`, `sub`, and `email_verified`.
4. **HttpOnly Sessions & CSRF Protection**: Sessions use HMAC-signed `HttpOnly`, `SameSite=Lax` cookies backed by `Sessions` sheet revocation checks. State-changing requests require matching `Origin` and `X-CSRF-Token` double-submit validation.
5. **Spreadsheet Formula Injection Protection**: Both Cloudflare and Apps Script sanitize strings starting with `=`, `+`, `-`, `@`, or `\t` by prefixing `'`.
6. **Payment Integrity**: Order amounts are loaded exclusively from `Plans` (`4900` paise). Membership activates only after signature verification + direct Razorpay payment capture check (`status === 'captured'`) or raw-body signed webhook.
7. **Server-Side RBAC**: Admin routes require `admin_role` verified against `Admins` + `SUPER_ADMIN_EMAIL` Script Property on both Cloudflare and Apps Script.
8. **Strict CSP & Security Headers**: Configured in `public/_headers` with `noindex` on private/admin pages.
