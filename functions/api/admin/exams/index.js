import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { sqlQuery } from '../../../_shared/databaseClient.js';
import { saveExamConfig } from '../../../_shared/examAnalyzer/adminConfig.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const result = await sqlQuery(env,
    `SELECT e.*, COALESCE((SELECT jsonb_agg(jsonb_build_object('exam_instance_id',i.exam_instance_id,'recruitment_year',i.recruitment_year,'stage',i.stage,'expected_question_count',i.expected_question_count,'maximum_marks',i.maximum_marks,'status',i.status)) FROM exam_instances i WHERE i.exam_id=e.exam_id),'[]'::jsonb) AS instances,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('discipline_id',d.discipline_id,'exam_instance_id',d.exam_instance_id,'discipline_name',d.discipline_name,'branch_name',d.branch_name,'paper_name',d.paper_name,'expected_question_count',d.expected_question_count)) FROM exam_disciplines d JOIN exam_instances i ON i.exam_instance_id=d.exam_instance_id WHERE i.exam_id=e.exam_id),'[]'::jsonb) AS disciplines,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('section_id',s.section_id,'exam_instance_id',s.exam_instance_id,'discipline_id',s.discipline_id,'section_name',s.section_name,'section_order',s.section_order,'question_count',s.question_count)) FROM exam_sections s JOIN exam_instances i ON i.exam_instance_id=s.exam_instance_id WHERE i.exam_id=e.exam_id),'[]'::jsonb) AS sections,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('shift_id',sh.shift_id,'exam_instance_id',sh.exam_instance_id,'shift_name',sh.shift_name,'exam_date',sh.exam_date,'start_time',sh.start_time,'end_time',sh.end_time)) FROM exam_shifts sh JOIN exam_instances i ON i.exam_instance_id=sh.exam_instance_id WHERE i.exam_id=e.exam_id),'[]'::jsonb) AS shifts,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('marking_scheme_id',m.marking_scheme_id,'exam_instance_id',m.exam_instance_id,'discipline_id',m.discipline_id,'version_label',m.version_label,'scheme_json',m.scheme_json,'status',m.status) ORDER BY m.created_at DESC) FROM exam_marking_schemes m JOIN exam_instances i ON i.exam_instance_id=m.exam_instance_id WHERE i.exam_id=e.exam_id),'[]'::jsonb) AS marking_schemes,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('answer_key_version_id',k.answer_key_version_id,'exam_instance_id',k.exam_instance_id,'discipline_id',k.discipline_id,'version_label',k.version_label,'answers_json',k.answers_json,'status',k.status,'source_url',k.source_url,'release_date',k.release_date) ORDER BY k.created_at DESC) FROM exam_answer_key_versions k JOIN exam_instances i ON i.exam_instance_id=k.exam_instance_id WHERE i.exam_id=e.exam_id),'[]'::jsonb) AS answer_keys,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('parser_key',p.parser_key,'parser_version',p.parser_version,'enabled',p.enabled,'usage_review_status',p.usage_review_status,'allowed_hostnames_json',p.allowed_hostnames_json,'allowed_url_prefixes_json',p.allowed_url_prefixes_json) ORDER BY p.updated_at DESC) FROM exam_parser_configs p WHERE p.exam_id=e.exam_id),'[]'::jsonb) AS parser_configs
     FROM exams e ORDER BY e.updated_at DESC`);
  return jsonResponse({ data: result.rows || [] }, 200, { 'Cache-Control': 'private, no-store' });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'BAD_REQUEST', message: 'Send valid JSON.' }, 400); }
  try {
    const saved = await saveExamConfig(env, body, auth.actor);
    return jsonResponse({ data: saved, message: 'Exam configuration saved. Answer keys and marking schemes are versioned.' }, 201, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const status = Number(error.status) >= 400 && Number(error.status) <= 599 ? Number(error.status) : 500;
    return jsonResponse({ error: error.code || 'EXAM_SAVE_FAILED', message: status < 500 ? error.message : 'Could not save this exam configuration.' }, status, { 'Cache-Control': 'no-store' });
  }
}
