import { jsonResponse } from '../_shared/security.js';
import { requireAuth } from '../_shared/authMiddleware.js';
import { callAppsScript } from '../_shared/appsScriptClient.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const [savedRes, jobsRes] = await Promise.all([
    callAppsScript(env, 'listSavedJobs', {}, auth.actor),
    callAppsScript(env, 'listPublicJobs', {}),
  ]);
  const jobMap = new Map((jobsRes.data || []).map((j) => [j.job_id, j]));
  const items = (savedRes.data || []).map((s) => ({ ...s, job: jobMap.get(s.job_id) || null }));
  return jsonResponse({ data: items });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.job_id) return jsonResponse({ error: 'BAD_REQUEST', message: 'job_id is required.' }, 400);
  const res = await callAppsScript(env, 'saveJob', { job_id: body.job_id }, auth.actor);
  return jsonResponse({ data: res.data, message: 'Job saved.' }, 201);
}
