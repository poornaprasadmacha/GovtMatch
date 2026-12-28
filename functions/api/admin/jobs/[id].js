import { refreshPublished } from '../../../_shared/generatePages.js';
import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { executeDbAction } from '../../../_shared/database.js';
import { invalidatePublicJobsEdgeCache } from '../../../_shared/dataCache.js';

export async function onRequestPatch({ request, env, waitUntil, params }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json().catch(() => null);
  if (Array.isArray(body?.streams)) {
    const result = await executeDbAction(env,'updateJobStreams',{job_id:params.id,streams:body.streams,previous:body.previous},auth.actor);
    if(!result.data) return jsonResponse({error:'NOT_FOUND',message:'Job post not found.'},404);
    await invalidatePublicJobsEdgeCache(request.url,result.data.slug);
    await refreshPublished(env,waitUntil,row=>row.job_id===params.id);
    return jsonResponse({data:result.data,message:'Streams saved.'});
  }
  if (body && body.application_fee_json && typeof body.application_fee_json === 'object' && !Array.isArray(body.application_fee_json)) {
    const result = await executeDbAction(env, 'updateJobApplicationFee', { job_id: params.id, application_fee_json: body.application_fee_json }, auth.actor);
    if (!result.data) return jsonResponse({ error: 'NOT_FOUND', message: 'Job post not found.' }, 404);
    await invalidatePublicJobsEdgeCache(request.url, result.data.slug);
    await refreshPublished(env, waitUntil, row => row.job_id === params.id);
    return jsonResponse({ data: result.data, message: 'Application fee saved.' });
  }
  if (!body || typeof body.job_description !== 'string' || body.job_description.length > 12000) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'Enter a description of up to 12,000 characters.' }, 400);
  }
  const result = await executeDbAction(env, 'updateJobDescription', { job_id: params.id, job_description: body.job_description }, auth.actor);
  if (!result.data) return jsonResponse({ error: 'NOT_FOUND', message: 'Job post not found.' }, 404);
  await invalidatePublicJobsEdgeCache(request.url, result.data.slug);
  await refreshPublished(env,waitUntil,row=>row.job_id===params.id);
  return jsonResponse({ data: result.data, message: 'Job description saved.' });
}

export async function onRequestPut({ request, env, waitUntil, params }) {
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
  await refreshPublished(env,waitUntil,row=>row.job_id===params.id);
  return jsonResponse({ data: jobRes.data, message: 'Job post updated.' });
}
