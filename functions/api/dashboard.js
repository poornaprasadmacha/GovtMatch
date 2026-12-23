import { computeApplicationStatus } from '../_shared/jobMatcher.js';
import { jsonResponse } from '../_shared/security.js';
import { requireAuth } from '../_shared/authMiddleware.js';
import { getCachedDashboardSummary } from '../_shared/dataCache.js';
import { evaluateCandidateForJob, OVERALL_STATUS } from '../_shared/eligibility.js';
import { isJobVisibleToCandidate } from '../_shared/departmental.js';

function computeProfileCompletion(bundle) {
  const p = bundle?.profile || {};
  const quals = bundle?.qualifications || [];
  const prefs = bundle?.preferences || {};
  const missing = [];
  let score = 0;

  if (bundle?.user?.full_name) score += 10;
  if (p.date_of_birth) score += 20; else missing.push('Date of birth (required for exact age calculation)');
  if (p.domicile_state) score += 15; else missing.push('Domicile state/UT');
  if (p.central_category) score += 15; else missing.push('Reservation category');
  if (quals.length > 0) score += 25; else missing.push('At least one educational qualification');
  if (prefs.recruitment_categories_json) score += 15; else missing.push('Job category preferences');

  return { percentage: Math.min(100, score), missing_fields: missing };
}

export async function onRequestGet({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;

  const summaryData = await getCachedDashboardSummary(env, request.url, auth.actor, waitUntil);
  const { profileBundle, jobs, savedJobs, applications, updates } = summaryData;
  const isPremium = Boolean(auth.actor.is_premium || profileBundle?.subscription?.is_active);
  const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const sevenDaysStr = new Date(Date.now() + (5.5 * 3600 + 7 * 86400) * 1000).toISOString().slice(0, 10);

  const visibleJobs = (jobs || []).filter((job) =>
    ['OPEN','CLOSING_SOON','OPENING_SOON'].includes(computeApplicationStatus(job, todayStr)) &&
    isJobVisibleToCandidate(job, profileBundle?.profile || {}, profileBundle?.experience || [])
  );
  const evaluatedJobs = visibleJobs.map((job) => {
    const evalRes = evaluateCandidateForJob({
      userId: auth.actor.user_id,
      profile: profileBundle?.profile || {},
      qualifications: profileBundle?.qualifications || [],
      experience: profileBundle?.experience || [],
      certifications: profileBundle?.certifications || [],
      job,
      eligibilityRules: job.eligibility_rules || [],
      ageRelaxations: job.age_relaxations || [],
    });
    return {
      ...job,
      stream_matches: evalRes.stream_matches,
      eligibility_status: evalRes.overall_status,
      eligibility: isPremium ? evalRes : { overall_status: evalRes.overall_status, preview_only: true },
    };
  });

  const eligibleJobs = evaluatedJobs.filter((j) =>
    j.eligibility_status === OVERALL_STATUS.ELIGIBLE || j.eligibility_status === OVERALL_STATUS.POTENTIALLY_ELIGIBLE ||
    (j.eligibility_status === OVERALL_STATUS.NEEDS_VERIFICATION && j.stream_matches.length)
  ).sort((a,b)=>Number(b.eligibility_status===OVERALL_STATUS.ELIGIBLE)-Number(a.eligibility_status===OVERALL_STATUS.ELIGIBLE) || Number(b.stream_matches.some(m=>m.specific))-Number(a.stream_matches.some(m=>m.specific)));
  const closingSoon = evaluatedJobs.filter((j) =>
    j.application_end_date && j.application_end_date >= todayStr && j.application_end_date <= sevenDaysStr
  );

  const tracked = new Set([...(savedJobs || []), ...(applications || [])].map(row => row.job_id));
  const trackedJobs = (jobs || []).filter(job => tracked.has(job.job_id))
    .map(({ job_id, slug, job_title, organisation_name, organisation_abbr, recruitment_year, application_start_date, application_end_date, application_end_time }) =>
      ({ job_id, slug, job_title, organisation_name, organisation_abbr, recruitment_year, application_start_date, application_end_date, application_end_time }));
  const completion = computeProfileCompletion(profileBundle);

  const genderKey = String(profileBundle?.profile?.gender || '').trim().toLowerCase();
  const avatar = ['male', 'female'].includes(genderKey) ? genderKey : (auth.actor.avatar || 'tiger');
  return jsonResponse({
    data: {
      user: {
        ...(profileBundle?.user || auth.actor),
        avatar,
        admin_role: auth.actor.admin_role || null,
        is_premium: isPremium,
      },
      profile: profileBundle?.profile || null,
      subscription: profileBundle?.subscription || { status: 'NONE', is_active: false },
      is_premium: isPremium,
      profile_completion: completion,
      stats: {
        eligible_jobs: eligibleJobs.length,
        new_matching_jobs: eligibleJobs.filter((j) => !j.application_start_date || j.application_start_date >= todayStr.slice(0, 7) + '-01').length,
        central_jobs: evaluatedJobs.filter((j) => j.recruitment_scope === 'CENTRAL').length,
        state_jobs: evaluatedJobs.filter((j) => j.recruitment_scope === 'STATE').length,
        psu_jobs: evaluatedJobs.filter((j) => j.recruitment_scope === 'PSU' || j.recruitment_category === 'PSU').length,
        closing_soon: closingSoon.length,
        saved_jobs: (savedJobs || []).length,
        applied_jobs: (applications || []).length,
      },
      tracked_jobs: trackedJobs,
      recommended_jobs: eligibleJobs.slice(0, isPremium ? 6 : 5),
      closing_soon_jobs: closingSoon.slice(0, 6),
      recent_updates: updates || [],
      saved_jobs: savedJobs || [],
      applications: applications || [],
      is_demo: false,
    },
  }, 200, { 'Cache-Control': 'private, no-store' });
}
