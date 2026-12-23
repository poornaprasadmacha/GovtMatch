import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';
import { invalidatePublicJobsEdgeCache } from '../../_shared/dataCache.js';
import { refreshPublished } from '../../_shared/generatePages.js';
import { triggerAutoIndexing } from '../../_shared/indexingApi.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await executeDbAction(env, 'listAdminNotifications', {}, auth.actor);
  return jsonResponse({ data: res.data || [] });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.notification_title || !body.organisation_id) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'notification_title and organisation_id are required.' }, 400);
  }
  const res = await executeDbAction(env, 'upsertNotification', body, auth.actor);
  await invalidatePublicJobsEdgeCache(request.url);
  await refreshPublished(env, waitUntil, (row) => row.notification_id === res.data?.notification_id);
  triggerAutoIndexing(env, request.url, waitUntil);
  return jsonResponse({ data: res.data, message: 'Notification saved.' }, 201);
}
