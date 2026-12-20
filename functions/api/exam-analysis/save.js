import { requireAuth } from '../../_shared/authMiddleware.js';
import { jsonResponse } from '../../_shared/security.js';
import { sqlQuery } from '../../_shared/databaseClient.js';
import { findAuthorizedSubmission } from '../../_shared/examAnalyzer/ownership.js';

function sameOrigin(request) {
  const origin=request.headers.get('Origin');
  if(!origin)return true;
  try{return new URL(origin).host===new URL(request.url).host;}catch{return false;}
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return jsonResponse({ error: 'CROSS_ORIGIN', message: 'This request is not allowed.' }, 403);
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'BAD_REQUEST', message: 'Send valid JSON.' }, 400); }
  const row = await findAuthorizedSubmission(env, request, auth.actor, String(body.submission_id || ''));
  if (!row) return jsonResponse({ error: 'NOT_FOUND', message: 'Open this scorecard before saving it.' }, 404);
  if (row.user_id && row.user_id !== auth.actor.user_id) return jsonResponse({ error: 'FORBIDDEN', message: 'This scorecard belongs to another account.' }, 403);
  await sqlQuery(env, 'UPDATE exam_submissions SET user_id=$1,save_consent=TRUE,updated_at=now() WHERE submission_id=$2 AND (user_id IS NULL OR user_id=$1)', [auth.actor.user_id, row.submission_id]);
  return jsonResponse({ data: { saved: true }, message: 'Scorecard saved to My Exam Scores.' }, 200, { 'Cache-Control': 'no-store' });
}
