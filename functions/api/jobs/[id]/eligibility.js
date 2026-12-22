import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { executeDbAction } from '../../../_shared/database.js';
import { evaluateCandidateForJob } from '../../../_shared/eligibility.js';

export async function onRequestGet({ request, env, params }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;

  const [jobRes, profRes] = await Promise.all([
    executeDbAction(env, 'getJobDetails', { job_id: params.id }),
    executeDbAction(env, 'getUserFullProfile', {}, auth.actor),
  ]);

  const job = jobRes.data;
  const bundle = profRes.data;
  const isPremium = Boolean(auth.actor.is_premium || bundle?.subscription?.is_active);

  const evalRes = evaluateCandidateForJob({
    userId: auth.actor.user_id,
    profile: bundle?.profile || {},
    qualifications: bundle?.qualifications || [],
    experience: bundle?.experience || [],
    certifications: bundle?.certifications || [],
    job,
    eligibilityRules: job.eligibility_rules || [],
    ageRelaxations: job.age_relaxations || [],
  });

  if (!isPremium) {
    return jsonResponse({
      data: {
        job_id: job.job_id,
        overall_status: evalRes.overall_status,
        stream_matches: evalRes.stream_matches,
        preview_only: true,
        message: 'Upgrade to GovtMatch Premium (₹49/year) for full condition-by-condition eligibility explanations.',
      },
    }, 200, { 'Cache-Control': 'private, no-store' });
  }

  return jsonResponse({ data: evalRes }, 200, { 'Cache-Control': 'private, no-store' });
}
