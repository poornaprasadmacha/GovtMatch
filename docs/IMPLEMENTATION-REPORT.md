# GovtMatch infrastructure implementation report

## Status

The CockroachDB adapter, migration tools, notification services, file storage, preferences and admin controls are implemented in the workspace. Delivery starts paused. The existing Neon path remains available until a verified migration and an administrator-approved cutover. No production database, cloud account, billing plan or deployment was changed.

The working tree already contained substantial uncommitted changes, including overlapping files. Review the diff before committing. This report groups the infrastructure changes by responsibility. The [working tree inventory](WORKTREE-CHANGES.md) lists the combined changes.

## Implementation and files

| Area | Main files |
| --- | --- |
| Database | `functions/_shared/databaseClient.js`, `databaseSchema.js`, `relationalStore.js`, `database.js`, `neonDataStore.js`, `backend/cockroach/schema.sql`, `backend/cockroach/migrations/001-notification-infrastructure.sql`, `scripts/database-migration.mjs`, `scripts/export-cockroach-schema.mjs` |
| Authentication | `functions/_shared/clerkAuth.js`, `authMiddleware.js`, `clerkWebhook.js`, `functions/api/auth/clerk.js`, `functions/api/auth/google.js`, `functions/api/webhooks/clerk.js` |
| Notifications | `functions/_shared/notificationSchema.js`, `notificationPolicy.js`, `notificationEngine.js`, `notificationTargeting.js`, `notificationQueue.js`, `notificationProviders.js`, `notificationApi.js`, `notificationAdmin.js`, `functions/api/notifications/`, `functions/api/cron/notifications.js`, `functions/api/user/notification-preferences.js`, `functions/api/admin/notification-system.js` |
| Files | `functions/_shared/fileStorage.js`, `functions/api/files/`, `functions/api/admin/files.js`, `functions/api/admin/file-link.js`, `functions/api/admin/upload-pdf.js` |
| Interface | `public/assets/js/notification-preferences.js`, `notification-admin.js`, `push-notifications.js`, `public/firebase-messaging-sw.js`, `public/assets/js/boot.js`, `public/assets/js/auth.js`, `public/preferences.html`, `public/dashboard.html`, `public/admin/emails.html`, `public/service-worker.js`, `public/_headers` |
| Deployment and checks | `workers/notification-scheduler/`, `wrangler.toml`, `package.json`, `package-lock.json`, `eslint.config.js`, `tsconfig.check.json`, `scripts/build-cloudflare.mjs`, `scripts/check-notification-browser.mjs`, `tests/notification-*.test.js` |
| Documentation | `AGENTS.md`, `.env.example`, `.dev.vars.example`, `README.md`, `docs/INFRASTRUCTURE.md`, `docs/NOTIFICATIONS.md` |

Other existing API modules were adapted to the shared database layer. The legacy Neon integration and Resend path remain for the current deployment until cutover.

## Configuration

See `.env.example` for the full list and `docs/INFRASTRUCTURE.md` for setup. Configure `DATABASE_PROVIDER=cockroach` and `COCKROACH_DATABASE_URL` only in a validated staging environment first. An optional `COCKROACH_HYPERDRIVE` binding can pool upstream connections after a cost and compatibility review. `COCKROACH_CA_CERT` is optional when the default trust store is sufficient.

Clerk needs `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET` and `SESSION_SIGNING_SECRET`. Configure `CLERK_AUTHORIZED_PARTIES` for the exact allowed origins. FCM needs `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`, `FCM_WEB_API_KEY`, `FCM_AUTH_DOMAIN`, `FCM_SENDER_ID`, `FCM_APP_ID`, `FCM_VAPID_KEY` and `PUSH_TOKEN_ENCRYPTION_KEY`. SendPulse needs `SENDPULSE_CLIENT_ID`, `SENDPULSE_CLIENT_SECRET` and `SENDPULSE_FROM_EMAIL`. Set `APP_URL`, `CRON_SECRET`, `NOTIFICATION_LINK_SECRET` and `FILE_SIGNING_SECRET`. The private R2 bucket uses the `FILES` binding. Existing Razorpay keys remain in place.

The local migration requires `NEON_SOURCE_URL`, `COCKROACH_DATABASE_URL` and `BACKUP_PASSPHRASE`. Never commit them. The scheduler Worker needs `GOVTMATCH_URL` and the matching `CRON_SECRET`. Mailrelay uses administrator-reviewed exports and requires no API key in this implementation.

## Migration results

A local rehearsal used synthetic data on CockroachDB to exercise the PostgreSQL-compatible backup and restore path. It verified 59 tables and 279 rows, including user and Clerk IDs, payment and subscription relationships, JSON data and more than 250 qualification rows. Record counts and order-independent checksums matched. This rehearsal did not connect to Neon or copy production data.

The encrypted application archive preserves table rows and checksums. Keep a separately tested native PostgreSQL backup for schema objects, grants and other database features. The tool stops for unsupported layouts and can leave a partially populated target after a failed restore. Start with a new empty target for each attempt. Follow the approval, write-freeze, validation and rollback procedure in `docs/INFRASTRUCTURE.md` before any production switch.

## Validation

| Check | Result |
| --- | --- |
| `npm test` | 94 passed, 1 local-database test skipped by default |
| Isolated CockroachDB integration and provider tests | 15 passed, including publication, targeting, digest review, unsubscribe, quota deferral, webhook revocation and storage |
| Browser checks | Passed at 320, 390 and 1440 px with simulated APIs and denied notification permission |
| `npm run lint` | 0 errors, 12 existing unused-variable warnings |
| `npm run typecheck` | Passed for the infrastructure modules covered by `tsconfig.check.json` |
| `npm run build` | Passed SQL snapshot check, CSS build, Pages compilation and scheduler dry run |

Provider calls and browser permission states were tested with mocks. Live Clerk sign-in and webhook delivery, FCM delivery, SendPulse sending, Mailrelay campaigns, R2 access, Cloudflare cron routing and Razorpay payments still require staging validation with your accounts.

## Remaining setup

1. Check service plans and billing terms. Create only resources you approve. A new Cockroach Continuum deployment may require paid usage after its trial.
2. Configure the service credentials, Clerk webhook and private R2 binding in the staging environment. Follow `docs/INFRASTRUCTURE.md`.
3. Rehearse the migration with a native backup and the encrypted application archive. Verify data, permissions, sign-in and payments in staging. Obtain explicit approval before changing production.
4. Deploy the scheduler separately after approval. Test a matching and nonmatching account, browser permissions, unsubscribe and provider failures. Configure Mailrelay suppressions and review a test campaign before confirming delivery.
5. Enable categories and resume delivery in the admin dashboard after the checks pass. Monitor actual provider usage and queue backlog.

## Limits and cost

FCM push is delivered through a bounded five-minute scheduler. Actual delivery time depends on backlog. The free Cloudflare CPU and request limits, Cockroach query costs and provider quotas need a realistic load test before a large rollout. Direct SQL connections are opened per query unless Hyperdrive is configured. The app tracks its own usage estimates and cannot measure all account-wide usage or billing. Use provider dashboards and spending controls.

Mailrelay sends require an administrator-reviewed campaign. Export reserves local quota but does not prove delivery. Previously downloaded files must be checked against current suppressions. Digest generation stops for review if a window contains more than 1,000 events. R2 validation checks file signatures and size without malware scanning. Ready files need a reviewed retention policy.

An incremental $0 is possible only when each service has an eligible free allowance and usage remains within it. Cockroach publishes an illustrative Standard example of approximately $203 per month for 2 vCPUs and 100 GB in AWS us-east-1. Cloudflare Workers Paid starts at $5 per month. Razorpay standard domestic payments generally incur 2% plus applicable GST. Actual costs vary. See the official pricing links and free allowances in `docs/INFRASTRUCTURE.md`. No paid plan was enabled.
