# Step 4: Cloudflare Pages & Pages Functions Deployment

## Local Development
1. Copy `.dev.vars.example` to `.dev.vars` and fill in your credentials (`APPS_SCRIPT_URL`, `APPS_SCRIPT_SHARED_SECRET`, `GOOGLE_CLIENT_ID`, `SESSION_SIGNING_SECRET`, Razorpay keys).
2. Run `npm run dev` (or `npm run dev:demo` on Windows/Linux/macOS via Node 20+).
3. Open `http://localhost:8788`.

## Production Deployment on Cloudflare Pages
1. Push the repository to GitHub/GitLab or deploy directly using Wrangler (`npx wrangler pages deploy public`).
2. In Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**:
   - **Build command**: *(leave empty — static HTML/CSS/ES6 modules)*
   - **Build output directory**: `public`
   - Pages Functions in `/functions` are automatically compiled and deployed under `/api/*` and `/sitemap.xml`.
3. Configure **Environment Variables** (Production & Preview):
   - Plain vars: `APP_URL=https://govtmatch.ceeras.in`, `GOOGLE_CLIENT_ID=...`, `PAYMENT_MODE=live` (or `test`), `SUPPORT_EMAIL=support@ceeras.in`, `EMAIL_PROVIDER=mailapp`, `SENDER_EMAIL=noreply@govtmatch.ceeras.in`, `DEMO_MODE=false`.
   - Encrypted Secrets:
     - `APPS_SCRIPT_URL`
     - `APPS_SCRIPT_SHARED_SECRET`
     - `SESSION_SIGNING_SECRET` (generate with `openssl rand -hex 32`)
     - `RAZORPAY_KEY_ID`
     - `RAZORPAY_KEY_SECRET`
     - `RAZORPAY_WEBHOOK_SECRET`
4. Add custom domain `govtmatch.ceeras.in` under **Custom domains** in Cloudflare Pages (HTTPS is provisioned automatically).
