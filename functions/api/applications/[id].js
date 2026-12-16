import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';

export async function onRequestPut({ request, env, params }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await callAppsScript(env, 'upsertApplication', { ...body, application_id: params.id }, auth.actor);
  return jsonResponse({ data: res.data, message: 'Application updated.' });
}

export async function onRequestDelete({ request, env, params }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const res = await callAppsScript(env, 'deleteApplication', { application_id: params.id }, auth.actor);
  return jsonResponse({ data: res.data, message: 'Application deleted.' });
}
