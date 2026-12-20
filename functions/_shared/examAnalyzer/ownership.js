import { sha256Hex, timingSafeEqual } from '../security.js';
import { sqlQuery } from '../databaseClient.js';

export async function findAuthorizedSubmission(env, request, actor, submissionId) {
  const result = await sqlQuery(env,
    `SELECT s.*,e.exam_name,e.slug,e.minimum_sample_size,e.ranking_enabled,
       i.recruitment_year,i.stage
     FROM exam_submissions s JOIN exams e ON e.exam_id=s.exam_id
     JOIN exam_instances i ON i.exam_instance_id=s.exam_instance_id WHERE s.submission_id=$1 LIMIT 1`, [submissionId]);
  const row = result.rows?.[0];
  if (!row) return null;
  if (actor?.user_id && row.user_id === actor.user_id) return row;
  const token = request.headers.get('X-Exam-Access-Token') || '';
  if (!token || !row.access_token_hash) return null;
  const suppliedHash = await sha256Hex(token);
  return timingSafeEqual(suppliedHash, row.access_token_hash) ? row : null;
}

export function resultFromSubmission(row) {
  const details = typeof row.analysis_json === 'string' ? JSON.parse(row.analysis_json) : (row.analysis_json || {});
  return {
    submission_id: row.submission_id,
    exam: { exam_name: row.exam_name, slug: row.slug, recruitment_year: row.recruitment_year, stage: row.stage },
    score: {
      total_questions: row.total_questions, correct_count: row.correct_count, incorrect_count: row.incorrect_count,
      unattempted_count: row.unattempted_count, unresolved_count: row.unresolved_count, attempted_count: row.attempted_count,
      positive_marks: row.positive_marks, negative_marks: row.negative_marks, bonus_marks: row.bonus_marks,
      raw_score: row.raw_score, maximum_score: row.maximum_score, accuracy: row.accuracy,
      verification_status: row.verification_status, sections: details.sections || [],
      question_results: details.question_results || [], scoring_scheme: details.scheme || {},
    },
    metadata: details.metadata || {},
    answer_key_version: { status: details.key_status || 'MISSING', version_label: details.key_version_label || '' },
    answer_key_status: details.key_status || 'MISSING',
    ranking_consent: Boolean(row.ranking_consent),
    saved_to_account: Boolean(row.save_consent),
    submitted_at: row.submitted_at,
    minimum_sample_size: row.minimum_sample_size,
  };
}
