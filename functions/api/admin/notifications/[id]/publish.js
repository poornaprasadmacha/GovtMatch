import { jsonResponse } from '../../../../_shared/security.js';
import { requireAuth } from '../../../../_shared/authMiddleware.js';
import { callAppsScript } from '../../../../_shared/appsScriptClient.js';
import { invalidatePublicJobsEdgeCache } from '../../../../_shared/dataCache.js';

export async function onRequestPost({ request, env, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await callAppsScript(env, 'publishNotification', { notification_id: params.id }, auth.actor);
  await invalidatePublicJobsEdgeCache(request.url);
  return jsonResponse({ data: res.data, message: 'Notification and associated job posts published.' });
}
