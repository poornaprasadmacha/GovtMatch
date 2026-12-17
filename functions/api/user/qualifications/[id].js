import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { executeDbAction } from '../../../_shared/database.js';
import { invalidateUserEdgeCaches } from '../../../_shared/dataCache.js';

export async function onRequestPut({ request, env, params }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await executeDbAction(env, 'upsertQualification', { ...body, qualification_id: params.id }, auth.actor);
  await invalidateUserEdgeCaches(request.url, auth.actor.user_id);
  return jsonResponse({ data: res.data, message: 'Qualification updated.' });
}

export async function onRequestDelete({ request, env, params }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const res = await executeDbAction(env, 'deleteQualification', { qualification_id: params.id }, auth.actor);
  await invalidateUserEdgeCaches(request.url, auth.actor.user_id);
  return jsonResponse({ data: res.data, message: 'Qualification removed.' });
}
