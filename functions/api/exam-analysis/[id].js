import { getAuthenticatedActor, requireAuth } from '../../_shared/authMiddleware.js';
import { jsonResponse } from '../../_shared/security.js';
import { sqlQuery } from '../../_shared/databaseClient.js';
import { findAuthorizedSubmission, resultFromSubmission } from '../../_shared/examAnalyzer/ownership.js';

function sameOrigin(request) {
  const origin=request.headers.get('Origin');
  if(!origin)return true;
  try{return new URL(origin).host===new URL(request.url).host;}catch{return false;}
}

export async function onRequestGet({ request, env, params }) {
  const actor = await getAuthenticatedActor(request, env);
  const row = await findAuthorizedSubmission(env, request, actor, params.id);
  if (!row) return jsonResponse({ error: 'NOT_FOUND', message: 'This private scorecard could not be found.' }, 404, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  return jsonResponse({ data: resultFromSubmission(row) }, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
}

export async function onRequestDelete({ request, env, params }) {
  if (!sameOrigin(request)) return jsonResponse({ error: 'CROSS_ORIGIN', message: 'This request is not allowed.' }, 403);
  const auth = await requireAuth(request, env);
  const actor = auth.errorResponse ? await getAuthenticatedActor(request, env) : auth.actor;
  if (!actor && !request.headers.get('X-Exam-Access-Token')) return auth.errorResponse || jsonResponse({ error: 'UNAUTHORIZED', message: 'Open this scorecard before deleting it.' }, 401);
  const row = await findAuthorizedSubmission(env, request, actor, params.id);
  if (!row) return jsonResponse({ error: 'NOT_FOUND', message: 'This private scorecard could not be found.' }, 404);
  await sqlQuery(env, 'DELETE FROM exam_submissions WHERE submission_id=$1', [row.submission_id]);
  return jsonResponse({ data: { deleted: true }, message: 'Scorecard deleted.' }, 200, { 'Cache-Control': 'no-store' });
}
