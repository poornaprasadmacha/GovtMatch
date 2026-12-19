import { jsonResponse } from '../../_shared/security.js';
import { getAuthenticatedActor } from '../../_shared/authMiddleware.js';
import { evaluateCandidateForJob } from '../../_shared/eligibility.js';
import { getEdgeCachedResponse, putEdgeCachedResponse } from '../../_shared/edgeCache.js';
import { getCachedPublicJobs, getCachedUserProfileBundle } from '../../_shared/dataCache.js';
import { enrichJobForSeo, matchesSearchTerms } from '../../_shared/jobMatcher.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const category = (url.searchParams.get('category') || '').trim();
  const scope = (url.searchParams.get('scope') || '').trim();
  const org = (url.searchParams.get('org') || '').trim();
  const qualification = (url.searchParams.get('qualification') || '').trim().toLowerCase();
  const specialisation = (url.searchParams.get('specialisation') || '').trim().toLowerCase();
  const employmentType = (url.searchParams.get('employment_type') || '').trim();
  const state = (url.searchParams.get('state') || '').trim().toLowerCase();
  const minSalaryRaw = url.searchParams.get('min_salary');
  const minSalary = minSalaryRaw !== null && minSalaryRaw !== '' && Number.isFinite(Number(minSalaryRaw))
    ? Math.max(0, Number(minSalaryRaw))
    : null;
  const ageRaw = url.searchParams.get('age');
  const candidateAge = ageRaw !== null && /^\d+$/.test(ageRaw) && Number(ageRaw) >= 14 && Number(ageRaw) <= 70
    ? Number(ageRaw)
    : null;
  const selectionProcess = (url.searchParams.get('selection_process') || '').trim().toLowerCase();
  const cbtOnly = url.searchParams.get('cbt_only') === 'true';
  const noInterview = url.searchParams.get('no_interview') === 'true';
  const gateRequired = url.searchParams.get('gate_required') === 'true';
  const fresherOnly = url.searchParams.get('fresher') === 'true';
  const eligibilityFilter = (url.searchParams.get('eligibility') || '').trim().toUpperCase();
  const eligibleOnly = url.searchParams.get('eligible_only') === 'true';
  const appStatus = (url.searchParams.get('status') || '').trim().toUpperCase();
  const sort = (url.searchParams.get('sort') || 'latest').trim();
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

  jobs = jobs.map((rawJob) => {
    const j = enrichJobForSeo(rawJob, env, todayStr);
    let eligibility = null;
    if (profileBundle && profileBundle.profile) {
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
      eligibility_status: eligibility ? eligibility.overall_status : null,
    };
  });

  // Filtering
  jobs = jobs.filter((j) => {
    if (q && !matchesSearchTerms(j, q)) return false;
    if (category && j.recruitment_category !== category) return false;
    if (scope && j.recruitment_scope !== scope) return false;
    if (org && j.organisation_id !== org && j.organisation_name !== org) return false;
    if (qualification && !String(j.qualification_summary || '').toLowerCase().includes(qualification) && !JSON.stringify(j.accepted_qualifications_json || '').toLowerCase().includes(qualification)) return false;
    if (specialisation && !String(j.qualification_summary || '').toLowerCase().includes(specialisation) && !JSON.stringify(j.accepted_branches_json || '').toLowerCase().includes(specialisation)) return false;
    if (employmentType && j.employment_type !== employmentType) return false;
    if (state) {
      const locations = Array.isArray(j.locations_list) ? j.locations_list : [];
      const normalizedLocations = locations.map((location) => String(location || '').trim().toLowerCase());
      if (!normalizedLocations.includes('all india') && !normalizedLocations.includes(state)) return false;
    }
    if (minSalary !== null) {
      const offeredSalary = Number(j.salary_max ?? j.salary_min);
      if (!Number.isFinite(offeredSalary) || offeredSalary < minSalary) return false;
    }
    if (candidateAge !== null) {
      const minimumAge = j.minimum_age !== null && j.minimum_age !== '' ? Number(j.minimum_age) : null;
      const maximumAge = j.maximum_age !== null && j.maximum_age !== '' ? Number(j.maximum_age) : null;
      if (minimumAge !== null && Number.isFinite(minimumAge) && candidateAge < minimumAge) return false;
      if (maximumAge !== null && Number.isFinite(maximumAge) && candidateAge > maximumAge) return false;
    }
    const selStr = String(j.selection_process_json || '').toLowerCase();
    if (selectionProcess && !selStr.includes(selectionProcess)) return false;
    if (cbtOnly && !j.is_cbt_only && !selStr.includes('cbt')) return false;
    if (noInterview && !j.is_without_interview) return false;
    if (gateRequired && !j.is_gate_required) return false;
    if (fresherOnly && !j.is_fresher_eligible) return false;
    if (appStatus && j.computed_application_status !== appStatus) return false;
    if (eligibilityFilter && j.eligibility_status !== eligibilityFilter) return false;
    if (eligibleOnly && !['ELIGIBLE', 'POTENTIALLY_ELIGIBLE'].includes(j.eligibility_status)) return false;
    return true;
  });

  // Sorting
  if (sort === 'closing_soon') {
    jobs.sort((a, b) => String(a.application_end_date || '9999-12-31').localeCompare(String(b.application_end_date || '9999-12-31')));
  } else if (sort === 'highest_salary') {
    jobs.sort((a, b) => Number(b.salary_max || b.salary_min || 0) - Number(a.salary_max || a.salary_min || 0));
  } else if (sort === 'org') {
    jobs.sort((a, b) => String(a.organisation_name || '').localeCompare(String(b.organisation_name || '')));
  } else {
    jobs.sort((a, b) => String(b.created_at || b.application_start_date || '').localeCompare(String(a.created_at || a.application_start_date || '')));
  }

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
