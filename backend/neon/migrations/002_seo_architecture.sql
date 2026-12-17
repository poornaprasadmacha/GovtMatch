-- GovtMatch Migration 002: SEO Slugs, Metadata, Indexing Events, Redirects, Guides & Revisions
-- Safe & non-destructive: Uses ADD COLUMN IF NOT EXISTS and CREATE TABLE IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

ALTER TABLE organisations ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT '';
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS overview TEXT NOT NULL DEFAULT '';
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS indexable BOOLEAN NOT NULL DEFAULT TRUE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orgs_slug ON organisations (slug) WHERE slug <> '';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT '';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS indexable BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS published_at TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_notifs_slug ON notifications (slug) WHERE slug <> '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS og_title TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS og_description TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS og_image_url TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS indexable BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS published_at TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS source_verified_at TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS official_source_url TEXT NOT NULL DEFAULT '';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS accepted_qualifications_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS accepted_branches_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS gate_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS interview_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS cbt_only BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_slug ON job_posts (slug) WHERE slug <> '';
CREATE INDEX IF NOT EXISTS idx_jobs_pub_updated ON job_posts (publication_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_org ON job_posts (organisation_id, publication_status);
CREATE INDEX IF NOT EXISTS idx_jobs_scope ON job_posts (recruitment_scope, publication_status);
CREATE INDEX IF NOT EXISTS idx_jobs_deadline ON job_posts (application_end_date);

ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';
ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS indexable BOOLEAN NOT NULL DEFAULT TRUE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_updates_slug ON job_updates (slug) WHERE slug <> '';

CREATE TABLE IF NOT EXISTS seo_landing_pages (
  landing_id TEXT PRIMARY KEY,
  page_type TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  canonical_path TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  seo_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  h1_title TEXT NOT NULL DEFAULT '',
  intro_summary TEXT NOT NULL DEFAULT '',
  filter_criteria_json TEXT NOT NULL DEFAULT '{}',
  language TEXT NOT NULL DEFAULT 'en',
  indexable BOOLEAN NOT NULL DEFAULT TRUE,
  published_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_landing_type ON seo_landing_pages (page_type, indexable);

CREATE TABLE IF NOT EXISTS url_redirects (
  redirect_id TEXT PRIMARY KEY,
  source_path TEXT UNIQUE NOT NULL,
  target_path TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 301,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS indexing_events (
  event_id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT 'JOB',
  entity_id TEXT NOT NULL DEFAULT '',
  action_type TEXT NOT NULL DEFAULT 'URL_UPDATED',
  provider TEXT NOT NULL DEFAULT 'google',
  deduplication_key TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  http_status INTEGER,
  response_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT NOT NULL DEFAULT '',
  retry_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_indexing_status ON indexing_events (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_indexing_entity ON indexing_events (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS recruitment_revisions (
  revision_id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL DEFAULT 1,
  changed_fields_json TEXT NOT NULL DEFAULT '{}',
  snapshot_json TEXT NOT NULL DEFAULT '{}',
  changed_by TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revisions_entity ON recruitment_revisions (entity_type, entity_id, revision_number DESC);

CREATE TABLE IF NOT EXISTS official_sources (
  source_id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  source_title TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'OFFICIAL_NOTIFICATION',
  verified_at TEXT NOT NULL DEFAULT '',
  verified_by TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'VERIFIED',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sources_entity ON official_sources (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS content_verifications (
  verification_id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'VERIFIED',
  notes TEXT NOT NULL DEFAULT '',
  verified_by TEXT NOT NULL DEFAULT '',
  verified_at TEXT NOT NULL,
  next_review_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_verifications_entity ON content_verifications (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS seo_guides (
  guide_id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  seo_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Recruitment Guide',
  summary TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL DEFAULT '',
  sources_json TEXT NOT NULL DEFAULT '[]',
  related_paths_json TEXT NOT NULL DEFAULT '[]',
  language TEXT NOT NULL DEFAULT 'en',
  indexable BOOLEAN NOT NULL DEFAULT TRUE,
  published_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '',
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_type_date ON analytics_events (event_type, created_at DESC);

INSERT INTO schema_migrations (version, description, applied_at)
VALUES ('002_seo_architecture', 'SEO slugs, metadata, redirects, indexing queue, revisions, verification, guides, analytics', NOW()::TEXT)
ON CONFLICT (version) DO NOTHING;
