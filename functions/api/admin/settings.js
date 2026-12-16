import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true, requireSuperAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await callAppsScript(env, 'getSettings', {}, auth.actor);
  return jsonResponse({ data: res.data || [] });
}

export async function onRequestPut({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true, requireSuperAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await callAppsScript(env, 'updateSetting', body, auth.actor);
  return jsonResponse({ data: res.data, message: 'Setting saved.' });
}
