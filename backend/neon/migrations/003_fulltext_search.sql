-- GovtMatch Migration 003: PostgreSQL Full-Text Search & Trigram Indexes

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_jobs_fts ON job_posts USING GIN (
  to_tsvector(
    'english',
    COALESCE(job_title, '') || ' ' ||
    COALESCE(department, '') || ' ' ||
    COALESCE(qualification_summary, '') || ' ' ||
    COALESCE(recruitment_category, '') || ' ' ||
    COALESCE(experience_summary, '') || ' ' ||
    COALESCE(locations_json, '')
  )
);

CREATE INDEX IF NOT EXISTS idx_jobs_title_trgm ON job_posts USING GIN (job_title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_orgs_name_trgm ON organisations USING GIN (organisation_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_orgs_abbr ON organisations (LOWER(abbreviation));

INSERT INTO schema_migrations (version, description, applied_at)
VALUES ('003_fulltext_search', 'PostgreSQL full-text search GIN index and pg_trgm fuzzy search indexes', NOW()::TEXT)
ON CONFLICT (version) DO NOTHING;
