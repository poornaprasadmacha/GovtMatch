import { jsonResponse, clearCookie } from '../../_shared/security.js';
import { requireAuth, SESSION_COOKIE_NAME } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';
import { deleteEdgeCachedResponse } from '../../_shared/edgeCache.js';

export async function onRequestDelete({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  if (auth.actor.sid_hash) {
    await deleteEdgeCachedResponse(new URL(`/__edge_cache/session/${encodeURIComponent(auth.actor.sid_hash)}`, request.url).toString());
  }
  await callAppsScript(env, 'deleteUserAccount', {}, auth.actor);
  const isSecure = request.url.startsWith('https://') || (env.APP_URL || '').startsWith('https://');
  const resp = jsonResponse({ data: { deleted: true }, message: 'Account deleted and sessions revoked.' });
  resp.headers.append('Set-Cookie', clearCookie(SESSION_COOKIE_NAME, isSecure));
  return resp;
}
