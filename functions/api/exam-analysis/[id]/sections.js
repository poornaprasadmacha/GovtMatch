import { getAuthenticatedActor } from '../../../_shared/authMiddleware.js';
import { jsonResponse } from '../../../_shared/security.js';
import { findAuthorizedSubmission } from '../../../_shared/examAnalyzer/ownership.js';

export async function onRequestGet({ request, env, params }) {
  const actor = await getAuthenticatedActor(request, env);
  const row = await findAuthorizedSubmission(env, request, actor, params.id);
  if (!row) return jsonResponse({ error: 'NOT_FOUND', message: 'This private scorecard could not be found.' }, 404, { 'Cache-Control': 'private, no-store' });
  const details = typeof row.analysis_json === 'string' ? JSON.parse(row.analysis_json) : row.analysis_json || {};
  return jsonResponse({ data: details.sections || [] }, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
}
