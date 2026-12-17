import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const res = await executeDbAction(env, 'listEmailQueue', {}, auth.actor);
  return jsonResponse({ data: res.data || { queue: [], logs: [] } });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  if (body.action === 'PROCESS_QUEUE') {
    const res = await executeDbAction(env, 'processEmailQueue', { limit: body.limit || 25 }, auth.actor);
    return jsonResponse({ data: res.data, message: 'Email queue processed via Resend.' });
  }
  const res = await executeDbAction(env, 'retryEmailQueueItem', body, auth.actor);
  return jsonResponse({ data: res.data, message: 'Email queued for retry.' });
}
