/**
 * GovtMatch Autonomous Engine — Candidate Profile Matching & Persistence Service (Section 10 & 14)
 * Deterministically evaluates jobs against candidate profiles using TypeScript/JS + SQL
 * without ever sending candidate PII to Gemini or incurring AI cost.
 */

import { sqlOne, sqlQuery } from '../databaseClient.js';
import { evaluateCandidateForJob, OVERALL_STATUS } from '../eligibility.js';
import { todayIstDateStr } from '../jobMatcher.js';
import { scoreStage2Relevance } from '../payNormalization.js';

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val !== 'string') return val;
  try { return JSON.parse(val); } catch { return fallback; }
}

function normalizeCandidateProfile(row = {}) {
  return {
    date_of_birth: row.date_of_birth || '',
    gender: row.gender || '',
    nationality: row.nationality || 'Indian',
    domicile_state: row.domicile_state || '',
    central_category: row.central_category || '',
    state_category: row.state_category || '',
    obc_ncl_status: row.obc_ncl_status || '',
    ews_status: row.ews_status || '',
    pwbd_status: row.pwbd_status || 'NO',
    disability_category: row.disability_category || '',
    ex_serviceman: row.ex_serviceman || 'NO',
    government_employee: row.government_employee || 'NO',
    departmental_candidate: row.departmental_candidate || 'NO',
    languages_json: parseJson(row.languages_json, []),
    other_conditions: parseJson(row.other_conditions_json, {}),
  };
}

export async function persistMatchResult(env, { userId, job, profileVersion = 1, evalResult }) {
  const matchId = `MTC_${userId}_${job.job_id}`.slice(0, 120);
  const expMonths = Number(evalResult.experience_calculation?.total_months || 0);

  // Compute Stage 2 relevance score using persona-adaptive weights and pay progression normalization.
  const stage2 = scoreStage2Relevance({
    job,
    profile: evalResult.applicable_category_relaxation,
    qualifications: evalResult.rule_results || [],
    experience: { total_months: expMonths },
    overall_status: evalResult.overall_status,
  });

  await sqlQuery(
    env,
    `INSERT INTO candidate_match_results (
       match_id, user_id, job_id, record_id, post_id, profile_version, rule_version,
       stage1_verdict, stage2_relevance_score, score_breakdown_json,
       unlock_questions_json, overall_status, status_label, preference_matched, applicable_pathway,
       applicable_category, applicable_vacancies_json, experience_months_calculated,
       satisfied_requirements_json, unsatisfied_requirements_json, missing_profile_info_json,
       explanation, result_json, recalculated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20::jsonb,$21::jsonb,$22,$23::jsonb,now())
     ON CONFLICT (user_id, job_id) DO UPDATE SET
       record_id = EXCLUDED.record_id,
       post_id = EXCLUDED.post_id,
       profile_version = EXCLUDED.profile_version,
       rule_version = EXCLUDED.rule_version,
       stage1_verdict = EXCLUDED.stage1_verdict,
       stage2_relevance_score = EXCLUDED.stage2_relevance_score,
       score_breakdown_json = EXCLUDED.score_breakdown_json,
       unlock_questions_json = EXCLUDED.unlock_questions_json,
       overall_status = EXCLUDED.overall_status,
       status_label = EXCLUDED.status_label,
       preference_matched = EXCLUDED.preference_matched,
       applicable_pathway = EXCLUDED.applicable_pathway,
       applicable_category = EXCLUDED.applicable_category,
       applicable_vacancies_json = EXCLUDED.applicable_vacancies_json,
       experience_months_calculated = EXCLUDED.experience_months_calculated,
       satisfied_requirements_json = EXCLUDED.satisfied_requirements_json,
       unsatisfied_requirements_json = EXCLUDED.unsatisfied_requirements_json,
       missing_profile_info_json = EXCLUDED.missing_profile_info_json,
       explanation = EXCLUDED.explanation,
       result_json = EXCLUDED.result_json,
       recalculated_at = now()`,
    [
      matchId,
      userId,
      job.job_id,
      String(job.recruitment_record_id || ''),
      String(job.recruitment_post_id || ''),
      Number(profileVersion || 1),
      Number(evalResult.rule_version || 1),
      JSON.stringify(evalResult.stage1_verdict || []),
      Number(stage2.score || 0),
      JSON.stringify(stage2.breakdown || {}),
      JSON.stringify(evalResult.unlock_questions || []),
      evalResult.overall_status,
      String(evalResult.status_label || evalResult.overall_status),
      evalResult.preference_match?.matched !== false,
      String(evalResult.applicable_qualification_pathway || ''),
      String(evalResult.applicable_category_relaxation?.category || ''),
      JSON.stringify(evalResult.applicable_vacancies || {}),
      expMonths,
      JSON.stringify(evalResult.satisfied_requirements || []),
      JSON.stringify(evalResult.unsatisfied_requirements || []),
      JSON.stringify(evalResult.missing_profile_information || []),
      String(evalResult.explanation || '').slice(0, 600),
      JSON.stringify(evalResult),
    ]
  );
  return matchId;
}

/**
 * Recalculate deterministic eligibility across active users for a single published job post.
 */
export async function recalculateMatchesForJob(env, jobId, { limit = 200, cursorUserId = '' } = {}) {
  const job = await sqlOne(
    env,
    `SELECT j.*, o.organisation_name, o.abbreviation AS organisation_abbr
     FROM job_posts j
     LEFT JOIN organisations o ON o.organisation_id = j.organisation_id
     WHERE j.job_id = $1 AND j.publication_status = 'PUBLISHED' LIMIT 1`,
    [jobId]
  );
  if (!job) return { job_id: jobId, evaluated: 0, eligible: 0, last_user_id: cursorUserId };

  const [rulesRes, relaxRes, usersRes] = await Promise.all([
    sqlQuery(env, 'SELECT * FROM eligibility_rules WHERE job_id = $1 ORDER BY rule_version DESC', [jobId]),
    sqlQuery(env, 'SELECT * FROM age_relaxations WHERE job_id = $1', [jobId]),
    sqlQuery(
      env,
      `SELECT u.user_id, up.*, pref.preferred_states_json, pref.recruitment_categories_json
       FROM users u
       JOIN user_profiles up ON up.user_id = u.user_id
       LEFT JOIN user_preferences pref ON pref.user_id = u.user_id
       WHERE u.account_status = 'ACTIVE' AND u.user_id > $1
       ORDER BY u.user_id ASC
       LIMIT $2`,
      [String(cursorUserId || ''), Math.max(1, Math.min(500, Number(limit) || 200))]
    ),
  ]);

  const users = usersRes.rows || [];
  if (!users.length) return { job_id: jobId, evaluated: 0, eligible: 0, last_user_id: cursorUserId };
  const userIds = users.map((u) => u.user_id);

  const [qualsRes, expRes, certsRes] = await Promise.all([
    sqlQuery(env, 'SELECT * FROM user_qualifications WHERE user_id = ANY($1::text[])', [userIds]),
    sqlQuery(env, 'SELECT * FROM user_experience WHERE user_id = ANY($1::text[])', [userIds]),
    sqlQuery(env, 'SELECT * FROM user_certifications WHERE user_id = ANY($1::text[])', [userIds]),
  ]);

  const byUser = (rows, key) => {
    const map = new Map();
    for (const row of rows || []) {
      if (!map.has(row[key])) map.set(row[key], []);
      map.get(row[key]).push(row);
    }
    return map;
  };
  const qualsByUser = byUser(qualsRes.rows, 'user_id');
  const expByUser = byUser(expRes.rows, 'user_id');
  const certsByUser = byUser(certsRes.rows, 'user_id');

  let eligibleCount = 0;
  for (const userRow of users) {
    const evalResult = evaluateCandidateForJob({
      userId: userRow.user_id,
      profile: normalizeCandidateProfile(userRow),
      qualifications: qualsByUser.get(userRow.user_id) || [],
      experience: expByUser.get(userRow.user_id) || [],
      certifications: certsByUser.get(userRow.user_id) || [],
      preferences: userRow,
      job,
      eligibilityRules: rulesRes.rows || [],
      ageRelaxations: relaxRes.rows || [],
    });
    if (evalResult.overall_status === OVERALL_STATUS.ELIGIBLE) eligibleCount++;
    await persistMatchResult(env, {
      userId: userRow.user_id,
      job,
      profileVersion: userRow.profile_version || 1,
      evalResult,
    });
  }

  return {
    job_id: jobId,
    evaluated: users.length,
    eligible: eligibleCount,
    last_user_id: users[users.length - 1].user_id,
  };
}

/**
 * Recalculate deterministic eligibility across open published jobs for one candidate user.
 */
export async function recalculateMatchesForUser(env, userId, { limit = 150 } = {}) {
  const [profileRow, qualsRes, expRes, certsRes, prefRow] = await Promise.all([
    sqlOne(env, 'SELECT * FROM user_profiles WHERE user_id = $1 LIMIT 1', [userId]),
    sqlQuery(env, 'SELECT * FROM user_qualifications WHERE user_id = $1', [userId]),
    sqlQuery(env, 'SELECT * FROM user_experience WHERE user_id = $1', [userId]),
    sqlQuery(env, 'SELECT * FROM user_certifications WHERE user_id = $1', [userId]),
    sqlOne(env, 'SELECT * FROM user_preferences WHERE user_id = $1 LIMIT 1', [userId]),
  ]);
  if (!profileRow) return { user_id: userId, evaluated: 0, eligible: 0 };

  const today = todayIstDateStr();
  const jobsRes = await sqlQuery(
    env,
    `SELECT j.*, o.organisation_name, o.abbreviation AS organisation_abbr
     FROM job_posts j
     LEFT JOIN organisations o ON o.organisation_id = j.organisation_id
     WHERE j.publication_status = 'PUBLISHED'
       AND (j.application_end_date = '' OR j.application_end_date >= $1)
     ORDER BY j.updated_at DESC
     LIMIT $2`,
    [today, Math.max(1, Math.min(300, Number(limit) || 150))]
  );
  const jobs = jobsRes.rows || [];
  if (!jobs.length) return { user_id: userId, evaluated: 0, eligible: 0 };

  const jobIds = jobs.map((j) => j.job_id);
  const [rulesRes, relaxRes] = await Promise.all([
    sqlQuery(env, 'SELECT * FROM eligibility_rules WHERE job_id = ANY($1::text[]) ORDER BY rule_version DESC', [jobIds]),
    sqlQuery(env, 'SELECT * FROM age_relaxations WHERE job_id = ANY($1::text[])', [jobIds]),
  ]);
  const byJob = (rows) => {
    const map = new Map();
    for (const row of rows || []) {
      if (!map.has(row.job_id)) map.set(row.job_id, []);
      map.get(row.job_id).push(row);
    }
    return map;
  };
  const rulesByJob = byJob(rulesRes.rows);
  const relaxByJob = byJob(relaxRes.rows);
  const profile = normalizeCandidateProfile(profileRow);

  let eligibleCount = 0;
  for (const job of jobs) {
    const evalResult = evaluateCandidateForJob({
      userId,
      profile,
      qualifications: qualsRes.rows || [],
      experience: expRes.rows || [],
      certifications: certsRes.rows || [],
      preferences: prefRow || {},
      job,
      eligibilityRules: rulesByJob.get(job.job_id) || [],
      ageRelaxations: relaxByJob.get(job.job_id) || [],
    });
    if (evalResult.overall_status === OVERALL_STATUS.ELIGIBLE) eligibleCount++;
    await persistMatchResult(env, {
      userId,
      job,
      profileVersion: profileRow.profile_version || 1,
      evalResult,
    });
  }
  return { user_id: userId, evaluated: jobs.length, eligible: eligibleCount };
}
