import { jsonResponse } from '../../../../_shared/security.js';
import { requireAuth } from '../../../../_shared/authMiddleware.js';
import { callAppsScript } from '../../../../_shared/appsScriptClient.js';

export async function onRequestPost({ request, env, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json().catch(() => ({}));
  const res = await callAppsScript(env, 'archiveNotification', { notification_id: params.id, status: body.status || 'ARCHIVED' }, auth.actor);
  return jsonResponse({ data: res.data, message: 'Notification status updated.' });
}
