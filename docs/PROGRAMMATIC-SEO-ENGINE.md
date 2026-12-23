# GovtMatch — Advanced Programmatic SEO & AI Content Generation Engine

## Architecture Overview

Every verified recruitment notification published to Neon PostgreSQL (`recruitment_records` and `job_posts`) automatically produces a server-rendered, crawlable, mobile-first public page (`/jobs/{slug}`) without manual blog authoring.

### 1. Single-Call Gemini Extraction + Hybrid Content Generation

- **Single Gemini Request:** `functions/_shared/automation/geminiSchema.js` appends a `seo` object (`seo_title_candidates` [3 candidates], `selected_seo_title`, `display_title`, `h1_title`, `meta_description`, `suggested_slug`, `content_summary`, `eligibility_explanation`, `experience_explanation`, `unusual_conditions_note`, `faqs`, `content_quality_warnings`, `missing_information_warnings`) inside the existing Flash-Lite document extraction schema. Zero extra AI requests per title or article.
- **Hybrid Assembly & Validation (`functions/_shared/seoContentEngine.js`):**
  - **Deterministic Templates:** Important dates tables, post/branch/category vacancy breakdowns, qualification AND/OR rules, experience cut-off/exclusion rules, age limits + relaxations, pay level, fees, selection process stages, official document links, and application steps.
  - **AI Narratives & FAQs:** Natural-language summaries, complex eligibility/experience explanations, and factual FAQs are cross-checked against the verified database record (`validateAiSeoAgainstJob`). Any AI claim contradicting years, vacancies, mandatory experience, or inserting banned clichés (`"In today's competitive world"`, `"golden opportunity"`, etc.) or external URLs is rejected with automatic deterministic fallback.
  - **Title Selection & Width Control:** Evaluates candidate titles for 50–70 character target, ~<=580px rendered SERP width, organisation/year/role alignment, zero keyword repetition, and forbids `"Apply Online"` when applications are closed/upcoming/offline-only.
  - **Content Hash Caching:** `content_hash` (`SHA-256`) ensures `content_sections`, `generated_faqs`, and metadata are stored once and updated in `content_updated_at` (used for sitemap `<lastmod>`) only when factual recruitment inputs change.
  - **Manual Override Lock:** Edits saved via `/admin/seo` set `seo_manual_override = TRUE`, protecting admin metadata during subsequent automated runs unless explicitly forced via **Regenerate**.

### 2. Server-Side Rendering, UI & Eligibility-First Presentation

- **Edge SSR (`functions/_shared/ssr.js`):** Renders initial HTML before client JS executes with semantic landmarks (`main`, `article`, `section`, `header`, `nav`, `time`, `table`, `details`, `summary`), crisp breadcrumb trail, organisation logo (`width="24" height="24"` to avoid CLS), status badge, highlights (`Apply by`, `Vacancies`, `Age limit`), CTA buttons, prominently placed **Check My Eligibility** box (`#ssr-job-eligibility-box`), expandable `<details>` accordions with an accessible **Expand all sections** toggle (`boot.js`), `Related opportunities` internal linking chips, independent-platform disclaimer, and `"Report an error"` link.
- **Privacy Guarantee:** Private candidate matching results are hydrated client-side via authenticated `/api/jobs/:id/eligibility` (`private, no-store`) and never written into public SSR HTML, sitemaps, or Edge/KV HTML snapshots.
- **Expired Recruitments:** Closed notifications preserve full archival tables, exam pattern, official notification links, and current active job recommendations while hiding active `Apply online` buttons, omitting `JobPosting` JSON-LD, and setting `noindex, follow` + `NOINDEX_EXPIRED`.

### 3. Programmatic Taxonomies, Sitemaps & Structured Data

- **Experience Discovery Route (`functions/jobs/experience/[slug].js`):** Deterministic filtering (`filterJobsByExperience` in `functions/_shared/jobMatcher.js`) powers `/jobs/experience/freshers`, `experienced`, `it-experienced`, `2-years`, `cybersecurity`, `software-engineer`, and `diploma-freshers`, strictly excluding experience-mandatory roles from fresher hubs and non-security roles from cybersecurity hubs.
- **Category & Branch Landings (`functions/_shared/seoCatalog.js`):** Includes `apprenticeships`, `engineering`, `it-jobs`, `graduates`, `experienced`, and `btech-cse` alongside existing qualification, branch, and state landings. Pages with `0` active matches return `noindex, follow` and stay out of XML sitemaps.
- **Structured Data (`functions/_shared/structuredData.js`):**
  - `Organization`, `WebSite`, `BreadcrumbList`
  - `JobPosting` (open, verified jobs with `educationRequirements`, `experienceRequirements`, `qualifications`, `skills`, `baseSalary` when verified)
  - `FAQPage` (only when `>= 2` verified FAQs exist)
  - `BlogPosting` / `WebPage` on substantial recruitment updates (`/updates/[slug]`), never `JobPosting` on updates or listing hubs.
- **XML Sitemaps (`functions/_shared/sitemaps.js`) & IndexNow (`indexNow.js`):** Dynamic `/sitemap.xml` includes `sitemap-experience.xml` alongside jobs (using `content_updated_at` `<lastmod>`), qualifications, states, updates, organisations, tools, guides, and answer keys.

### 4. Automated Periodic Audits & Admin Controls

- **Hourly Self-Audit (`functions/_shared/seoAudit.js`):** Runs inside the existing 5-minute pipeline (`POST /api/cron/automation`) up to once per hour (no extra Cron Triggers), recording metrics and actionable warnings in `seo_audit_runs` while safely repairing missing fallback metadata (when `seo_manual_override = FALSE`) and updating `NOINDEX_EXPIRED` status flags.
- **Admin Dashboard (`/admin/seo`):** Displays all SEO KPIs (indexable counts, missing/duplicate titles & descriptions, broken canonicals, schema errors, thin/duplicate content warnings, sitemap health, SEO queue/failures, last audit timestamp), live Google SERP snippet preview, social SVG card link (`/api/og/job?slug=...`), manual override save, one-click audit, and manual regeneration.

### 5. Search Console & Webmaster Setup (Manual Post-Deploy Steps)

1. Apply database migration `backend/neon/migrations/008_programmatic_seo_content_engine.sql` to Neon PostgreSQL.
2. Verify `https://govtmatch.ceeras.in` property ownership in **Google Search Console** and **Bing Webmaster Tools**.
3. Submit `https://govtmatch.ceeras.in/sitemap.xml` in Search Console & Bing Webmaster Tools.
4. Confirm Cloudflare Pages Secrets (`INDEXNOW_KEY`, `GOOGLE_INDEXING_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_INDEXING_PRIVATE_KEY`, `GOOGLE_INDEXING_AUTO=true`, matching `CRON_SECRET`) and deployed Worker cron (`*/5 * * * *`).
5. Trigger initial baseline check via `/admin/seo` -> **Run SEO Audit Now** and inspect Rich Results on a live active `/jobs/{slug}` URL.
