import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const res = await callAppsScript(env, 'getUserFullProfile', {}, auth.actor);
  return jsonResponse({ data: res.data.preferences || {} });
}

export async function onRequestPut({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await callAppsScript(env, 'updateUserPreferences', body, auth.actor);
  return jsonResponse({ data: res.data, message: 'Preferences updated.' });
}
