import { computeApplicationStatus, todayIstDateStr } from '../../_shared/jobMatcher.js';
import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { getCachedDashboardSummary } from '../../_shared/dataCache.js';
import { evaluateCandidateForJob, OVERALL_STATUS } from '../../_shared/eligibility.js';
import { isJobVisibleToCandidate } from '../../_shared/departmental.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;

  const summaryData = await getCachedDashboardSummary(env, request.url, auth.actor, waitUntil);
  const { profileBundle, jobs } = summaryData;
  const isPremium = Boolean(auth.actor.is_premium || profileBundle?.subscription?.is_active);

  const today = todayIstDateStr();
  const profileObj = profileBundle?.profile || {};
  const expList = profileBundle?.experience || [];
  const evaluated = (jobs || [])
    .filter(job => ['OPEN','CLOSING_SOON','OPENING_SOON'].includes(computeApplicationStatus(job, today)) && isJobVisibleToCandidate(job, profileObj, expList))
    .map((job) => {
    const evalResult = evaluateCandidateForJob({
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
      stream_matches: evalResult.stream_matches,
      eligibility: isPremium ? evalResult : {
        overall_status: evalResult.overall_status,
        rule_version: evalResult.rule_version,
        preview_only: true,
      },
    };
  });

  const order = {
    [OVERALL_STATUS.ELIGIBLE]: 1,
    [OVERALL_STATUS.POTENTIALLY_ELIGIBLE]: 2,
    [OVERALL_STATUS.NEEDS_VERIFICATION]: 3,
    [OVERALL_STATUS.NOT_ELIGIBLE]: 4,
  };
  function priority(item) {
    const status = item.eligibility.overall_status;
    if (status === OVERALL_STATUS.ELIGIBLE) return 0;
    if (status === OVERALL_STATUS.NOT_ELIGIBLE) return 9;
    if (item.stream_matches.some(m=>m.specific)) return 1;
    if (item.stream_matches.length) return 2;
    return 3 + (order[status] || 4);
  }
  evaluated.sort((a,b)=>priority(a)-priority(b));

  const counts = {
    eligible: evaluated.filter((j) => j.eligibility.overall_status === OVERALL_STATUS.ELIGIBLE).length,
    potentially_eligible: evaluated.filter((j) => j.eligibility.overall_status === OVERALL_STATUS.POTENTIALLY_ELIGIBLE).length,
    needs_verification: evaluated.filter((j) => j.eligibility.overall_status === OVERALL_STATUS.NEEDS_VERIFICATION).length,
    not_eligible: evaluated.filter((j) => j.eligibility.overall_status === OVERALL_STATUS.NOT_ELIGIBLE).length,
  };

  return jsonResponse({
    data: {
      items: isPremium ? evaluated : evaluated.slice(0, 5),
      counts,
      saved_job_ids: (summaryData.savedJobs || []).map((item) => item.job_id),
      is_premium: isPremium,
      is_demo: false,
    },
  }, 200, { 'Cache-Control': 'private, no-store' });
}
