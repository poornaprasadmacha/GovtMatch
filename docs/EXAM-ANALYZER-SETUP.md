# Score and Rank Analyzer Setup

The analyzer is part of the GovtMatch Pages Functions app. It uses the configured Neon database and does not require a separate service. The analyzer tables are included in `functions/_shared/neonSchema.js` and are created by the existing Neon schema bootstrap when a database-backed request finds a missing table. The repeatable SQL is also available in `backend/neon/migrations/004_exam_analyzer.sql`.

## Required environment values

Set these in the Cloudflare Pages environment before enabling response-sheet analysis:

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Neon PostgreSQL pooled connection string |
| `EXAM_ANALYSIS_HMAC_SECRET` | Random secret of at least 32 characters; protects duplicate-candidate fingerprints without storing roll numbers |
| `APP_URL` | Public site origin used for links and notifications |
| `RESEND_API_KEY` and `SENDER_EMAIL` | Optional email delivery for answer-key update notices |
| `CRON_SECRET` | Protects the existing queued-email processor |

The existing email preference must be enabled for a candidate to receive a notification. New answer-key versions are queued only for active, opted-in exam subscriptions on published exams. Configure the trusted scheduler for the existing `POST /api/cron/process-emails` endpoint so queued messages are delivered.

Cloudflare rate-limit bindings named `EXAM_ANALYSIS_LIMITER` and `EXAM_RANK_LIMITER` are optional. When present, each binding must expose Cloudflare's `limit({ key })` interface. The app uses an in-process fallback if a binding is absent; that fallback is not shared between server instances.

## Admin workflow

1. Open **Admin → Exam Analytics** and create the exam, recruitment year, stage, disciplines, shifts, and sections. Each discipline can have its own marking scheme and answer-key version.
2. Enter the expected question counts, maximum marks, marking scheme, answer key, official source link, and answer-key release date. Keep the answer key provisional until the official source is confirmed; use a new version label for every correction because versions are immutable.
3. Choose an installed parser. Automatic response-sheet access stays disabled until the parser’s provider and permitted use have been reviewed. Enter exact hostnames and narrow URL path prefixes. The fetcher accepts public HTTPS HTML only, limits redirects and file size, and rechecks every redirect against the allowlist.
4. Test the exam with an official-format response sheet that does not require login, CAPTCHA, OTP, or session cookies. Confirm question counts, sections, selected options, and unanswered questions before publishing.
5. Publish only after the parser, answer key, marking scheme, and source information have been reviewed. Ranking is separate consent and is shown only for comparable exam cycles and groups above the configured minimum size.

The installed parser currently supports the DigiAlm HTML response-sheet format. This repository does not establish that a real CIL MT 2026 response sheet uses that format or that its provider permits automated fetching. Candidates can select a downloaded supported HTML sheet for local answer counts without Neon; raw marks still require the administrator-configured marking scheme, and ranks require connected participant data and explicit consent.

## Local checks

Run `npm test` to execute the project test suite, including the synthetic CIL MT fixture in `tests/fixtures/cil-mt-response.fixture.js`. The fixture contains no candidate identity or live response-sheet URL. Automated tests do not connect to Neon or send email.
