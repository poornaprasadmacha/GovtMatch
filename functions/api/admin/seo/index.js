import { refreshPublished } from '../../../_shared/generatePages.js';
import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { executeDbAction } from '../../../_shared/database.js';
import { invalidatePublicJobsEdgeCache } from '../../../_shared/dataCache.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await executeDbAction(env, 'getAdminSeoOverview', {}, auth.actor);
  return jsonResponse({ data: res.data });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();

  if (body.action === 'upsertLanding') {
    const res = await executeDbAction(env, 'upsertSeoLandingPage', body, auth.actor);
    await invalidatePublicJobsEdgeCache(request.url);
    return jsonResponse({ data: res.data, message: 'SEO landing page saved.' });
  }
  if (body.action === 'upsertGuide') {
    const res = await executeDbAction(env, 'upsertSeoGuide', body, auth.actor);
    return jsonResponse({ data: res.data, message: 'Editorial guide saved.' });
  }

  const res = await executeDbAction(env, 'updateJobSeoMetadata', body, auth.actor);
  await invalidatePublicJobsEdgeCache(request.url, res.data?.slug || body.slug || '');
  await refreshPublished(env,waitUntil,row=>row.job_id===body.job_id);
  return jsonResponse({ data: res.data, message: 'Job SEO metadata updated.' });
}
