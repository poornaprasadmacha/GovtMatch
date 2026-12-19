# GovtMatch

GovtMatch is a government recruitment discovery and eligibility matching application. It runs as a Cloudflare Pages site with server-side Pages Functions.

## Current Stack

- **Database:** Neon PostgreSQL. The schema is defined in `functions/_shared/neonSchema.js` and is initialized by the server when the database is first used.
- **Authentication:** Clerk sign-in and Google Sign-In both create server-backed sessions.
- **Payments:** Razorpay order creation, payment verification, and signed webhook processing.
- **Email:** Resend with a database-backed email queue.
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

Open `http://localhost:8788`. Database-backed routes require a valid `DATABASE_URL`; sign-in, payments, and email also require their corresponding provider credentials. The example file contains placeholders and must not be used as production credentials.

## Setup and Reference

- [Neon, Clerk, Google Sign-In, Resend, and Cloudflare setup](docs/NEON-CLERK-RESEND-SETUP.md)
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
npm test
```
