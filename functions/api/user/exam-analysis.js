import { requireAuth } from '../../_shared/authMiddleware.js';
import { jsonResponse } from '../../_shared/security.js';
import { sqlQuery } from '../../_shared/databaseClient.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const result = await sqlQuery(env,
    `SELECT s.submission_id,s.exam_instance_id,s.raw_score,s.maximum_score,s.accuracy,s.correct_count,s.incorrect_count,
       s.unattempted_count,s.unresolved_count,s.verification_status,s.ranking_consent,s.submitted_at,
       e.exam_name,e.slug,i.recruitment_year,i.stage
     FROM exam_submissions s JOIN exams e ON e.exam_id=s.exam_id
     JOIN exam_instances i ON i.exam_instance_id=s.exam_instance_id
     WHERE s.user_id=$1 AND s.save_consent=TRUE ORDER BY s.submitted_at DESC LIMIT 100`, [auth.actor.user_id]);
  return jsonResponse({ data: result.rows || [] }, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
}
