# GovtMatch on Cloudflare Pages

The Pages project serves the public directory and runs the API in the functions directory. Wrangler selects Neon through `DATABASE_PROVIDER=neon`.

## Local development

1. Install the project dependencies with `npm ci`.
2. Copy `.dev.vars.example` to `.dev.vars`. Use a development database and development credentials. Keep this file private.
3. Follow [Neon setup](NEON-SETUP.md) to initialise an empty database.
4. Run `npm run dev` and open [GovtMatch locally](http://localhost:8788).

## Pages configuration

Use `npm run build:css` as the static build step and `public` as the output directory. Keep the compatibility flags from the project Wrangler configuration. Run `npm run build` locally to verify the Pages functions and notification worker.

Use separate preview and production credentials. Set the production origin to `https://govtmatch.ceeras.in` in `APP_URL` and `CLERK_AUTHORIZED_PARTIES`. Set `CLERK_PUBLISHABLE_KEY` and the verified administrator address in `SUPER_ADMIN_EMAIL`.

Store `DATABASE_URL`, `SESSION_SIGNING_SECRET`, `CLERK_SECRET_KEY` and `CLERK_WEBHOOK_SIGNING_SECRET` as encrypted secrets. Configure the [Clerk webhook and optional services](INFRASTRUCTURE.md) and [Razorpay payment settings](RAZORPAY-SETUP.md) for each environment. Keep test payments and notification delivery separate from production.

After deployment, verify the custom domain, sign-in, dashboard, membership and sign-out using a test account. Use the [notification guide](NOTIFICATIONS.md) before enabling delivery.
