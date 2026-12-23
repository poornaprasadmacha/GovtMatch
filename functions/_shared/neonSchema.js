/**
 * GovtMatch - Consolidated Idempotent Neon PostgreSQL Schema (v4.0.0)
 * Reuses shared DDL from databaseSchema.js + notificationSchema.js so there is one source of truth.
 */

import { DATABASE_DDL_STATEMENTS } from './databaseSchema.js';
import { NOTIFICATION_DDL } from './notificationSchema.js';
import { AUTOMATION_DDL } from './automation/schema.js';
import { SEO_CONTENT_DDL } from './seoContentSchema.js';

export const NEON_DDL_STATEMENTS = [
  ...DATABASE_DDL_STATEMENTS,
  ...NOTIFICATION_DDL,
  ...AUTOMATION_DDL,
  ...SEO_CONTENT_DDL,
  'CREATE EXTENSION IF NOT EXISTS pg_trgm',
  'CREATE INDEX IF NOT EXISTS idx_jobs_title_trgm ON job_posts USING GIN (job_title gin_trgm_ops)',
  'CREATE INDEX IF NOT EXISTS idx_orgs_name_trgm ON organisations USING GIN (organisation_name gin_trgm_ops)',
  "INSERT INTO schema_migrations (version, description, applied_at) VALUES ('4.0.0', 'GovtMatch PostgreSQL schema', NOW()::TEXT) ON CONFLICT (version) DO NOTHING",
];
