# GovtMatch — Advanced SEO, Neon PostgreSQL & Launch Guide

## 1. Architecture Overview
- **Frontend:** HTML5, CSS3, Vanilla JS ES6+ modules (`public/`)
- **Hosting & Compute:** Cloudflare Pages + Edge SSR Cloudflare Pages Functions (`functions/`)
- **Database:** Neon Serverless PostgreSQL (single source of truth; Google Sheets and Google Apps Script permanently removed)
- **Authentication:** Clerk / Google Identity Services (`functions/api/auth/`)
- **Payments:** Razorpay ₹49/year membership (`functions/api/payments/`)

---

## 2. Neon PostgreSQL Setup & Migrations
1. Sign in to [neon.tech](https://neon.tech) and create a project in **AWS Singapore (`ap-southeast-1`)**.
2. Open **SQL Editor** in Neon and run `backend/neon/schema.sql` once.
   - `schema.sql` is 100% idempotent and creates all core tables, SEO columns, redirects, indexing queue, revisions, official sources, verification logs, guides, analytics events, full-text GIN indexes, and trigram (`pg_trgm`) indexes.
   - For future incremental upgrades, execute files in `backend/neon/migrations/` in numeric order (`001_initial_core.sql`, `002_seo_architecture.sql`, `003_fulltext_search.sql`).
3. Copy your **Pooled** connection string (`postgres://...pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`) as `DATABASE_URL`.

---

## 3. Cloudflare Pages Environment Variables
In **Cloudflare Dashboard → Workers & Pages → govtmatch → Settings → Variables and Secrets (Production)**:
- `APP_URL`: `https://govtmatch.ceeras.in`
- `DATABASE_URL`: *(Secret)* Neon pooled connection string
- `CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` / `GOOGLE_CLIENT_ID`
- `SESSION_SIGNING_SECRET` / `CRON_SECRET` / `SUPER_ADMIN_EMAIL`
- `GOOGLE_INDEXING_SERVICE_ACCOUNT_EMAIL` / `GOOGLE_INDEXING_PRIVATE_KEY` *(Optional until Indexing API enabled)*
- `INDEXNOW_KEY` *(Optional for Bing/Yandex IndexNow)*
- `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` / `PAYMENT_MODE`
- `RESEND_API_KEY` / `SENDER_EMAIL` / `SUPPORT_EMAIL`

Remove any legacy `APPS_SCRIPT_URL` or `APPS_SCRIPT_SHARED_SECRET` variables.

---

## 4. Public Server-Side Rendered (SSR) Routes
All public pages render full HTML with metadata, canonical tags, breadcrumbs, and JSON-LD before JavaScript executes:
- `/` — Homepage (`Organization` + `WebSite` schema, live stats, latest & closing soon jobs)
- `/jobs` — Interactive Jobs Directory + SSR initial cards (`noindex` when `?q=`/filters applied)
- `/jobs/{job-slug}` — Individual Job Page (`JobPosting` + `BreadcrumbList` schema, official PDF/apply links, historical status preserved when closed)
- `/jobs/{category-slug}` — Allowlisted categories: `latest`, `central-government`, `state-government`, `psu`, `banking`, `railway`, `freshers`, `without-interview`, `without-gate`, `cbt-only`, `closing-soon`
- `/jobs/qualification/{slug}` — Qualification pages (`10th-pass`, `12th-pass`, `iti`, `diploma`, `polytechnic`, `any-degree`, `btech`, `be`, `bsc`, `bcom`, `bca`, `bba`, `mca`, `mba`, `mtech`, `msc`, `nursing`, `pharmacy`)
- `/jobs/branch/{slug}` — Engineering & specialisation pages (`computer-science`, `information-technology`, `electronics-communication`, `electrical-engineering`, `mechanical-engineering`, `civil-engineering`)
- `/jobs/state/{slug}` — All 28 Indian States & 8 Union Territories (explicitly separating State PSC jobs from Central/PSU postings)
- `/organisations` & `/organisations/{slug}` — SSC, UPSC, RRB, ISRO, DRDO, BARC, BEL, BHEL, Coal India, NTPC, ONGC, GAIL, IOCL, HAL, SAIL, PGCIL, AVNL, ECIL, ICAR, CSIR, SBI, IBPS, RBI, NABARD, EXIM Bank, AIIMS, ESIC, EPFO, FCI
- `/tools` & `/tools/{slug}` — Eligibility Checker, Age Calculator, Cut-off Age Calculator, Exam Marks Calculator, Negative Marking Calculator, Work Experience Calculator, Post-Qualification Experience Calculator, Exam Calendar, Qualification Job Finder
- `/updates` & `/updates/{slug}` — Corrigendums, deadline extensions, admit cards, results
- `/guides` & `/guides/{slug}` — Original recruitment guides (`Article` JSON-LD)
- `/job?id=...` — Legacy query URLs permanently `301` redirect to `/jobs/{slug}`.

---

## 5. Dynamic XML Sitemaps
- `/sitemap.xml` — Sitemap Index (`503` returned on DB failure so valid URLs are never dropped)
- `/sitemap-pages.xml`
- `/sitemap-jobs.xml`
- `/sitemap-qualifications.xml`
- `/sitemap-states.xml`
- `/sitemap-organisations.xml`
- `/sitemap-updates.xml`
- `/sitemap-tools.xml`
- `/sitemap-guides.xml`

---

## 6. Google Indexing API & Search Console / Bing Setup
### Google Indexing API
1. Create a Google Cloud Project -> Enable **Web Search Indexing API**.
2. Create a Service Account -> Generate JSON key (`client_email` and `private_key`).
3. In Google Search Console for `https://govtmatch.ceeras.in`, add the Service Account email as a **Delegated Owner**.
4. Set `GOOGLE_INDEXING_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_INDEXING_PRIVATE_KEY` in Cloudflare Secrets.
5. Leave `GOOGLE_INDEXING_AUTO` unset for manual operation. After approval, set it to `true` on production Pages only. Deploy Pages before updating the separate scheduler Worker. Keep the shared `CRON_SECRET` configured on both. The Worker calls `POST /api/cron/google-indexing` every five minutes. Candidate alerts and IndexNow operate independently.
6. An enabled run checks up to five jobs, including existing and collector-created posts. The same JobPosting checks used for the public HTML apply. Removal requests are limited to previously submitted URLs now missing or marked noindex. Redirects are excluded. The first enabled run starts processing the existing catalogue.
7. Check the Google rows in Admin → SEO. Submitted means Google received the notification. Verify search coverage separately in Search Console. The local budget counts publish attempts from this implementation per Pacific calendar day. Set `GOOGLE_INDEXING_DAILY_QUOTA` in the database settings to allow for other clients using the project. The default is 200. Authentication errors, HTTP errors and temporary delays are recorded without credentials. Setting the automatic switch to false and redeploying preserves manual operation.

### Google Search Console & Bing Webmaster Tools
1. **Domain Verification:** In Cloudflare DNS, add the Search Console `TXT` verification record for `ceeras.in`.
2. **Submit Sitemap:** Submit `https://govtmatch.ceeras.in/sitemap.xml` in both Google Search Console and Bing Webmaster Tools.
3. **Rich Results Validation:** Test a published `/jobs/{slug}` URL in Google Rich Results Test to verify `JobPosting` and `BreadcrumbList`.
4. **Core Web Vitals & Coverage:** Monitor LCP (`<= 2.5s`), INP (`<= 200ms`), CLS (`<= 0.1`), and Indexing reports inside Search Console once live traffic begins.
5. **Optional IndexNow**. Set up the production environment as described below.

### IndexNow on Cloudflare Pages

- Deploy the Pages code first. Set `APP_URL` to the canonical HTTPS origin. Use the existing production database and shared scheduler `CRON_SECRET`. Keep `INDEXNOW_KEY` unset on previews.
- Generate a dedicated public verification key with `node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))"`. Set it as `INDEXNOW_KEY` on production Pages and redeploy. The key is public by design. Never reuse a password or another service key.
- Verify [indexnow.txt](https://govtmatch.ceeras.in/indexnow.txt) returns only that value with HTTP 200. With no valid key the route returns 404 and the scheduled check does no database work.
- After approval, redeploy the existing notification scheduler using `npx wrangler deploy --config workers/notification-scheduler/wrangler.toml`. It calls the protected `POST /api/cron/indexnow` once every five minutes independently of candidate alerts. The Worker needs no IndexNow key. Search checks add one Pages request per tick and read the public inventory even when nothing changes. Monitor database compute and transfer usage.
- The first check submits all indexable public sitemap pages (static pages, active job collections, open jobs, updates, organisations, tools, guides and calculators) in batches via IndexNow. Publishing or editing items in Admin also triggers background indexing immediately (`waitUntil`) when configured, alongside the 5-minute Worker cron and retries (5, 15, 60 and 240 minutes). Review failures under Admin → SEO. The manual queue button also processes Google events if configured.
- HTTP 200 or 202 means submission received, not guaranteed indexing. Verify activity in Bing Webmaster Tools. Remove the key and redeploy Pages to pause IndexNow. See the [IndexNow protocol](https://www.indexnow.org/documentation).

---

## 7. Admin SEO Portal
Visit `/admin/seo` (Super Admin / Admin authenticated) to inspect live DB metrics, broken official source checks, duplicate slug/meta checks, customize per-job SEO metadata (`slug`, `seo_title`, `meta_description`, `indexable`), and trigger or retry Google Indexing API / IndexNow submissions.

---

## 8. Testing Summary & Live Checklist
### Automated Tests (`npm test`)
- **Offline / Mocked DB Tests:** Use `tests/helpers/mockNeonServer.js` (simulating Neon HTTP `/sql`) and fixture jobs to verify SSR HTML rendering, JSON-LD schemas, 301 redirects, status codes (`200`, `301`, `404`, `503`), sitemaps, Central vs State separation, search alias matching, Indexing API URL guard, and Admin RBAC.
- **Requires Live `DATABASE_URL`:** Live PostgreSQL query plans (`idx_jobs_fts`, `pg_trgm`), `schema.sql` execution against real Neon Postgres, and end-to-end Google Indexing API quota responses after credentials are added.

### Production Launch Checklist
- [ ] Run `backend/neon/schema.sql` in Neon SQL Editor
- [ ] Add all production environment secrets in Cloudflare Pages
- [ ] Verify `/api/health` returns `database: "neon-postgresql"`
- [ ] Publish first verified notification in `/admin` and verify `/jobs/{slug}` SSR HTML + JSON-LD
- [ ] Verify DNS `TXT` in Google Search Console & submit `https://govtmatch.ceeras.in/sitemap.xml`
- [ ] Run Lighthouse / PageSpeed Insights on `/`, `/jobs`, and `/jobs/{slug}`
