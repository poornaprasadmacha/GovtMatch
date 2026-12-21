import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const res = await executeDbAction(env, 'listPayments', {}, auth.actor);
  const data = (res.data || []).filter(p => ['CAPTURED', 'REFUNDED'].includes(p.payment_status))
    .map(({ created_at, amount_paise, payment_status }) => ({ created_at, amount_paise, payment_status }));
  return jsonResponse({ data }, 200, { 'Cache-Control': 'private, no-store' });
}
