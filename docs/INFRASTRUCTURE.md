# Infrastructure and deployment

Use [Neon setup](NEON-SETUP.md) for a new PostgreSQL deployment. This guide also covers notification services and the retained CockroachDB migration tools. Nothing in the application creates cloud accounts, changes plans or enables paid services.

## Cost and plan checks

Prices and allowances can change. Check the linked official pages and the limits shown in your account before creating resources. Budget alerts generally do not stop spending.

| Service | Planning allowance and caveats | Official information |
| --- | --- | --- |
| CockroachDB | The old Basic allowance was 50 million RUs and 10 GiB per month for qualifying existing deployments during their current term. New deployments from 15 September 2026 use Continuum pricing with a 30-day credit trial. A permanent free tier for a new deployment is not guaranteed. Stop here if a zero-cost plan is unavailable. | [Current pricing](https://www.cockroachlabs.com/pricing/) · [Legacy pricing](https://www.cockroachlabs.com/cockroachdb/pricing/) |
| Clerk | Hobby lists 50,000 monthly retained users per app and a fixed seven-day Clerk session lifetime. GovtMatch also issues its own revocable database-backed session. | [Clerk plans](https://clerk.com/pricing) |
| Firebase Cloud Messaging | FCM has no direct message charge. Browser support, project quotas and other Firebase products have separate constraints. | [Firebase pricing](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) · [FCM quotas](https://firebase.google.com/docs/cloud-messaging/throttling-and-quotas) |
| SendPulse | Target up to 12,000 transactional emails per month, 400 per day and 50 per hour. Sender verification and account approval may apply. | [Pricing](https://sendpulse.com/pricing/smtp) · [SMTP limits](https://sendpulse.com/knowledge-base/smtp/limits) |
| Mailrelay | Free lists 80,000 email credits per month and 20,000 stored contacts. Messages over 100 kB consume additional credits. New accounts may have a 500-per-day review limit. Transactional sending is a separate product. | [Pricing](https://mailrelay.com/en/pricing/) · [Help centre](https://help.mailrelay.com/) |
| Cloudflare R2 | Standard storage includes 10 GB-month, 1 million Class A and 10 million Class B operations monthly. Other storage classes and usage above the allowance can incur charges. | [R2 pricing](https://developers.cloudflare.com/r2/pricing/) |
| Cloudflare Pages and Workers | Free request and CPU limits apply to Functions and Workers. The scheduler consumes requests and database work even when traffic is low. | [Pages Functions limits](https://developers.cloudflare.com/pages/platform/limits/) · [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Razorpay | Existing payment integration remains. Live transactions have provider fees and applicable taxes. | [Razorpay pricing](https://razorpay.com/pricing/) |

No billing plan is upgraded by this project. Application counters cover operations made through the new code and locally reserved email capacity. They cannot see usage by other applications, all provider retries, account billing changes or actual Cockroach request units. Check the provider dashboards and enable available usage alerts. Cockroach RU and account-wide R2 metrics require the provider dashboard or a separately authorised metrics integration.

## Cost estimates

If every service has an eligible free allowance and usage stays within it, the incremental service charge can be $0. A newly created Cockroach Continuum deployment has a trial credit and usage-based pricing. Its public Standard example is approximately $203 per month for 2 vCPUs and 100 GB in AWS us-east-1. Actual cost depends on configuration, region and usage. Check the estimate before creating a deployment.

Cloudflare Workers Free includes 100,000 requests per day and 10 ms CPU per invocation. Pages Functions share these limits. The scheduler makes up to 20 Pages calls per five-minute run, or 5,760 per day at its configured maximum. A paid Workers plan starts at $5 per month. R2 charges for usage above its allowance, with Standard storage rates changing for new subscriptions on 1 January 2027. See the pricing pages for current rates. Razorpay generally charges 2% plus applicable GST on successful standard domestic transactions. Check your account's actual terms. No paid service has been enabled here.

## Services

1. Create or select a CockroachDB deployment only after checking its plan. Use the SQL connection string with TLS. Keep a separate empty target for rehearsal. Supply COCKROACH_DATABASE_URL locally for migration and as a Pages secret only when staging. An optional Cloudflare Hyperdrive binding named COCKROACH_HYPERDRIVE can provide upstream pooling after its own cost and compatibility review. Direct connections are opened and closed per query. See [CockroachDB connection guidance](https://www.cockroachlabs.com/docs/stable/connect-to-the-database) and [Hyperdrive](https://developers.cloudflare.com/hyperdrive/).
2. Keep the existing Clerk application and user IDs. Configure the production domain, permitted sign-in methods and authorised origins. Set CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY and SESSION_SIGNING_SECRET. CLERK_AUTHORIZED_PARTIES is an optional comma-separated list of exact origins. Include localhost only for development. Configure a Clerk webhook at /api/webhooks/clerk for session.ended, session.removed, session.revoked, user.deleted, user.banned, user.locked and user.updated, then set CLERK_WEBHOOK_SIGNING_SECRET. Monitor delivery failures in Clerk. The webhook revokes matching local sessions and blocks deleted or banned accounts. Existing sessions without a Clerk session ID are revoked together for that user when a session event arrives. New sign-ins also check the live Clerk session. Webhook delivery is asynchronous, so test revocation before launch. See [Clerk deployment](https://clerk.com/docs/deployments/overview) and [webhooks](https://clerk.com/docs/guides/development/webhooks/overview).
3. Create a Firebase project and web app. Enable the FCM HTTP v1 API and create a narrowly scoped service account with message-sending permission. Generate a web push VAPID key in Firebase settings. Put the web app values and service account credentials in the variables listed in .env.example. Preserve line breaks in the private key or use literal backslash-n sequences. See [FCM web setup](https://firebase.google.com/docs/cloud-messaging/js/client) and [HTTP v1 authorisation](https://firebase.google.com/docs/cloud-messaging/auth-server).
4. Verify a sender domain in SendPulse, configure its DNS records and obtain API client credentials. Set SENDPULSE_CLIENT_ID, SENDPULSE_CLIENT_SECRET and SENDPULSE_FROM_EMAIL. Clerk handles authentication mail. See [SendPulse API](https://sendpulse.com/integrations/api).
5. Create a Mailrelay account, verify the sender domain and configure SPF, DKIM and DMARC with your DNS provider. Set the actual renewal day and review status in the admin dashboard. Digests use the reviewed export workflow in NOTIFICATIONS.md. No Mailrelay transactional API or unattended personalised sending is assumed.
6. Create a Standard R2 bucket if the cost terms are acceptable. Bind it to the Pages project as FILES in Settings → Bindings. Keep the bucket private and do not enable a public bucket URL. Public files are served through the application. See [R2 bindings](https://developers.cloudflare.com/pages/functions/bindings/#r2-buckets).
7. Generate independent high-entropy secrets for the session, exam analysis, cron, notification links and file signatures. PUSH_TOKEN_ENCRYPTION_KEY must be 32 random bytes encoded as 64 hex characters. Keep secrets in Cloudflare secret settings. Firebase web configuration is public, the service account key is secret. Keep Razorpay in test mode until its live integration is separately approved.

## Backup and migration

Use a trusted machine and an encrypted disk. Never paste credentials into commands, tickets or source control. Set the source URL, target URL and BACKUP_PASSPHRASE in the process environment through your secret manager. The passphrase must be at least 16 characters. The source uses a PostgreSQL connection string from Neon, not its HTTP SQL endpoint. Keep a separate native full database backup, including schema and objects, using the provider's documented tools.

For a PostgreSQL custom-format backup, use a compatible PostgreSQL client on the encrypted disk. This archive contains sensitive data and is not encrypted by `pg_dump` itself. In a separate PowerShell session, use an unused output filename and the already configured source secret.

    $source = [Uri]$env:NEON_SOURCE_URL
    $credentials = $source.UserInfo -split ':', 2
    $env:PGHOST = $source.DnsSafeHost
    $env:PGPORT = if ($source.Port -gt 0) { [string]$source.Port } else { '5432' }
    $env:PGUSER = [Uri]::UnescapeDataString($credentials[0])
    $env:PGPASSWORD = [Uri]::UnescapeDataString($credentials[1])
    $env:PGDATABASE = [Uri]::UnescapeDataString($source.AbsolutePath.TrimStart('/'))
    $env:PGSSLMODE = 'verify-full'
    try {
      New-Item -ItemType Directory -Force .local | Out-Null
      pg_dump --format=custom --file=.local/neon-full.dump
      if ($LASTEXITCODE -ne 0) { throw 'Backup failed.' }
      pg_restore --list .local/neon-full.dump
      if ($LASTEXITCODE -ne 0) { throw 'Archive check failed.' }
    } finally {
      Remove-Item Env:PGHOST,Env:PGPORT,Env:PGUSER,Env:PGPASSWORD,Env:PGDATABASE,Env:PGSSLMODE
    }

Check the exit codes and rehearse restoring the native archive to a disposable PostgreSQL instance. Database-level dumps exclude cluster-wide roles and other globals. Export those separately where the provider permits. Review PostgreSQL-specific objects before moving them to CockroachDB.

1. Inspect source and target. Use a new, empty CockroachDB database. Check the target region, TLS trust, quotas and billing terms. Take a rehearsal backup while the source is live. The tool opens a read-only repeatable-read source transaction.

       npm run db:backup -- .local/rehearsal.gmdb

2. Restore only to the empty rehearsal target and verify the resulting rows.

       npm run db:restore -- .local/rehearsal.gmdb --confirm-empty-target
       npm run db:verify -- .local/rehearsal.gmdb

3. The encrypted archive includes application table rows and a manifest. The tool validates authentication before writes, compares source and target columns, restores in foreign-key order, then verifies row counts and order-independent checksums. It preserves IDs including Clerk IDs. It rejects tables without primary keys, non-public application tables and foreign-key cycles. It does not copy arbitrary functions, roles, grants, triggers or indexes. Review the native backup and source schema for these objects, extra columns, sequences and constraints. Add a reviewed migration for any unsupported objects. Verify application relationships and run the integration and acceptance checks on the rehearsal target.
4. Obtain administrator approval for the cutover window. Freeze source writes and take a fresh native backup and a new encrypted application backup. Restore the final archive into another new empty target and verify it. A failed restore can leave a partially populated target. Use a new empty database for a retry. The tool never deletes a target.
5. After validation and explicit approval, set DATABASE_PROVIDER=cockroach and COCKROACH_DATABASE_URL or the Hyperdrive binding in the intended Pages environment. Preserve the old Neon configuration for rollback. Deploy and verify sign-in, profile, saved jobs, payments and admin access. Do not resume writes until the checks pass. If writes have already reached CockroachDB, reconcile them before rolling back to Neon.
6. Remove the legacy Neon adapter and configuration only after a separate verified cutover and retention decision. The repository retains them for the existing deployment. Do not delete the source database as part of this procedure.

For a genuinely new empty database, use npm run db:init -- --confirm-empty-target. Do not run init against an existing database. The schema includes notification tables and starts with delivery paused.

The reviewed SQL snapshots are in backend/cockroach/schema.sql and backend/cockroach/migrations/001-notification-infrastructure.sql. The first is for an empty database. The second contains the additional tables and indexes for an already compatible CockroachDB schema. Inspect the target and take a backup before applying it. Regenerate snapshots with npm run build:db-schema and check them with npm run check:db-schema.

## Deploy

Run npm test, npm run lint, npm run typecheck and npm run build. The build bundles Pages Functions and dry-runs the scheduler Worker locally. Review all results. Use Node.js 20 or later.

Set Pages variables and secrets in the correct production or preview environment. Pages requires nodejs_compat, already present in wrangler.toml. Keep the current application domain and SEO routes. Deploy Pages using your existing Git integration. The scheduler is a separate Worker. Configure GOVTMATCH_URL as the HTTPS origin and set CRON_SECRET as a Worker secret matching the Pages secret. Deploy the Worker only after approval.

    npx wrangler secret put CRON_SECRET --config workers/notification-scheduler/wrangler.toml
    npx wrangler deploy --config workers/notification-scheduler/wrangler.toml

The Worker invokes the protected Pages endpoint every five minutes. The Worker uses the public Cloudflare routing flag for the configured custom domain and rejects redirects. Set GOVTMATCH_URL in the Worker configuration to your actual HTTPS origin. Verify the endpoint on the deployed Worker before resuming delivery. Configure the alert types and time in the admin dashboard, test with an administrator account, then resume delivery. Monitor Worker logs, Pages errors, provider delivery reports and account-wide billing. See NOTIFICATIONS.md for the review process and limitations.
