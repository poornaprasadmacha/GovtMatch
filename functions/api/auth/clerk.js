import { jsonResponse, checkRateLimit } from '../../_shared/security.js';
import { isClerkConfigured, verifyClerkJwt, fetchClerkUserProfile, verifyClerkSession } from '../../_shared/clerkAuth.js';
import { executeDbAction } from '../../_shared/database.js';
import { issueAuthSessionResponse } from '../../_shared/authSession.js';

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const rl = checkRateLimit(`auth:${ip}`, 25, 60000);
  if (!rl.allowed) {
    return jsonResponse({ error: 'RATE_LIMITED', message: 'Too many sign-in attempts. Wait a minute.' }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'Invalid JSON body.' }, 400);
  }

  const token = body.token;
  const isAdminLogin = Boolean(body.admin_login);
  const sessionSecret = String(env.SESSION_SIGNING_SECRET || '').trim();

  if (!isClerkConfigured(env) || !sessionSecret) {
    return jsonResponse({
      error: 'AUTH_UNCONFIGURED',
      message: 'Clerk authentication is not configured yet (set CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, SESSION_SIGNING_SECRET).',
    }, 503);
  }

  let clerkClaims;
  try {
    clerkClaims = await verifyClerkJwt(token, env, request.url);
  } catch (err) {
    return jsonResponse({ error: 'INVALID_CLERK_TOKEN', message: err.message }, 401);
  }

  let clerkUser;
  try {
    [clerkUser] = await Promise.all([
      fetchClerkUserProfile(clerkClaims.sub, env),
      verifyClerkSession(clerkClaims.sid, clerkClaims.sub, env),
    ]);
  } catch (err) {
    return jsonResponse({ error: 'CLERK_PROFILE_ERROR', message: err.message }, 401);
  }

  let userRes;
  try {
    userRes = await executeDbAction(env, 'upsertClerkUser', clerkUser);
  } catch (err) {
    return jsonResponse({ error: err.code || 'BACKEND_ERROR', message: err.message }, err.status || 502);
  }

  const { user, is_new, admin_role } = userRes.data;
  if (isAdminLogin && !admin_role) {
    return jsonResponse({
      error: 'FORBIDDEN',
      message: 'This account is not authorised for the GovtMatch administration portal.',
    }, 403);
  }

  return issueAuthSessionResponse({
    request,
    env,
    user,
    adminRole: admin_role || null,
    isNew: is_new,
    isAdminLogin,
    sessionSecret,
    clerkSessionId: clerkClaims.sid,
  });
}
