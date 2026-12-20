import { getAuthenticatedActor, requireAuth } from '../../../_shared/authMiddleware.js';
import { jsonResponse } from '../../../_shared/security.js';
import { sqlQuery } from '../../../_shared/databaseClient.js';
import { findAuthorizedSubmission } from '../../../_shared/examAnalyzer/ownership.js';

function sameOrigin(request) {
  const origin=request.headers.get('Origin');
  if(!origin)return true;
  try{return new URL(origin).host===new URL(request.url).host;}catch{return false;}
}

export async function onRequestPost({ request, env, params }) {
  if (!sameOrigin(request)) return jsonResponse({ error: 'CROSS_ORIGIN', message: 'This request is not allowed.' }, 403);
  const auth = await requireAuth(request, env);
  const actor = auth.errorResponse ? await getAuthenticatedActor(request, env) : auth.actor;
  if (!actor && !request.headers.get('X-Exam-Access-Token')) return auth.errorResponse || jsonResponse({ error: 'UNAUTHORIZED', message: 'Open this scorecard to change ranking consent.' }, 401);
  const row = await findAuthorizedSubmission(env, request, actor, params.id);
  if (!row) return jsonResponse({ error: 'NOT_FOUND', message: 'This private scorecard could not be found.' }, 404);
  await sqlQuery(env, 'UPDATE exam_submissions SET ranking_consent=FALSE,candidate_fingerprint=NULL,updated_at=now() WHERE submission_id=$1', [row.submission_id]);
  await sqlQuery(env, 'DELETE FROM exam_rank_snapshots WHERE submission_id=$1', [row.submission_id]);
  await sqlQuery(env, 'INSERT INTO exam_analysis_events (event_id,submission_id,event_type,metadata_json) VALUES ($1,$2,\'RANKING_WITHDRAWN\',$3::jsonb)', [`event_${crypto.randomUUID().replace(/-/g, '').slice(0,18)}`, row.submission_id, JSON.stringify({ reason: 'candidate_withdrawal' })]);
  return jsonResponse({ data: { ranking_consent: false }, message: 'Your score is no longer included in participant rankings.' }, 200, { 'Cache-Control': 'no-store' });
}
