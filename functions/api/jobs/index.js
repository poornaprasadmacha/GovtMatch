import { jsonResponse } from '../../_shared/security.js';
import { getAuthenticatedActor } from '../../_shared/authMiddleware.js';
import { evaluateCandidateForJob } from '../../_shared/eligibility.js';
import { getEdgeCachedResponse, putEdgeCachedResponse } from '../../_shared/edgeCache.js';
import { getCachedPublicJobs, getCachedUserProfileBundle } from '../../_shared/dataCache.js';
import { enrichJobForSeo } from '../../_shared/jobMatcher.js';
import { isJobVisibleToCandidate } from '../../_shared/departmental.js';
import { filterJobListings } from '../../_shared/jobFilters.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 15)));

  const actor = await getAuthenticatedActor(request, env);
  const publicCacheKey = !actor && !url.search ? new URL(`/__edge_cache${url.pathname}`, request.url).toString() : null;
  if (publicCacheKey) {
    const cached = await getEdgeCachedResponse(publicCacheKey);
    if (cached) return cached;
  }

  let jobsRes;
  try {
    jobsRes = await getCachedPublicJobs(env, request.url, waitUntil);
  } catch (err) {
    return jsonResponse({ error: err.code || 'BACKEND_ERROR', message: err.message }, err.status || 503);
  }

  let jobs = jobsRes.data || [];
  const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

  let profileBundle = null;
  if (actor) {
    try {
      profileBundle = await getCachedUserProfileBundle(env, request.url, actor, waitUntil);
    } catch {}
  }

  const filters = new URLSearchParams(url.searchParams);
  const personalised = filters.has('eligibility') || filters.has('eligible_only');
  if (personalised) {
    filters.delete('eligibility');
    filters.delete('eligible_only');
  }
  jobs = filterJobListings(jobs.map(raw => enrichJobForSeo(raw, env, todayStr)), filters);
  if (profileBundle?.profile) {
    jobs = jobs.filter((j) => isJobVisibleToCandidate(j, profileBundle.profile, profileBundle.experience || []));
  }
  jobs = jobs.map((j, index) => {
    let eligibility = null;
    if (profileBundle?.profile && (personalised || (index >= (page - 1) * limit && index < page * limit))) {
      eligibility = evaluateCandidateForJob({
        userId: actor.user_id,
        profile: profileBundle.profile,
        qualifications: profileBundle.qualifications || [],
        experience: profileBundle.experience || [],
        certifications: profileBundle.certifications || [],
        job: j,
        eligibilityRules: j.eligibility_rules || [],
        ageRelaxations: j.age_relaxations || [],
      });
    }

    return {
      ...j,
      stream_matches: eligibility?.stream_matches || [],
      eligibility_status: eligibility ? eligibility.overall_status : null,
      unlock_questions: eligibility?.unlock_questions || [],
    };
  });

  if (personalised) jobs = filterJobListings(jobs, url.searchParams);
  const total = jobs.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paged = jobs.slice((page - 1) * limit, page * limit);

  const cacheHeader = actor || url.search ? 'private, no-store' : 'public, max-age=120, stale-while-revalidate=240';
  const resp = jsonResponse({
    data: { items: paged, is_demo: jobsRes.is_demo },
    pagination: { page, limit, total, total_pages: totalPages },
  }, 200, { 'Cache-Control': cacheHeader });

  if (publicCacheKey) {
    await putEdgeCachedResponse(publicCacheKey, resp, 120, waitUntil);
  }
  return resp;
}
