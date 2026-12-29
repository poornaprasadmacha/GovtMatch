import { jsonResponse } from '../_shared/security.js';
import { requireAuth } from '../_shared/authMiddleware.js';
import { executeDbAction } from '../_shared/database.js';
import { getCachedPublicJobs, invalidateUserEdgeCaches } from '../_shared/dataCache.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const [savedRes, jobsBundle] = await Promise.all([
    executeDbAction(env, 'listSavedJobs', {}, auth.actor),
    getCachedPublicJobs(env, request.url, waitUntil),
  ]);
  const jobMap = new Map((jobsBundle.data || []).map((j) => [j.job_id, j]));
  const items = (savedRes.data || []).map((s) => ({ ...s, job: jobMap.get(s.job_id) || null }));
  return jsonResponse({ data: items });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.job_id) return jsonResponse({ error: 'BAD_REQUEST', message: 'job_id is required.' }, 400);
  const res = await executeDbAction(env, 'saveJob', { job_id: body.job_id }, auth.actor);
  await invalidateUserEdgeCaches(request.url, auth.actor.user_id);
  const added = Array.isArray(res.data?.added_preferences) ? res.data.added_preferences : [];
  const message = added.length ? `Saved · Added ${added.join(', ')} to your preferences.` : 'Job saved.';
  return jsonResponse({ data: res.data, message }, 201);
}
