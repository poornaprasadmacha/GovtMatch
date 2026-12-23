import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { sqlOne, sqlQuery } from '../../../_shared/databaseClient.js';
import { evaluateCandidateForJob } from '../../../_shared/eligibility.js';
import { recalculateMatchesForJob } from '../../../_shared/automation/matchingService.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;

  const [jobsRes, matchesRes] = await Promise.all([
    sqlQuery(
      env,
      `SELECT j.job_id, j.job_title, j.slug, j.publication_status, j.total_vacancies, o.organisation_name
       FROM job_posts j
       LEFT JOIN organisations o ON o.organisation_id = j.organisation_id
       ORDER BY j.updated_at DESC
       LIMIT 100`
    ),
    sqlQuery(
      env,
      `SELECT m.match_id, m.user_id, u.email, u.full_name, m.job_id, j.job_title,
              m.overall_status, m.status_label, m.applicable_pathway, m.experience_months_calculated, m.recalculated_at
       FROM candidate_match_results m
       LEFT JOIN users u ON u.user_id = m.user_id
       LEFT JOIN job_posts j ON j.job_id = m.job_id
       ORDER BY m.recalculated_at DESC
       LIMIT 50`
    ),
  ]);

  return jsonResponse({
    data: {
      jobs: jobsRes.rows || [],
      recent_matches: matchesRes.rows || [],
    },
  });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();

  if (body.action === 'recalculateJob') {
    const out = await recalculateMatchesForJob(env, String(body.job_id || ''));
    return jsonResponse({ data: out, message: `Recalculated ${out.evaluated} candidate matches (${out.eligible} eligible).` });
  }

  const jobId = String(body.job_id || '');
  const job = await sqlOne(
    env,
    `SELECT j.*, o.organisation_name
     FROM job_posts j LEFT JOIN organisations o ON o.organisation_id = j.organisation_id
     WHERE j.job_id = $1 LIMIT 1`,
    [jobId]
  );
  if (!job && !body.rule_group) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'Select an existing job post or supply rule_group JSON.' }, 400);
  }

  const rules = body.rule_group
    ? [{ rule_group_json: body.rule_group, mandatory: true, rule_version: 1, source_page_reference: 'Admin rule test' }]
    : (await sqlQuery(env, 'SELECT * FROM eligibility_rules WHERE job_id = $1 ORDER BY rule_version DESC', [jobId])).rows || [];
  const relaxations = body.age_relaxations
    || (jobId ? (await sqlQuery(env, 'SELECT * FROM age_relaxations WHERE job_id = $1', [jobId])).rows || [] : []);

  let profile = body.profile || {};
  let qualifications = body.qualifications || [];
  let experience = body.experience || [];
  let certifications = body.certifications || [];
  let preferences = body.preferences || {};

  if (body.user_email || body.user_id) {
    const u = await sqlOne(
      env,
      'SELECT * FROM users WHERE ($1 <> \'\' AND user_id = $1) OR ($2 <> \'\' AND lower(email) = lower($2)) LIMIT 1',
      [String(body.user_id || ''), String(body.user_email || '')]
    );
    if (!u) return jsonResponse({ error: 'NOT_FOUND', message: 'Candidate user not found.' }, 404);
    const [pRow, qRes, eRes, cRes, prefRow] = await Promise.all([
      sqlOne(env, 'SELECT * FROM user_profiles WHERE user_id = $1', [u.user_id]),
      sqlQuery(env, 'SELECT * FROM user_qualifications WHERE user_id = $1', [u.user_id]),
      sqlQuery(env, 'SELECT * FROM user_experience WHERE user_id = $1', [u.user_id]),
      sqlQuery(env, 'SELECT * FROM user_certifications WHERE user_id = $1', [u.user_id]),
      sqlOne(env, 'SELECT * FROM user_preferences WHERE user_id = $1', [u.user_id]),
    ]);
    profile = pRow || {};
    qualifications = qRes.rows || [];
    experience = eRes.rows || [];
    certifications = cRes.rows || [];
    preferences = prefRow || {};
  }

  const evaluation = evaluateCandidateForJob({
    userId: body.user_id || 'admin_tester',
    profile,
    qualifications,
    experience,
    certifications,
    preferences,
    job: job || body.job || { job_id: 'TEST_RULE', age_cutoff_date: '2026-07-01', maximum_age: 35 },
    eligibilityRules: rules,
    ageRelaxations: relaxations,
  });

  return jsonResponse({ data: evaluation });
}
