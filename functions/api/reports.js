import { jsonResponse, verifyCsrf } from '../_shared/security.js';
import { getAuthenticatedActor } from '../_shared/authMiddleware.js';
import { callAppsScript } from '../_shared/appsScriptClient.js';

export async function onRequestPost({ request, env }) {
  const csrf = verifyCsrf(request, env);
  if (!csrf.ok) return jsonResponse({ error: 'CSRF_INVALID', message: csrf.reason }, 403);
  const actor = (await getAuthenticatedActor(request, env)) || { user_id: 'anonymous' };
  const body = await request.json();
  if (!body.description) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'Please describe the issue.' }, 400);
  }
  const res = await callAppsScript(env, 'submitReport', body, actor);
  return jsonResponse({ data: res.data, message: 'Report submitted for verification.' }, 201);
}
