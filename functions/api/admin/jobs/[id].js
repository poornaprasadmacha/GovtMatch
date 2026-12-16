import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { callAppsScript } from '../../../_shared/appsScriptClient.js';

export async function onRequestPut({ request, env, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const jobRes = await callAppsScript(env, 'upsertJobPost', { ...body, job_id: params.id }, auth.actor);
  if (body.rule_group) {
    await callAppsScript(env, 'saveEligibilityRules', { job_id: params.id, rule_group: body.rule_group, source_page_reference: body.source_page_reference || '' }, auth.actor);
  }
  if (Array.isArray(body.age_relaxations)) {
    await callAppsScript(env, 'saveAgeRelaxations', { job_id: params.id, relaxations: body.age_relaxations }, auth.actor);
  }
  return jsonResponse({ data: jobRes.data, message: 'Job post updated.' });
}
