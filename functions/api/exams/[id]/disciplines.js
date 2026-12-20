import { jsonResponse } from '../../../_shared/security.js';
import { sqlQuery } from '../../../_shared/databaseClient.js';

export async function onRequestGet({ env, params }) {
  const result = await sqlQuery(env,
    `SELECT d.discipline_id,d.discipline_name,d.branch_name,d.paper_name,d.expected_question_count,d.exam_instance_id
     FROM exam_disciplines d JOIN exam_instances i ON i.exam_instance_id=d.exam_instance_id
     WHERE i.exam_id=$1 AND d.status='ACTIVE' AND i.status='ACTIVE' ORDER BY d.discipline_name,d.branch_name`, [params.id]);
  return jsonResponse({ data: result.rows || [] }, 200, { 'Cache-Control': 'public, max-age=60' });
}
