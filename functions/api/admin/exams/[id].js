import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { sqlQuery } from '../../../_shared/databaseClient.js';
import { saveExamConfig } from '../../../_shared/examAnalyzer/adminConfig.js';

export async function onRequestPut({ request, env, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'BAD_REQUEST', message: 'Send valid JSON.' }, 400); }
  const exists = await sqlQuery(env, 'SELECT exam_id FROM exams WHERE exam_id=$1', [params.id]);
  if (!exists.rows?.length) return jsonResponse({ error: 'NOT_FOUND', message: 'Exam configuration not found.' }, 404);
  try {
    const saved = await saveExamConfig(env, body, auth.actor, params.id);
    return jsonResponse({ data: saved, message: 'Exam configuration updated.' }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const status = Number(error.status) >= 400 && Number(error.status) <= 599 ? Number(error.status) : 500;
    return jsonResponse({ error: error.code || 'EXAM_SAVE_FAILED', message: status < 500 ? error.message : 'Could not save this exam configuration.' }, status, { 'Cache-Control': 'no-store' });
  }
}
