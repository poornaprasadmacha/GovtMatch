import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { callAppsScript } from '../../../_shared/appsScriptClient.js';

export async function onRequestPut({ request, env, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await callAppsScript(env, 'upsertNotification', { ...body, notification_id: params.id }, auth.actor);
  return jsonResponse({ data: res.data, message: 'Notification updated.' });
}
