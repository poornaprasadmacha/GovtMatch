import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';
import { invalidateUserEdgeCaches } from '../../_shared/dataCache.js';

export async function onRequestDelete({ request, env, params }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const res = await callAppsScript(env, 'unsaveJob', { job_id: params.jobId }, auth.actor);
  await invalidateUserEdgeCaches(request.url, auth.actor.user_id);
  return jsonResponse({ data: res.data, message: 'Removed from saved jobs.' });
}
