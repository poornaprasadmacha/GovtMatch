/**
 * GovtMatch - First-Party Session & Cookie Abstraction
 * Keeps long-lived sessions server-verified inside HttpOnly gm_session cookies
 * while exposing only a short-lived anti-CSRF token (gm_csrf) to browser JS.
 */

import {
  jsonResponse,
  signSessionToken,
  sha256Hex,
  buildSessionCookie,
  clearCookie,
} from './security.js';
import { executeDbAction } from './database.js';
import { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from './authMiddleware.js';

export const USER_SESSION_TTL_SECONDS = 365 * 24 * 3600;
export const ADMIN_SESSION_TTL_SECONDS = 30 * 24 * 3600;
export const CSRF_COOKIE_TTL_SECONDS = 86400;

export function isHttpsRequest(request, env) {
  return request.url.startsWith('https://') || (env.APP_URL || '').startsWith('https://');
}

export function buildCsrfCookie(value, maxAgeSeconds = CSRF_COOKIE_TTL_SECONDS, isSecure = true) {
  return `${CSRF_COOKIE_NAME}=${value}; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}${isSecure ? '; Secure' : ''}`;
}

export function clearAuthCookies(resp, isSecure = true) {
  resp.headers.append('Set-Cookie', clearCookie(SESSION_COOKIE_NAME, isSecure));
  resp.headers.append('Set-Cookie', buildCsrfCookie('', 0, isSecure));
  return resp;
}

/**
 * Create a backing database session and attach first-party HttpOnly session + short-lived CSRF cookies.
 */
export async function issueAuthSessionResponse({
  request,
  env,
  user,
  adminRole = null,
  isNew = false,
  isAdminLogin = false,
  sessionSecret,
  clerkSessionId = undefined,
}) {
  const sessionId = crypto.randomUUID();
  const sidHash = await sha256Hex(sessionId);
  const ttlSeconds = isAdminLogin ? ADMIN_SESSION_TTL_SECONDS : USER_SESSION_TTL_SECONDS;
  const expiresAt = Date.now() + ttlSeconds * 1000;

  try {
    await executeDbAction(env, 'createSession', {
      session_id_hash: sidHash,
      user_id: user.user_id,
      expires_at: new Date(expiresAt).toISOString(),
      ...(clerkSessionId ? { clerk_session_id: clerkSessionId } : {}),
    });
  } catch {
    return jsonResponse(
      { error: 'SESSION_UNAVAILABLE', message: 'Sign-in could not be completed. Please sign in again.' },
      503
    );
  }

  const publicUser = {
    user_id: user.user_id,
    email: user.email,
    full_name: user.full_name,
    role: adminRole || user.role,
    admin_role: adminRole || null,
    is_premium: Boolean(adminRole || user.role === 'PREMIUM'),
    onboarding_completed: Boolean(user.onboarding_completed),
  };

  const sessionToken = await signSessionToken({
    ...publicUser,
    sid_hash: sidHash,
    exp: expiresAt,
  }, sessionSecret);

  const csrfToken = crypto.randomUUID().replace(/-/g, '');
  const isSecure = isHttpsRequest(request, env);
  const resp = jsonResponse({
    data: {
      user: publicUser,
      is_new: isNew,
      redirect_to: isAdminLogin ? '/admin' : '/dashboard',
    },
    message: 'Signed in successfully.',
  });
  resp.headers.append('Set-Cookie', buildSessionCookie(SESSION_COOKIE_NAME, sessionToken, ttlSeconds, isSecure));
  resp.headers.append('Set-Cookie', buildCsrfCookie(csrfToken, CSRF_COOKIE_TTL_SECONDS, isSecure));
  return resp;
}
