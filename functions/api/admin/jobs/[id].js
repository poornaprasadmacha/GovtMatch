import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { executeDbAction } from '../../../_shared/database.js';
import { invalidatePublicJobsEdgeCache } from '../../../_shared/dataCache.js';

export async function onRequestPut({ request, env, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const jobRes = await executeDbAction(env, 'upsertJobPost', { ...body, job_id: params.id }, auth.actor);
  if (body.rule_group) {
    await executeDbAction(env, 'saveEligibilityRules', { job_id: params.id, rule_group: body.rule_group, source_page_reference: body.source_page_reference || '' }, auth.actor);
  }
  if (Array.isArray(body.age_relaxations)) {
    await executeDbAction(env, 'saveAgeRelaxations', { job_id: params.id, relaxations: body.age_relaxations }, auth.actor);
  }
  await invalidatePublicJobsEdgeCache(request.url);
  return jsonResponse({ data: jobRes.data, message: 'Job post updated.' });
}
