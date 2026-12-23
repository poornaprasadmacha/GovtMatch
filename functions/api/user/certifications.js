import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';
import { getCachedUserProfileBundle, invalidateUserEdgeCaches } from '../../_shared/dataCache.js';
import { recalculateMatchesForUser } from '../../_shared/automation/matchingService.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const data = await getCachedUserProfileBundle(env, request.url, auth.actor, waitUntil);
  return jsonResponse({ data: data.certifications || [] });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await executeDbAction(env, 'upsertCertification', body, auth.actor);
  await invalidateUserEdgeCaches(request.url, auth.actor.user_id);
  const task = recalculateMatchesForUser(env, auth.actor.user_id).catch(() => {});
  if (waitUntil) waitUntil(task);
  return jsonResponse({ data: res.data, message: 'Certification saved.' }, 201);
}

export async function onRequestDelete({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  const res = await executeDbAction(env, 'deleteCertification', { certification_id: id }, auth.actor);
  await invalidateUserEdgeCaches(request.url, auth.actor.user_id);
  const task = recalculateMatchesForUser(env, auth.actor.user_id).catch(() => {});
  if (waitUntil) waitUntil(task);
  return jsonResponse({ data: res.data, message: 'Certification deleted.' });
}
