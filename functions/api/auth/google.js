import { jsonResponse, verifyGoogleIdToken, checkRateLimit } from '../../_shared/security.js';
import { executeDbAction } from '../../_shared/database.js';
import { isClerkConfigured } from '../../_shared/clerkAuth.js';
import { issueAuthSessionResponse } from '../../_shared/authSession.js';

export async function onRequestPost({ request, env }) {
  if (isClerkConfigured(env)) return jsonResponse({error:'USE_CLERK',message:'Please sign in through Clerk.'},410);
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
    userRes = await executeDbAction(env, 'upsertGoogleUser', googleUser);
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

  return issueAuthSessionResponse({
    request,
    env,
    user,
    adminRole: admin_role || null,
    isNew: is_new,
    isAdminLogin,
    sessionSecret,
  });
}
