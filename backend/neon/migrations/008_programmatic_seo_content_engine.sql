-- GovtMatch Migration 008: Advanced Programmatic SEO & AI Content Generation Engine (v6.0.0)
-- Safe, additive, idempotent migration. Preserves all existing data and production tables.

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS display_title TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS h1_title TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS canonical_slug TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS canonical_url TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS content_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS content_sections JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS generated_faqs JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS content_word_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS content_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS content_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS seo_generation_status TEXT NOT NULL DEFAULT 'PENDING';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS seo_generated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS seo_model TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS content_updated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS indexability_status TEXT NOT NULL DEFAULT 'INDEX';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS structured_data_version TEXT NOT NULL DEFAULT '2.0';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS seo_manual_override BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS seo_title_candidates_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS seo_warnings_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS seo_audit_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS last_seo_audited_at TEXT NOT NULL DEFAULT '';

ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS display_title TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS h1_title TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS canonical_slug TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS canonical_url TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS og_title TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS og_description TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS og_image_url TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS content_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS content_sections JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS generated_faqs JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS content_word_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS content_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS content_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS seo_generation_status TEXT NOT NULL DEFAULT 'PENDING';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS seo_generated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS seo_model TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS content_updated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS source_verified_at TEXT NOT NULL DEFAULT '';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS indexability_status TEXT NOT NULL DEFAULT 'INDEX';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS structured_data_version TEXT NOT NULL DEFAULT '2.0';
ALTER TABLE recruitment_records ADD COLUMN IF NOT EXISTS seo_manual_override BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS display_title TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS h1_title TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS og_title TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS og_description TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS content_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS content_sections JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS content_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS content_updated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS seo_manual_override BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS seo_audit_runs (
  audit_run_id TEXT PRIMARY KEY,
  trigger_type TEXT NOT NULL DEFAULT 'CRON',
  audited_jobs INTEGER NOT NULL DEFAULT 0,
  audited_updates INTEGER NOT NULL DEFAULT 0,
  missing_titles INTEGER NOT NULL DEFAULT 0,
  duplicate_titles INTEGER NOT NULL DEFAULT 0,
  missing_descriptions INTEGER NOT NULL DEFAULT 0,
  duplicate_descriptions INTEGER NOT NULL DEFAULT 0,
  broken_canonicals INTEGER NOT NULL DEFAULT 0,
  schema_errors INTEGER NOT NULL DEFAULT 0,
  thin_content_warnings INTEGER NOT NULL DEFAULT 0,
  duplicate_content_warnings INTEGER NOT NULL DEFAULT 0,
  expired_jobposting_flags INTEGER NOT NULL DEFAULT 0,
  broken_official_links INTEGER NOT NULL DEFAULT 0,
  auto_fixed_count INTEGER NOT NULL DEFAULT 0,
  issues_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_seo_audit_runs_time ON seo_audit_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_seo_status ON job_posts (publication_status, seo_generation_status, indexable);

INSERT INTO schema_migrations (version, description, applied_at)
VALUES ('6.0.0', 'Programmatic SEO and AI Content Generation Engine schema', NOW()::TEXT)
ON CONFLICT (version) DO NOTHING;
