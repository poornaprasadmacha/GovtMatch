# GovtMatch Project Cache
*One-time inspection artifact. Keep under 250 lines. Update affected lines on structural changes.*

## 1. Tech Stack & Commands

- **Runtime:** Node.js >=20, ESM
- **Hosting:** Cloudflare Pages Functions
- **DB:** Neon PostgreSQL (primary); CockroachDB compat (legacy, pending cutover)
- **Auth:** Clerk (RS256 JWT, gm_session cookie)
- **Email:** SendPulse primary; Resend alternative; Mailrelay admin-reviewed digests
- **Push:** Firebase Cloud Messaging (FCM)
- **Payments:** Razorpay (test/live)
- **AI:** Gemini Flash-Lite free-tier only (AUTO_FLASH_LITE); candidate PII never sent to AI
- **Styling:** Plain CSS -> public/assets/css/app.min.css
- **Testing:** node --test
- **Worker:** Cloudflare Worker (5-min cron)

| Command | Purpose |
|---|---|
| npm run build | Full build (HTML + CSS + pages + worker) |
| npm run dev | Local dev server |
| npm run build:html | Generate _snapshots/ static HTML |
| npm run build:css | Concatenate + minify CSS |
| npm run build:seo | Sync public SEO metadata |
| npm test | Run test suite |
| npm run collectjobs | Scrape, parse, validate, upload jobs |
| npm run collectjobs:validate -- <path> | Validate single draft |
| npm run db:init / npm run db:init:neon | Initialise DB schema |
| npm run check:db-schema | Verify schema matches |

## 2. Directory & File Map

- `functions/index.js` — root router (home, canonical redirects)
- `functions/job.js` — legacy /job?id= -> 301 /jobs/{slug}
- `functions/jobs/[slug].js` — job detail + category landings + redirects + snapshots
- `functions/jobs/index.js` — /jobs directory (SSR, filterable, cached 120s)
- `functions/jobs/{qualification,branch,experience,state}/[slug].js` — filtered job listings
- `functions/organisations/{index.js,[slug].js}` — org directory + detail
- `functions/updates/{index.js,[slug].js}` — updates directory + detail
- `functions/guides/[slug].js` — SEO guide articles
- `functions/tools/{index.js,[slug].js}` — tool pages
- `functions/{answer-key-calculator,marks-calculator}/[slug].js` — calculators
- `functions/sitemap.xml.js` / `sitemap-[name].xml.js` — sitemap routes
- `functions/indexnow.txt.js` — IndexNow discovery
- `functions/_middleware.js` — global error boundary, cache headers, noindex for private pages
- `functions/_shared/ssr.js` — SSR templates (job detail, listings, breadcrumbs, security headers, structured data)
- `functions/_shared/ssrRouteHelper.js` — cached SSR helpers, DB-safe loading, redirect checks
- `functions/_shared/staticHtml.js` — static HTML fallback when DB unavailable
- `functions/_shared/generatePages.js` — generates published job/org/update pages for snapshots
- `functions/_shared/seoCatalog.js` — SITE_URL, ASSET_VERSION, CATEGORY_LANDINGS, QUALIFICATION_LANDINGS, BRANCH_LANDINGS, STATE_LANDINGS, EXPERIENCE_LANDINGS, PRIORITY_ORGANISATIONS, TOOLS_CATALOG, slug builders
- `functions/_shared/seoContentEngine.js` — AI SEO content (hybrid sections, related links)
- `functions/_shared/seoAudit.js` — automated SEO audit
- `functions/_shared/structuredData.js` — JSON-LD schema builders
- `functions/_shared/jobMatcher.js` — job enrichment, filtering, computeApplicationStatus, SEARCH_ALIASES
- `functions/_shared/jobFilters.js` — shared filter logic for HTML and API
- `functions/_shared/jobSlugs.js` — availableJobSlug, availableUpdateSlug
- `functions/_shared/databaseClient.js` — sqlQuery, sqlOne, sqlTransaction, ensureAdditiveDatabaseSchema, Neon/Cockroach options
- `functions/_shared/databaseSchema.js` — core DDL (users, orgs, notifications, job_posts, eligibility_rules, etc.)
- `functions/_shared/notificationSchema.js` — notification DDL (queue, preferences, push, digests)
- `functions/_shared/relationalStore.js` — all relational DB action implementations
- `functions/_shared/eligibility.js` — deterministic eligibility engine (evaluateCandidateForJob, age calc)
- `functions/_shared/departmental.js` — departmental candidate visibility rules
- `functions/_shared/dataCache.js` — edge cache get/put/invalidate for public jobs and user data
- `functions/_shared/edgeCache.js` — Cloudflare KV edge cache operations
- `functions/_shared/clerkAuth.js` — Clerk JWT verification, JWKS
- `functions/_shared/clerkWebhook.js` — Clerk webhook handler
- `functions/_shared/authMiddleware.js` — getAuthenticatedActor, requireAuth, RBAC
- `functions/_shared/authSession.js` — session issuance
- `functions/_shared/security.js` — jsonResponse, timingSafeEqual, CSRF, rate limiting, hashing
- `functions/_shared/masters.js` — ALL_LOCATIONS, BRANCH_ALIASES, stream definitions
- `functions/_shared/notificationEngine.js` — notification processing tick
- `functions/_shared/notificationQueue.js` — transactional notification queue
- `functions/_shared/notificationProviders.js` — FCM, Resend, SendPulse providers
- `functions/_shared/notificationApi.js` — notification API helpers
- `functions/_shared/notificationPolicy.js` — notification delivery policy
- `functions/_shared/notificationTargeting.js` — notification targeting logic
- `functions/_shared/notificationAdmin.js` — admin notification helpers
- `functions/_shared/notificationImport.js` — import validation
- `functions/_shared/notificationImportStore.js` — import draft storage
- `functions/_shared/resendEmail.js` — Resend email sender
- `functions/_shared/razorpay.js` — Razorpay order creation/verification
- `functions/_shared/publicUpdates.js` — public update rendering helpers
- `functions/_shared/indexingApi.js` — Google Indexing + IndexNow
- `functions/_shared/indexNow.js` — IndexNow protocol
- `functions/_shared/sitemaps.js` — sitemap generation
- `functions/_shared/answerKeyPages.js` — answer key calculator SSR pages
- `functions/_shared/automation/{pipeline.js,geminiService.js,geminiSchema.js,ruleExtractor.js,validator.js,publisher.js,matchingService.js,sourceRegistry.js,lifecycleMonitor.js,security.js,schema.js,seoContentSchema.js}` — autonomous engine
- `functions/_shared/cbtCommunitySchema.js` — CBT community scores DDL
- `functions/_shared/neonSchema.js` / `neonSchemaInit.js` — Neon schema introspection
- `functions/_shared/neonClient.js` — Neon client detection
- `functions/_shared/neonDataStore.js` — Neon data helpers
- `functions/_shared/examAnalyzer/` — exam analysis (parsers, scoring, ranking, rate limiting, schema, admin config)
- `functions/api/health.js` — health check; `config.js` — public config (noauth, noindex)
- `functions/api/jobs/{index.js,[id].js,[id]/eligibility.js,eligible.js,updates.js}` — jobs API
- `functions/api/dashboard.js` — dashboard summary (auth)
- `functions/api/applications.js` / `[id].js` — user applications (auth)
- `functions/api/saved.js` / `[jobId].js` — saved jobs (auth)
- `functions/api/subscription.js` — user subscription; `plans.js` — plans (public)
- `functions/api/payments/{create-order.js,verify.js,history.js}` — Razorpay (auth)
- `functions/api/reports.js` — user reports (auth); `analytics.js` — analytics events
- `functions/api/user/{account,profile,qualifications,experience,certifications,preferences,exam-analysis}.js` — user CRUD (auth)
- `functions/api/notifications/{devices.js,click.js,unsubscribe.js,push-config.js}` — notification actions (auth)
- `functions/api/admin/{jobs,notifications,updates,organisations,administrators,audit-logs,dashboard,email-queue,payments,reports,settings,subscriptions,users,files,notification-import,notification-system}.js` — admin CRUD
- `functions/api/admin/seo/{index.js,indexing.js}` — SEO admin
- `functions/api/admin/exams/{index.js,[id].js,[id]/publish.js,analytics.js}` — exam admin
- `functions/api/admin/automation/{overview,sources,extractions,matching,settings}.js` — automation admin
- `functions/api/admin/eligibility/preview.js` — eligibility preview
- `functions/api/auth/{clerk.js,google.js,session.js,logout.js,demo.js}` — auth endpoints
- `functions/api/webhooks/{clerk.js,razorpay.js}` — webhooks
- `functions/api/cron/{notifications,process-emails,automation,indexnow,google-indexing}.js` — cron (Bearer CRON_SECRET)
- `functions/api/og/job.js` — OG SVG image generation
- `functions/api/exam-analysis/{analyze,save,rank,subscriptions,community-rank,withdraw,[id].js,[id]/sections.js,[id]/statistics.js,[id]/rank.js,header-image.js,sheet-preview.js}` — exam analysis
- `functions/api/exams/{index.js,[slug].js,[id]/shifts.js,[id]/disciplines.js}` — exams API
- `public/{index,jobs,job,dashboard,profile,saved-jobs,applications,eligible-jobs,onboarding,login,signup}.html` — page shells
- `public/admin/*.html` — 20 admin panel pages
- `public/{about,contact,disclaimer,help,pricing,privacy,terms,refund,updates,calendar,my-exam-scores,preferences,membership,payments}.html` — static pages
- `public/_snapshots/` — pre-rendered static HTML (Cloudflare Pages)
- `public/assets/css/` — stylesheets; `public/assets/js/` — client JS; `public/assets/images/organisations/` — 90+ org logos
- `public/robots.txt` / `_redirects` / `_headers` — Cloudflare Pages config
- `public/{firebase-messaging-sw.js,service-worker.js}` — service workers
- `scripts/job-collector/{collector.mjs,parse.mjs,pdf.mjs,ocr.mjs,sources.mjs,validate.mjs,neon-upload.mjs,network.mjs,pdf-worker.mjs}` — collection pipeline
- `scripts/{collectjobs.mjs,build-public-html.mjs,build-cloudflare.mjs,build-css.mjs,sync-public-seo.mjs,dev-server.mjs,database-migration.mjs,neon-init.mjs,build-notification-templates.mjs}` — build and utility scripts
- `backend/neon/{migrations/001-008,schema.sql,exam_analyzer.sql}` — Neon schema
- `backend/cockroach/{schema.sql,migrations/}` — CockroachDB legacy schema
- `workers/notification-scheduler/` — 5-min scheduled Worker (wrangler.toml + src/index.js)
- `docs/` — 22 documentation files

## 3. Database Schema & Data Flow

### Core Tables
| Table | Key Columns | Purpose |
|---|---|---|
| users | user_id (PK), clerk_user_id, email, role, account_status | Auth accounts |
| user_profiles | profile_id (PK), user_id, DOB, central_category, domicile_state, pwbd_status | Candidate profile |
| user_qualifications | qualification_id (PK), user_id, degree, specialisation, passing_year | Education |
| user_experience | experience_id (PK), user_id, designation, sector, dates | Work history |
| user_certifications | certification_id (PK), user_id, certification_name, paper, year | Certifications |
| user_preferences | user_id (PK), preferred_states_json, recruitment_categories_json, email_enabled | Preferences |
| organisations | organisation_id (PK), slug (unique), name, abbreviation, state, indexable | Recruiting bodies |
| notifications | notification_id (PK), organisation_id, advertisement_number, title, dates, publication_status, indexable | Recruitment notices |
| job_posts | job_id (PK), notification_id, organisation_id, job_title, vacancies, eligibility, dates, publication_status, indexable, slug | Individual posts |
| eligibility_rules | rule_id (PK), job_id, rule_group_json, mandatory | Rule-based eligibility |
| age_relaxations | relaxation_id (PK), job_id, category, relaxation_years | Age relaxations |
| job_updates | update_id (PK), notification_id, job_id, update_type, effective_date, indexable | Lifecycle updates |
| saved_jobs | saved_id (PK), user_id, job_id | Saved jobs |
| applications | application_id (PK), user_id, job_id, application_status | Application tracking |
| plans | plan_id (PK), plan_name, price_paise, duration | Subscription plans |
| subscriptions | subscription_id (PK), user_id, plan_id, status, expiry | Active subscriptions |
| payments | payment_record_id (PK), user_id, razorpay_order_id, amount_paise, status | Payment records |
| email_queue / email_logs | queue_id/log_id (PK), user_id, email_type | Email delivery |
| admins / audit_logs / reports | admin_id/audit_id/report_id (PK) | Admin & reporting |
| sessions | session_id_hash (PK), user_id, clerk_session_id | Session tracking |
| settings | setting_key (PK), setting_value | Platform settings |
| url_redirects | redirect_id (PK), source_path (unique), target_path | Permanent redirects |
| seo_landing_pages | landing_id (PK), slug (unique), canonical_path (unique), page_type | SEO landings |
| indexing_events | event_id (PK), url, dedupe_key, status | Indexing queue |
| recruitment_revisions | revision_id (PK), entity_type, entity_id, revision_number | Change history |
| official_sources | source_id (PK), entity_type, entity_id, source_url | Verified sources |
| seo_guides | guide_id (PK), slug (unique), body_html | SEO guide articles |
| analytics_events | event_id (PK), event_type, path | Analytics |

### Other Tables
- **Exam Analyzer:** exams, exam_instances, exam_shifts, exam_disciplines, exam_sections, exam_marking_schemes, exam_answer_key_versions, exam_parser_configs, exam_submissions, exam_section_scores, exam_rank_snapshots, exam_aggregates, exam_analysis_events, exam_update_subscriptions, cbt_community_scores
- **Automation:** recruitment_sources, source_monitoring_runs, discovered_documents, recruitment_records, extraction_jobs, extraction_results, failed_processing_jobs, candidate_match_results, automation_settings
- **Notifications:** notification_settings, notification_preferences, push_devices, notification_events, notification_jobs, notification_attempts, notification_digests, notification_usage, mailrelay_recipients, stored_files

### Data Flow
1. **Job Collection:** scripts/job-collector/ -> scrape -> parse PDFs -> validate -> neon-upload.mjs -> Neon
2. **Auto-publish:** POST /api/cron/automation -> pipeline.js -> lifecycleMonitor -> gemini/ruleExtractor -> validator -> publisher -> Neon
3. **Eligibility:** Frontend -> /api/jobs/{id}/eligibility (auth) -> eligibility.js -> private no-store
4. **Notifications:** POST /api/cron/notifications -> notificationEngine.js -> fanout/digest/deliver -> Resend/FCM
5. **SEO Gen:** build-public-html.mjs -> generatePages.js + answerKeyPages.js -> _snapshots/
6. **Indexing:** indexingApi.js -> Google Indexing API / IndexNow on publish

## 4. Routes & Pages

### Frontend (public cached 120-180s; private no-store)
- `/` home | `/jobs` directory | `/jobs/{slug}` detail + category landings | `/jobs/{qualification,branch,experience,state}/{slug}` filters
- `/organisations` + `/{slug}` | `/updates` + `/{slug}` | `/guides/{slug}` | `/tools/{slug}`
- `/answer-key-calculator` + `/{exam}/...` | `/marks-calculator`
- `/dashboard`, `/profile`, `/saved-jobs`, `/applications`, `/eligible-jobs`, `/onboarding`, `/login`, `/signup`
- `/admin/*` (20 pages) | static pages (about, contact, disclaimer, help, pricing, privacy, terms, refund)

### Public API
- `GET /api/{config,jobs,jobs/updates,plans,health}`
- `GET /api/jobs/{id}` (edge-cached) | `GET /api/jobs/{id}/eligibility` (auth, private)
- `GET /api/jobs/eligible` (auth) | `GET /api/dashboard` (auth)
- `POST /api/payments/{create-order,verify}` | `GET /api/payments/history` (auth)
- `GET/POST /api/applications` (auth) | `POST /api/saved` / `DELETE /api/saved/{jobId}` (auth)
- `GET /api/user/{account,profile,qualifications,experience,certifications,preferences,exam-analysis}` (auth)
- `POST /api/notifications/devices` (auth) | `POST /api/notifications/{click,unsubscribe}`
- `GET /api/og/job` — OG SVG image

### Admin API (require admin role)
- `GET/POST /api/admin/{jobs,notifications,updates,organisations,administrators,audit-logs,dashboard,email-queue,payments,reports,settings,subscriptions,users,files,notification-import,notification-system}`
- `GET /api/admin/seo/{index,indexing}` | `GET /api/admin/exams/{index,[id],[id]/publish,analytics}`
- `GET/POST /api/admin/automation/{overview,sources,extractions,matching,settings}`
- `GET/POST /api/admin/eligibility/preview`

### Webhooks & Cron
- `POST /api/webhooks/{clerk,razorpay}`
- `POST /api/cron/{notifications,process-emails,automation,indexnow,google-indexing}` — Bearer CRON_SECRET

## 5. UI/UX Conventions

- Zero shadows, zero hover underlines, zero emojis
- Teal accent for links/CTAs; links no underline, subtle hover bg, stronger font-weight inline
- :focus-visible outlines always visible; section dividers visible
- Mobile: compact, single outer gutter, visible table dividers; hidden scrollbars preserve scroll/touch/keyboard
- SSR-first: all public pages render complete crawlable HTML before JS
- SEO: semantic landmarks (main, article, section, header, nav, time, table, details, summary), JSON-LD structured data
- SEO fields: seo_title (50-70 chars), meta_description (140-160 chars), h1_title separate
- No AI SEO paragraphs above the fold; long-form details in <details> accordions with Expand All
- Private pages: Cache-Control: private, no-store + X-Robots-Tag: noindex, nofollow
- Candidate data never in public HTML, snapshots, or public caches
- Brand: "GovtMatch" in titles/metadata; "by CEERAS" in logo
- Language: plain Indian English, short instructions, no keyword lists or promotional claims

## 6. Known Gotchas / State

### Env Vars (names only)
APP_URL, DATABASE_PROVIDER, DATABASE_URL, DATABASE_URL_UNPOOLED, CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, CLERK_FRONTEND_API, CLERK_AUTHORIZED_PARTIES, CLERK_WEBHOOK_SIGNING_SECRET, SESSION_SIGNING_SECRET, CRON_SECRET, NOTIFICATION_LINK_SECRET, FILE_SIGNING_SECRET, EXAM_ANALYSIS_HMAC_SECRET, PUSH_TOKEN_ENCRYPTION_KEY, GEMINI_API_KEY, GEMINI_MODEL, GEMINI_DAILY_REQUEST_LIMIT, GEMINI_REQUESTS_PER_MINUTE, GEMINI_MONTHLY_BUDGET, AUTOMATION_ENABLED, AUTO_PUBLISH_ENABLED, SUPER_ADMIN_EMAIL, FCM_*, SENDPULSE_*, RAZORPAY_*, PAYMENT_MODE, GOOGLE_INDEXING_*, INDEXNOW_KEY, EMAIL_PROVIDER, RESEND_API_KEY, SENDER_EMAIL, SUPPORT_EMAIL

### Active WIP / Constraints
- **Neon primary, CockroachDB compat** until approved cutover
- **Schema additive only** via ensureAdditiveDatabaseSchema (never destructive)
- **Automation paused by default** — AUTOMATION_ENABLED=false, publishing mode MANUAL_APPROVAL
- **Gemini free-tier only** — free_tier_only=true, RPM/RPD/TPM limits, AUTO_FLASH_LITE only
- **Public pages work without DB** — static snapshots + DB check; no Google Sheets/Apps Script
- **Snapshot privacy** — _snapshots/ paths return 404 in middleware
- **Clerk session revocation** — checked against DB on every authenticated request
- **SEO caching** — public listings 120-180s; private pages never cached
- **R2 gated** — commented out in wrangler.toml; never store recruitment PDFs on disk/R2
- **Watch files:** functions/_shared/{ssr.js,relationalStore.js,eligibility.js}, functions/_shared/automation/pipeline.js
