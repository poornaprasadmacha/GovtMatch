# API Documentation (`/api/*`)

All responses use a consistent JSON envelope:
```json
{ "success": true, "data": {}, "error": null, "message": "", "request_id": "uuid" }
```

## Public & Auth Endpoints
- `GET /api/config` — Public config, masters, and real database stats.
- `GET /api/health` — Cloudflare & Apps Script health check.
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
- `POST /api/admin/notifications/:id/publish`, `/archive`
