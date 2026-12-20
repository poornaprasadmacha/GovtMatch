import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';
import { clearAuthCookies, isHttpsRequest } from '../../_shared/authSession.js';

export async function onRequestDelete({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  await executeDbAction(env, 'deleteUserAccount', {}, auth.actor);
  const resp = jsonResponse({ data: { deleted: true }, message: 'Account deleted and sessions revoked.' });
  return clearAuthCookies(resp, isHttpsRequest(request, env));
}
