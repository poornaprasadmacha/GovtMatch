import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { executeDbAction } from '../../../_shared/database.js';

export async function onRequestGet({ request, env, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await executeDbAction(env, 'getAdminNotificationReview', { notification_id: params.id }, auth.actor);
  if (!res.data) return jsonResponse({ error: 'NOT_FOUND', message: 'Notification not found.' }, 404);
  return jsonResponse({ data: res.data });
}

export async function onRequestPut({ request, env, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await executeDbAction(env, 'upsertNotification', { ...body, notification_id: params.id }, auth.actor);
  return jsonResponse({ data: res.data, message: 'Notification updated.' });
}
