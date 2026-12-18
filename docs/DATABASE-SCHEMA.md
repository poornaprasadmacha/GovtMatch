# Neon PostgreSQL Schema

Neon PostgreSQL is the application database. The current schema is defined in [`functions/_shared/neonSchema.js`](../functions/_shared/neonSchema.js); the database client initializes the schema when it encounters a missing table. Cloudflare Pages secrets must provide `DATABASE_URL` before database-backed features can be used.

The analyzer adds its DDL through [`functions/_shared/examAnalyzer/schema.js`](../functions/_shared/examAnalyzer/schema.js). The consolidated script and versioned migration are:

- [`backend/neon/exam_analyzer.sql`](../backend/neon/exam_analyzer.sql)
- [`backend/neon/migrations/004_exam_analyzer.sql`](../backend/neon/migrations/004_exam_analyzer.sql)

The analyzer schema includes exams, recruitment cycles, shifts, disciplines, sections, versioned marking schemes and answer keys, parser approvals, candidate submissions, section scores, rank snapshots, aggregate storage, parser events, and answer-key subscriptions. It references the existing `users` and `email_queue` tables.

Score and mark fields use PostgreSQL `NUMERIC(18,10)` so fractional penalties retain precision through ranking. Candidate roll numbers are not stored. Ranking deduplication uses a keyed HMAC fingerprint; configure `EXAM_ANALYSIS_HMAC_SECRET` and keep it stable for the life of a ranking cycle.

Use the repeatable SQL scripts when applying the analyzer schema manually or reviewing a deployment. Automated tests use fixtures and do not need Neon credentials.
