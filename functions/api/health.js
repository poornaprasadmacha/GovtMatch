import { jsonResponse } from '../_shared/security.js';
import { callAppsScript } from '../_shared/appsScriptClient.js';

export async function onRequestGet({ env }) {
  try {
    const res = await callAppsScript(env, 'health', {});
    return jsonResponse({
      data: {
        status: 'ok',
        cloudflare: 'ok',
        backend: res.data,
        demo_mode: res.is_demo,
      },
    });
  } catch (err) {
    return jsonResponse({
      error: err.code || 'BACKEND_UNAVAILABLE',
      message: err.message,
      data: { status: 'degraded', cloudflare: 'ok', backend_configured: false },
    }, err.status || 503);
  }
}
