import { DATABASE_DDL_STATEMENTS } from './databaseSchema.js';
import { NOTIFICATION_DDL } from './notificationSchema.js';
import { AUTOMATION_DDL } from './automation/schema.js';
import { SEO_CONTENT_DDL } from './seoContentSchema.js';

// Run only against a new, empty database. PostgreSQL rolls back the entire
// initialization if any statement fails.
export async function initializeEmptyDatabase(client) {
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(728416205)');
    const existing = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' LIMIT 1");
    if (existing.rows.length) throw new Error('Target must be empty. No tables were changed.');
    for (const statement of [...DATABASE_DDL_STATEMENTS, ...NOTIFICATION_DDL, ...AUTOMATION_DDL, ...SEO_CONTENT_DDL]) await client.query(statement);
    await client.query("INSERT INTO schema_migrations (version,description,applied_at) VALUES ('4.0.0','GovtMatch initial PostgreSQL schema',now()::text) ON CONFLICT (version) DO NOTHING");
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}
