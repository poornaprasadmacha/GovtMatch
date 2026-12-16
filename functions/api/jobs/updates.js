import { jsonResponse } from '../../_shared/security.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';

export async function onRequestGet({ env }) {
  try {
    const res = await callAppsScript(env, 'listUpdates', {});
    return jsonResponse({ data: res.data || [] }, 200, { 'Cache-Control': 'public, max-age=120' });
  } catch (err) {
    return jsonResponse({ error: err.code || 'BACKEND_ERROR', message: err.message }, err.status || 503);
  }
}
