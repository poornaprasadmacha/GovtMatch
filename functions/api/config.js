import { jsonResponse } from '../_shared/security.js';
import { callAppsScript } from '../_shared/appsScriptClient.js';
import { ALL_LOCATIONS, QUALIFICATION_TYPES, DEGREE_NAMES, SPECIALISATIONS, RECRUITMENT_CATEGORIES, SELECTION_PROCESS_OPTIONS, EMPLOYMENT_TYPES, APPLICATION_STATUSES, RESERVATION_CATEGORIES, UPDATE_TYPES } from '../_shared/masters.js';

export async function onRequestGet({ env }) {
  let stats = null;
  const googleClientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const razorpayKeyId = String(env.RAZORPAY_KEY_ID || '').trim();
  const appsScriptUrl = String(env.APPS_SCRIPT_URL || '').trim();
  const appsScriptSecret = String(env.APPS_SCRIPT_SHARED_SECRET || '').trim();
  let backendConfigured = Boolean(appsScriptUrl && appsScriptSecret && !appsScriptUrl.includes('YOUR_DEPLOYMENT_ID'));
  try {
    const res = await callAppsScript(env, 'getPublicStats', {});
    stats = res.data;
  } catch {
    stats = null;
  }

  return jsonResponse({
    data: {
      app_url: String(env.APP_URL || 'https://govtmatch.ceeras.in').trim(),
      google_client_id: googleClientId && !googleClientId.includes('your-google-oauth') ? googleClientId : '',
      razorpay_key_id: razorpayKeyId && !razorpayKeyId.includes('replace_me') ? razorpayKeyId : '',
      payment_mode: env.PAYMENT_MODE || 'test',
      support_email: env.SUPPORT_EMAIL || 'support@ceeras.in',
      demo_mode: String(env.DEMO_MODE || '').toLowerCase() === 'true',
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
  });
}
