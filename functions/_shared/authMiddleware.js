/**
 * GovtMatch by CEERAS - Request Authentication, RBAC & CSRF Middleware
 */

import {
  parseCookies,
  verifySessionToken,
  verifyCsrf,
  checkRateLimit,
  jsonResponse,
} from './security.js';
import { callAppsScript } from './appsScriptClient.js';

export const SESSION_COOKIE_NAME = 'gm_session';
export const CSRF_COOKIE_NAME = 'gm_csrf';

export async function getAuthenticatedActor(request, env) {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const secret = env.SESSION_SIGNING_SECRET || (env.DEMO_MODE === 'true' ? 'demo-local-signing-secret' : '');
  if (!secret) return null;

  const session = await verifySessionToken(token, secret);
  if (!session || !session.user_id) return null;

  // In non-demo production, validate session revocation & current role with backend
  if (env.DEMO_MODE !== 'true' && env.APPS_SCRIPT_URL && session.sid_hash) {
    try {
      const res = await callAppsScript(env, 'validateSession', { session_id_hash: session.sid_hash });
      if (!res.data || !res.data.valid) return null;
      const u = res.data.user;
      return {
        user_id: u.user_id,
        email: u.email,
        full_name: u.full_name,
        role: res.data.admin_role || (res.data.is_premium ? 'PREMIUM' : u.role || 'USER'),
        admin_role: res.data.admin_role || null,
        is_premium: Boolean(res.data.is_premium || res.data.admin_role),
        onboarding_completed: Boolean(u.onboarding_completed),
        sid_hash: session.sid_hash,
      };
    } catch {
      return null;
    }
  }

  return {
    user_id: session.user_id,
    email: session.email,
    full_name: session.full_name || '',
    role: session.role || 'USER',
    admin_role: session.admin_role || null,
    is_premium: Boolean(session.is_premium || session.role === 'PREMIUM' || session.admin_role),
    onboarding_completed: Boolean(session.onboarding_completed),
    sid_hash: session.sid_hash || '',
  };
}

export async function requireAuth(request, env, options = {}) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const rl = checkRateLimit(`api:${ip}`, options.rateLimit || 120, 60000);
  if (!rl.allowed) {
    return { errorResponse: jsonResponse({ error: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' }, 429) };
  }

  const csrf = verifyCsrf(request, env);
  if (!csrf.ok) {
    return { errorResponse: jsonResponse({ error: 'CSRF_INVALID', message: csrf.reason }, 403) };
  }

  const actor = await getAuthenticatedActor(request, env);
  if (!actor) {
    return { errorResponse: jsonResponse({ error: 'UNAUTHORIZED', message: 'Please sign in to continue.' }, 401) };
  }

  if (options.requireAdmin) {
    if (!actor.admin_role || !['ADMIN', 'SUPER_ADMIN'].includes(actor.admin_role)) {
      return { errorResponse: jsonResponse({ error: 'FORBIDDEN', message: 'Administrator privileges required.' }, 403) };
    }
    if (options.requireSuperAdmin && actor.admin_role !== 'SUPER_ADMIN') {
      return { errorResponse: jsonResponse({ error: 'FORBIDDEN', message: 'Super Administrator privileges required.' }, 403) };
    }
  }

  return { actor };
}
