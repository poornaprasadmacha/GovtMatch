import { jsonResponse } from '../../_shared/security.js';
import { neonQuery } from '../../_shared/neonClient.js';

export async function onRequestGet({ env, params }) {
  const exam = await neonQuery(env,
    `SELECT exam_id,slug,exam_name,organisation_name,recruitment_year,stage,description,official_page_url,
       seo_title,meta_description,ranking_enabled,minimum_sample_size,parser_key,publication_status
     FROM exams WHERE slug=$1 AND publication_status='PUBLISHED' LIMIT 1`, [params.slug]);
  const row = exam.rows?.[0];
  if (!row) return jsonResponse({ error: 'NOT_FOUND', message: 'This supported exam was not found.' }, 404);
  const [instances, disciplines, schemes, keys, parser, shifts] = await Promise.all([
    neonQuery(env, 'SELECT exam_instance_id,recruitment_year,stage,expected_question_count,maximum_marks,status FROM exam_instances WHERE exam_id=$1 AND status=\'ACTIVE\' ORDER BY recruitment_year DESC', [row.exam_id]),
    neonQuery(env, 'SELECT d.discipline_id,d.discipline_name,d.branch_name,d.paper_name,d.expected_question_count,d.exam_instance_id FROM exam_disciplines d JOIN exam_instances i ON i.exam_instance_id=d.exam_instance_id WHERE i.exam_id=$1 AND d.status=\'ACTIVE\' ORDER BY d.discipline_name', [row.exam_id]),
    neonQuery(env, 'SELECT marking_scheme_id,exam_instance_id,discipline_id,version_label,scheme_json FROM exam_marking_schemes m JOIN exam_instances i ON i.exam_instance_id=m.exam_instance_id WHERE i.exam_id=$1 AND m.status=\'ACTIVE\' ORDER BY m.created_at DESC', [row.exam_id]),
    neonQuery(env, 'SELECT answer_key_version_id,exam_instance_id,discipline_id,version_label,status,release_date,published_at FROM exam_answer_key_versions k JOIN exam_instances i ON i.exam_instance_id=k.exam_instance_id WHERE i.exam_id=$1 AND (k.release_date IS NULL OR k.release_date<=CURRENT_DATE) ORDER BY k.created_at DESC', [row.exam_id]),
    neonQuery(env, 'SELECT parser_key,parser_version,enabled,usage_review_status FROM exam_parser_configs WHERE exam_id=$1 AND parser_key=$2 ORDER BY updated_at DESC LIMIT 1', [row.exam_id,row.parser_key]),
    neonQuery(env, 'SELECT s.shift_id,s.exam_instance_id,s.shift_name,s.exam_date,s.start_time,s.end_time FROM exam_shifts s JOIN exam_instances i ON i.exam_instance_id=s.exam_instance_id WHERE i.exam_id=$1 AND s.status=\'ACTIVE\' AND i.status=\'ACTIVE\' ORDER BY s.exam_date,s.shift_name', [row.exam_id]),
  ]);
  return jsonResponse({ data: { ...row, instances: instances.rows || [], disciplines: disciplines.rows || [], shifts: shifts.rows || [], marking_schemes: schemes.rows || [], answer_keys: keys.rows || [], parser: parser.rows?.[0] || null } }, 200, { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' });
}
