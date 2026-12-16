import {
  jsonResponse,
  verifyGoogleIdToken,
  signSessionToken,
  sha256Hex,
  buildSessionCookie,
  checkRateLimit,
} from '../../_shared/security.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';
import { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from '../../_shared/authMiddleware.js';

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const rl = checkRateLimit(`auth:${ip}`, 20, 60000);
  if (!rl.allowed) {
    return jsonResponse({ error: 'RATE_LIMITED', message: 'Too many sign-in attempts. Wait a minute.' }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'Invalid JSON body.' }, 400);
  }

  const credential = body.credential;
  const isAdminLogin = Boolean(body.admin_login);
  const clientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const sessionSecret = String(env.SESSION_SIGNING_SECRET || '').trim();

  if (!clientId || !sessionSecret || clientId.includes('your-google-oauth')) {
    return jsonResponse({
      error: 'AUTH_UNCONFIGURED',
      message: 'Google Sign-In is not configured on this server (GOOGLE_CLIENT_ID / SESSION_SIGNING_SECRET missing).',
    }, 503);
  }

  let googleUser;
  try {
    googleUser = await verifyGoogleIdToken(credential, clientId);
  } catch (err) {
    return jsonResponse({ error: 'INVALID_GOOGLE_TOKEN', message: err.message }, 401);
  }

  let userRes;
  try {
    userRes = await callAppsScript(env, 'upsertGoogleUser', googleUser);
  } catch (err) {
    return jsonResponse({ error: err.code || 'BACKEND_ERROR', message: err.message }, err.status || 502);
  }

  const { user, is_new, admin_role } = userRes.data;
  if (isAdminLogin && !admin_role) {
    return jsonResponse({
      error: 'FORBIDDEN',
      message: 'This Google account is not authorised for the GovtMatch administration portal.',
    }, 403);
  }

  const sessionId = crypto.randomUUID();
  const sidHash = await sha256Hex(sessionId);
  // 1-year persistent login for aspirants; 30-day session for admins
  const ttlSeconds = isAdminLogin ? 30 * 24 * 3600 : 365 * 24 * 3600;
  const expiresAt = Date.now() + ttlSeconds * 1000;

  await callAppsScript(env, 'createSession', {
    session_id_hash: sidHash,
    user_id: user.user_id,
    expires_at: new Date(expiresAt).toISOString(),
  });

  const sessionToken = await signSessionToken({
    user_id: user.user_id,
    email: user.email,
    full_name: user.full_name,
    role: admin_role || user.role,
    admin_role: admin_role || null,
    is_premium: Boolean(admin_role || user.role === 'PREMIUM'),
    onboarding_completed: Boolean(user.onboarding_completed),
    sid_hash: sidHash,
    exp: expiresAt,
  }, sessionSecret);

  const csrfToken = crypto.randomUUID().replace(/-/g, '');
  const isSecure = request.url.startsWith('https://') || (env.APP_URL || '').startsWith('https://');
  const resp = jsonResponse({
    data: {
      user: {
        user_id: user.user_id,
        email: user.email,
        full_name: user.full_name,
        role: admin_role || user.role,
        admin_role: admin_role || null,
        onboarding_completed: Boolean(user.onboarding_completed),
      },
      is_new,
      redirect_to: isAdminLogin
        ? '/admin'
        : (user.onboarding_completed ? '/dashboard' : '/onboarding'),
    },
    message: 'Signed in successfully.',
  });
  resp.headers.append('Set-Cookie', buildSessionCookie(SESSION_COOKIE_NAME, sessionToken, ttlSeconds, isSecure));
  resp.headers.append(
    'Set-Cookie',
    `${CSRF_COOKIE_NAME}=${csrfToken}; Path=/; SameSite=Lax; Max-Age=${ttlSeconds}${isSecure ? '; Secure' : ''}`
  );
  return resp;
}
