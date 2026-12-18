# GovtMatch Setup: Neon, Sign-In, Email, and Cloudflare

This project uses Neon PostgreSQL as its database. It does not use Google Sheets or Apps Script at runtime.

## 1. Configure Neon

1. Create a PostgreSQL project in Neon and copy its pooled connection string.
2. Set it as `DATABASE_URL` in the Cloudflare Pages environment. For local development, put it in `.dev.vars`.
3. When a database-backed query first encounters a missing table, the application initializes the tables and starter plan from `functions/_shared/neonSchema.js`. There is no separate `backend/neon/schema.sql` file to run.

## 2. Configure Sign-In

Clerk sign-in requires `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and `SESSION_SIGNING_SECRET`. The Clerk application must allow the site’s production and local development origins.

Google Sign-In is also available when `GOOGLE_CLIENT_ID` is configured. It uses the same Neon user and session store. `SUPER_ADMIN_EMAIL` is a comma-separated allowlist for the initial super administrator account.

## 3. Configure Resend Email

1. Verify the sender domain with Resend and add its required DNS records.
2. Set `RESEND_API_KEY` and `SENDER_EMAIL`. `SUPPORT_EMAIL` is used for support contact details.
3. Email queue processing is exposed at `POST /api/cron/process-emails`. Configure a trusted scheduler to call it with `Authorization: Bearer <CRON_SECRET>`. `wrangler.toml` does not define a schedule.

## 4. Configure Cloudflare Pages

Set these variables and secrets for the production environment (and Preview if needed):

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Neon pooled PostgreSQL connection string |
| `APP_URL` | Canonical site origin |
| `SESSION_SIGNING_SECRET` | Signs server-side session cookies |
| `SUPER_ADMIN_EMAIL` | Initial super administrator email address or comma-separated list |
| `CLERK_PUBLISHABLE_KEY` | Clerk browser key |
| `CLERK_SECRET_KEY` | Clerk server key |
| `GOOGLE_CLIENT_ID` | Optional Google Sign-In client ID |
| `CRON_SECRET` | Protects the email queue processing endpoint |
| `RESEND_API_KEY` | Resend API key |
| `SENDER_EMAIL` | Verified Resend sender address |
| `SUPPORT_EMAIL` | Public support contact address |
| `RAZORPAY_KEY_ID` | Razorpay API key ID |
| `RAZORPAY_KEY_SECRET` | Razorpay API key secret |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay webhook signature secret |
| `PAYMENT_MODE` | `test` or `live` |

Set `DEMO_MODE=false` for production. Keep secrets out of the repository. After changing Cloudflare environment variables, redeploy the Pages project.

## 5. Local Development

Copy `.dev.vars.example` to `.dev.vars`, replace placeholders with development credentials, then run:

```powershell
npm run dev
```

Open `http://localhost:8788`. Database-backed features require Neon. Sign-in, email, and payment flows also require their respective provider credentials.
