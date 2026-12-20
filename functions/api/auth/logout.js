import { jsonResponse } from '../../_shared/security.js';
import { getAuthenticatedActor } from '../../_shared/authMiddleware.js';
import { executeDbAction, isDatabaseConfigured } from '../../_shared/database.js';
import { clearAuthCookies, isHttpsRequest } from '../../_shared/authSession.js';

export async function onRequestPost({ request, env }) {
  const actor = await getAuthenticatedActor(request, env);
  if (actor && actor.sid_hash) {
    if (isDatabaseConfigured(env)) {
      try {
        await executeDbAction(env, 'revokeSession', { session_id_hash: actor.sid_hash }, actor);
      } catch {}
    }
  }

  const resp = jsonResponse({ data: { logged_out: true }, message: 'Signed out successfully.' });
  return clearAuthCookies(resp, isHttpsRequest(request, env));
}
