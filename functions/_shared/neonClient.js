/**
 * GovtMatch by CEERAS - Zero-Dependency Neon Serverless Postgres HTTP SQL Client
 * Uses Neon's official stateless HTTP SQL API (/sql) with parameterized queries ($1, $2...).
 * Works natively in Cloudflare Pages Functions & Node.js >=20 with zero npm packages.
 */

let schemaReadyPromise = null;

export function isNeonConfigured(env) {
  const url = String(env?.DATABASE_URL || '').trim();
  return Boolean(
    url &&
    (url.startsWith('postgres://') || url.startsWith('postgresql://')) &&
    !url.includes('YOUR_NEON_')
  );
}

function getNeonHttpEndpoint(databaseUrl) {
  const normalized = databaseUrl.replace(/^postgresql:\/\//i, 'postgres://');
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Invalid DATABASE_URL format.');
  }
  const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  return isLocalHost ? `http://${parsed.host}/sql` : `https://${parsed.hostname}/sql`;
}

async function rawNeonSql(databaseUrl, query, params = []) {
  const endpoint = getNeonHttpEndpoint(databaseUrl);
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Neon-Connection-String': databaseUrl,
    },
    body: JSON.stringify({ query, params }),
  });

  const text = await resp.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const err = Object.assign(new Error(`Neon SQL HTTP ${resp.status}: ${text.slice(0, 160)}`), { status: 502, code: 'DB_PARSE_ERROR' });
    throw err;
  }

  if (!resp.ok) {
    const err = Object.assign(new Error(json.message || json.error || `Neon SQL failed (${resp.status})`), {
      status: resp.status >= 500 ? 502 : 400, code: json.code || 'DB_ERROR', pgCode: json.code || '',
    });
    throw err;
  }

  return json;
}

export async function neonQuery(env, query, params = [], { skipBootstrap = false } = {}) {
  const databaseUrl = String(env?.DATABASE_URL || '').trim();
  if (!isNeonConfigured(env)) {
    const err = Object.assign(new Error('Neon database is not configured. Set DATABASE_URL in environment secrets.'), {
      status: 503, code: 'BACKEND_UNCONFIGURED',
    });
    throw err;
  }

  try {
    return await rawNeonSql(databaseUrl, query, params);
  } catch (err) {
    // Auto-create all tables on first access to a fresh Neon database (Postgres 42P01 = undefined_table)
    if (!skipBootstrap && (err.pgCode === '42P01' || /does not exist/i.test(err.message))) {
      await ensureNeonSchema(env);
      return rawNeonSql(databaseUrl, query, params);
    }
    throw err;
  }
}

export async function neonOne(env, query, params = []) {
  const res = await neonQuery(env, query, params);
  return (res.rows && res.rows[0]) || null;
}

export async function ensureNeonSchema(env) {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const { NEON_DDL_STATEMENTS } = await import('./neonSchema.js');
      const databaseUrl = String(env.DATABASE_URL).trim();
      for (const stmt of NEON_DDL_STATEMENTS) {
        await rawNeonSql(databaseUrl, stmt, []);
      }
      return true;
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}
