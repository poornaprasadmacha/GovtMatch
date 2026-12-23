# GovtMatch — Autonomous Recruitment Intelligence Engine

## Architecture Summary

The engine automates official Indian government recruitment discovery, lifecycle update linking, structured Gemini Flash-Lite extraction, strict validation, Neon PostgreSQL persistence, deterministic eligibility/experience matching, and targeted Firebase Cloud Messaging push alerts — while operating within Cloudflare and Google AI Studio free-tier limits.

### Pipeline Architecture (`*/5 * * * *`)
1. **Single 5-Minute Cron Trigger:** [workers/notification-scheduler/src/index.js](../workers/notification-scheduler/src/index.js) invokes `POST /api/cron/automation` (protected by `CRON_SECRET >= 32 chars`), alongside Google Indexing, IndexNow, and Notification delivery. An optional `queue()` handler supports Cloudflare Queues when enabled.
2. **Stuck-Lease & Retry Recovery:** Unlocks expired source leases (`recruitment_sources`) and extraction job leases (`extraction_jobs`), shifting exhausted retries into `failed_processing_jobs` (`DEAD_LETTER`).
3. **SSRF-Safe Crawler & Dynamic Source Registry:** Claims a bounded batch of due `recruitment_sources` (prioritized by `CRITICAL` 15m, `HIGH` 30m, `NORMAL` 60m, `LOW` 6h, `SEASONAL` 24h). Validates public HTTPS URLs, blocks private/loopback/metadata IPs, enforces `robots.txt`, avoids Cloudflare WAF/CAPTCHA gates without bypassing them, and deduplicates across URLs & `content_hash`.
4. **Transient Extraction (No PDF Storage):** Never stores notification PDFs in R2 or on disk. Simple admit cards, exam dates, results, and updates use deterministic parsing first (`ruleExtractor.js`). Complex notifications transiently stream bytes in memory, strip HTML noise / detect prompt-injection strings, reuse content-hash cache hits at zero AI cost, or call Gemini Flash-Lite (`AUTO_FLASH_LITE` dynamic discovery via `/v1beta/models`) with strict JSON schema output.
5. **Server-Side Verification & Publishing Modes:** `validator.js` checks date consistency, vertical vs horizontal vacancy separation, evidence presence, URL allowlists, ambiguities, and prompt-injection alerts. Defaults to `MANUAL_APPROVAL`; `AUTO_VALIDATED` publishes automatically only when zero validation flags occur; `COLLECT_ONLY` stores structured drafts.
6. **Deterministic Candidate Matching & Targeted Push:** Evaluates education (`AND`/`OR`/`NOT`), branch strictness, higher-qualification bans, overlapping experience interval merging, internship/apprenticeship exclusion, post-qualification cut-offs, composite domain/supervisory experience components, PwBD disability subcategories, and category age relaxations without sending candidate PII to Gemini. Pushes notify only matching eligible candidates or users tracking the job/update.

## Database Migrations & Tables (`007_autonomous_recruitment_engine.sql`)
- `recruitment_sources`, `source_monitoring_runs`, `discovered_documents`
- `recruitment_records`, `recruitment_posts`, `post_vacancies`, `qualification_rules`, `experience_rules`, `age_rules`, `additional_eligibility_rules`, `application_fee_rules`, `recruitment_events`
- `extraction_jobs`, `extraction_results`, `extraction_evidence`, `failed_processing_jobs`
- `candidate_match_results`, `ai_usage_logs`, `automation_settings`, `notification_delivery_logs`
- Progressive column additions to `user_profiles`, `user_qualifications`, `user_experience`, `user_preferences`, `notifications`, `job_posts`, `recruitment_revisions`, plus `candidate_qualifications` & `candidate_experiences` views.

## Environment Variables
Configure secrets cleanly via Cloudflare Pages Secrets & Wrangler Secrets (never commit real secrets):
- `DATABASE_URL` / `DATABASE_URL_UNPOOLED` — Neon PostgreSQL connection string
- `GEMINI_API_KEY` — Google AI Studio API key (free-tier project)
- `GEMINI_MODEL` — `AUTO_FLASH_LITE` (recommended) or explicit Flash-Lite model ID
- `GEMINI_DAILY_REQUEST_LIMIT` — Default `500`
- `GEMINI_REQUESTS_PER_MINUTE` — Default `15`
- `GEMINI_MONTHLY_BUDGET` — Default `0` (USD `$0` free-tier protection)
- `AUTOMATION_ENABLED` — `false` by default; set `true` in Production when ready
- `AUTO_PUBLISH_ENABLED` — `false` by default (keeps manual review gate active)
- `CRON_SECRET` — Shared secret (`>= 32 chars`) on both Cloudflare Pages & `govtmatch-notification-scheduler` Worker
- Existing Clerk (`CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`) & Firebase FCM (`FCM_*`, `PUSH_TOKEN_ENCRYPTION_KEY`) variables.

## Free-Tier Resource Estimates (Idle to Moderate Catalog)
- **Cloudflare Workers:** 1 cron trigger every 5 min = 288 triggers/day; up to 4 subrequests per tick (`automation`, `google-indexing`, `indexnow`, `notifications` phases) — stays well below Workers Free 100,000 req/day limit.
- **Google Gemini Flash-Lite:** Content-hash cache + deterministic update parser minimize AI calls; default `15 RPM` / `500 RPD` / `250k TPM` ceiling stays inside Google AI Studio free tier (`$0/month`).
- **Neon PostgreSQL:** Bounded batch queries + indexed due-source scans minimize compute wakeups and network transfer.
- **PDF Storage / R2:** `$0` (zero PDF storage; URLs + hashes + structured text evidence only).

## Deployment Steps
1. Run migration: apply `backend/neon/migrations/007_autonomous_recruitment_engine.sql` (or `schema.sql` on new DB) in Neon SQL Editor.
2. Add `GEMINI_API_KEY`, `CRON_SECRET` (`>= 32 chars`), and desired flags in Cloudflare Pages Production Secrets.
3. Deploy Cloudflare Pages (`npm run build && npx wrangler pages deploy public`).
4. Set matching `CRON_SECRET` on the scheduler Worker and deploy:
   ```powershell
   npx wrangler secret put CRON_SECRET --config workers/notification-scheduler/wrangler.toml
   npx wrangler deploy --config workers/notification-scheduler/wrangler.toml
   ```
5. Open `/admin/automation`, seed verified official sources, run **Test URL** / **Scan Now**, test candidate rules in **Matching Inspector**, and enable automation when satisfied.
