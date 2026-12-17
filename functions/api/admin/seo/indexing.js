import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { executeDbAction } from '../../../_shared/database.js';

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json().catch(() => ({}));

  if (body.event_id) {
    const res = await executeDbAction(env, 'retryIndexingEvent', { event_id: body.event_id }, auth.actor);
    return jsonResponse({ data: res.data, message: 'Indexing retry processed.' });
  }

  const res = await executeDbAction(env, 'processIndexingQueue', { limit: Number(body.limit || 25) }, auth.actor);
  return jsonResponse({ data: res.data, message: 'Indexing queue batch processed.' });
}
