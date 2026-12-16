/**
 * GovtMatch by CEERAS - Unified Backend Adapter
 * Uses Neon Serverless Postgres when DATABASE_URL is configured (~20-100ms HTTP SQL),
 * with automatic fallback to signed Google Apps Script if only APPS_SCRIPT_URL is set.
 */

import { hmacSha256Hex } from './security.js';
import { isNeonConfigured } from './neonClient.js';
import { executeNeonAction } from './neonDataStore.js';

export function isBackendConfigured(env) {
  if (isNeonConfigured(env)) return true;
  const appsScriptUrl = String(env?.APPS_SCRIPT_URL || '').trim();
  const secret = String(env?.APPS_SCRIPT_SHARED_SECRET || '').trim();
  return Boolean(appsScriptUrl && secret && !appsScriptUrl.includes('YOUR_DEPLOYMENT_ID'));
}

export async function callAppsScript(env, action, payload = {}, actor = {}) {
  // Primary fast path: Neon Serverless Postgres
  if (isNeonConfigured(env)) {
    const data = await executeNeonAction(env, action, payload, actor);
    return { data, is_demo: false, backend: 'neon' };
  }

  // Legacy path: signed Google Apps Script
  const appsScriptUrl = String(env.APPS_SCRIPT_URL || '').trim();
  const secret = String(env.APPS_SCRIPT_SHARED_SECRET || '').trim();

  if (!appsScriptUrl || !secret || appsScriptUrl.includes('YOUR_DEPLOYMENT_ID')) {
    const err = new Error('Database is not configured. Set DATABASE_URL (Neon Postgres) in Cloudflare environment secrets.');
    err.status = 503;
    err.code = 'BACKEND_UNCONFIGURED';
    throw err;
  }

  const timestamp = Date.now();
  const nonce = crypto.randomUUID();
  const payloadJson = JSON.stringify(payload || {});
  const canonical = `${timestamp}.${nonce}.${action}.${payloadJson}`;
  const signature = await hmacSha256Hex(secret, canonical);

  const resp = await fetch(appsScriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, timestamp, nonce, actor, payload, signature }),
    redirect: 'follow',
  });

  if (!resp.ok) {
    const err = new Error(`Backend HTTP ${resp.status}`);
    err.status = 502;
    err.code = 'BACKEND_HTTP_ERROR';
    throw err;
  }

  const text = await resp.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    const err = new Error('Invalid JSON response from Apps Script backend.');
    err.status = 502;
    err.code = 'BACKEND_PARSE_ERROR';
    throw err;
  }

  if (!parsed.success) {
    const err = new Error(parsed.message || 'Backend operation failed.');
    err.status = parsed.error === 'FORBIDDEN' ? 403 : parsed.error === 'UNAUTHORIZED' ? 401 : 400;
    err.code = parsed.error || 'BACKEND_ERROR';
    throw err;
  }

  return { data: parsed.data, is_demo: false, backend: 'apps-script' };
}
