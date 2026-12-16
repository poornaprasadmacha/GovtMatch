import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';
import { invalidatePublicJobsEdgeCache } from '../../_shared/dataCache.js';

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.update_title) return jsonResponse({ error: 'BAD_REQUEST', message: 'update_title is required.' }, 400);
  const res = await callAppsScript(env, 'createJobUpdate', body, auth.actor);
  await invalidatePublicJobsEdgeCache(request.url);
  return jsonResponse({ data: res.data, message: 'Recruitment update published.' }, 201);
}
