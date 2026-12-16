# Step 6: Automated Email Notification System Setup

## Default Provider: Google Apps Script `MailApp`
Out of the box, `Code.gs` uses `MailApp.sendEmail()` requiring zero external paid services.
- Check daily quota via `GET /api/health` (authenticated/admin) or `MailApp.getRemainingDailyQuota()` in Apps Script.
- Consumer Gmail accounts typically allow ~100 emails/day; Google Workspace accounts allow up to ~1,500 emails/day.
- `processEmailQueue()` reserves `email_quota_reserve` (default 15) slots for priority-1 transactional emails (such as payment confirmations) and defers non-critical digests if quota is low without discarding queued items.

## Scheduled Triggers Created by `setupGovtMatch()`
- `processEmailQueue`: every 15 minutes
- `generateDailyJobDigests`: daily 7 AM IST
- `generateWeeklyJobDigests`: Mondays 8 AM IST
- `generateDeadlineReminders`: daily 8 AM IST (7, 3, and 1 day before closing for saved/tracked jobs)
- `processMembershipExpirations`: daily 1 AM IST
- `generateMembershipRenewalReminders`: daily 9 AM IST (7 days before expiry)
- `cleanupExpiredSessions`: daily 2 AM IST
- `cleanupExpiredRequestNonces`: every 6 hours
- `reconcilePendingPayments`: every 1 hour

## Switching to Brevo or Resend Later
Update Apps Script Script Properties without modifying code:
- `EMAIL_PROVIDER`: `brevo` or `resend`
- `EMAIL_PROVIDER_API_KEY`: Your provider API key
- `SENDER_EMAIL`: Verified domain sender (e.g. `noreply@govtmatch.ceeras.in`)
