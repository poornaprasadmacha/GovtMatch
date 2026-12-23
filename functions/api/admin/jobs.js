import { refreshPublished } from '../../_shared/generatePages.js';
import { triggerAutoIndexing } from '../../_shared/indexingApi.js';
import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';
import { invalidatePublicJobsEdgeCache } from '../../_shared/dataCache.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await executeDbAction(env, 'listAdminJobs', {}, auth.actor);
  return jsonResponse({ data: res.data || [] });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.job_title || !body.notification_id) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'job_title and notification_id are required.' }, 400);
  }
  const jobRes = await executeDbAction(env, 'upsertJobPost', body, auth.actor);
  const jobId = jobRes.data.job_id;
  if (body.rule_group) {
    await executeDbAction(env, 'saveEligibilityRules', { job_id: jobId, rule_group: body.rule_group, source_page_reference: body.source_page_reference || '' }, auth.actor);
  }
  if (Array.isArray(body.age_relaxations)) {
    await executeDbAction(env, 'saveAgeRelaxations', { job_id: jobId, relaxations: body.age_relaxations }, auth.actor);
  }
  await invalidatePublicJobsEdgeCache(request.url);
  await refreshPublished(env,waitUntil,row=>row.job_id===jobId);
  triggerAutoIndexing(env, request.url, waitUntil);
  return jsonResponse({ data: jobRes.data, message: 'Job post and eligibility rules saved.' }, 201);
}
