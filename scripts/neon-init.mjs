import pg from 'pg';
import { neonConnectionOptions } from '../functions/_shared/databaseClient.js';
import { initializeEmptyDatabase } from '../functions/_shared/neonSchemaInit.js';

if (!process.argv.includes('--confirm-empty-target')) {
  console.error('Run with --confirm-empty-target for a new, empty Neon database.');
  process.exit(1);
}
let url;
try { url = new URL(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || ''); }
catch { console.error('Set DATABASE_URL_UNPOOLED to the direct Neon connection string.'); process.exit(1); }
if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname.endsWith('.neon.tech') || url.hostname.includes('-pooler.')) {
  console.error('Use a direct, non-pooled Neon PostgreSQL connection string.');
  process.exit(1);
}
const client = new pg.Client(neonConnectionOptions({ DATABASE_URL_UNPOOLED: url.toString() }));
try {
  await client.connect();
  await initializeEmptyDatabase(client);
  console.log('Neon schema 4.0.0 initialized. Notification delivery remains paused.');
} catch (error) {
  console.error('Neon initialization failed:', String(error.message || 'Database error').replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED]'));
  process.exitCode = 1;
} finally { await client.end().catch(() => {}); }
