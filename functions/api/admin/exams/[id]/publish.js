import { jsonResponse } from '../../../../_shared/security.js';
import { requireAuth } from '../../../../_shared/authMiddleware.js';
import { sqlQuery } from '../../../../_shared/databaseClient.js';

export async function onRequestPost({ request, env, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const result = await sqlQuery(env,
    `UPDATE exams SET publication_status='PUBLISHED',updated_at=now() WHERE exam_id=$1 RETURNING exam_id,slug,publication_status`, [params.id]);
  if (!result.rows?.length) return jsonResponse({ error: 'NOT_FOUND', message: 'Exam configuration not found.' }, 404);
  return jsonResponse({ data: result.rows[0], message: 'Exam is now available in the public analyzer.' }, 200, { 'Cache-Control': 'no-store' });
}
