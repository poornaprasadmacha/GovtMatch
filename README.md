# GovtMatch

GovtMatch is a government recruitment discovery and eligibility matching application. It runs as a Cloudflare Pages site with server-side Pages Functions.

## Current Stack

- **Database:** Neon PostgreSQL is the recommended deployment target. CockroachDB compatibility remains available. See the infrastructure guide before changing live connections.
- **Authentication:** Clerk sign-in and Google Sign-In both create server-backed sessions.
- **Payments:** Razorpay order creation, payment verification, and signed webhook processing.
- **Notifications:** Firebase Cloud Messaging for web push, SendPulse for transactional email, and administrator-reviewed Mailrelay digest exports.
- **Files:** Cloudflare R2 with private bucket access and application-authorised links.
- **Hosting:** Cloudflare Pages and Pages Functions.

## Main Features

- Deterministic eligibility checks for age, category rules, education, experience, domicile, and certifications.
- Public job search, candidate profiles, saved jobs, and application tracking.
- Admin tools for recruitment notices, multiple posts, vacancy category breakdowns, eligibility rules, and alert matching.
- Answer Key Calculator with response-sheet parsing, editable marking rules and PNG scorecards. The public calculator works without a database.
- Database-backed exam analysis, optional participant ranking, and answer-key update subscriptions.
- Membership checkout and email notifications.

## Local Development

Requires Node.js 20 or later.

```powershell
Copy-Item .dev.vars.example .dev.vars
# Edit .dev.vars and provide the credentials needed for the features you want to use.
npm run dev
```

Open `http://localhost:8788`. Public pages work without a database. Persistent features require a configured database and the relevant provider credentials. Follow the infrastructure guide for safe setup and migration.

## Setup and Reference

- [Infrastructure, service setup and staged migration](docs/INFRASTRUCTURE.md)
- [Notifications and file storage](docs/NOTIFICATIONS.md)
- [Neon setup](docs/NEON-SETUP.md)
- [Razorpay setup](docs/RAZORPAY-SETUP.md)
- [Admin guide](docs/ADMIN-GUIDE.md)
- [API documentation](docs/API-DOCUMENTATION.md)
- [Database schema](docs/DATABASE-SCHEMA.md)
- [Score & Rank Analyzer setup](docs/EXAM-ANALYZER-SETUP.md)
- [Answer Key Calculator routes and verification](docs/answer-key-seo.md)
- [Search visibility and launch checks](docs/SEO-OPERATIONS.md)

## Useful Commands

```powershell
npm run dev
npm run build:css
npm run build:seo
npm run lint
npm run typecheck
npm run build
npm test
```
