# Step 7: Administrator Guide

## Initial Super Administrator Access
1. Set `SUPER_ADMIN_EMAIL` in the Cloudflare Pages environment and configure the sign-in provider described in [Neon, Clerk, Google Sign-In, Resend, and Cloudflare setup](NEON-CLERK-RESEND-SETUP.md).
2. Sign in with that account, then open the administrator dashboard.
3. Admin access is checked on the server. Admin email addresses and credentials must not be placed in frontend files.

## Publishing Your First Recruitment Notification
1. Go to **Organisations** (`/admin/organisations.html`) and add the recruiting organisation (e.g., SSC, UPSC, ISRO, KPSC).
2. Go to **Add Notification** (`/admin/add-notification.html`).
3. Fill Steps 1–3 (organisation, advertisement number, official source URL, application URL, PDF URL or Drive upload).
4. Add one or more individual **Job Posts** (Steps 4–8), setting exact age cut-off dates, category relaxations, accepted degrees/specialisations, and minimum experience.
5. Use **Step 9: Live Eligibility Preview** to test sample profiles against the deterministic engine.
6. Save as **Draft** or **Publish**. Publishing validates mandatory fields, exposes posts publicly, queues matching alerts for subscribed users, and writes an entry to `AuditLogs`.
7. To add additional admins later, use **Administrators** (`/admin/administrators.html`, Super Admin only).

## Score & Rank Analyzer
1. Open **Exam Analytics** (`/admin/exam-analytics.html`).
2. Configure the recruitment cycle, disciplines, shifts, sections, marking scheme, and answer-key version. Different disciplines can use separate schemes and keys.
3. Approve an installed parser only after reviewing its provider terms and validating a permitted response sheet. Enter exact provider hosts and narrow path prefixes; do not enable login, CAPTCHA, OTP, or cookie-gated fetching.
4. Use a new version label when correcting answer-key contents. An unchanged provisional key can be promoted to final; candidate notices are queued for active, opted-in subscriptions when the exam is published.
5. Publish only after confirming question counts, score calculations, and answer-key source details. See [Score & Rank Analyzer setup](EXAM-ANALYZER-SETUP.md) for environment values and remaining provider checks.
