# Database Schema (Google Sheets — Schema v1.0.0)

`setupGovtMatch()` in `backend/apps-script/Code.gs` automatically initializes all **27 sheets** with frozen header rows, `Asia/Kolkata` timezone, dropdown validations, and UUID-based primary identifiers (never spreadsheet row numbers).

| Sheet | Primary Identifier | Purpose |
|---|---|---|
| `Users` | `user_id` | Google-authenticated accounts (`USER`, `PREMIUM`, `ADMIN`, `SUPER_ADMIN`) |
| `UserProfiles` | `profile_id` | DOB, gender, nationality, domicile, central & state categories, special flags |
| `UserQualifications` | `qualification_id` | Multiple qualifications with degree, branch, completion date, % / CGPA |
| `UserExperience` | `experience_id` | Work history records with sector, type, start/end dates |
| `UserCertifications` | `certification_id` | GATE, NET, SET, CTET, typing, stenography, driving licence |
| `UserPreferences` | `user_id` | Preferred states/sectors, email frequency, explicit consent timestamp |
| `Organisations` | `organisation_id` | Recruiting organisations and official websites |
| `Notifications` | `notification_id` | Master recruitment advertisements, PDF links, verification timestamps |
| `JobPosts` | `job_id` | Individual posts linked to a notification, vacancies, salary, dates |
| `EligibilityRules` | `rule_id` | Versioned structured JSON rule trees (`AND`/`OR`/`NOT`) |
| `AgeRelaxations` | `relaxation_id` | Per-job category/special age relaxations and caps |
| `JobUpdates` | `update_id` | Corrigendums, exam dates, admit cards, results, extensions |
| `SavedJobs` | `saved_id` | Bookmarked jobs per user |
| `Applications` | `application_id` | Private user application status tracker |
| `Plans` | `plan_id` | Membership plans (`PLAN_ANNUAL_49` = 4900 paise) |
| `Subscriptions` | `subscription_id` | Active/expired annual memberships |
| `Payments` | `payment_record_id` | Razorpay orders, captured payment IDs, verification & refund status |
| `PaymentEvents` | `event_id` | Deduplicated Razorpay webhook event log |
| `EmailQueue` | `queue_id` | Deduplicated outbound email queue with retry/backoff |
| `EmailLogs` | `email_log_id` | Submission & failure audit trail |
| `Admins` | `admin_id` | Server-side administrator allowlist |
| `AuditLogs` | `audit_id` | Immutable admin & account security audit log |
| `Reports` | `report_id` | User-reported notification discrepancies |
| `Sessions` | `session_id_hash` | Active/revoked session hashes |
| `RequestNonces` | `nonce` | Replay-protection nonces for signed Apps Script calls |
| `Settings` | `setting_key` | System configuration key-values |
| `Masters` | `master_type + master_code` | 28 Indian states, 8 UTs, qualification types, categories, statuses |
