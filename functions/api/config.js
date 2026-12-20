import { jsonResponse } from '../_shared/security.js';
import { executeDbAction, isDatabaseConfigured } from '../_shared/database.js';
import { parseClerkFrontendApi } from '../_shared/clerkAuth.js';
import { getEdgeCachedResponse, putEdgeCachedResponse } from '../_shared/edgeCache.js';
import { ALL_LOCATIONS, QUALIFICATION_TYPES, DEGREE_NAMES, SPECIALISATIONS, RECRUITMENT_CATEGORIES, SELECTION_PROCESS_OPTIONS, EMPLOYMENT_TYPES, APPLICATION_STATUSES, RESERVATION_CATEGORIES, UPDATE_TYPES } from '../_shared/masters.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const lightweight = new URL(request.url).searchParams.has('light');
  const cacheKey = new URL('/__edge_cache/api/config' + (lightweight ? '/light' : ''), request.url).toString();
  const cached = await getEdgeCachedResponse(cacheKey);
  if (cached) return cached;

  let stats = null;
  const backendConfigured = isDatabaseConfigured(env);

  if (backendConfigured && !lightweight) {
    try {
      // Cap cold-start wait on /api/config to 2.5s so page boot never stalls
      const res = await Promise.race([
        executeDbAction(env, 'getPublicStats', {}),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
      ]);
      stats = res.data;
    } catch {
      stats = null;
    }
  }

  const clerkPk = String(env.CLERK_PUBLISHABLE_KEY || '').trim();
  const validClerkPk = clerkPk && !clerkPk.includes('YOUR_') && (clerkPk.startsWith('pk_test_') || clerkPk.startsWith('pk_live_')) ? clerkPk : '';
  const clerkFapi = String(env.CLERK_FRONTEND_API || parseClerkFrontendApi(validClerkPk) || '').trim();
  const googleClientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const razorpayKeyId = String(env.RAZORPAY_KEY_ID || '').trim();

  const resp = jsonResponse({
    data: {
      app_url: String(env.APP_URL || 'https://govtmatch.ceeras.in').trim(),
      auth_provider: validClerkPk ? 'clerk' : 'google',
      clerk_publishable_key: validClerkPk,
      clerk_frontend_api: clerkFapi,
      google_client_id: googleClientId && !googleClientId.includes('your-google-oauth') ? googleClientId : '',
      razorpay_key_id: razorpayKeyId && !razorpayKeyId.includes('replace_me') ? razorpayKeyId : '',
      payment_mode: env.PAYMENT_MODE || 'test',
      support_email: env.SUPPORT_EMAIL || 'support@ceeras.in',
      demo_mode: false,
      backend_configured: backendConfigured,
      stats,
      masters: {
        locations: ALL_LOCATIONS,
        qualification_types: QUALIFICATION_TYPES,
        degree_names: DEGREE_NAMES,
        specialisations: SPECIALISATIONS,
        recruitment_categories: RECRUITMENT_CATEGORIES,
        selection_process: SELECTION_PROCESS_OPTIONS,
        employment_types: EMPLOYMENT_TYPES,
        application_statuses: APPLICATION_STATUSES,
        reservation_categories: RESERVATION_CATEGORIES,
        update_types: UPDATE_TYPES,
      },
    },
  }, 200, { 'Cache-Control': 'public, max-age=120, stale-while-revalidate=300' });

  await putEdgeCachedResponse(cacheKey, resp, 120, waitUntil);
  return resp;
}
