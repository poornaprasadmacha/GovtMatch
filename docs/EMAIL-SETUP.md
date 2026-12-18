# Email Notifications

GovtMatch stores notification jobs in the Neon `email_queue` table and sends them through Resend.

1. Verify the sender domain with Resend and configure its DNS records.
2. Add `RESEND_API_KEY`, `SENDER_EMAIL`, and `SUPPORT_EMAIL` to Cloudflare Pages environment secrets.
3. Set `CRON_SECRET` and configure a trusted scheduler to call `POST /api/cron/process-emails` with `Authorization: Bearer <CRON_SECRET>`.
4. Review failures and retry status in the admin email queue.

Answer-key update notices are queued for active subscriptions when an exam is published and a new answer-key version is created or a provisional key is promoted to final. Delivery also requires the candidate's account email preference to be enabled. Candidates can opt out from **My Exam Scores**.

Keep provider credentials out of the repository and local screenshots. Set corresponding development values only in the ignored `.dev.vars` file.
