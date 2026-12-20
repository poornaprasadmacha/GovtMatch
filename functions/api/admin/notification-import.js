import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
async function readBody(request) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    throw Object.assign(new Error('Send a JSON import request.'), { status: 415 });
  }
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY_BYTES) {
    throw Object.assign(new Error('Import is too large. Split it into smaller files.'), { status: 413 });
  }
  const reader = request.body?.getReader();
  if (!reader) throw Object.assign(new Error('Import data is required.'), { status: 400 });
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_BODY_BYTES) {
      await reader.cancel();
      throw Object.assign(new Error('Import is too large. Split it into smaller files.'), { status: 413 });
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw Object.assign(new Error('Invalid JSON import request.'), { status: 400 }); }
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  let body;
  try { body = await readBody(request); }
  catch (err) { return jsonResponse({ error: 'INVALID_IMPORT', message: err.message }, err.status || 400); }
  if (!body || !['preview', 'commit'].includes(body.mode)) {
    return jsonResponse({ error: 'INVALID_IMPORT', message: 'Choose preview or commit.' }, 400);
  }
  const action = body.mode === 'preview' ? 'previewNotificationImport' : 'importNotificationDrafts';
  const result = await executeDbAction(env, action, { rows: body.rows }, auth.actor);
  if (result.data.errors?.length) {
    return jsonResponse({ error: 'VALIDATION_FAILED', message: 'Correct the highlighted rows before importing.', data: result.data },
      body.mode === 'commit' ? 422 : 200);
  }
  return jsonResponse({ data: result.data, message: body.mode === 'preview' ? 'Preview ready.' : 'Drafts imported.' });
}
