# Step 7: Administrator Guide

## Initial Super Administrator Access
1. Set `SUPER_ADMIN_EMAIL` in Apps Script Script Properties before running `setupGovtMatch()`.
2. Navigate to `/admin/login.html` and sign in with that Google account.
3. No admin email or password is ever stored in frontend files.

## Publishing Your First Recruitment Notification
1. Go to **Organisations** (`/admin/organisations.html`) and add the recruiting organisation (e.g., SSC, UPSC, ISRO, KPSC).
2. Go to **Add Notification** (`/admin/add-notification.html`).
3. Fill Steps 1–3 (organisation, advertisement number, official source URL, application URL, PDF URL or Drive upload).
4. Add one or more individual **Job Posts** (Steps 4–8), setting exact age cut-off dates, category relaxations, accepted degrees/specialisations, and minimum experience.
5. Use **Step 9: Live Eligibility Preview** to test sample profiles against the deterministic engine.
6. Save as **Draft** or **Publish**. Publishing validates mandatory fields, exposes posts publicly, queues matching alerts for subscribed users, and writes an entry to `AuditLogs`.
7. To add additional admins later, use **Administrators** (`/admin/administrators.html`, Super Admin only).
