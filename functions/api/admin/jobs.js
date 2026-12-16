import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';
import { invalidatePublicJobsEdgeCache } from '../../_shared/dataCache.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await callAppsScript(env, 'listAdminJobs', {}, auth.actor);
  return jsonResponse({ data: res.data || [] });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.job_title || !body.notification_id) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'job_title and notification_id are required.' }, 400);
  }
  const jobRes = await callAppsScript(env, 'upsertJobPost', body, auth.actor);
  const jobId = jobRes.data.job_id;
  if (body.rule_group) {
    await callAppsScript(env, 'saveEligibilityRules', { job_id: jobId, rule_group: body.rule_group, source_page_reference: body.source_page_reference || '' }, auth.actor);
  }
  if (Array.isArray(body.age_relaxations)) {
    await callAppsScript(env, 'saveAgeRelaxations', { job_id: jobId, relaxations: body.age_relaxations }, auth.actor);
  }
  await invalidatePublicJobsEdgeCache(request.url);
  return jsonResponse({ data: jobRes.data, message: 'Job post and eligibility rules saved.' }, 201);
}
