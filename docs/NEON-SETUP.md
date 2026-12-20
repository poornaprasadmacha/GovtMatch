# Neon PostgreSQL setup

GovtMatch stays on Cloudflare Pages. Neon supplies PostgreSQL only. Clerk handles sign-in and the existing notification providers remain separate.

## Prepare the project

1. Create a Free Neon project with Postgres enabled. Keep other Neon services off unless needed later.
2. Sign in with `npx neon@latest login` in the project folder. The local `.neon` file records the linked project and branch.
3. Check `npx neon@latest config plan` before running `npx neon@latest deploy`. Review any proposed changes to a protected or production branch first.
4. The CLI can write connection strings into `.env.local` or `.env`. These files are ignored by Git. Never commit or share their contents.

The generated `neon.ts` declares the database only. Cloudflare Pages remains the application host.

## Initialise an empty database

Use a separate Neon development branch for testing. Select its **direct** connection string as `DATABASE_URL_UNPOOLED` in a private local environment file. The pooled string is used as `DATABASE_URL` for the application.

For an empty test database, run

    node --env-file=.env.local scripts/neon-init.mjs --confirm-empty-target

The initializer refuses a database containing public tables and rolls back on failure. It creates the current application and notification tables and keeps notification delivery paused. Adjust the file name if the CLI used `.env`. Never initialise an existing database this way. Back up existing data and prepare a reviewed migration instead.

## Connect Cloudflare Pages

1. In a preview deployment, add `DATABASE_URL` as an encrypted secret in **Settings → Variables and Secrets**. Use the test branch's pooled connection string.
2. Set `DATABASE_PROVIDER=neon` in the Pages configuration. When `wrangler.toml` is used, its variables are the source of truth. Keep connection strings out of that file.
3. Deploy the preview and check `/api/health`. The response should report `database: neon` and schema version `4.0.0`.
4. Test sign-in, admin import, saved jobs and notification targeting with test accounts. Clerk and provider secrets must be configured separately.
5. After verification and administrator approval, initialise the empty production database if necessary, set its pooled URL as the production secret and deploy. Keep notification delivery paused until the providers and scheduler have been separately reviewed.

The local integration test exercises the Neon driver against disposable PostgreSQL. Live Neon, Clerk and email delivery still require account credentials and separate verification.
