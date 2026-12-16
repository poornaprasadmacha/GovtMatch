import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (!body.base64 || !body.filename) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'base64 and filename are required.' }, 400);
  }
  if (!/\.pdf$/i.test(body.filename)) {
    return jsonResponse({ error: 'INVALID_FILE_TYPE', message: 'Only PDF files are permitted.' }, 400);
  }
  const res = await callAppsScript(env, 'uploadNotificationPdf', body, auth.actor);
  return jsonResponse({ data: res.data, message: 'PDF uploaded to authorised Drive folder.' }, 201);
}
