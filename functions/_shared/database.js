/**
 * GovtMatch - Unified Neon PostgreSQL Database Adapter
 * Single source of truth across all Cloudflare Pages Functions.
 */

import { isNeonConfigured } from './neonClient.js';
import { executeNeonAction } from './neonDataStore.js';

export function isDatabaseConfigured(env) {
  return isNeonConfigured(env);
}

export async function executeDbAction(env, action, payload = {}, actor = {}) {
  if (!isNeonConfigured(env)) {
    const err = new Error('Neon PostgreSQL database is not configured. Set DATABASE_URL in environment secrets.');
    err.status = 503;
    err.code = 'BACKEND_UNCONFIGURED';
    throw err;
  }
  const data = await executeNeonAction(env, action, payload, actor);
  return { data, is_demo: false, backend: 'neon' };
}
