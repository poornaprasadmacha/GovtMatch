import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const res = await callAppsScript(env, 'getUserFullProfile', {}, auth.actor);
  return jsonResponse({ data: res.data.certifications || [] });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await callAppsScript(env, 'upsertCertification', body, auth.actor);
  return jsonResponse({ data: res.data, message: 'Certification saved.' }, 201);
}

export async function onRequestDelete({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  const res = await callAppsScript(env, 'deleteCertification', { certification_id: id }, auth.actor);
  return jsonResponse({ data: res.data, message: 'Certification deleted.' });
}
