# API Documentation (`/api/*`)

All responses use a consistent JSON envelope:
```json
{ "success": true, "data": {}, "error": null, "message": "", "request_id": "uuid" }
```

## Public & Auth Endpoints
- `GET /api/config` — Public config, masters, and real database stats.
- `GET /api/health` — Cloudflare Pages Functions and configured Neon backend health check.
- `POST /api/auth/google` — Verifies Google ID token cryptographically, creates session cookies.
- `GET /api/auth/session` — Returns current session status & CSRF token.
- `POST /api/auth/logout` — Revokes backend session & clears cookies.
- `GET /api/jobs` — Search, filter, sort, and paginate published jobs.
- `GET /api/jobs/:id` — Single job details (+ eligibility breakdown if authenticated & premium).
- `GET /api/jobs/updates` — Recruitment updates feed.
- `GET /api/plans` — Active membership plans.
- `POST /api/reports` — Report incorrect notification information.

## Authenticated User Endpoints (Require `gm_session` + `X-CSRF-Token` on writes)
- `GET/PUT /api/user/profile`, `DELETE /api/user/account`
- `GET/POST /api/user/qualifications`, `PUT/DELETE /api/user/qualifications/:id`
- `GET/POST /api/user/experience`, `PUT/DELETE /api/user/experience/:id`
- `GET/POST/DELETE /api/user/certifications`
- `GET/PUT /api/user/preferences`
- `GET /api/dashboard`, `GET /api/jobs/eligible`, `GET /api/jobs/:id/eligibility`
- `GET/POST /api/saved`, `DELETE /api/saved/:jobId`
- `GET/POST /api/applications`, `PUT/DELETE /api/applications/:id`
- `GET /api/subscription`, `GET /api/payments/history`
- `POST /api/payments/create-order`, `POST /api/payments/verify`

## Webhooks & Admin Endpoints
- `POST /api/webhooks/razorpay` — Raw-body HMAC-SHA256 verified Razorpay webhook.
- `GET /api/admin/dashboard`, `/users`, `/payments`, `/subscriptions`, `/email-queue`, `/reports`, `/audit-logs`, `/administrators`, `/settings`
- `GET/POST/PUT /api/admin/organisations`, `/notifications`, `/jobs`, `/updates`, `/upload-pdf`, `/eligibility/preview`

## Score & Rank Analyzer
- `GET /api/exams` and `GET /api/exams/:slug` — Published exam configurations and supported options. Answer-key contents are not returned publicly.
- `GET /api/exams/:id/shifts` and `GET /api/exams/:id/disciplines` — Public options for an exam cycle.
- `POST /api/exam-analysis/analyze` — Retrieves an administrator-approved response-sheet URL from the POST body and returns a private, no-store analysis.
- `POST /api/exam-analysis/save`, `GET /api/exam-analysis/:id`, `DELETE /api/exam-analysis/:id` — Save, retrieve, and delete a result after owner authorization.
- `GET /api/exam-analysis/:id/rank`, `/sections`, and `/statistics` — Private ranking and score details. Ranking requires separate candidate consent.
- `POST /api/exam-analysis/:id/withdraw` — Removes ranking consent.
- `GET/POST /api/exam-analysis/subscriptions` — View and change answer-key email subscriptions.
- `GET/POST /api/admin/exams`, `PUT /api/admin/exams/:id`, `POST /api/admin/exams/:id/publish`, and `GET /api/admin/exams/analytics` — Admin-only exam setup and monitoring.

See [Score & Rank Analyzer setup](EXAM-ANALYZER-SETUP.md) for provider allowlists, rate limits, and database setup.
- `POST /api/admin/notifications/:id/publish`, `/archive`
