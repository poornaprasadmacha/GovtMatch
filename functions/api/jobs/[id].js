import { jsonResponse } from '../../_shared/security.js';
import { executeDbAction } from '../../_shared/database.js';
import { getAuthenticatedActor } from '../../_shared/authMiddleware.js';
import { evaluateCandidateForJob } from '../../_shared/eligibility.js';
import { getEdgeCachedResponse, putEdgeCachedResponse } from '../../_shared/edgeCache.js';

import { enrichJobForSeo } from '../../_shared/jobMatcher.js';

export async function onRequestGet({ request, env, params, waitUntil }) {
  const jobId = params.id;
  if (!jobId) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'Job ID is required.' }, 400);
  }

  const actor = await getAuthenticatedActor(request, env);
  const cacheKey = !actor ? new URL(`/__edge_cache/api/jobs/${encodeURIComponent(jobId)}`, request.url).toString() : null;
  if (cacheKey) {
    const cached = await getEdgeCachedResponse(cacheKey);
    if (cached) return cached;
  }

  let jobRes;
  try {
    jobRes = await executeDbAction(env, 'getJobBySlugOrId', { job_id: jobId, slug: jobId });
  } catch (err) {
    return jsonResponse({ error: 'NOT_FOUND', message: err.message }, 404);
  }

  if (jobRes?.data?.publication_status !== 'PUBLISHED') return jsonResponse({error:'NOT_FOUND', message:'Job unavailable.'}, 404);
  const job = enrichJobForSeo(jobRes.data, env);
  let eligibility = null;

  if (actor) {
    try {
      const pRes = await executeDbAction(env, 'getUserFullProfile', {}, actor);
      const bundle = pRes.data;
      const isPremium = Boolean(actor.is_premium || bundle?.subscription?.is_active);
      const fullEval = evaluateCandidateForJob({
        userId: actor.user_id,
        profile: bundle?.profile || {},
        qualifications: bundle?.qualifications || [],
        experience: bundle?.experience || [],
        certifications: bundle?.certifications || [],
        job,
        eligibilityRules: job.eligibility_rules || [],
        ageRelaxations: job.age_relaxations || [],
      });
      eligibility = isPremium
        ? fullEval
        : { overall_status: fullEval.overall_status, stream_matches: fullEval.stream_matches, posts:fullEval.posts, selected_post:fullEval.selected_post, preview_only: true };
    } catch {}
  }

  const resp = jsonResponse({
    data: {
      job,
      eligibility,
      is_demo: jobRes.is_demo,
    },
  }, 200, { 'Cache-Control': actor ? 'private, no-store' : 'public, max-age=120, stale-while-revalidate=240' });

  if (cacheKey) {
    await putEdgeCachedResponse(cacheKey, resp, 120, waitUntil);
  }
  return resp;
}
