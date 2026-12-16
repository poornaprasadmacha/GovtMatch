import { jsonResponse } from '../_shared/security.js';
import { requireAuth } from '../_shared/authMiddleware.js';
import { callAppsScript } from '../_shared/appsScriptClient.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const [appsRes, jobsRes] = await Promise.all([
    callAppsScript(env, 'listApplications', {}, auth.actor),
    callAppsScript(env, 'listPublicJobs', {}),
  ]);
  const jobMap = new Map((jobsRes.data || []).map((j) => [j.job_id, j]));
  const items = (appsRes.data || []).map((a) => ({ ...a, job: jobMap.get(a.job_id) || null }));
  return jsonResponse({ data: items });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.job_id) return jsonResponse({ error: 'BAD_REQUEST', message: 'job_id is required.' }, 400);
  const res = await callAppsScript(env, 'upsertApplication', body, auth.actor);
  return jsonResponse({ data: res.data, message: 'Application tracked.' }, 201);
}
