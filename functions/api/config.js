import { jsonResponse } from '../_shared/security.js';
import { callAppsScript } from '../_shared/appsScriptClient.js';
import { ALL_LOCATIONS, QUALIFICATION_TYPES, DEGREE_NAMES, SPECIALISATIONS, RECRUITMENT_CATEGORIES, SELECTION_PROCESS_OPTIONS, EMPLOYMENT_TYPES, APPLICATION_STATUSES, RESERVATION_CATEGORIES, UPDATE_TYPES } from '../_shared/masters.js';

export async function onRequestGet({ env }) {
  let stats = null;
  let backendConfigured = Boolean(env.APPS_SCRIPT_URL && env.APPS_SCRIPT_SHARED_SECRET && !env.APPS_SCRIPT_URL.includes('YOUR_DEPLOYMENT_ID'));
  try {
    const res = await callAppsScript(env, 'getPublicStats', {});
    stats = res.data;
  } catch {
    stats = null;
  }

  return jsonResponse({
    data: {
      app_url: env.APP_URL || 'https://govtmatch.ceeras.in',
      google_client_id: env.GOOGLE_CLIENT_ID && !env.GOOGLE_CLIENT_ID.includes('your-google-oauth') ? env.GOOGLE_CLIENT_ID : '',
      razorpay_key_id: env.RAZORPAY_KEY_ID && !env.RAZORPAY_KEY_ID.includes('replace_me') ? env.RAZORPAY_KEY_ID : '',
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
