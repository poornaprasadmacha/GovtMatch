import { refreshPublished } from '../../_shared/generatePages.js';
import { triggerAutoIndexing } from '../../_shared/indexingApi.js';
import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';
import { invalidatePublicJobsEdgeCache } from '../../_shared/dataCache.js';

export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.update_title) return jsonResponse({ error: 'BAD_REQUEST', message: 'update_title is required.' }, 400);
  const res = await executeDbAction(env, 'createJobUpdate', body, auth.actor);
  await invalidatePublicJobsEdgeCache(request.url);
  await refreshPublished(env,waitUntil,row=>row.update_id===res.data.update_id || (res.data.job_id && row.job_id===res.data.job_id));
  triggerAutoIndexing(env, request.url, waitUntil);
  return jsonResponse({ data: res.data, message: 'Recruitment update published.' }, 201);
}
