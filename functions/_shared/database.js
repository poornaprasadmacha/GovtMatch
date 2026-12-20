import { databaseProvider, isSqlConfigured } from './databaseClient.js';
import { executeRelationalAction } from './relationalStore.js';

export function isDatabaseConfigured(env) {
  return isSqlConfigured(env);
}

export async function executeDbAction(env, action, payload = {}, actor = {}) {
  if (!isSqlConfigured(env)) {
    const err = new Error('The database is not configured.');
    err.status = 503;
    err.code = 'BACKEND_UNCONFIGURED';
    throw err;
  }
  const data = await executeRelationalAction(env, action, payload, actor);
  return { data, is_demo: false, backend: databaseProvider(env) };
}
