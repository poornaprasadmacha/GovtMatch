import { jsonResponse } from '../../../_shared/security.js';
import { sqlQuery } from '../../../_shared/databaseClient.js';

export async function onRequestGet({ env, params }) {
  const result = await sqlQuery(env,
    `SELECT s.shift_id,s.shift_name,s.exam_date,s.start_time,s.end_time,s.exam_instance_id
     FROM exam_shifts s JOIN exam_instances i ON i.exam_instance_id=s.exam_instance_id
     WHERE i.exam_id=$1 AND s.status='ACTIVE' AND i.status='ACTIVE' ORDER BY s.exam_date,s.shift_name`, [params.id]);
  return jsonResponse({ data: result.rows || [] }, 200, { 'Cache-Control': 'public, max-age=60' });
}
