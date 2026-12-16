# GovtMatch by CEERAS

**Right Jobs. Right Eligibility.**

Production-ready Indian government job discovery and deterministic eligibility matching platform by **CEERAS** (`https://govtmatch.ceeras.in`).

## Key Capabilities
- **Deterministic Eligibility Engine**: Evaluates exact age on official cut-off dates (including leap years), category-specific relaxations (central vs state kept separate), multiple educational pathways (`AND`/`OR`/`NOT`), branch aliases, marks/CGPA rules without guessed conversions, non-overlapping & post-qualification experience, domicile, and GATE/NET certifications.
- **Google Identity Services Authentication**: Cryptographic RS256 JWKS verification on Cloudflare, `HttpOnly` signed sessions, CSRF protection, rate limiting, and account deletion.
- **Google Sheets Zero-Manual-Setup Database**: Paste `backend/apps-script/Code.gs` and run `setupGovtMatch()` once to initialize all 27 sheets, headers, validations, Indian states/UTs, ₹49 plan, and 9 scheduled triggers.
- **₹49/Year Razorpay Membership**: Server-side order creation (`4900` paise), signature + Razorpay capture verification, raw-body signed webhook reconciliation, and leap-year-aware calendar-year extensions.
- **Automated Email System**: `MailApp` out of the box (with Brevo/Resend switchable config), quota checks, exponential backoff retries, deduplication, and signed one-click unsubscribe links.
- **Admin Portal**: 10-step recruitment notification wizard, multi-post support, Drive PDF upload, visual eligibility rule builder, live eligibility preview, and audit logs.

## Quick Local Run
```bash
# Windows PowerShell
cp .dev.vars.example .dev.vars
npm run dev

# Run all automated tests
npm test
```
Open `http://localhost:8788`.

## Documentation
- [Google Sheets Setup](docs/GOOGLE-SHEETS-SETUP.md)
- [Apps Script Deployment](docs/APPS-SCRIPT-DEPLOYMENT.md)
- [Google Auth Setup](docs/GOOGLE-AUTH-SETUP.md)
- [Cloudflare Deployment](docs/CLOUDFLARE-DEPLOYMENT.md)
- [Razorpay Setup](docs/RAZORPAY-SETUP.md)
- [Email Automation Setup](docs/EMAIL-SETUP.md)
- [Admin Guide](docs/ADMIN-GUIDE.md)
- [Database Schema](docs/DATABASE-SCHEMA.md)
- [API Documentation](docs/API-DOCUMENTATION.md)
- [Security Architecture](docs/SECURITY.md)
- [Scalability & Migration](docs/SCALABILITY.md)
