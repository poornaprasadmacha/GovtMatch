import { jsonResponse } from '../../_shared/security.js';
import { getAuthenticatedActor, CSRF_COOKIE_NAME } from '../../_shared/authMiddleware.js';
import { parseCookies } from '../../_shared/security.js';

export async function onRequestGet({ request, env }) {
  const actor = await getAuthenticatedActor(request, env);
  const cookies = parseCookies(request.headers.get('Cookie'));
  const csrf = cookies[CSRF_COOKIE_NAME] || crypto.randomUUID().replace(/-/g, '');
  const isSecure = request.url.startsWith('https://') || (env.APP_URL || '').startsWith('https://');

  const resp = jsonResponse({
    data: {
      authenticated: Boolean(actor),
      user: actor,
      csrf_token: csrf,
      demo_mode: String(env.DEMO_MODE || '').toLowerCase() === 'true',
    },
  });

  if (!cookies[CSRF_COOKIE_NAME]) {
    resp.headers.append(
      'Set-Cookie',
      `${CSRF_COOKIE_NAME}=${csrf}; Path=/; SameSite=Lax; Max-Age=86400${isSecure ? '; Secure' : ''}`
    );
  }
  return resp;
}
