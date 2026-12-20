import { jsonResponse } from '../../_shared/security.js';
import { sqlQuery } from '../../_shared/databaseClient.js';

export async function onRequestGet({ env }) {
  const result = await sqlQuery(env,
    `SELECT e.exam_id,e.slug,e.exam_name,e.organisation_name,e.recruitment_year,e.stage,e.description,
       e.official_page_url,e.seo_title,e.meta_description,e.ranking_enabled,e.minimum_sample_size,e.parser_key,
       COALESCE(jsonb_agg(DISTINCT jsonb_build_object(
         'exam_instance_id',i.exam_instance_id,'recruitment_year',i.recruitment_year,'stage',i.stage,
         'expected_question_count',i.expected_question_count,'maximum_marks',i.maximum_marks,'status',i.status
       )) FILTER (WHERE i.exam_instance_id IS NOT NULL),'[]'::jsonb) AS instances,
       EXISTS(SELECT 1 FROM exam_parser_configs p WHERE p.exam_id=e.exam_id AND p.parser_key=e.parser_key AND p.enabled=TRUE AND p.usage_review_status='APPROVED') AS automatic_parser_available,
       EXISTS(SELECT 1 FROM exam_answer_key_versions k JOIN exam_instances ki ON ki.exam_instance_id=k.exam_instance_id WHERE ki.exam_id=e.exam_id AND (k.release_date IS NULL OR k.release_date<=CURRENT_DATE)) AS answer_key_available
     FROM exams e LEFT JOIN exam_instances i ON i.exam_id=e.exam_id AND i.status='ACTIVE'
     WHERE e.publication_status='PUBLISHED'
       AND EXISTS (SELECT 1 FROM exam_parser_configs p WHERE p.exam_id=e.exam_id AND p.parser_key=e.parser_key AND p.enabled=TRUE AND p.usage_review_status='APPROVED')
     GROUP BY e.exam_id ORDER BY e.exam_name,e.recruitment_year DESC`);
  return jsonResponse({ data: result.rows || [] }, 200, { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' });
}
