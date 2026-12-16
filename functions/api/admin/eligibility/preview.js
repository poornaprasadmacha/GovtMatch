import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { evaluateCandidateForJob } from '../../../_shared/eligibility.js';

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json();
  const evalRes = evaluateCandidateForJob({
    userId: 'admin_preview',
    profile: body.profile || {},
    qualifications: body.qualifications || [],
    experience: body.experience || [],
    certifications: body.certifications || [],
    job: body.job || {},
    eligibilityRules: body.rule_group ? [{ rule_group_json: body.rule_group, mandatory: true, rule_version: 1 }] : (body.eligibility_rules || []),
    ageRelaxations: body.age_relaxations || [],
  });
  return jsonResponse({ data: evalRes });
}
