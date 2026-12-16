import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await callAppsScript(env, 'listOrganisations', {}, auth.actor);
  return jsonResponse({ data: res.data || [] });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.organisation_name) return jsonResponse({ error: 'BAD_REQUEST', message: 'Organisation name is required.' }, 400);
  const res = await callAppsScript(env, 'upsertOrganisation', body, auth.actor);
  return jsonResponse({ data: res.data, message: 'Organisation saved.' }, 201);
}

export async function onRequestPut({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await callAppsScript(env, 'upsertOrganisation', body, auth.actor);
  return jsonResponse({ data: res.data, message: 'Organisation updated.' });
}
