import pg from 'pg';
import { neon, Client as NeonClient } from '@neondatabase/serverless';
import { isNeonConfigured } from './neonClient.js';

const bootstrappedUrls = new Map();

export async function ensureAdditiveDatabaseSchema(env) {
  const key = String(env?.DATABASE_URL || '').trim();
  if (!key) return false;
  if (!bootstrappedUrls.has(key)) {
    const promise = (async () => {
      const [{ DATABASE_DDL_STATEMENTS }, { NOTIFICATION_DDL }, { AUTOMATION_DDL }, { SEO_CONTENT_DDL }] = await Promise.all([
        import('./databaseSchema.js'),
        import('./notificationSchema.js'),
        import('./automation/schema.js'),
        import('./seoContentSchema.js'),
      ]);
      const sql = neon(key, { fullResults: true });
      for (const stmt of [...DATABASE_DDL_STATEMENTS, ...NOTIFICATION_DDL, ...AUTOMATION_DDL, ...SEO_CONTENT_DDL]) {
        await sql.query(stmt, []);
      }
      await sql.query(
        "INSERT INTO schema_migrations (version, description, applied_at) VALUES ('4.0.0', 'GovtMatch PostgreSQL schema (auto-reconciled)', NOW()::TEXT) ON CONFLICT (version) DO NOTHING",
        []
      );
      return true;
    })().catch((err) => {
      bootstrappedUrls.delete(key);
      throw err;
    });
    bootstrappedUrls.set(key, promise);
  }
  return bootstrappedUrls.get(key);
}

// Legacy access is retained only until the operator verifies and approves cutover.
export function databaseProvider(env = {}) {
  const provider = String(env.DATABASE_PROVIDER || '').trim().toLowerCase();
  if (provider === 'cockroach') return 'cockroach';
  if (provider && provider !== 'neon') return 'unconfigured';
  return isNeonConfigured(env) ? 'neon' : 'unconfigured';
}

export function isSqlConfigured(env = {}) {
  const provider = databaseProvider(env);
  if (provider === 'neon') return true;
  return provider === 'cockroach' && Boolean(env.COCKROACH_HYPERDRIVE?.connectionString ||
    /^postgres(?:ql)?:\/\//i.test(String(env.COCKROACH_DATABASE_URL || '')));
}

export function cockroachConnectionOptions(env) {
  const connectionString = env.COCKROACH_HYPERDRIVE?.connectionString || env.COCKROACH_DATABASE_URL;
  let url;
  try { url = new URL(connectionString); } catch { throw new Error('Configure a CockroachDB connection string.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Invalid CockroachDB connection protocol.');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const insecure = local && String(env.COCKROACH_ALLOW_LOCAL_INSECURE) === 'true';
  // pg connection-string SSL options override the explicit TLS configuration.
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'channel_binding']) url.searchParams.delete(key);
  return {
    connectionString: url.toString(),
    ssl: insecure ? false : { rejectUnauthorized: true, ...(env.COCKROACH_CA_CERT ? { ca: env.COCKROACH_CA_CERT } : {}) },
    connectionTimeoutMillis: 10000,
    query_timeout: 20000,
    application_name: 'govtmatch',
  };
}

// Direct PostgreSQL connections are used locally when WebSockets are unavailable.
export function neonConnectionOptions(env) {
  let url;
  try { url = new URL(env.DATABASE_URL_UNPOOLED || env.DATABASE_URL); }
  catch { throw new Error('Configure a Neon PostgreSQL connection string.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Invalid Neon connection protocol.');
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'channel_binding']) url.searchParams.delete(key);
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 10000 };
}

export const isRetryableTransactionError = (error) => ['40001', '40P01'].includes(error?.code);

export async function retryTransaction(operation, { attempts = 4, sleep = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); } catch (error) {
      if (!isRetryableTransactionError(error) || attempt >= attempts - 1) throw error;
      await sleep(Math.min(1000, 40 * 2 ** attempt) + Math.floor(Math.random() * 40));
    }
  }
}

// Each invocation owns its connection. Hyperdrive can pool upstream connections.
export async function sqlTransaction(env, operation) {
  const provider = databaseProvider(env);
  if (!isSqlConfigured(env)) throw new Error('Database is not configured.');
  return retryTransaction(async () => {
    /** @type {any} */
    const client = provider === 'cockroach'
      ? new pg.Client(cockroachConnectionOptions(env))
      : typeof globalThis.WebSocket === 'function'
        ? new NeonClient({ connectionString: String(env.DATABASE_URL) })
        : new pg.Client(neonConnectionOptions(env));
    try {
      await client.connect();
      await client.query(provider === 'neon' ? 'BEGIN ISOLATION LEVEL SERIALIZABLE' : 'BEGIN');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { await client.end().catch(() => {}); }
  });
}

export async function sqlQuery(env, query, params = []) {
  const provider = databaseProvider(env);
  if (provider === 'neon') {
    const url = String(env.DATABASE_URL);
    try {
      return await retryTransaction(() => neon(url, { fullResults: true }).query(query, params));
    } catch (error) {
      if ((error.code === '42P01' || error.code === '42703') && !/schema_migrations/i.test(query)) {
        let activeError = error;
        try {
          await ensureAdditiveDatabaseSchema(env);
          return await retryTransaction(() => neon(url, { fullResults: true }).query(query, params));
        } catch (retryError) {
          activeError = retryError;
        }
        if (!activeError.code || /^(08|42|53|57|58)/.test(activeError.code)) {
          throw Object.assign(new Error('Database temporarily unavailable.', { cause: activeError }), { status: 503, code: 'DATABASE_UNAVAILABLE' });
        }
        throw Object.assign(activeError, { status: String(activeError.code).startsWith('23') ? 409 : 400 });
      }
      // Neon fetch errors do not carry an HTTP status for our route handlers.
      if (!error.code || /^(08|42|53|57|58)/.test(error.code)) {
        throw Object.assign(new Error('Database temporarily unavailable.', { cause: error }), { status: 503, code: 'DATABASE_UNAVAILABLE' });
      }
      throw Object.assign(error, { status: String(error.code).startsWith('23') ? 409 : 400 });
    }
  }
  if (!isSqlConfigured(env)) throw Object.assign(new Error('Database is not configured.'), { status: 503, code: 'BACKEND_UNCONFIGURED' });
  return retryTransaction(async () => {
    const client = new pg.Client(cockroachConnectionOptions(env));
    try {
      await client.connect();
      const result = await client.query(query, params);
      return { rows: result.rows, rowCount: result.rowCount };
    } finally { await client.end().catch(() => {}); }
  });
}

export async function sqlOne(env, query, params = []) {
  const result = await sqlQuery(env, query, params);
  return result.rows?.[0] || null;
}
