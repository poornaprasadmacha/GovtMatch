import { jsonResponse, clearCookie } from '../../_shared/security.js';
import { getAuthenticatedActor, SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from '../../_shared/authMiddleware.js';
import { callAppsScript, isBackendConfigured } from '../../_shared/appsScriptClient.js';
import { deleteEdgeCachedResponse } from '../../_shared/edgeCache.js';

export async function onRequestPost({ request, env }) {
  const actor = await getAuthenticatedActor(request, env);
  if (actor && actor.sid_hash) {
    await deleteEdgeCachedResponse(new URL(`/__edge_cache/session/${encodeURIComponent(actor.sid_hash)}`, request.url).toString());
    if (isBackendConfigured(env)) {
      try {
        await callAppsScript(env, 'revokeSession', { session_id_hash: actor.sid_hash }, actor);
      } catch {}
    }
  }

  const isSecure = request.url.startsWith('https://') || (env.APP_URL || '').startsWith('https://');
  const resp = jsonResponse({ data: { logged_out: true }, message: 'Signed out successfully.' });
  resp.headers.append('Set-Cookie', clearCookie(SESSION_COOKIE_NAME, isSecure));
  resp.headers.append('Set-Cookie', `${CSRF_COOKIE_NAME}=; Path=/; SameSite=Lax; Max-Age=0${isSecure ? '; Secure' : ''}`);
  return resp;
}
