import { requireAuth } from '../../../_shared/authMiddleware.js';
import { jsonResponse } from '../../../_shared/security.js';
import { sqlQuery } from '../../../_shared/databaseClient.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const result = await sqlQuery(env,
    `SELECT e.exam_id,e.exam_name,e.slug,e.publication_status,e.parser_key,e.updated_at,
       COUNT(DISTINCT s.submission_id)::int AS total_analyses,
       COUNT(DISTINCT s.submission_id) FILTER (WHERE s.verification_status='VERIFIED')::int AS verified_analyses,
       COUNT(DISTINCT s.submission_id) FILTER (WHERE s.ranking_consent=TRUE AND s.verification_status='VERIFIED')::int AS ranking_participants,
       COUNT(DISTINCT ev.event_id) FILTER (WHERE ev.event_type IN ('PARSER_FAILURE','RESPONSE_VALIDATION_FAILURE'))::int AS parser_failures,
       COUNT(DISTINCT k.answer_key_version_id)::int AS key_versions,
       COUNT(DISTINCT d.discipline_id)::int AS disciplines,
       COUNT(DISTINCT sh.shift_id)::int AS shifts
     FROM exams e
     LEFT JOIN exam_instances i ON i.exam_id=e.exam_id
     LEFT JOIN exam_submissions s ON s.exam_id=e.exam_id
     LEFT JOIN exam_analysis_events ev ON ev.metadata_json->>'exam_instance_id'=i.exam_instance_id
     LEFT JOIN exam_answer_key_versions k ON k.exam_instance_id=i.exam_instance_id
     LEFT JOIN exam_disciplines d ON d.exam_instance_id=i.exam_instance_id
     LEFT JOIN exam_shifts sh ON sh.exam_instance_id=i.exam_instance_id
     GROUP BY e.exam_id ORDER BY e.updated_at DESC LIMIT 200`);
  return jsonResponse({ data: result.rows || [] }, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
}
