import { jsonResponse } from '../_shared/security.js';
import { callAppsScript } from '../_shared/appsScriptClient.js';

export async function onRequestGet({ env }) {
  const res = await callAppsScript(env, 'listPlans', {});
  return jsonResponse({ data: res.data || [] }, 200, { 'Cache-Control': 'public, max-age=300' });
}
