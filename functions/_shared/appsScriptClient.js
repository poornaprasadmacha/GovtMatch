/**
 * GovtMatch by CEERAS - Signed Server-to-Server Google Apps Script Client
 */

import { hmacSha256Hex } from './security.js';

/**
 * Call a privileged Google Apps Script action using HMAC-SHA256 signed envelope.
 * Never exposes APPS_SCRIPT_URL or APPS_SCRIPT_SHARED_SECRET to the browser.
 */
export async function callAppsScript(env, action, payload = {}, actor = {}) {
  const appsScriptUrl = String(env.APPS_SCRIPT_URL || '').trim();
  const secret = String(env.APPS_SCRIPT_SHARED_SECRET || '').trim();

  if (!appsScriptUrl || !secret || appsScriptUrl.includes('YOUR_DEPLOYMENT_ID')) {
    const err = new Error('Backend service is not configured. Set APPS_SCRIPT_URL and APPS_SCRIPT_SHARED_SECRET.');
    err.status = 503;
    err.code = 'BACKEND_UNCONFIGURED';
    throw err;
  }

  const timestamp = Date.now();
  const nonce = crypto.randomUUID();
  const payloadJson = JSON.stringify(payload || {});
  const canonical = `${timestamp}.${nonce}.${action}.${payloadJson}`;
  const signature = await hmacSha256Hex(secret, canonical);

  const envelope = {
    action,
    timestamp,
    nonce,
    actor,
    payload,
    signature,
  };

  const resp = await fetch(appsScriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope),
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

  return { data: parsed.data, is_demo: false };
}
