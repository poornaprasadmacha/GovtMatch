import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';
import { evaluateCandidateForJob, OVERALL_STATUS } from '../../_shared/eligibility.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;

  const summaryRes = await callAppsScript(env, 'getDashboardSummary', {}, auth.actor);
  const { profileBundle, jobs } = summaryRes.data;
  const isPremium = Boolean(auth.actor.is_premium || profileBundle?.subscription?.is_active);

  const evaluated = (jobs || []).map((job) => {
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
  evaluated.sort((a, b) => (order[a.eligibility.overall_status] || 9) - (order[b.eligibility.overall_status] || 9));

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
      is_premium: isPremium,
      is_demo: summaryRes.is_demo,
    },
  }, 200, { 'Cache-Control': 'private, no-store' });
}
