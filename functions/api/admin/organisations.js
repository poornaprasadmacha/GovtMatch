import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';
import { triggerAutoIndexing } from '../../_shared/indexingApi.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await executeDbAction(env, 'listOrganisations', {}, auth.actor);
  return jsonResponse({ data: res.data || [] });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.organisation_name) return jsonResponse({ error: 'BAD_REQUEST', message: 'Organisation name is required.' }, 400);
  const res = await executeDbAction(env, 'upsertOrganisation', body, auth.actor);
  triggerAutoIndexing(env, request.url, waitUntil);
  return jsonResponse({ data: res.data, message: 'Organisation saved.' }, 201);
}

export async function onRequestPut({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const res = await executeDbAction(env, 'upsertOrganisation', body, auth.actor);
  triggerAutoIndexing(env, request.url, waitUntil);
  return jsonResponse({ data: res.data, message: 'Organisation updated.' });
}
