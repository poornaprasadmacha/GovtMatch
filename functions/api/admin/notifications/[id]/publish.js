import { refreshPublished } from '../../../../_shared/generatePages.js';
import { jsonResponse } from '../../../../_shared/security.js';
import { requireAuth } from '../../../../_shared/authMiddleware.js';
import { executeDbAction } from '../../../../_shared/database.js';
import { invalidatePublicJobsEdgeCache } from '../../../../_shared/dataCache.js';

export async function onRequestPost({ request, env, waitUntil, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await executeDbAction(env, 'publishNotification', { notification_id: params.id }, auth.actor);
  await invalidatePublicJobsEdgeCache(request.url);
  await refreshPublished(env,waitUntil,row=>row.notification_id===params.id);
  return jsonResponse({ data: res.data, message: 'Notification and associated job posts published.' });
}
