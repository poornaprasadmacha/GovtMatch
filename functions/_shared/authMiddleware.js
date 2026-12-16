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
import { getEdgeCachedResponse, putEdgeCachedResponse } from './edgeCache.js';

export const SESSION_COOKIE_NAME = 'gm_session';
export const CSRF_COOKIE_NAME = 'gm_csrf';

export async function getAuthenticatedActor(request, env) {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const secret = String(env.SESSION_SIGNING_SECRET || '').trim();
  if (!secret) return null;

  const session = await verifySessionToken(token, secret);
  if (!session || !session.user_id) return null;

  // Validate session revocation & current role with backend (edge-cached 60s per sid_hash for fast navigation)
  const appsScriptUrl = String(env.APPS_SCRIPT_URL || '').trim();
  if (appsScriptUrl && session.sid_hash) {
    try {
      const cacheKey = new URL(`/__edge_cache/session/${encodeURIComponent(session.sid_hash)}`, request.url).toString();
      const cached = await getEdgeCachedResponse(cacheKey);
      let resData = null;
      if (cached) {
        resData = await cached.json();
      } else {
        const res = await callAppsScript(env, 'validateSession', { session_id_hash: session.sid_hash });
        resData = res.data;
        if (resData && resData.valid) {
          await putEdgeCachedResponse(cacheKey, new Response(JSON.stringify(resData)), 3600);
        }
      }
      if (!resData || !resData.valid) return null;
      const u = resData.user;
      return {
        user_id: u.user_id,
        email: u.email,
        full_name: u.full_name,
        role: resData.admin_role || (resData.is_premium ? 'PREMIUM' : u.role || 'USER'),
        admin_role: resData.admin_role || null,
        is_premium: Boolean(resData.is_premium || resData.admin_role),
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
