import { jsonResponse, parseCookies } from '../../_shared/security.js';
import { getAuthenticatedActor, CSRF_COOKIE_NAME } from '../../_shared/authMiddleware.js';
import { buildCsrfCookie, CSRF_COOKIE_TTL_SECONDS, isHttpsRequest } from '../../_shared/authSession.js';

export async function onRequestGet({ request, env }) {
  let actor;
  try {
    actor = await getAuthenticatedActor(request, env, { reportUnavailable: true });
  } catch {
    return jsonResponse({ error: 'SESSION_UNAVAILABLE', message: 'Unable to check your account. Please retry.' }, 503, { 'Cache-Control': 'private, no-store' });
  }
  const cookies = parseCookies(request.headers.get('Cookie'));
  const csrf = cookies[CSRF_COOKIE_NAME] || crypto.randomUUID().replace(/-/g, '');
  const isSecure = isHttpsRequest(request, env);

  const user = actor && { ...actor };
  if (user) delete user.sid_hash;
  const resp = jsonResponse({
    data: {
      authenticated: Boolean(actor),
      user,
      csrf_token: csrf,
      demo_mode: String(env.DEMO_MODE || '').toLowerCase() === 'true',
    },
  }, 200, { 'Cache-Control': 'private, no-store' });

  if (!cookies[CSRF_COOKIE_NAME]) {
    resp.headers.append('Set-Cookie', buildCsrfCookie(csrf, CSRF_COOKIE_TTL_SECONDS, isSecure));
  }
  return resp;
}
