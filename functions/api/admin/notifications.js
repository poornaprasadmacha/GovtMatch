import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await callAppsScript(env, 'listAdminNotifications', {}, auth.actor);
  return jsonResponse({ data: res.data || [] });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.notification_title || !body.organisation_id) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'notification_title and organisation_id are required.' }, 400);
  }
  const res = await callAppsScript(env, 'upsertNotification', body, auth.actor);
  return jsonResponse({ data: res.data, message: 'Notification saved.' }, 201);
}
