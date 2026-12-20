import { requireAuth } from '../../_shared/authMiddleware.js';
import { jsonResponse } from '../../_shared/security.js';
import { sqlQuery } from '../../_shared/databaseClient.js';

function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const result = await sqlQuery(env,
    `SELECT x.exam_instance_id,x.recruitment_year,x.stage,e.exam_name,COALESCE(s.active,FALSE) AS active
     FROM exam_instances x JOIN exams e ON e.exam_id=x.exam_id
     LEFT JOIN exam_update_subscriptions s ON s.exam_instance_id=x.exam_instance_id AND s.user_id=$1
     WHERE e.publication_status='PUBLISHED' ORDER BY x.recruitment_year DESC,e.exam_name`, [auth.actor.user_id]);
  return jsonResponse({ data: result.rows || [] }, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return jsonResponse({ error: 'CROSS_ORIGIN', message: 'This request is not allowed.' }, 403);
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'BAD_REQUEST', message: 'Send valid JSON.' }, 400); }
  const instanceId = String(body.exam_instance_id || '').slice(0, 100);
  if (!instanceId || typeof body.active !== 'boolean') return jsonResponse({ error: 'BAD_REQUEST', message: 'Choose an exam and an explicit update preference.' }, 400);
  const instance = await sqlQuery(env,
    `SELECT x.exam_instance_id FROM exam_instances x JOIN exams e ON e.exam_id=x.exam_id
     WHERE x.exam_instance_id=$1 AND e.publication_status='PUBLISHED' AND x.status='ACTIVE' LIMIT 1`, [instanceId]);
  if (!instance.rows?.length) return jsonResponse({ error: 'EXAM_NOT_FOUND', message: 'This exam cycle is not available.' }, 404);
  await sqlQuery(env,
    `INSERT INTO exam_update_subscriptions (subscription_id,user_id,exam_instance_id,active,created_at,updated_at)
     VALUES ($1,$2,$3,$4,now(),now())
     ON CONFLICT (user_id,exam_instance_id) DO UPDATE SET active=EXCLUDED.active,updated_at=now()`,
    [`examupdates_${crypto.randomUUID().replace(/-/g,'').slice(0,18)}`,auth.actor.user_id,instanceId,body.active]);
  return jsonResponse({ data: { active: body.active }, message: body.active ? 'Answer-key update emails are enabled for this exam.' : 'Answer-key update emails are stopped for this exam.' }, 200, { 'Cache-Control': 'no-store' });
}
