import { publicUpdates } from './publicUpdates.js';
import { availableJobSlug, availableUpdateSlug } from './jobSlugs.js';
import { validateStreams } from '../../public/assets/js/streams.js';
// Shared relational data actions used by the Pages Functions.

import { sqlQuery, sqlOne, databaseProvider, ensureAdditiveDatabaseSchema } from './databaseClient.js';
import { enqueueTransactional, notificationDatabaseReady } from './notificationQueue.js';
import { isResendConfigured, renderEmailTemplate, sendResendEmail } from './resendEmail.js';
import { buildJobSlug, buildOrgSlug, buildUpdateSlug, getCanonicalBase, slugify } from './seoCatalog.js';
import { enqueueIndexingEvent, processIndexingQueue, isIndexNowConfigured, isGoogleIndexingConfigured } from './indexingApi.js';
import { evaluateCandidateForJob, OVERALL_STATUS } from './eligibility.js';
import { safeAnalyticsPayload } from './analyticsPrivacy.js';
import { validateNotificationImport } from './notificationImport.js';
import { importNotificationDrafts } from './notificationImportStore.js';

function genId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function parseJsonValue(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function preferenceList(value) {
  const parsed = parseJsonValue(value, []);
  return Array.isArray(parsed) ? parsed.map((item) => String(item || '').trim()).filter(Boolean) : [];
}

function normalizePreference(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function profileFromCandidateRow(candidate) {
  return {
    date_of_birth: candidate.date_of_birth || '',
    gender: candidate.gender || '',
    nationality: candidate.nationality || 'Indian',
    domicile_state: candidate.domicile_state || '',
    central_category: candidate.central_category || '',
    state_category: candidate.state_category || '',
    obc_ncl_status: candidate.obc_ncl_status || '',
    ews_status: candidate.ews_status || '',
    pwbd_status: candidate.pwbd_status || 'NO',
    disability_category: candidate.disability_category || '',
    ex_serviceman: candidate.ex_serviceman || 'NO',
    government_employee: candidate.government_employee || 'NO',
    departmental_candidate: candidate.departmental_candidate || 'NO',
    languages_json: parseJsonValue(candidate.languages_json, []),
    other_conditions: parseJsonValue(candidate.other_conditions_json, {}),
  };
}

function preferencesMatchJob(candidate, job) {
  const prefCategories = preferenceList(candidate.recruitment_categories_json);
  if (prefCategories.length > 0) {
    const availableCategories = new Set([
      normalizePreference(job.recruitment_category),
      normalizePreference(job.recruitment_scope),
    ]);
    if (!prefCategories.some((category) => availableCategories.has(normalizePreference(category)))) return false;
  }

  const prefStates = preferenceList(candidate.preferred_states_json);
  if (prefStates.length > 0 && !prefStates.some((state) => normalizePreference(state) === 'allindia')) {
    const locations = preferenceList(job.locations_json);
    if (locations.length > 0 && !locations.some((location) => normalizePreference(location) === 'allindia')) {
      const preferred = new Set(prefStates.map(normalizePreference));
      if (!locations.some((location) => preferred.has(normalizePreference(location)))) return false;
    }
  }

  const prefSelection = preferenceList(candidate.selection_process_json);
  const jobSelection = preferenceList(job.selection_process_json).map(normalizePreference);
  if (prefSelection.length > 0 && jobSelection.length > 0) {
    if (!prefSelection.some((selection) => jobSelection.includes(normalizePreference(selection)))) return false;
  }

  const prefEmployment = preferenceList(candidate.employment_types_json);
  if (prefEmployment.length > 0 && !prefEmployment.some((type) => normalizePreference(type) === normalizePreference(job.employment_type))) {
    return false;
  }

  return true;
}

function nextWeeklyDeliveryAt(now = new Date()) {
  const istNow = new Date(now.getTime() + 330 * 60 * 1000);
  const daysUntilMonday = (8 - istNow.getUTCDay()) % 7;
  const mondayMorningIst = new Date(Date.UTC(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate() + daysUntilMonday,
    8,
    0,
    0
  ));
  if (mondayMorningIst <= istNow) mondayMorningIst.setUTCDate(mondayMorningIst.getUTCDate() + 7);
  return new Date(mondayMorningIst.getTime() - 330 * 60 * 1000).toISOString();
}

function alertDeliveryAt(frequency) {
  return String(frequency || 'DAILY').toUpperCase() === 'WEEKLY' ? nextWeeklyDeliveryAt() : nowIso();
}

async function filterCurrentCandidateMatches(env, candidate, jobs) {
  if (!jobs.length) return [];
  const jobIds = jobs.map((job) => job.job_id);
  const [qualificationsRes, experienceRes, certificationsRes, rulesRes, relaxationsRes] = await Promise.all([
    sqlQuery(env, 'SELECT * FROM user_qualifications WHERE user_id = $1', [candidate.user_id]),
    sqlQuery(env, 'SELECT * FROM user_experience WHERE user_id = $1', [candidate.user_id]),
    sqlQuery(env, 'SELECT * FROM user_certifications WHERE user_id = $1', [candidate.user_id]),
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
  const relaxationsByJob = byJob(relaxationsRes.rows);
  const profile = profileFromCandidateRow(candidate);
  const qualifications = qualificationsRes.rows || [];
  const experience = experienceRes.rows || [];
  const certifications = certificationsRes.rows || [];

  return jobs.filter((job) => {
    if (!preferencesMatchJob(candidate, job)) return false;
    const result = evaluateCandidateForJob({
      userId: candidate.user_id,
      profile,
      qualifications,
      experience,
      certifications,
      job,
      eligibilityRules: rulesByJob.get(job.job_id) || [],
      ageRelaxations: relaxationsByJob.get(job.job_id) || [],
    });
    return [OVERALL_STATUS.ELIGIBLE, OVERALL_STATUS.POTENTIALLY_ELIGIBLE].includes(result.overall_status);
  });
}

function invalidVacancyData(message) {
  const err = new Error(message);
  err.status = 400;
  err.code = 'INVALID_VACANCY_BREAKDOWN';
  return err;
}

function normalizeCategoryVacancies(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { data: {}, verticalTotal: null };
  const structured = ['fresh', 'backlog', 'pwbd_suitability'].some((key) => Object.prototype.hasOwnProperty.call(value, key));
  if (!structured) return { data: value, verticalTotal: null };

  const allowedCategories = ['UR', 'EWS', 'SC', 'ST', 'OBC_NCL'];
  const data = {};
  let verticalTotal = null;
  let hasVerticalCounts = false;
  for (const group of ['fresh', 'backlog']) {
    if (!Object.prototype.hasOwnProperty.call(value, group)) continue;
    const rawGroup = value[group];
    if (!rawGroup || typeof rawGroup !== 'object' || Array.isArray(rawGroup)) {
      throw invalidVacancyData(`${group} vacancy counts must be an object by category.`);
    }
    const entries = Object.entries(rawGroup);
    if (entries.length > 0 && entries.length !== allowedCategories.length) {
      throw invalidVacancyData(`Enter all five ${group} category counts, using zero where there are no vacancies.`);
    }
    const normalized = {};
    for (const [category, rawCount] of entries) {
      if (!allowedCategories.includes(category)) throw invalidVacancyData(`Unknown vacancy category: ${category}.`);
      const count = Number(rawCount);
      if (!Number.isInteger(count) || count < 0) throw invalidVacancyData('Vacancy counts must be non-negative whole numbers.');
      normalized[category] = count;
    }
    data[group] = normalized;
    if (entries.length > 0) hasVerticalCounts = true;
  }

  if (hasVerticalCounts) {
    if (!data.fresh || Object.keys(data.fresh).length !== allowedCategories.length) {
      throw invalidVacancyData('Enter all five fresh category counts before adding a vacancy breakdown.');
    }
    const fresh = data.fresh;
    const backlog = data.backlog || {};
    const totals = {};
    for (const category of allowedCategories) {
      totals[category] = Number(fresh[category] || 0) + Number(backlog[category] || 0);
    }
    verticalTotal = Object.values(totals).reduce((sum, count) => sum + count, 0);
    data.total = totals;
  }

  if (Object.prototype.hasOwnProperty.call(value, 'pwbd_suitability')) {
    if (!Array.isArray(value.pwbd_suitability)) throw invalidVacancyData('PwBD suitability counts must be a list of category and count rows.');
    const seen = new Set();
    data.pwbd_suitability = value.pwbd_suitability.map((item) => {
      const category = String(item?.category || '').trim().slice(0, 100);
      const count = Number(item?.count);
      if (!category || !Number.isInteger(count) || count < 0) throw invalidVacancyData('Each PwBD row needs a category label and non-negative whole-number count.');
      const key = category.toLowerCase();
      if (seen.has(key)) throw invalidVacancyData(`Duplicate PwBD category: ${category}.`);
      seen.add(key);
      return { category, count };
    });
  }

  return { data, verticalTotal };
}

function todayIstStr() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function addCalendarYearsIso(isoDate, years) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const targetY = y + years;
  // Leap-year handling: Feb 29 becomes Feb 28 in non-leap target years
  if (m === 2 && d === 29) {
    const isLeap = (targetY % 4 === 0 && targetY % 100 !== 0) || targetY % 400 === 0;
    return `${targetY}-02-${isLeap ? '29' : '28'}`;
  }
  return `${targetY}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function isSuperAdminEmail(env, email) {
  return Boolean(email) && String(env?.SUPER_ADMIN_EMAIL || '')
    .split(',').some(entry => entry.trim().toLowerCase() === email.trim().toLowerCase());
}

async function resolveAdminRoleForEmail(env, email) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail) return null;
  if (isSuperAdminEmail(env, cleanEmail)) return 'SUPER_ADMIN';

  const row = await sqlOne(
    env,
    'SELECT admin_role FROM admins WHERE LOWER(email) = LOWER($1) AND active = TRUE LIMIT 1',
    [cleanEmail]
  );
  return row ? row.admin_role : null;
}

async function requireAdminActor(env, actor, requireSuper = false) {
  if (!actor || (!actor.email && !actor.user_id)) {
    const err = new Error('Authentication required.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  let role = await resolveAdminRoleForEmail(env, actor.email);
  if (!role && actor.user_id) {
    const u = await sqlOne(env, 'SELECT email, role FROM users WHERE user_id = $1 LIMIT 1', [actor.user_id]);
    if (u) {
      role = await resolveAdminRoleForEmail(env, u.email);
      if (!role && ['ADMIN', 'SUPER_ADMIN'].includes(u.role)) role = u.role;
    }
  }
  if (!role || (requireSuper && role !== 'SUPER_ADMIN')) {
    const err = new Error('Administrator privileges required.');
    err.status = 403;
    err.code = 'FORBIDDEN';
    throw err;
  }
  return { ...actor, admin_role: role };
}

async function logAudit(env, actorId, actorRole, actionType, targetType, targetId, meta = {}) {
  try {
    await sqlQuery(
      env,
      `INSERT INTO audit_logs (audit_id, actor_user_id, actor_role, action_type, target_type, target_id, metadata_json, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [genId('AUD'), String(actorId || ''), String(actorRole || ''), actionType, targetType, String(targetId || ''), JSON.stringify(meta), nowIso()]
    );
  } catch {}
}

async function queueEmailInternal(env, userId, emailType, jobIds = [], dedupKey, priority = 5, scheduledAt = '') {
  if (notificationDatabaseReady(env)) return false;
  const qid = genId('EMQ');
  const now = nowIso();
  try {
    const result = await sqlQuery(
      env,
      `INSERT INTO email_queue (queue_id, user_id, email_type, job_ids_json, deduplication_key, scheduled_at, priority, processing_status, retry_count, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', 0, $8)
       ON CONFLICT (deduplication_key) DO NOTHING RETURNING queue_id`,
      [qid, userId, emailType, JSON.stringify(jobIds || []), dedupKey, scheduledAt || now, priority, now]
    );
    return Boolean(result.rows?.length);
  } catch {
    return false;
  }
}

async function tryImmediateEmailSend(env, user, emailType, jobs = [], dedupKey) {
  if (notificationDatabaseReady(env)) return;
  if (!user?.email || !isResendConfigured(env)) return;
  const appUrl = String(env?.APP_URL || 'https://govtmatch.ceeras.in').trim();
  try {
    const { subject, html } = renderEmailTemplate({ emailType, user, jobs, appUrl });
    const sent = await sendResendEmail(env, { to: user.email, subject, html });
    if (sent.sent) {
      await sqlQuery(
        env,
        `UPDATE email_queue SET processing_status = 'SENT', processed_at = $1 WHERE deduplication_key = $2`,
        [nowIso(), dedupKey]
      );
      await sqlQuery(
        env,
        `INSERT INTO email_logs (email_log_id, queue_id, user_id, email_type, delivery_status, provider_message_id, error_code, sent_at)
         VALUES ($1, $2, $3, $4, 'SENT', $5, '', $6)`,
        [genId('ELG'), dedupKey, user.user_id, emailType, sent.id || '', nowIso()]
      );
    }
  } catch (err) {
    await sqlQuery(
      env,
      `UPDATE email_queue SET retry_count = retry_count + 1 WHERE deduplication_key = $1`,
      [dedupKey]
    ).catch(() => {});
  }
}

export async function processEmailQueue(env, limit = 25) {
  if (notificationDatabaseReady(env)) return {processed:0,sent:0,failed:0,skipped:true};
  if (!isResendConfigured(env)) {
    return { processed: 0, sent: 0, failed: 0, skipped: true, reason: 'RESEND_API_KEY not configured' };
  }
  const appUrl = String(env?.APP_URL || 'https://govtmatch.ceeras.in').trim();
  const processStartedAt = nowIso();
  const res = await sqlQuery(
    env,
    `SELECT * FROM email_queue
     WHERE processing_status = 'PENDING'
       AND scheduled_at <= $1
       AND (next_retry_at = '' OR next_retry_at <= $1)
     ORDER BY priority ASC, scheduled_at ASC, created_at ASC LIMIT $2`,
    [processStartedAt, limit]
  );
  const items = res.rows || [];
  let sentCount = 0;
  let failedCount = 0;

  for (const item of items) {
    const user = await sqlOne(
      env,
      `SELECT u.user_id, u.email, u.full_name, u.account_status,
              up.date_of_birth, up.gender, up.nationality, up.domicile_state,
              up.central_category, up.state_category, up.obc_ncl_status, up.pwbd_status,
              up.disability_category, up.ex_serviceman, up.government_employee,
              up.departmental_candidate, up.other_conditions_json,
              p.email_enabled, p.preferred_states_json, p.recruitment_categories_json,
              p.selection_process_json, p.employment_types_json, p.email_frequency
       FROM users u LEFT JOIN user_preferences p ON p.user_id = u.user_id
       LEFT JOIN user_profiles up ON up.user_id = u.user_id
       WHERE u.user_id = $1 LIMIT 1`,
      [item.user_id]
    );
    if (!user || user.account_status !== 'ACTIVE' || !user.email || !user.email_enabled) {
      await sqlQuery(env, `UPDATE email_queue SET processing_status = 'SKIPPED', processed_at = $1 WHERE queue_id = $2`, [nowIso(), item.queue_id]);
      continue;
    }
    let jobIds = [];
    try { jobIds = JSON.parse(item.job_ids_json || '[]'); } catch {}
    let jobs = [];
    if (item.email_type === 'EXAM_ANSWER_KEY_UPDATE') {
      const exam = Array.isArray(jobIds) ? jobIds[0] : null;
      const subscription = exam?.exam_instance_id ? await sqlOne(env,
        'SELECT subscription_id FROM exam_update_subscriptions WHERE user_id=$1 AND exam_instance_id=$2 AND active=TRUE LIMIT 1',
        [user.user_id,exam.exam_instance_id]) : null;
      if (!subscription) {
        await sqlQuery(env, `UPDATE email_queue SET processing_status = 'SKIPPED', processed_at = $1 WHERE queue_id = $2`, [nowIso(), item.queue_id]);
        continue;
      }
      jobs = exam ? [exam] : [];
    } else if (Array.isArray(jobIds) && jobIds.length > 0) {
      const jr = await sqlQuery(
        env,
        `SELECT j.*, COALESCE(o.organisation_name, '') AS organisation_name
         FROM job_posts j LEFT JOIN organisations o ON j.organisation_id = o.organisation_id
         WHERE j.job_id = ANY($1::text[])
           AND j.publication_status = 'PUBLISHED'
           AND (j.application_end_date = '' OR j.application_end_date >= $2)`,
        [jobIds, todayIstStr()]
      );
      jobs = jr.rows || [];
      if (item.email_type === 'DAILY_DIGEST') {
        jobs = await filterCurrentCandidateMatches(env, user, jobs);
      }
    }
    if (item.email_type === 'DAILY_DIGEST' && jobs.length === 0) {
      await sqlQuery(env, `UPDATE email_queue SET processing_status = 'SKIPPED', processed_at = $1 WHERE queue_id = $2`, [nowIso(), item.queue_id]);
      continue;
    }
    try {
      const { subject, html } = renderEmailTemplate({ emailType: item.email_type, user, jobs, appUrl });
      const sent = await sendResendEmail(env, { to: user.email, subject, html });
      const now = nowIso();
      await sqlQuery(env, `UPDATE email_queue SET processing_status = 'SENT', processed_at = $1 WHERE queue_id = $2`, [now, item.queue_id]);
      await sqlQuery(
        env,
        `INSERT INTO email_logs (email_log_id, queue_id, user_id, email_type, delivery_status, provider_message_id, error_code, sent_at)
         VALUES ($1, $2, $3, $4, 'SENT', $5, '', $6)`,
        [genId('ELG'), item.queue_id, user.user_id, item.email_type, sent.id || '', now]
      );
      sentCount++;
    } catch (err) {
      failedCount++;
      const nextRetry = Number(item.retry_count || 0) + 1;
      const status = nextRetry >= 3 ? 'FAILED' : 'PENDING';
      await sqlQuery(
        env,
        `UPDATE email_queue SET processing_status = $1, retry_count = $2, next_retry_at = $3 WHERE queue_id = $4`,
        [status, nextRetry, nowIso(), item.queue_id]
      );
      await sqlQuery(
        env,
        `INSERT INTO email_logs (email_log_id, queue_id, user_id, email_type, delivery_status, provider_message_id, error_code, sent_at)
         VALUES ($1, $2, $3, $4, 'FAILED', '', $5, $6)`,
        [genId('ELG'), item.queue_id, user.user_id, item.email_type, String(err.message || 'SEND_ERROR').slice(0, 120), nowIso()]
      );
    }
  }
  return { processed: items.length, sent: sentCount, failed: failedCount };
}

async function getActiveOrLatestSubscription(env, userId) {
  const res = await sqlQuery(
    env,
    'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY expiry_date DESC, created_at DESC LIMIT 10',
    [userId]
  );
  const subs = res.rows || [];
  if (subs.length === 0) return null;
  const today = todayIstStr();
  const active = subs.find((s) => s.status === 'ACTIVE' && s.expiry_date >= today);
  return { ...(active || subs[0]), is_active: Boolean(active) };
}

async function hasActiveSubscription(env, userId) {
  const today = todayIstStr();
  const row = await sqlOne(
    env,
    `SELECT subscription_id FROM subscriptions WHERE user_id = $1 AND status = 'ACTIVE' AND expiry_date >= $2 LIMIT 1`,
    [userId, today]
  );
  return Boolean(row);
}

async function listPublishedJobsEnriched(env) {
  const [jobsRes, rulesRes, relaxRes] = await Promise.all([
    sqlQuery(
      env,
      `SELECT j.*,
              COALESCE(o.organisation_name, '') AS organisation_name,
              COALESCE(o.abbreviation, '') AS organisation_abbr,
              COALESCE(o.slug, '') AS organisation_slug,
              COALESCE(o.state, '') AS organisation_state,
              COALESCE(o.official_website, '') AS organisation_website,
              COALESCE(n.advertisement_number, '') AS advertisement_number,
              COALESCE(n.notification_title, '') AS notification_title,
              COALESCE(n.recruitment_year, '') AS recruitment_year,
              COALESCE(n.notification_date, '') AS notification_date,
              COALESCE(n.notification_pdf_url, '') AS notification_pdf_url,
              COALESCE(NULLIF(j.official_source_url, ''), n.official_source_url, '') AS official_source_url,
              COALESCE(n.application_url, '') AS application_url,
              COALESCE(NULLIF(j.source_verified_at, ''), n.source_verified_at, '') AS source_verified_at
       FROM job_posts j
       LEFT JOIN organisations o ON j.organisation_id = o.organisation_id
       LEFT JOIN notifications n ON j.notification_id = n.notification_id
       WHERE j.publication_status = 'PUBLISHED' AND n.publication_status = 'PUBLISHED'
       ORDER BY j.created_at DESC`
    ),
    sqlQuery(
      env,
      `SELECT r.* FROM eligibility_rules r
       INNER JOIN job_posts j ON r.job_id = j.job_id
       WHERE j.publication_status = 'PUBLISHED'
       ORDER BY r.rule_version DESC`
    ),
    sqlQuery(
      env,
      `SELECT a.* FROM age_relaxations a
       INNER JOIN job_posts j ON a.job_id = j.job_id
       WHERE j.publication_status = 'PUBLISHED'`
    ),
  ]);

  const rulesByJob = new Map();
  for (const r of rulesRes.rows || []) {
    if (!rulesByJob.has(r.job_id)) rulesByJob.set(r.job_id, []);
    rulesByJob.get(r.job_id).push(r);
  }
  const relaxByJob = new Map();
  for (const a of relaxRes.rows || []) {
    if (!relaxByJob.has(a.job_id)) relaxByJob.set(a.job_id, []);
    relaxByJob.get(a.job_id).push(a);
  }

  return (jobsRes.rows || []).map((j) => ({
    ...j,
    eligibility_rules: rulesByJob.get(j.job_id) || [],
    age_relaxations: relaxByJob.get(j.job_id) || [],
  }));
}

async function queueMatchingAlertsForNotification(env, jobIds, notificationId) {
  const ids = [...new Set((jobIds || []).map((id) => String(id || '')).filter(Boolean))];
  if (ids.length === 0) return { candidates_checked: 0, matched_candidates: 0, alerts_queued: 0 };

  const today = todayIstStr();
  const [jobsRes, rulesRes, relaxationsRes, usersRes] = await Promise.all([
    sqlQuery(
      env,
      `SELECT j.* FROM job_posts j
       WHERE j.job_id = ANY($1::text[])
         AND j.publication_status = 'PUBLISHED'
         AND j.application_end_date <> ''
         AND j.application_end_date >= $2`,
      [ids, today]
    ),
    sqlQuery(
      env,
      `SELECT r.* FROM eligibility_rules r
       WHERE r.job_id = ANY($1::text[])
       ORDER BY r.rule_version DESC`,
      [ids]
    ),
    sqlQuery(env, 'SELECT * FROM age_relaxations WHERE job_id = ANY($1::text[])', [ids]),
    sqlQuery(
      env,
      `SELECT u.user_id, u.email,
              up.date_of_birth, up.gender, up.nationality, up.domicile_state,
              up.central_category, up.state_category, up.obc_ncl_status, up.pwbd_status,
              up.disability_category, up.ex_serviceman, up.government_employee,
              up.departmental_candidate, up.other_conditions_json,
              p.preferred_states_json, p.recruitment_categories_json,
              p.selection_process_json, p.employment_types_json, p.email_frequency
       FROM users u
       INNER JOIN user_preferences p ON p.user_id = u.user_id
       LEFT JOIN user_profiles up ON up.user_id = u.user_id
       WHERE u.account_status = 'ACTIVE' AND p.email_enabled = TRUE AND u.email <> ''`
    ),
  ]);

  const rulesByJob = new Map();
  for (const rule of rulesRes.rows || []) {
    if (!rulesByJob.has(rule.job_id)) rulesByJob.set(rule.job_id, []);
    rulesByJob.get(rule.job_id).push(rule);
  }
  const relaxationsByJob = new Map();
  for (const relaxation of relaxationsRes.rows || []) {
    if (!relaxationsByJob.has(relaxation.job_id)) relaxationsByJob.set(relaxation.job_id, []);
    relaxationsByJob.get(relaxation.job_id).push(relaxation);
  }
  const jobs = (jobsRes.rows || []).map((job) => ({
    ...job,
    eligibility_rules: rulesByJob.get(job.job_id) || [],
    age_relaxations: relaxationsByJob.get(job.job_id) || [],
  }));
  const candidates = usersRes.rows || [];
  if (jobs.length === 0 || candidates.length === 0) {
    return { candidates_checked: candidates.length, matched_candidates: 0, alerts_queued: 0 };
  }

  const alertItems = [];
  const batchSize = 100;
  for (let start = 0; start < candidates.length; start += batchSize) {
    const candidateBatch = candidates.slice(start, start + batchSize);
    const candidateIds = candidateBatch.map((candidate) => candidate.user_id);
    const [qualificationsRes, experienceRes, certificationsRes] = await Promise.all([
      sqlQuery(env, 'SELECT * FROM user_qualifications WHERE user_id = ANY($1::text[])', [candidateIds]),
      sqlQuery(env, 'SELECT * FROM user_experience WHERE user_id = ANY($1::text[])', [candidateIds]),
      sqlQuery(env, 'SELECT * FROM user_certifications WHERE user_id = ANY($1::text[])', [candidateIds]),
    ]);

    const groupByUser = (rows) => {
      const grouped = new Map();
      for (const row of rows || []) {
        if (!grouped.has(row.user_id)) grouped.set(row.user_id, []);
        grouped.get(row.user_id).push(row);
      }
      return grouped;
    };
    const qualificationsByUser = groupByUser(qualificationsRes.rows);
    const experienceByUser = groupByUser(experienceRes.rows);
    const certificationsByUser = groupByUser(certificationsRes.rows);

    for (const candidate of candidateBatch) {
      const profile = profileFromCandidateRow(candidate);
      const qualifications = qualificationsByUser.get(candidate.user_id) || [];
      const experience = experienceByUser.get(candidate.user_id) || [];
      const certifications = certificationsByUser.get(candidate.user_id) || [];
      const matchedJobIds = [];

      for (const job of jobs) {
        if (!preferencesMatchJob(candidate, job)) continue;
        const result = evaluateCandidateForJob({
          userId: candidate.user_id,
          profile,
          qualifications,
          experience,
          certifications,
          job,
          eligibilityRules: job.eligibility_rules,
          ageRelaxations: job.age_relaxations,
        });
        // Imported records may contain unverified notice details. Only fully
        // eligible candidates receive their alerts until the rules are verified.
        const alertStatuses = String(job.job_id).startsWith('JOB_IMP_')
          ? [OVERALL_STATUS.ELIGIBLE]
          : [OVERALL_STATUS.ELIGIBLE, OVERALL_STATUS.POTENTIALLY_ELIGIBLE];
        if (alertStatuses.includes(result.overall_status)) {
          matchedJobIds.push(job.job_id);
        }
      }

      if (matchedJobIds.length > 0) {
        alertItems.push({
          queue_id: genId('EMQ'),
          user_id: candidate.user_id,
          job_ids_json: JSON.stringify(matchedJobIds),
          deduplication_key: `MATCH_${candidate.user_id}_${notificationId}`,
          scheduled_at: alertDeliveryAt(candidate.email_frequency),
        });
      }
    }
  }

  let alertsQueued = 0;
  for (let start = 0; start < alertItems.length; start += batchSize) {
    const batch = alertItems.slice(start, start + batchSize);
    const queued = await sqlQuery(
      env,
      `INSERT INTO email_queue (
         queue_id, user_id, email_type, job_ids_json, deduplication_key, scheduled_at,
         priority, processing_status, retry_count, created_at
       )
       SELECT q.queue_id, q.user_id, 'DAILY_DIGEST', q.job_ids_json, q.deduplication_key,
              q.scheduled_at, 3, 'PENDING', 0, $6
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[])
         AS q(queue_id, user_id, job_ids_json, deduplication_key, scheduled_at)
       ON CONFLICT (deduplication_key) DO NOTHING
       RETURNING queue_id`,
      [
        batch.map((item) => item.queue_id),
        batch.map((item) => item.user_id),
        batch.map((item) => item.job_ids_json),
        batch.map((item) => item.deduplication_key),
        batch.map((item) => item.scheduled_at),
        nowIso(),
      ]
    );
    alertsQueued += queued.rows?.length || 0;
  }

  return {
    candidates_checked: candidates.length,
    matched_candidates: alertItems.length,
    alerts_queued: alertsQueued,
  };
}

export async function executeRelationalAction(env, action, payload = {}, actor = {}) {
  switch (action) {
    case 'health': {
      await sqlQuery(env, 'SELECT 1 AS ok');
      if (databaseProvider(env) === 'neon') {
        let schema = await sqlOne(env, "SELECT version FROM schema_migrations WHERE version='4.0.0'").catch(() => null);
        if (!schema) {
          const legacy = await sqlOne(env, "SELECT version FROM schema_migrations LIMIT 1").catch(() => null);
          if (legacy) {
            await ensureAdditiveDatabaseSchema(env).catch(() => {});
            schema = await sqlOne(env, "SELECT version FROM schema_migrations WHERE version='4.0.0'").catch(() => null);
          }
        }
        if (!schema) throw Object.assign(new Error('Initialize the GovtMatch database schema first.'), { status: 503, code: 'SCHEMA_NOT_READY' });
      }
      return {
        status: 'ok',
        database: databaseProvider(env),
        schema_version: '4.0.0',
        timezone: 'Asia/Kolkata',
        email_provider: notificationDatabaseReady(env)
          ? (env.SENDPULSE_CLIENT_ID && env.SENDPULSE_CLIENT_SECRET && env.SENDPULSE_FROM_EMAIL ? 'sendpulse' : 'unconfigured')
          : (isResendConfigured(env) ? 'resend' : 'unconfigured'),
        timestamp: nowIso(),
      };
    }

    case 'getPublicStats': {
      const today = todayIstStr();
      const sevenDays = addDaysIso(today, 7);
      const row = await sqlOne(
        env,
        `SELECT
           (SELECT COUNT(*)::int FROM job_posts WHERE publication_status = 'PUBLISHED') AS published_jobs,
           (SELECT COUNT(*)::int FROM job_posts WHERE publication_status = 'PUBLISHED' AND application_end_date >= $1 AND application_end_date <= $2) AS closing_soon,
           (SELECT COUNT(*)::int FROM job_posts WHERE publication_status = 'PUBLISHED' AND recruitment_scope = 'CENTRAL') AS central_jobs,
           (SELECT COUNT(*)::int FROM job_posts WHERE publication_status = 'PUBLISHED' AND recruitment_scope = 'STATE') AS state_jobs,
           (SELECT COUNT(*)::int FROM job_posts WHERE publication_status = 'PUBLISHED' AND (recruitment_category = 'PSU' OR recruitment_scope = 'PSU')) AS psu_jobs,
           (SELECT COUNT(*)::int FROM organisations) AS organisations_count,
           (SELECT COUNT(*)::int FROM job_updates) AS updates_count`,
        [today, sevenDays]
      );
      return row || {
        published_jobs: 0, closing_soon: 0, central_jobs: 0, state_jobs: 0, psu_jobs: 0, organisations_count: 0, updates_count: 0,
      };
    }

    case 'upsertClerkUser':
    case 'upsertGoogleUser': {
      const clerkId = String(payload.clerk_user_id || '').trim() || null;
      const googleSub = String(payload.google_subject || clerkId || '').trim();
      const email = String(payload.email || '').toLowerCase().trim();
      if (!email || (!clerkId && !googleSub)) {
        throw new Error('Verified user identifier and email are required.');
      }

      const now = nowIso();
      const existing = await sqlOne(
        env,
        `SELECT * FROM users WHERE ($1::text IS NOT NULL AND clerk_user_id = $1)
            OR ($2 <> '' AND google_subject = $2)
            OR LOWER(email) = LOWER($3)
         LIMIT 1`,
        [clerkId, googleSub, email]
      );

      const adminRole = await resolveAdminRoleForEmail(env, email);

      if (!existing) {
        const userId = genId('USR');
        const newUser = await sqlOne(
          env,
          `INSERT INTO users (user_id, clerk_user_id, google_subject, email, full_name, avatar_url, role, account_status, onboarding_completed, created_at, updated_at, last_login_at, deleted_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', FALSE, $8, $9, $10, '')
           RETURNING *`,
          [
            userId,
            clerkId,
            googleSub,
            email,
            String(payload.full_name || '').slice(0, 200),
            String(payload.avatar_url || '').slice(0, 500),
            adminRole || 'USER',
            now,
            now,
            now,
          ]
        );
        const dedup = `WELCOME_${userId}`;
        await queueEmailInternal(env, userId, 'WELCOME', [], dedup, 2).catch(() => false);
        await enqueueTransactional(env, userId, 'WELCOME', userId).catch(() => false);
        await tryImmediateEmailSend(env, newUser, 'WELCOME', [], dedup).catch(() => {});
        return { user: newUser, is_new: true, admin_role: adminRole };
      }

      if (existing.account_status !== 'ACTIVE' && !(clerkId && existing.account_status === 'CLERK_BLOCKED')) {
        throw new Error('This account is inactive.');
      }

      let effectiveRole = adminRole || 'USER';
      if (!adminRole && (await hasActiveSubscription(env, existing.user_id))) {
        effectiveRole = 'PREMIUM';
      }

      const updated = await sqlOne(
        env,
        `UPDATE users
         SET clerk_user_id = COALESCE($1, clerk_user_id),
             account_status = CASE WHEN account_status='CLERK_BLOCKED' AND $1::text IS NOT NULL THEN 'ACTIVE' ELSE account_status END,
             google_subject = CASE WHEN $2 <> '' THEN $2 ELSE google_subject END,
             email = $3,
             full_name = CASE WHEN $4 <> '' THEN $4 ELSE full_name END,
             avatar_url = CASE WHEN $5 <> '' THEN $5 ELSE avatar_url END,
             role = $6,
             updated_at = $7,
             last_login_at = $7
         WHERE user_id = $8
         RETURNING *`,
        [
          clerkId,
          googleSub,
          email,
          String(payload.full_name || '').slice(0, 200),
          String(payload.avatar_url || '').slice(0, 500),
          effectiveRole,
          now,
          existing.user_id,
        ]
      );
      return { user: updated, is_new: false, admin_role: adminRole };
    }

    case 'createSession': {
      const sid = String(payload.clerk_session_id || '');
      if (sid && notificationDatabaseReady(env)) {
        const revoked = await sqlOne(
          env,
          'SELECT 1 AS revoked FROM clerk_session_revocations WHERE clerk_session_id = $1 LIMIT 1',
          [sid]
        ).catch(() => null);
        if (revoked) throw new Error('This session was revoked. Sign in again.');
      }
      const userRow = await sqlOne(
        env,
        "SELECT 1 AS active FROM users WHERE user_id = $1 AND account_status = 'ACTIVE' LIMIT 1",
        [payload.user_id]
      );
      if (!userRow) throw new Error('This account is inactive.');
      await sqlQuery(
        env,
        `INSERT INTO sessions (session_id_hash, user_id, created_at, expires_at, revoked_at, clerk_session_id)
         VALUES ($1, $2, $3, $4, '', $5)
         ON CONFLICT (session_id_hash) DO NOTHING`,
        [payload.session_id_hash, payload.user_id, nowIso(), payload.expires_at, sid]
      );
      return { created: true };
    }

    case 'validateSession': {
      const hash = String(payload.session_id_hash || '');
      // A single fresh read keeps revocation, admin access and membership in sync.
      const row = await sqlOne(env,
        `SELECT u.user_id, u.email, u.full_name, u.role, u.onboarding_completed, p.gender,
                (SELECT a.admin_role FROM admins a
                   WHERE LOWER(a.email) = LOWER(TRIM(u.email)) AND a.active = TRUE LIMIT 1) AS admin_role,
                EXISTS (SELECT 1 FROM subscriptions sub
                   WHERE sub.user_id = u.user_id AND sub.status = 'ACTIVE' AND sub.expiry_date >= $2) AS is_premium
           FROM sessions s
           JOIN users u ON u.user_id = s.user_id
           LEFT JOIN user_profiles p ON p.user_id = u.user_id
          WHERE s.session_id_hash = $1 AND COALESCE(s.revoked_at, '') = ''
            AND s.expires_at > $3 AND u.account_status = 'ACTIVE'
          LIMIT 1`, [hash, todayIstStr(), nowIso()]);
      if (!row) return { valid: false };
      const { admin_role, is_premium, ...user } = row;
      const adminRole = isSuperAdminEmail(env, user.email) ? 'SUPER_ADMIN' : admin_role;
      return { valid: true, user, admin_role: adminRole, is_premium: is_premium === true };
    }

    case 'revokeSession': {
      await sqlQuery(
        env,
        'UPDATE sessions SET revoked_at = $1 WHERE session_id_hash = $2',
        [nowIso(), String(payload.session_id_hash || '')]
      );
      return { revoked: true };
    }

    case 'deleteUserAccount': {
      const userId = actor.user_id;
      if (!userId) throw new Error('Authentication required.');
      const now = nowIso();
      if (notificationDatabaseReady(env)) {
        await sqlQuery(env, 'DELETE FROM notification_jobs WHERE user_id=$1', [userId]);
        await sqlQuery(env, 'DELETE FROM notification_digests WHERE user_id=$1', [userId]);
        await sqlQuery(env, 'DELETE FROM push_devices WHERE user_id=$1', [userId]);
        await sqlQuery(env, 'DELETE FROM notification_preferences WHERE user_id=$1', [userId]);
        await sqlQuery(env, 'DELETE FROM mailrelay_recipients WHERE user_id=$1', [userId]);
      }
      const deleted = await sqlOne(
        env,
        `WITH target_user AS MATERIALIZED (
           SELECT user_id, email FROM users WHERE user_id = $1
         ),
         deleted_profiles AS (
           DELETE FROM user_profiles USING target_user WHERE user_profiles.user_id = target_user.user_id RETURNING user_profiles.user_id
         ),
         deleted_qualifications AS (
           DELETE FROM user_qualifications USING target_user WHERE user_qualifications.user_id = target_user.user_id RETURNING user_qualifications.user_id
         ),
         deleted_experience AS (
           DELETE FROM user_experience USING target_user WHERE user_experience.user_id = target_user.user_id RETURNING user_experience.user_id
         ),
         deleted_certifications AS (
           DELETE FROM user_certifications USING target_user WHERE user_certifications.user_id = target_user.user_id RETURNING user_certifications.user_id
         ),
         deleted_preferences AS (
           DELETE FROM user_preferences USING target_user WHERE user_preferences.user_id = target_user.user_id RETURNING user_preferences.user_id
         ),
         deleted_saved_jobs AS (
           DELETE FROM saved_jobs USING target_user WHERE saved_jobs.user_id = target_user.user_id RETURNING saved_jobs.user_id
         ),
         deleted_applications AS (
           DELETE FROM applications USING target_user WHERE applications.user_id = target_user.user_id RETURNING applications.user_id
         ),
         deleted_reports AS (
           DELETE FROM reports USING target_user WHERE reports.user_id = target_user.user_id RETURNING reports.user_id
         ),
         deleted_email_queue AS (
           DELETE FROM email_queue USING target_user WHERE email_queue.user_id = target_user.user_id RETURNING email_queue.user_id
         ),
         deleted_email_logs AS (
           DELETE FROM email_logs USING target_user WHERE email_logs.user_id = target_user.user_id RETURNING email_logs.user_id
         ),
         deleted_exam_subscriptions AS (
           DELETE FROM exam_update_subscriptions USING target_user WHERE exam_update_subscriptions.user_id = target_user.user_id RETURNING exam_update_subscriptions.user_id
         ),
         deleted_exam_submissions AS (
           DELETE FROM exam_submissions USING target_user WHERE exam_submissions.user_id = target_user.user_id RETURNING exam_submissions.submission_id
         ),
         revoked_sessions AS (
           UPDATE sessions SET revoked_at = $2
           FROM target_user WHERE sessions.user_id = target_user.user_id AND sessions.revoked_at = ''
           RETURNING sessions.session_id_hash
         ),
         redacted_audit AS (
           UPDATE audit_logs
           SET actor_user_id = target_user.user_id,
               target_id = CASE WHEN LOWER(audit_logs.target_id) = LOWER(target_user.email) THEN target_user.user_id ELSE audit_logs.target_id END,
               metadata_json = '{}'
           FROM target_user WHERE LOWER(audit_logs.actor_user_id) = LOWER(target_user.email)
           RETURNING audit_logs.audit_id
         ),
         redacted_admin AS (
           UPDATE admins SET email = 'deleted+' || target_user.user_id || '@deleted.invalid',
                             user_id = '', active = FALSE, updated_at = $2
           FROM target_user WHERE LOWER(admins.email) = LOWER(target_user.email)
           RETURNING admins.admin_id
         ),
         redacted_user AS (
           UPDATE users SET email = 'deleted+' || users.user_id || '@deleted.invalid',
                            clerk_user_id = NULL, google_subject = NULL,
                            full_name = 'Deleted User', avatar_url = '', role = 'USER',
                            account_status = 'DELETED', onboarding_completed = FALSE,
                            last_login_at = '', deleted_at = $2, updated_at = $2
           FROM target_user WHERE users.user_id = target_user.user_id
           RETURNING users.user_id
         )
         SELECT user_id FROM redacted_user`,
        [userId, now]
      );
      if (!deleted) throw new Error('User account not found.');
      await logAudit(env, userId, actor.role || 'USER', 'ACCOUNT_DELETED', 'USER', userId, {});
      return { deleted: true, financial_records_retained: true };
    }

    case 'getUserFullProfile': {
      const userId = actor.user_id;
      if (!userId) throw new Error('Authentication required.');
      const [user, profile, qualRes, expRes, certRes, govtEmpRes, prefs, subscription] = await Promise.all([
        sqlOne(env, 'SELECT * FROM users WHERE user_id = $1 LIMIT 1', [userId]),
        sqlOne(env, 'SELECT * FROM user_profiles WHERE user_id = $1 LIMIT 1', [userId]),
        sqlQuery(env, 'SELECT * FROM user_qualifications WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        sqlQuery(env, 'SELECT * FROM user_experience WHERE user_id = $1 ORDER BY start_date DESC', [userId]),
        sqlQuery(env, 'SELECT * FROM user_certifications WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        sqlQuery(env, 'SELECT * FROM user_govt_employment WHERE user_id = $1 ORDER BY regular_service_start_date DESC', [userId]).catch(() => ({ rows: [] })),
        sqlOne(env, 'SELECT * FROM user_preferences WHERE user_id = $1 LIMIT 1', [userId]),
        getActiveOrLatestSubscription(env, userId),
      ]);
      return {
        user,
        profile,
        qualifications: qualRes.rows || [],
        experience: expRes.rows || [],
        certifications: certRes.rows || [],
        govt_employment: govtEmpRes.rows || [],
        preferences: prefs,
        subscription,
      };
    }

    case 'updateUserProfile': {
      const userId = actor.user_id;
      if (!userId) throw new Error('Authentication required.');
      const now = nowIso();
      if (payload.full_name || payload.onboarding_completed !== undefined) {
        await sqlQuery(
          env,
          `UPDATE users
           SET full_name = COALESCE(NULLIF($1, ''), full_name),
               onboarding_completed = COALESCE($2, onboarding_completed),
               updated_at = $3
           WHERE user_id = $4`,
          [
            payload.full_name ? String(payload.full_name).slice(0, 200) : '',
            payload.onboarding_completed !== undefined ? Boolean(payload.onboarding_completed) : null,
            now,
            userId,
          ]
        );
      }

      const existing = await sqlOne(env, 'SELECT * FROM user_profiles WHERE user_id = $1 LIMIT 1', [userId]);
      const pickStr = (key, fallback = '') => (payload[key] !== undefined ? String(payload[key] ?? '') : String(existing?.[key] ?? fallback));
      const pickNum = (key, fallback = null) => {
        if (payload[key] !== undefined) {
          if (payload[key] === '' || payload[key] === null) return null;
          const n = Number(payload[key]);
          return Number.isFinite(n) ? n : fallback;
        }
        return existing?.[key] !== undefined && existing?.[key] !== null ? Number(existing[key]) : fallback;
      };
      const existingTier3 = parseJsonValue(existing?.tier3_details_json, {});
      const incomingTier3 = payload.tier3_details !== undefined
        ? (typeof payload.tier3_details === 'string' ? parseJsonValue(payload.tier3_details, {}) : (payload.tier3_details || {}))
        : (payload.tier3_details_json !== undefined ? parseJsonValue(payload.tier3_details_json, {}) : null);
      const mergedTier3 = incomingTier3 ? { ...existingTier3, ...incomingTier3 } : existingTier3;
      const existingOther = parseJsonValue(existing?.other_conditions_json, {});
      const mergedOther = payload.other_conditions !== undefined
        ? { ...existingOther, ...(payload.other_conditions || {}) }
        : existingOther;
      const langs = payload.languages !== undefined
        ? (Array.isArray(payload.languages) ? payload.languages : [])
        : (payload.languages_json !== undefined ? parseJsonValue(payload.languages_json, []) : parseJsonValue(existing?.languages_json, []));

      const row = await sqlOne(
        env,
        `INSERT INTO user_profiles (
           profile_id, user_id, date_of_birth, gender, nationality, domicile_state,
           central_category, state_category, obc_ncl_status, ews_status, pwbd_status, disability_category,
           ex_serviceman, government_employee, departmental_candidate, languages_json, other_conditions_json,
           substantive_pay_level, substantive_pay_scale_type, macp_pay_level, regular_service_start_date,
           pwbd_percentage, pwbd_benchmark, lasik_surgery, lasik_date, color_blindness,
           chest_unexpanded_cm, chest_expanded_cm, height_cm, ap_ts_local_zone, ap_ts_local_district,
           study_mode_default, tier3_details_json, profile_version, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33::jsonb,1,$34)
         ON CONFLICT (user_id) DO UPDATE SET
           date_of_birth = EXCLUDED.date_of_birth,
           gender = EXCLUDED.gender,
           nationality = EXCLUDED.nationality,
           domicile_state = EXCLUDED.domicile_state,
           central_category = EXCLUDED.central_category,
           state_category = EXCLUDED.state_category,
           obc_ncl_status = EXCLUDED.obc_ncl_status,
           ews_status = EXCLUDED.ews_status,
           pwbd_status = EXCLUDED.pwbd_status,
           disability_category = EXCLUDED.disability_category,
           ex_serviceman = EXCLUDED.ex_serviceman,
           government_employee = EXCLUDED.government_employee,
           departmental_candidate = EXCLUDED.departmental_candidate,
           languages_json = EXCLUDED.languages_json,
           other_conditions_json = EXCLUDED.other_conditions_json,
           substantive_pay_level = EXCLUDED.substantive_pay_level,
           substantive_pay_scale_type = EXCLUDED.substantive_pay_scale_type,
           macp_pay_level = EXCLUDED.macp_pay_level,
           regular_service_start_date = EXCLUDED.regular_service_start_date,
           pwbd_percentage = EXCLUDED.pwbd_percentage,
           pwbd_benchmark = EXCLUDED.pwbd_benchmark,
           lasik_surgery = EXCLUDED.lasik_surgery,
           lasik_date = EXCLUDED.lasik_date,
           color_blindness = EXCLUDED.color_blindness,
           chest_unexpanded_cm = EXCLUDED.chest_unexpanded_cm,
           chest_expanded_cm = EXCLUDED.chest_expanded_cm,
           height_cm = EXCLUDED.height_cm,
           ap_ts_local_zone = EXCLUDED.ap_ts_local_zone,
           ap_ts_local_district = EXCLUDED.ap_ts_local_district,
           study_mode_default = EXCLUDED.study_mode_default,
           tier3_details_json = EXCLUDED.tier3_details_json,
           profile_version = user_profiles.profile_version + 1,
           updated_at = EXCLUDED.updated_at
         RETURNING *`,
        [
          genId('PRF'),
          userId,
          pickStr('date_of_birth', ''),
          pickStr('gender', ''),
          pickStr('nationality', 'Indian'),
          pickStr('domicile_state', ''),
          pickStr('central_category', ''),
          pickStr('state_category', ''),
          pickStr('obc_ncl_status', ''),
          pickStr('ews_status', ''),
          pickStr('pwbd_status', 'NO'),
          pickStr('disability_category', ''),
          pickStr('ex_serviceman', 'NO'),
          pickStr('government_employee', 'NO'),
          pickStr('departmental_candidate', 'NO'),
          JSON.stringify(langs),
          JSON.stringify(mergedOther),
          pickStr('substantive_pay_level', ''),
          pickStr('substantive_pay_scale_type', ''),
          pickStr('macp_pay_level', ''),
          pickStr('regular_service_start_date', ''),
          pickNum('pwbd_percentage', 0) ?? 0,
          payload.pwbd_benchmark !== undefined ? Boolean(payload.pwbd_benchmark) : Boolean(existing?.pwbd_benchmark),
          pickStr('lasik_surgery', 'NO'),
          pickStr('lasik_date', ''),
          pickStr('color_blindness', 'NO'),
          pickNum('chest_unexpanded_cm', null),
          pickNum('chest_expanded_cm', null),
          pickNum('height_cm', null),
          pickStr('ap_ts_local_zone', ''),
          pickStr('ap_ts_local_district', ''),
          pickStr('study_mode_default', 'Full-time Regular'),
          JSON.stringify(mergedTier3),
          now,
        ]
      );
      return row;
    }

    case 'upsertQualification': {
      const userId = actor.user_id;
      const now = nowIso();
      const id = payload.qualification_id ? String(payload.qualification_id) : genId('QUL');
      const subjectsJson = JSON.stringify(Array.isArray(payload.subjects) ? payload.subjects : parseJsonValue(payload.subjects_json, []));
      const ugcDeemedApproved = payload.ugc_deemed_approved !== undefined ? Boolean(payload.ugc_deemed_approved) : true;
      const aicteApproved = payload.aicte_approved !== undefined ? Boolean(payload.aicte_approved) : true;
      const amieDate = String(payload.amie_enrolment_date || '');
      const pctTrunc = payload.percentage_truncated !== undefined && payload.percentage_truncated !== '' && payload.percentage_truncated !== null ? Number(payload.percentage_truncated) : null;
      const convFactor = payload.university_conversion_factor !== undefined && payload.university_conversion_factor !== '' && payload.university_conversion_factor !== null ? Number(payload.university_conversion_factor) : null;
      if (payload.qualification_id) {
        const res = await sqlOne(
          env,
          `UPDATE user_qualifications SET
             qualification_type=$1, degree_name=$2, specialisation=$3, institution=$4,
             completion_status=$5, passing_year=$6, completion_date=$7, percentage=$8,
             cgpa=$9, cgpa_scale=$10, study_mode=$11, recognition_status=$12,
             subjects_json=$13::jsonb, accreditation=$14, final_year_expected_date=$15,
             ugc_deemed_approved=$16, aicte_approved=$17, amie_enrolment_date=$18,
             percentage_truncated=$19, university_conversion_factor=$20, updated_at=$21
           WHERE qualification_id=$22 AND user_id=$23 RETURNING *`,
          [
            String(payload.qualification_type || ''), String(payload.degree_name || ''),
            String(payload.specialisation || ''), String(payload.institution || ''),
            String(payload.completion_status || 'Completed'), String(payload.passing_year || ''),
            String(payload.completion_date || ''), String(payload.percentage ?? ''),
            String(payload.cgpa ?? ''), String(payload.cgpa_scale ?? ''),
            String(payload.study_mode || 'Full-time'), String(payload.recognition_status || 'Recognised'),
            subjectsJson, String(payload.accreditation || ''), String(payload.final_year_expected_date || ''),
            ugcDeemedApproved, aicteApproved, amieDate, pctTrunc, convFactor,
            now, id, userId,
          ]
        );
        if (!res) throw new Error('Qualification record not found.');
        return res;
      }
      return sqlOne(
        env,
        `INSERT INTO user_qualifications (
           qualification_id, user_id, qualification_type, degree_name, specialisation, institution,
           completion_status, passing_year, completion_date, percentage, cgpa, cgpa_scale,
           study_mode, recognition_status, subjects_json, accreditation, final_year_expected_date,
           ugc_deemed_approved, aicte_approved, amie_enrolment_date, percentage_truncated, university_conversion_factor,
           created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18,$19,$20,$21,$22,$23,$23) RETURNING *`,
        [
          id, userId, String(payload.qualification_type || ''), String(payload.degree_name || ''),
          String(payload.specialisation || ''), String(payload.institution || ''),
          String(payload.completion_status || 'Completed'), String(payload.passing_year || ''),
          String(payload.completion_date || ''), String(payload.percentage ?? ''),
          String(payload.cgpa ?? ''), String(payload.cgpa_scale ?? ''),
          String(payload.study_mode || 'Full-time'), String(payload.recognition_status || 'Recognised'),
          subjectsJson, String(payload.accreditation || ''), String(payload.final_year_expected_date || ''),
          ugcDeemedApproved, aicteApproved, amieDate, pctTrunc, convFactor, now,
        ]
      );
    }

    case 'deleteQualification': {
      const r = await sqlQuery(
        env,
        'DELETE FROM user_qualifications WHERE qualification_id = $1 AND user_id = $2',
        [String(payload.qualification_id || ''), actor.user_id]
      );
      if (r.rowCount === 0) throw new Error('Qualification record not found.');
      return { deleted: true };
    }

    case 'upsertExperience': {
      const userId = actor.user_id;
      const now = nowIso();
      const id = payload.experience_id ? String(payload.experience_id) : genId('EXP');
      const empType = String(payload.employment_type || 'Regular');
      const domainsJson = JSON.stringify(Array.isArray(payload.experience_domains) ? payload.experience_domains : parseJsonValue(payload.experience_domains_json, []));
      const skillsJson = JSON.stringify(Array.isArray(payload.skills) ? payload.skills : parseJsonValue(payload.skills_json, []));
      const turnoverCr = payload.company_turnover_cr !== undefined && payload.company_turnover_cr !== '' && payload.company_turnover_cr !== null ? Number(payload.company_turnover_cr) : null;
      const annualCtcPaise = payload.annual_ctc_paise !== undefined && payload.annual_ctc_paise !== '' && payload.annual_ctc_paise !== null ? Number(payload.annual_ctc_paise) : null;
      const isFeederGrade = Boolean(payload.is_feeder_grade);
      if (payload.experience_id) {
        const res = await sqlOne(
          env,
          `UPDATE user_experience SET
             organisation=$1, designation=$2, employment_sector=$3, employment_type=$4,
             experience_domain=$5, industry=$6, experience_domains_json=$7::jsonb, skills_json=$8::jsonb,
             pay_scale=$9, grade=$10, supervisory_experience=$11, managerial_experience=$12,
             teaching_experience=$13, research_experience=$14, full_time=$15, experience_certificate_available=$16,
             start_date=$17, end_date=$18, currently_working=$19, description=$20,
             company_turnover_cr=$21, annual_ctc_paise=$22, is_feeder_grade=$23, updated_at=$24
           WHERE experience_id=$25 AND user_id=$26 RETURNING *`,
          [
            String(payload.organisation || ''), String(payload.designation || ''),
            String(payload.employment_sector || ''), empType,
            String(payload.experience_domain || ''), String(payload.industry || ''),
            domainsJson, skillsJson, String(payload.pay_scale || ''), String(payload.grade || ''),
            Boolean(payload.supervisory_experience), Boolean(payload.managerial_experience),
            Boolean(payload.teaching_experience), Boolean(payload.research_experience),
            payload.full_time !== false, Boolean(payload.experience_certificate_available),
            String(payload.start_date || ''), String(payload.end_date || ''),
            Boolean(payload.currently_working), String(payload.description || ''),
            turnoverCr, annualCtcPaise, isFeederGrade, now, id, userId,
          ]
        );
        if (!res) throw new Error('Experience record not found.');
        return res;
      }
      return sqlOne(
        env,
        `INSERT INTO user_experience (
           experience_id, user_id, organisation, designation, employment_sector, employment_type,
           experience_domain, industry, experience_domains_json, skills_json, pay_scale, grade,
           supervisory_experience, managerial_experience, teaching_experience, research_experience,
           full_time, experience_certificate_available, start_date, end_date, currently_working,
           description, company_turnover_cr, annual_ctc_paise, is_feeder_grade, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$26) RETURNING *`,
        [
          id, userId, String(payload.organisation || ''), String(payload.designation || ''),
          String(payload.employment_sector || ''), empType,
          String(payload.experience_domain || ''), String(payload.industry || ''),
          domainsJson, skillsJson, String(payload.pay_scale || ''), String(payload.grade || ''),
          Boolean(payload.supervisory_experience), Boolean(payload.managerial_experience),
          Boolean(payload.teaching_experience), Boolean(payload.research_experience),
          payload.full_time !== false, Boolean(payload.experience_certificate_available),
          String(payload.start_date || ''), String(payload.end_date || ''),
          Boolean(payload.currently_working), String(payload.description || ''),
          turnoverCr, annualCtcPaise, isFeederGrade, now,
        ]
      );
    }

    case 'deleteExperience': {
      const r = await sqlQuery(
        env,
        'DELETE FROM user_experience WHERE experience_id = $1 AND user_id = $2',
        [String(payload.experience_id || ''), actor.user_id]
      );
      if (r.rowCount === 0) throw new Error('Experience record not found.');
      return { deleted: true };
    }

    case 'upsertCertification': {
      const userId = actor.user_id;
      const now = nowIso();
      const id = payload.certification_id ? String(payload.certification_id) : genId('CRT');
      const gateScore = payload.gate_score !== undefined && payload.gate_score !== '' && payload.gate_score !== null ? Number(payload.gate_score) : null;
      const gateMarks = payload.gate_marks !== undefined && payload.gate_marks !== '' && payload.gate_marks !== null ? Number(payload.gate_marks) : null;
      const gateAir = payload.gate_all_india_rank !== undefined && payload.gate_all_india_rank !== '' && payload.gate_all_india_rank !== null ? Number(payload.gate_all_india_rank) : null;
      return sqlOne(
        env,
        `INSERT INTO user_certifications (
           certification_id, user_id, certification_type, certification_name, score, paper,
           examination_year, issue_date, expiry_date, metadata_json,
           registration_council, registration_number, registration_valid_until,
           gate_score, gate_marks, gate_all_india_rank, ugc_net_category, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$18)
         ON CONFLICT (certification_id) DO UPDATE SET
           certification_type=EXCLUDED.certification_type,
           certification_name=EXCLUDED.certification_name,
           score=EXCLUDED.score,
           paper=EXCLUDED.paper,
           examination_year=EXCLUDED.examination_year,
           issue_date=EXCLUDED.issue_date,
           expiry_date=EXCLUDED.expiry_date,
           metadata_json=EXCLUDED.metadata_json,
           registration_council=EXCLUDED.registration_council,
           registration_number=EXCLUDED.registration_number,
           registration_valid_until=EXCLUDED.registration_valid_until,
           gate_score=EXCLUDED.gate_score,
           gate_marks=EXCLUDED.gate_marks,
           gate_all_india_rank=EXCLUDED.gate_all_india_rank,
           ugc_net_category=EXCLUDED.ugc_net_category,
           updated_at=EXCLUDED.updated_at
         WHERE user_certifications.user_id = EXCLUDED.user_id
         RETURNING *`,
        [
          id, userId, String(payload.certification_type || ''), String(payload.certification_name || ''),
          String(payload.score ?? ''), String(payload.paper || ''), String(payload.examination_year || ''),
          String(payload.issue_date || ''), String(payload.expiry_date || ''),
          typeof payload.metadata_json === 'string' ? payload.metadata_json : JSON.stringify(payload.metadata || {}),
          String(payload.registration_council || ''), String(payload.registration_number || ''),
          String(payload.registration_valid_until || ''),
          gateScore, gateMarks, gateAir, String(payload.ugc_net_category || ''),
          now,
        ]
      );
    }

    case 'deleteCertification': {
      const r = await sqlQuery(
        env,
        'DELETE FROM user_certifications WHERE certification_id = $1 AND user_id = $2',
        [String(payload.certification_id || ''), actor.user_id]
      );
      if (r.rowCount === 0) throw new Error('Certification record not found.');
      return { deleted: true };
    }

    case 'upsertGovtEmployment': {
      const userId = actor.user_id;
      const now = nowIso();
      const id = payload.govt_emp_id ? String(payload.govt_emp_id) : genId('GEMP');
      return sqlOne(
        env,
        `INSERT INTO user_govt_employment (
           govt_emp_id, user_id, employer_type, department_ministry, cadre_designation,
           substantive_pay_level, substantive_pay_scale_type, macp_pay_level, service_nature,
           regular_service_start_date, service_end_date, currently_serving, deputation_active,
           parent_department, cooling_off_end_date, noc_available, disciplinary_cases_pending,
           created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$18)
         ON CONFLICT (govt_emp_id) DO UPDATE SET
           employer_type=EXCLUDED.employer_type,
           department_ministry=EXCLUDED.department_ministry,
           cadre_designation=EXCLUDED.cadre_designation,
           substantive_pay_level=EXCLUDED.substantive_pay_level,
           substantive_pay_scale_type=EXCLUDED.substantive_pay_scale_type,
           macp_pay_level=EXCLUDED.macp_pay_level,
           service_nature=EXCLUDED.service_nature,
           regular_service_start_date=EXCLUDED.regular_service_start_date,
           service_end_date=EXCLUDED.service_end_date,
           currently_serving=EXCLUDED.currently_serving,
           deputation_active=EXCLUDED.deputation_active,
           parent_department=EXCLUDED.parent_department,
           cooling_off_end_date=EXCLUDED.cooling_off_end_date,
           noc_available=EXCLUDED.noc_available,
           disciplinary_cases_pending=EXCLUDED.disciplinary_cases_pending,
           updated_at=EXCLUDED.updated_at
         RETURNING *`,
        [
          id, userId,
          String(payload.employer_type || 'CENTRAL_GOVT'),
          String(payload.department_ministry || ''),
          String(payload.cadre_designation || ''),
          String(payload.substantive_pay_level || ''),
          String(payload.substantive_pay_scale_type || '7TH_CPC_CDA'),
          String(payload.macp_pay_level || ''),
          String(payload.service_nature || 'REGULAR'),
          String(payload.regular_service_start_date || ''),
          String(payload.service_end_date || ''),
          payload.currently_serving !== false,
          Boolean(payload.deputation_active),
          String(payload.parent_department || ''),
          String(payload.cooling_off_end_date || ''),
          Boolean(payload.noc_available),
          Boolean(payload.disciplinary_cases_pending),
          now,
        ]
      );
    }

    case 'deleteGovtEmployment': {
      const r = await sqlQuery(
        env,
        'DELETE FROM user_govt_employment WHERE govt_emp_id = $1 AND user_id = $2',
        [String(payload.govt_emp_id || ''), actor.user_id]
      );
      if (r.rowCount === 0) throw new Error('Government employment record not found.');
      return { deleted: true };
    }

    case 'updateUserPreferences': {
      const userId = actor.user_id;
      const now = nowIso();
      const emailEnabled = Boolean(payload.email_enabled);
      return sqlOne(
        env,
        `INSERT INTO user_preferences (
           user_id, preferred_states_json, recruitment_categories_json, selection_process_json,
           employment_types_json, salary_preference, email_enabled, email_frequency,
           deadline_alerts, saved_job_alerts, applied_job_alerts, consent_version, consent_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (user_id) DO UPDATE SET
           preferred_states_json=EXCLUDED.preferred_states_json,
           recruitment_categories_json=EXCLUDED.recruitment_categories_json,
           selection_process_json=EXCLUDED.selection_process_json,
           employment_types_json=EXCLUDED.employment_types_json,
           salary_preference=EXCLUDED.salary_preference,
           email_enabled=EXCLUDED.email_enabled,
           email_frequency=EXCLUDED.email_frequency,
           deadline_alerts=EXCLUDED.deadline_alerts,
           saved_job_alerts=EXCLUDED.saved_job_alerts,
           applied_job_alerts=EXCLUDED.applied_job_alerts,
           consent_version=EXCLUDED.consent_version,
           consent_at=EXCLUDED.consent_at,
           updated_at=EXCLUDED.updated_at
         RETURNING *`,
        [
          userId,
          JSON.stringify(payload.preferred_states || []),
          JSON.stringify(payload.recruitment_categories || []),
          JSON.stringify(payload.selection_process || []),
          JSON.stringify(payload.employment_types || []),
          String(payload.salary_preference || ''),
          emailEnabled,
          String(payload.email_frequency || 'DAILY'),
          Boolean(payload.deadline_alerts),
          Boolean(payload.saved_job_alerts),
          Boolean(payload.applied_job_alerts),
          String(payload.consent_version || '1.0'),
          emailEnabled ? (payload.consent_at || now) : '',
          now,
        ]
      );
    }

    case 'listPublicJobs':
      return listPublishedJobsEnriched(env);

    case 'searchPublicJobsFts': {
      const q = String(payload.q || '').trim();
      if (!q) return listPublishedJobsEnriched(env);
      const res = await sqlQuery(
        env,
        `SELECT j.*,
                COALESCE(o.organisation_name, '') AS organisation_name,
                COALESCE(o.abbreviation, '') AS organisation_abbr,
                COALESCE(o.slug, '') AS organisation_slug,
                COALESCE(o.state, '') AS organisation_state,
                COALESCE(o.official_website, '') AS organisation_website,
                COALESCE(n.advertisement_number, '') AS advertisement_number,
                COALESCE(n.notification_title, '') AS notification_title,
                COALESCE(n.recruitment_year, '') AS recruitment_year,
                COALESCE(n.notification_date, '') AS notification_date,
                COALESCE(n.notification_pdf_url, '') AS notification_pdf_url,
                COALESCE(NULLIF(j.official_source_url, ''), n.official_source_url, '') AS official_source_url,
                COALESCE(n.application_url, '') AS application_url,
                COALESCE(NULLIF(j.source_verified_at, ''), n.source_verified_at, '') AS source_verified_at,
                ts_rank(
                  to_tsvector('english', COALESCE(j.job_title,'') || ' ' || COALESCE(j.department,'') || ' ' || COALESCE(j.qualification_summary,'') || ' ' || COALESCE(j.recruitment_category,'') || ' ' || COALESCE(j.locations_json,'')),
                  websearch_to_tsquery('english', $1)
                ) AS rank
         FROM job_posts j
         LEFT JOIN organisations o ON j.organisation_id = o.organisation_id
         LEFT JOIN notifications n ON j.notification_id = n.notification_id
         WHERE j.publication_status = 'PUBLISHED' AND n.publication_status = 'PUBLISHED'
           AND (
             to_tsvector('english', COALESCE(j.job_title,'') || ' ' || COALESCE(j.department,'') || ' ' || COALESCE(j.qualification_summary,'') || ' ' || COALESCE(j.recruitment_category,'') || ' ' || COALESCE(j.locations_json,'')) @@ plainto_tsquery('english', $1)
             OR j.job_title ILIKE '%' || $1 || '%'
             OR o.organisation_name ILIKE '%' || $1 || '%'
             OR o.abbreviation ILIKE '%' || $1 || '%'
             OR n.advertisement_number ILIKE '%' || $1 || '%'
           )
         ORDER BY rank DESC, j.updated_at DESC
         LIMIT 100`,
        [q]
      );
      return res.rows || [];
    }

    case 'getJobDetails':
    case 'getJobBySlugOrId': {
      const lookup = String(payload.slug || payload.job_id || '').trim();
      if (!lookup) throw new Error('Job identifier is required.');
      const job = await sqlOne(
        env,
        `SELECT j.*,
                COALESCE(o.organisation_name, '') AS organisation_name,
                COALESCE(o.abbreviation, '') AS organisation_abbr,
                COALESCE(o.slug, '') AS organisation_slug,
                COALESCE(o.state, '') AS organisation_state,
                COALESCE(o.official_website, '') AS organisation_website,
                COALESCE(n.advertisement_number, '') AS advertisement_number,
                COALESCE(n.notification_title, '') AS notification_title,
                COALESCE(n.recruitment_year, '') AS recruitment_year,
                COALESCE(n.notification_date, '') AS notification_date,
                COALESCE(n.notification_pdf_url, '') AS notification_pdf_url,
                COALESCE(NULLIF(j.official_source_url, ''), n.official_source_url, '') AS official_source_url,
                COALESCE(n.application_url, '') AS application_url,
                COALESCE(NULLIF(j.source_verified_at, ''), n.source_verified_at, '') AS source_verified_at
         FROM job_posts j
         LEFT JOIN organisations o ON j.organisation_id = o.organisation_id
         LEFT JOIN notifications n ON j.notification_id = n.notification_id
         WHERE j.job_id = $1 OR j.slug = $1
         LIMIT 1`,
        [lookup]
      );
      if (!job) throw new Error('Job post not found.');
      const [rulesRes, relaxRes, updRes, srcRes] = await Promise.all([
        sqlQuery(env, 'SELECT * FROM eligibility_rules WHERE job_id = $1', [job.job_id]),
        sqlQuery(env, 'SELECT * FROM age_relaxations WHERE job_id = $1', [job.job_id]),
        sqlQuery(env, publicUpdates + ' AND u.job_id=$1 ORDER BY u.published_at DESC', [job.job_id]),
        sqlQuery(env, `SELECT * FROM official_sources WHERE entity_type = 'JOB' AND entity_id = $1 ORDER BY created_at DESC`, [job.job_id]),
      ]);
      return {
        ...job,
        eligibility_rules: rulesRes.rows || [],
        age_relaxations: relaxRes.rows || [],
        updates: updRes.rows || [],
        official_sources: srcRes.rows || [],
      };
    }

    case 'getRedirectForPath': {
      const sourcePath = String(payload.source_path || '').trim();
      if (!sourcePath) return null;
      return sqlOne(env, 'SELECT * FROM url_redirects WHERE source_path = $1 LIMIT 1', [sourcePath]);
    }

    case 'listPublicOrganisations': {
      const res = await sqlQuery(env, `SELECT * FROM organisations WHERE organisation_status = 'ACTIVE' ORDER BY organisation_name ASC`);
      return res.rows || [];
    }

    case 'listPublicGuides': {
      const res = await sqlQuery(env, `SELECT * FROM seo_guides WHERE indexable = TRUE ORDER BY updated_at DESC`);
      return res.rows || [];
    }

    case 'listGuideRecordsForRouting': {
      const res = await sqlQuery(env, `SELECT * FROM seo_guides ORDER BY updated_at DESC`);
      return res.rows || [];
    }

    case 'listSeoLandingPages': {
      const res = await sqlQuery(env, `SELECT * FROM seo_landing_pages WHERE indexable = TRUE ORDER BY updated_at DESC`);
      return res.rows || [];
    }

    case 'recordAnalyticsEvent': {
      payload = safeAnalyticsPayload(payload);
      if (!payload) return { recorded: false };
      const allowedTypes = new Set([
        'LANDING_VIEW', 'JOB_VIEW', 'QUAL_VIEW', 'SEARCH_FILTER',
        'ELIGIBILITY_CHECK', 'REGISTRATION', 'APPLY_CLICK', 'PREMIUM_CONVERSION',
      ]);
      const evType = String(payload.event_type || '').toUpperCase().trim();
      if (!allowedTypes.has(evType)) return { recorded: false };
      // Never persist PII (DOB, email, category, phone, payments)
      const safeMeta = {};
      if (payload.metadata && typeof payload.metadata === 'object') {
        for (const k of ['slug', 'scope', 'sector', 'tool', 'filter_count', 'device']) {
          if (payload.metadata[k] !== undefined) safeMeta[k] = String(payload.metadata[k]).slice(0, 80);
        }
      }
      await sqlQuery(
        env,
        `INSERT INTO analytics_events (event_id, event_type, path, entity_type, entity_id, metadata_json, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          genId('ANL'),
          evType,
          String(payload.path || '').slice(0, 200),
          String(payload.entity_type || '').slice(0, 40),
          String(payload.entity_id || '').slice(0, 80),
          JSON.stringify(safeMeta),
          nowIso(),
        ]
      );
      return { recorded: true };
    }

    case 'listUpdates': {
      const res = await sqlQuery(env, publicUpdates + ' ORDER BY u.published_at DESC');
      return res.rows || [];
    }

    case 'getDashboardSummary': {
      const userId = actor.user_id;
      const [profileBundle, jobs, savedRes, appsRes, updRes] = await Promise.all([
        executeRelationalAction(env, 'getUserFullProfile', {}, actor),
        listPublishedJobsEnriched(env),
        sqlQuery(env, 'SELECT * FROM saved_jobs WHERE user_id = $1 ORDER BY saved_at DESC', [userId]),
        sqlQuery(env, 'SELECT * FROM applications WHERE user_id = $1 ORDER BY updated_at DESC', [userId]),
        sqlQuery(env, publicUpdates + ' ORDER BY u.published_at DESC LIMIT 15'),
      ]);
      return {
        profileBundle,
        jobs,
        savedJobs: savedRes.rows || [],
        applications: appsRes.rows || [],
        updates: updRes.rows || [],
      };
    }

    case 'saveJob': {
      const userId = actor.user_id;
      const jobId = String(payload.job_id || '');
      if (!userId || !jobId) throw new Error('user_id and job_id are required.');
      const saved = await sqlOne(
        env,
        `INSERT INTO saved_jobs (saved_id, user_id, job_id, saved_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, job_id) DO UPDATE SET saved_at = saved_jobs.saved_at
         RETURNING *`,
        [genId('SAV'), userId, jobId, nowIso()]
      );
      const added_preferences = [];
      try {
        const jobRow = await sqlOne(
          env,
          'SELECT recruitment_category, recruitment_scope, employment_type FROM job_posts WHERE job_id = $1 LIMIT 1',
          [jobId]
        );
        if (jobRow) {
          const prefs = await sqlOne(env, 'SELECT * FROM user_preferences WHERE user_id = $1 LIMIT 1', [userId]);
          const cats = parseJsonValue(prefs?.recruitment_categories_json, []);
          const emps = parseJsonValue(prefs?.employment_types_json, []);
          const catSet = new Set(Array.isArray(cats) ? cats : []);
          const empSet = new Set(Array.isArray(emps) ? emps : []);
          const scopeLabel = ({
            PSU: 'PSU',
            CENTRAL: 'Central Government',
            STATE: 'State Government',
            AUTONOMOUS: 'Autonomous Bodies',
          })[String(jobRow.recruitment_scope || '').toUpperCase()] || '';
          const rawCat = String(jobRow.recruitment_category || '').trim();
          const rawEmp = String(jobRow.employment_type || '').trim();
          let changed = false;
          if (rawCat && !catSet.has(rawCat)) { catSet.add(rawCat); added_preferences.push(rawCat); changed = true; }
          if (scopeLabel && !catSet.has(scopeLabel)) { catSet.add(scopeLabel); added_preferences.push(scopeLabel); changed = true; }
          if (rawEmp && !empSet.has(rawEmp)) { empSet.add(rawEmp); added_preferences.push(rawEmp); changed = true; }
          if (changed) {
            const now = nowIso();
            if (prefs) {
              await sqlQuery(
                env,
                `UPDATE user_preferences
                 SET recruitment_categories_json = $1, employment_types_json = $2, updated_at = $3
                 WHERE user_id = $4`,
                [JSON.stringify([...catSet]), JSON.stringify([...empSet]), now, userId]
              );
            } else {
              await sqlQuery(
                env,
                `INSERT INTO user_preferences (user_id, recruitment_categories_json, employment_types_json, updated_at)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (user_id) DO UPDATE SET
                   recruitment_categories_json = EXCLUDED.recruitment_categories_json,
                   employment_types_json = EXCLUDED.employment_types_json,
                   updated_at = EXCLUDED.updated_at`,
                [userId, JSON.stringify([...catSet]), JSON.stringify([...empSet]), now]
              );
            }
          }
        }
      } catch {
        // Non-blocking: saving a job must never fail if preference auto-sync hits a transient error
      }
      return { ...saved, added_preferences };
    }

    case 'unsaveJob': {
      await sqlQuery(
        env,
        'DELETE FROM saved_jobs WHERE user_id = $1 AND job_id = $2',
        [actor.user_id, String(payload.job_id || '')]
      );
      return { removed: true };
    }

    case 'listSavedJobs': {
      const r = await sqlQuery(env, 'SELECT * FROM saved_jobs WHERE user_id = $1 ORDER BY saved_at DESC', [actor.user_id]);
      return r.rows || [];
    }

    case 'listApplications': {
      const r = await sqlQuery(env, 'SELECT * FROM applications WHERE user_id = $1 ORDER BY updated_at DESC', [actor.user_id]);
      return r.rows || [];
    }

    case 'upsertApplication': {
      const userId = actor.user_id;
      const now = nowIso();
      if (payload.application_id) {
        const res = await sqlOne(
          env,
          `UPDATE applications SET
             job_id = COALESCE(NULLIF($1,''), job_id),
             application_status = $2,
             applied_date = $3,
             application_reference = $4,
             notes = $5,
             updated_at = $6
           WHERE application_id = $7 AND user_id = $8 RETURNING *`,
          [
            String(payload.job_id || ''),
            String(payload.application_status || 'INTERESTED'),
            String(payload.applied_date || ''),
            String(payload.application_reference || ''),
            String(payload.notes || ''),
            now,
            String(payload.application_id),
            userId,
          ]
        );
        if (!res) throw new Error('Application record not found.');
        return res;
      }
      return sqlOne(
        env,
        `INSERT INTO applications (application_id, user_id, job_id, application_status, applied_date, application_reference, notes, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *`,
        [
          genId('APP'),
          userId,
          String(payload.job_id || ''),
          String(payload.application_status || 'INTERESTED'),
          String(payload.applied_date || ''),
          String(payload.application_reference || ''),
          String(payload.notes || ''),
          now,
        ]
      );
    }

    case 'deleteApplication': {
      const r = await sqlQuery(
        env,
        'DELETE FROM applications WHERE application_id = $1 AND user_id = $2',
        [String(payload.application_id || ''), actor.user_id]
      );
      if (r.rowCount === 0) throw new Error('Application record not found.');
      return { deleted: true };
    }

    case 'submitReport': {
      return sqlOne(
        env,
        `INSERT INTO reports (report_id, user_id, job_id, report_type, description, status, created_at, resolved_at)
         VALUES ($1,$2,$3,$4,$5,'OPEN',$6,'') RETURNING *`,
        [
          genId('RPT'),
          String(actor.user_id || 'anonymous'),
          String(payload.job_id || ''),
          String(payload.report_type || 'INCORRECT_INFO'),
          String(payload.description || '').slice(0, 2000),
          nowIso(),
        ]
      );
    }

    case 'listPlans': {
      const r = await sqlQuery(env, 'SELECT * FROM plans WHERE active = TRUE ORDER BY price_paise ASC');
      return r.rows || [];
    }

    case 'getSubscriptionStatus':
      return getActiveOrLatestSubscription(env, actor.user_id);

    case 'listPayments': {
      const r = await sqlQuery(env, 'SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC', [actor.user_id]);
      return r.rows || [];
    }

    case 'createPendingPayment': {
      return sqlOne(
        env,
        `INSERT INTO payments (
           payment_record_id, user_id, plan_id, razorpay_order_id, razorpay_payment_id,
           amount_paise, currency, payment_status, verification_status, refund_status, created_at, verified_at
         ) VALUES ($1,$2,$3,$4,'',$5,$6,'CREATED','PENDING','NONE',$7,'') RETURNING *`,
        [
          genId('PAY'),
          String(actor.user_id || payload.user_id || ''),
          payload.plan_id,
          payload.razorpay_order_id,
          Number(payload.amount_paise),
          payload.currency || 'INR',
          nowIso(),
        ]
      );
    }

    case 'activatePaymentAndSubscription': {
      const orderId = String(payload.razorpay_order_id || '');
      const paymentId = String(payload.razorpay_payment_id || '');
      const payRec = await sqlOne(env, 'SELECT * FROM payments WHERE razorpay_order_id = $1 LIMIT 1', [orderId]);
      if (!payRec) throw new Error('Order record not found: ' + orderId);
      if (payload.user_id && payRec.user_id !== payload.user_id) throw new Error('Order ownership mismatch.');
      if (payRec.verification_status === 'VERIFIED' && payRec.razorpay_payment_id && payRec.razorpay_payment_id !== paymentId) {
        throw new Error('Order has already been verified against a different payment.');
      }
      const plan = await sqlOne(env, 'SELECT * FROM plans WHERE plan_id = $1 LIMIT 1', [payRec.plan_id]);
      if (!plan || Number(payRec.amount_paise) !== Number(payload.amount_paise)) {
        throw new Error('Payment amount mismatch.');
      }

      const linkedSubscription = await sqlOne(
        env,
        'SELECT * FROM subscriptions WHERE payment_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [payRec.payment_record_id]
      );
      if (linkedSubscription) {
        const now = nowIso();
        const updatedPay = payRec.verification_status === 'VERIFIED' && payRec.razorpay_payment_id === paymentId
          ? payRec
          : await sqlOne(
              env,
              `UPDATE payments SET razorpay_payment_id = $1, payment_status = 'CAPTURED', verification_status = 'VERIFIED', verified_at = $2
               WHERE payment_record_id = $3 RETURNING *`,
              [paymentId, now, payRec.payment_record_id]
            );
        await sqlQuery(
          env,
          `UPDATE users SET role = 'PREMIUM', updated_at = $1 WHERE user_id = $2 AND account_status = 'ACTIVE' AND role = 'USER'`,
          [now, payRec.user_id]
        );
        await queueEmailInternal(env, payRec.user_id, 'PAYMENT_CONFIRMATION', [], `PAYCONF_${paymentId}`, 1).catch(() => false);
        await enqueueTransactional(env, payRec.user_id, 'PAYMENT_CONFIRMATION', paymentId).catch(() => false);
        return {
          payment: updatedPay,
          subscription: linkedSubscription,
          idempotent: true,
        };
      }

      const now = nowIso();
      const updatedPay = await sqlOne(
        env,
        `UPDATE payments SET razorpay_payment_id = $1, payment_status = 'CAPTURED', verification_status = 'VERIFIED', verified_at = $2
         WHERE payment_record_id = $3 RETURNING *`,
        [paymentId, now, payRec.payment_record_id]
      );

      const todayStr = todayIstStr();
      const existingSub = await sqlOne(
        env,
        `SELECT * FROM subscriptions WHERE user_id = $1 AND status = 'ACTIVE' AND expiry_date >= $2 ORDER BY expiry_date DESC LIMIT 1`,
        [payRec.user_id, todayStr]
      );

      let subRecord;
      if (existingSub?.payment_id === payRec.payment_record_id) {
        // Another delivery already applied this payment while this request was running.
        subRecord = existingSub;
      } else if (existingSub) {
        const newExpiry = addCalendarYearsIso(existingSub.expiry_date, Number(plan.duration_value || 1));
        subRecord = await sqlOne(
          env,
          `UPDATE subscriptions SET payment_id = $1, expiry_date = $2, updated_at = $3 WHERE subscription_id = $4 RETURNING *`,
          [payRec.payment_record_id, newExpiry, now, existingSub.subscription_id]
        );
      } else {
        const newExpiry = addCalendarYearsIso(todayStr, Number(plan.duration_value || 1));
        subRecord = await sqlOne(
          env,
          `INSERT INTO subscriptions (subscription_id, user_id, plan_id, payment_id, start_date, expiry_date, status, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',$7,$7) RETURNING *`,
          [genId('SUB'), payRec.user_id, payRec.plan_id, payRec.payment_record_id, todayStr, newExpiry, now]
        );
      }
      if (!subRecord) throw new Error('Membership record could not be activated.');

      await sqlQuery(
        env,
        `UPDATE users SET role = 'PREMIUM', updated_at = $1 WHERE user_id = $2 AND account_status = 'ACTIVE' AND role = 'USER'`,
        [now, payRec.user_id]
      );

      const dedup = `PAYCONF_${paymentId}`;
      await queueEmailInternal(env, payRec.user_id, 'PAYMENT_CONFIRMATION', [], dedup, 1).catch(() => false);
      await enqueueTransactional(env, payRec.user_id, 'PAYMENT_CONFIRMATION', paymentId).catch(() => false);
      const userObj = await sqlOne(env, 'SELECT user_id, email, full_name FROM users WHERE user_id = $1 LIMIT 1', [payRec.user_id]);
      if (userObj) await tryImmediateEmailSend(env, userObj, 'PAYMENT_CONFIRMATION', [], dedup).catch(() => {});

      return { payment: updatedPay, subscription: subRecord, idempotent: false };
    }

    case 'recordPaymentEvent': {
      const payloadHash = String(payload.payload_hash || '');
      const paymentId = String(payload.provider_payment_id || '');
      const existing = await sqlOne(
        env,
        `SELECT event_id, processing_status FROM payment_events
         WHERE payload_hash = $1 AND provider_payment_id = $2 LIMIT 1`,
        [payloadHash, paymentId]
      );
      const now = nowIso();
      const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      let eventRow = existing;

      if (!eventRow) {
        const deterministicEventId = `EVT_${payloadHash || crypto.randomUUID().replace(/-/g, '')}`;
        eventRow = await sqlOne(
          env,
          `INSERT INTO payment_events (
             event_id, provider, event_type, provider_payment_id, provider_order_id,
             payload_hash, processing_status, received_at, processed_at
           ) VALUES ($1,'razorpay',$2,$3,$4,$5,'PROCESSING',$6,'')
           ON CONFLICT (event_id) DO NOTHING RETURNING event_id, processing_status`,
          [
            deterministicEventId,
            String(payload.event_type || ''),
            paymentId,
            String(payload.provider_order_id || ''),
            payloadHash,
            now,
          ]
        );
        if (eventRow) return { duplicate: false, event_id: eventRow.event_id };
        eventRow = await sqlOne(
          env,
          'SELECT event_id, processing_status FROM payment_events WHERE event_id = $1 LIMIT 1',
          [deterministicEventId]
        );
      }

      if (eventRow?.processing_status === 'PROCESSED') {
        return { duplicate: true, event_id: eventRow.event_id };
      }
      const claimed = await sqlOne(
        env,
        `UPDATE payment_events SET processing_status = 'PROCESSING', received_at = $2, processed_at = ''
         WHERE event_id = $1
           AND (processing_status IN ('RECEIVED','FAILED')
             OR (processing_status = 'PROCESSING' AND received_at <= $3))
         RETURNING event_id`,
        [eventRow?.event_id || '', now, staleBefore]
      );
      if (!claimed) return { duplicate: true, processing: true, event_id: eventRow?.event_id || '' };
      return { duplicate: false, event_id: claimed.event_id };
    }

    case 'finishPaymentEvent': {
      const status = payload.status === 'PROCESSED' ? 'PROCESSED' : 'FAILED';
      const now = nowIso();
      const updated = await sqlOne(
        env,
        `UPDATE payment_events SET processing_status = $1, processed_at = $2
         WHERE event_id = $3 RETURNING event_id, processing_status`,
        [status, now, String(payload.event_id || '')]
      );
      if (!updated) throw new Error('Payment webhook event record not found.');
      return updated;
    }

    case 'updatePaymentRefund': {
      await sqlQuery(
        env,
        `UPDATE payments SET payment_status = 'REFUNDED', refund_status = $1 WHERE razorpay_payment_id = $2`,
        [String(payload.refund_status || 'PROCESSED'), String(payload.razorpay_payment_id || '')]
      );
      return { updated: true };
    }

    // ==================== ADMIN ACTIONS ====================

    case 'getAdminDashboard': {
      await requireAdminActor(env, actor, false);
      const todayStr = todayIstStr();
      const sevenDays = addDaysIso(todayStr, 7);
      const minus7 = addDaysIso(todayStr, -7);
      const row = await sqlOne(
        env,
        `SELECT
           (SELECT COUNT(*)::int FROM users WHERE account_status <> 'DELETED') AS total_users,
           (SELECT COUNT(*)::int FROM users WHERE SUBSTRING(created_at, 1, 10) >= $1) AS new_registrations_7d,
           (SELECT COUNT(*)::int FROM users u WHERE u.role IN ('USER','PREMIUM') AND u.account_status = 'ACTIVE'
             AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id=u.user_id AND s.status='ACTIVE' AND s.expiry_date >= $2)) AS free_users,
           (SELECT COUNT(DISTINCT s.user_id)::int FROM subscriptions s JOIN users u ON u.user_id=s.user_id
             WHERE s.status='ACTIVE' AND s.expiry_date >= $2 AND u.account_status='ACTIVE') AS active_premium_users,
           (SELECT COUNT(*)::int FROM subscriptions WHERE status = 'EXPIRED' OR (status = 'ACTIVE' AND expiry_date < $2)) AS expired_memberships,
           (SELECT COUNT(*)::int FROM notifications WHERE publication_status = 'PUBLISHED') AS published_notifications,
           (SELECT COUNT(*)::int FROM notifications WHERE publication_status IN ('DRAFT', 'UNDER_REVIEW')) AS draft_notifications,
           (SELECT COUNT(*)::int FROM job_posts WHERE publication_status = 'PUBLISHED') AS active_job_posts,
           (SELECT COUNT(*)::int FROM job_posts WHERE publication_status = 'PUBLISHED' AND application_end_date >= $2 AND application_end_date <= $3) AS closing_soon,
           (SELECT COUNT(*)::int FROM payments WHERE verification_status = 'VERIFIED') AS payments_received,
           (SELECT COALESCE(ROUND(SUM(amount_paise) / 100.0), 0)::int FROM payments WHERE verification_status = 'VERIFIED' AND payment_status = 'CAPTURED') AS verified_revenue_inr,
           (SELECT COUNT(*)::int FROM payments WHERE payment_status = 'REFUNDED') AS refunds,
           (SELECT COUNT(*)::int FROM email_queue WHERE processing_status = 'PENDING') AS pending_emails,
           (SELECT COUNT(*)::int FROM email_queue WHERE processing_status = 'FAILED') AS failed_emails`,
        [minus7, todayStr, sevenDays]
      );
      return row;
    }

    case 'listOrganisations': {
      await requireAdminActor(env, actor, false);
      return (await sqlQuery(env, 'SELECT * FROM organisations ORDER BY organisation_name ASC')).rows || [];
    }

    case 'upsertOrganisation': {
      const admin = await requireAdminActor(env, actor, false);
      const now = nowIso();
      const id = payload.organisation_id || genId('ORG');
      const orgSlug = buildOrgSlug({ slug: payload.slug, abbreviation: payload.abbreviation, organisation_name: payload.organisation_name, organisation_id: id });
      const rec = await sqlOne(
        env,
        `INSERT INTO organisations (organisation_id, organisation_name, abbreviation, recruitment_category, state, official_website, recruitment_page_url, organisation_status, slug, seo_title, meta_description, overview, indexable, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)
         ON CONFLICT (organisation_id) DO UPDATE SET
           organisation_name=EXCLUDED.organisation_name,
           abbreviation=EXCLUDED.abbreviation,
           recruitment_category=EXCLUDED.recruitment_category,
           state=EXCLUDED.state,
           official_website=EXCLUDED.official_website,
           recruitment_page_url=EXCLUDED.recruitment_page_url,
           organisation_status=EXCLUDED.organisation_status,
           slug=CASE WHEN organisations.slug <> '' THEN organisations.slug ELSE EXCLUDED.slug END,
           seo_title=EXCLUDED.seo_title,
           meta_description=EXCLUDED.meta_description,
           overview=EXCLUDED.overview,
           indexable=EXCLUDED.indexable,
           updated_at=EXCLUDED.updated_at
         RETURNING *`,
        [
          id,
          String(payload.organisation_name || ''),
          String(payload.abbreviation || ''),
          String(payload.recruitment_category || ''),
          String(payload.state || 'All India'),
          String(payload.official_website || ''),
          String(payload.recruitment_page_url || ''),
          String(payload.organisation_status || 'ACTIVE'),
          orgSlug,
          String(payload.seo_title || ''),
          String(payload.meta_description || ''),
          String(payload.overview || ''),
          payload.indexable !== false,
          now,
        ]
      );
      await logAudit(env, admin.user_id || admin.email, admin.admin_role, payload.organisation_id ? 'UPDATE_ORG' : 'CREATE_ORG', 'ORGANISATION', id, payload);
      return rec;
    }

    case 'previewNotificationImport':
    case 'importNotificationDrafts': {
      const admin = await requireAdminActor(env, actor, false);
      const organisations = (await sqlQuery(env, 'SELECT organisation_id, organisation_name, organisation_status FROM organisations')).rows || [];
      const validation = validateNotificationImport(payload.rows, organisations);
      if (validation.errors.length) return { ...validation, groups: [] };
      if (action === 'previewNotificationImport') {
        const keys = validation.groups.map(g => ({ organisation_id: g.notification.organisation_id,
          advertisement_number: g.notification.advertisement_number, recruitment_year: g.notification.recruitment_year }));
        const found = await sqlQuery(env,
          `SELECT n.notification_id, n.organisation_id, n.advertisement_number, n.recruitment_year
           FROM notifications n JOIN jsonb_to_recordset($1::jsonb)
             AS k(organisation_id text, advertisement_number text, recruitment_year text)
           ON n.organisation_id = k.organisation_id AND n.recruitment_year = k.recruitment_year
             AND lower(btrim(n.advertisement_number)) = lower(btrim(k.advertisement_number))`,
          [JSON.stringify(keys)]);
        const existing = new Set((found.rows || []).map(n =>
          JSON.stringify([n.organisation_id, String(n.advertisement_number).trim().toLowerCase(), n.recruitment_year])));
        for (const group of validation.groups) group.existing = existing.has(group.key);
        return validation;
      }
      const result = await importNotificationDrafts(env, validation.groups, admin);
      await logAudit(env, admin.email, admin.admin_role, 'IMPORT_NOTIFICATIONS', 'BATCH', '',
        { notifications_created: result.notifications_created, posts_created: result.posts_created, skipped: result.skipped.length });
      return result;
    }

    case 'listAdminNotifications': {
      await requireAdminActor(env, actor, false);
      return (await sqlQuery(env, 'SELECT * FROM notifications ORDER BY created_at DESC')).rows || [];
    }

    case 'getAdminNotificationReview': {
      await requireAdminActor(env, actor, false);
      const id = String(payload.notification_id || '');
      const notification = await sqlOne(env,
        'SELECT n.*, o.organisation_name FROM notifications n LEFT JOIN organisations o ON o.organisation_id = n.organisation_id WHERE n.notification_id = $1', [id]);
      if (!notification) return null;
      const [jobs, rules, relaxations] = await Promise.all([
        sqlQuery(env, 'SELECT * FROM job_posts WHERE notification_id = $1 ORDER BY job_title, job_id', [id]),
        sqlQuery(env, 'SELECT * FROM eligibility_rules WHERE job_id IN (SELECT job_id FROM job_posts WHERE notification_id = $1) ORDER BY rule_version DESC', [id]),
        sqlQuery(env, 'SELECT * FROM age_relaxations WHERE job_id IN (SELECT job_id FROM job_posts WHERE notification_id = $1)', [id]),
      ]);
      return { notification, jobs: jobs.rows || [], rules: rules.rows || [], relaxations: relaxations.rows || [] };
    }

    case 'upsertNotification': {
      const admin = await requireAdminActor(env, actor, false);
      const now = nowIso();
      const id = payload.notification_id || genId('NTF');
      const rec = await sqlOne(
        env,
        `INSERT INTO notifications (
           notification_id, organisation_id, advertisement_number, notification_title, recruitment_year,
           notification_pdf_url, official_source_url, application_url, notification_date,
           application_start_date, application_end_date, application_end_time, publication_status,
           source_verified_at, created_by, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16)
         ON CONFLICT (notification_id) DO UPDATE SET
           organisation_id=EXCLUDED.organisation_id,
           advertisement_number=EXCLUDED.advertisement_number,
           notification_title=EXCLUDED.notification_title,
           recruitment_year=EXCLUDED.recruitment_year,
           notification_pdf_url=EXCLUDED.notification_pdf_url,
           official_source_url=EXCLUDED.official_source_url,
           application_url=EXCLUDED.application_url,
           notification_date=EXCLUDED.notification_date,
           application_start_date=EXCLUDED.application_start_date,
           application_end_date=EXCLUDED.application_end_date,
           application_end_time=EXCLUDED.application_end_time,
           publication_status=EXCLUDED.publication_status,
           updated_at=EXCLUDED.updated_at
         RETURNING *`,
        [
          id,
          String(payload.organisation_id || ''),
          String(payload.advertisement_number || ''),
          String(payload.notification_title || ''),
          String(payload.recruitment_year || ''),
          String(payload.notification_pdf_url || ''),
          String(payload.official_source_url || ''),
          String(payload.application_url || ''),
          String(payload.notification_date || ''),
          String(payload.application_start_date || ''),
          String(payload.application_end_date || ''),
          String(payload.application_end_time || '23:59'),
          String(payload.publication_status || 'DRAFT'),
          String(payload.source_verified_at || ''),
          String(admin.email || ''),
          now,
        ]
      );
      await logAudit(env, admin.email, admin.admin_role, payload.notification_id ? 'UPDATE_NOTIFICATION' : 'CREATE_NOTIFICATION', 'NOTIFICATION', id, {});
      return rec;
    }

    case 'publishNotification': {
      const admin = await requireAdminActor(env, actor, false);
      const notifId = String(payload.notification_id || '');
      const found = await sqlOne(env, 'SELECT * FROM notifications WHERE notification_id = $1 LIMIT 1', [notifId]);
      if (!found) throw new Error('Notification not found.');
      if (!found.notification_title || !found.official_source_url) {
        throw new Error('Notification title and official source URL are required before publishing.');
      }
      const drafts = await sqlQuery(env,
        `SELECT j.job_id,j.job_title,o.abbreviation AS organisation_abbr,o.organisation_name
         FROM job_posts j LEFT JOIN organisations o ON o.organisation_id=j.organisation_id
         WHERE j.notification_id=$1 AND j.slug='' AND j.publication_status<>'CANCELLED'
         ORDER BY j.job_title,j.job_id`, [notifId]);
      for (const draft of drafts.rows) {
        const requested = buildJobSlug({...draft,recruitment_year:found.recruitment_year,
          application_start_date:found.application_start_date});
        const slug = await availableJobSlug(env,draft.job_id,requested,found.advertisement_number);
        await sqlQuery(env,"UPDATE job_posts SET slug=$1 WHERE job_id=$2 AND slug=''",[slug,draft.job_id]);
      }
      const now = nowIso();
      await sqlQuery(
        env,
        `UPDATE notifications SET publication_status = 'PUBLISHED', source_verified_at = $1, published_at = CASE WHEN published_at = '' THEN $1 ELSE published_at END, updated_at = $1 WHERE notification_id = $2`,
        [now, notifId]
      );
      const jobsUpdated = await sqlQuery(
        env,
        `UPDATE job_posts
         SET publication_status = 'PUBLISHED',
             source_verified_at = CASE WHEN source_verified_at = '' THEN $1 ELSE source_verified_at END,
             official_source_url = CASE WHEN official_source_url = '' THEN $2 ELSE official_source_url END,
             published_at = CASE WHEN published_at = '' THEN $1 ELSE published_at END,
             updated_at = $1
         WHERE notification_id = $3 AND publication_status <> 'CANCELLED' RETURNING job_id, slug, job_title`,
        [now, found.official_source_url || '', notifId]
      );
      const publishedRows = jobsUpdated.rows || [];
      const publishedJobIds = publishedRows.map((r) => r.job_id);
      const base = getCanonicalBase(env);
      for (const jr of publishedRows) {
        const finalSlug = jr.slug;
        await enqueueIndexingEvent(env, {
          url: `${base}/jobs/${finalSlug}`,
          entityType: 'JOB',
          entityId: jr.job_id,
          actionType: 'URL_UPDATED',
        }).catch(() => {});
      }
      let alertSummary;
      try {
        alertSummary = notificationDatabaseReady(env)
          ? { candidates_checked: 0, matched_candidates: 0, alerts_queued: 0, scheduled: true }
          : await queueMatchingAlertsForNotification(env, publishedJobIds, notifId);
      } catch (err) {
        // Publishing is already complete. Return a visible, retryable alert status
        // instead of making the admin think the publication itself failed.
        console.error('Candidate alert matching failed for notification', notifId, String(err?.message || 'MATCHING_ERROR').slice(0, 160));
        alertSummary = {
          candidates_checked: 0,
          matched_candidates: 0,
          alerts_queued: 0,
          error: 'ALERT_MATCHING_FAILED',
        };
      }
      await logAudit(env, admin.email, admin.admin_role, 'PUBLISH_NOTIFICATION', 'NOTIFICATION', notifId, {
        published_jobs: publishedJobIds,
        alert_recipients_matched: alertSummary.matched_candidates,
        alerts_queued: alertSummary.alerts_queued,
        alert_matching_failed: Boolean(alertSummary.error),
      });
      return { published: true, notification_id: notifId, job_ids: publishedJobIds, alerts: alertSummary };
    }

    case 'archiveNotification': {
      const admin = await requireAdminActor(env, actor, false);
      const status = payload.status === 'CANCELLED' ? 'CANCELLED' : 'ARCHIVED';
      const now = nowIso();
      const notifId = String(payload.notification_id || '');
      await sqlQuery(env, 'UPDATE notifications SET publication_status = $1, updated_at = $2 WHERE notification_id = $3', [status, now, notifId]);
      const affected = await sqlQuery(env, 'UPDATE job_posts SET publication_status = $1, updated_at = $2 WHERE notification_id = $3 RETURNING job_id, slug', [status, now, notifId]);
      const base = getCanonicalBase(env);
      for (const jr of affected.rows || []) {
        if (jr.slug) {
          await enqueueIndexingEvent(env, {
            url: `${base}/jobs/${jr.slug}`,
            entityType: 'JOB',
            entityId: jr.job_id,
            actionType: 'URL_DELETED',
          }).catch(() => {});
        }
      }
      await logAudit(env, admin.email, admin.admin_role, 'ARCHIVE_NOTIFICATION', 'NOTIFICATION', notifId, { status });
      return { updated: true, status };
    }

    case 'listAdminJobs': {
      await requireAdminActor(env, actor, false);
      return (await sqlQuery(env, 'SELECT * FROM job_posts ORDER BY created_at DESC')).rows || [];
    }

    case 'updateJobStreams': {
      const admin = await requireAdminActor(env, actor, false);
      const id=String(payload.job_id||'');
      const job=await sqlOne(env,'SELECT total_vacancies, category_vacancies_json FROM job_posts WHERE job_id=$1',[id]);
      if(!job) return null;
      const data=JSON.parse(job.category_vacancies_json||'{}');
      try { validateStreams(payload.streams,Number(job.total_vacancies)); }
      catch(e) { throw invalidVacancyData(e.message); }
      if(JSON.stringify(data.streams||[])!==JSON.stringify(payload.previous)) throw invalidVacancyData('Streams changed. Reload before editing.');
      data.streams=payload.streams;
      const result=await sqlOne(env,'UPDATE job_posts SET category_vacancies_json=$1, updated_at=$2 WHERE job_id=$3 AND category_vacancies_json=$4 RETURNING job_id,slug',[JSON.stringify(data),nowIso(),id,job.category_vacancies_json]);
      if(!result) throw invalidVacancyData('Vacancies changed. Reload before editing.');
      await logAudit(env,admin.email,admin.admin_role,'UPDATE_JOB_STREAMS','JOB',id);
      return result;
    }

    case 'updateJobDescription': {
      const admin = await requireAdminActor(env, actor, false);
      const id = String(payload.job_id || '');
      const description = String(payload.job_description || '').trim();
      if (!id || description.length > 12000) throw new Error('Invalid job description.');
      const row = await sqlOne(env,
        'UPDATE job_posts SET job_description = $1, updated_at = $2 WHERE job_id = $3 RETURNING job_id, slug',
        [description, nowIso(), id]);
      if (!row) return null;
      await logAudit(env, admin.email, admin.admin_role, 'UPDATE_JOB_DESCRIPTION', 'JOB', id);
      return row;
    }

    case 'updateJobApplicationFee': {
      const admin = await requireAdminActor(env, actor, false);
      const id = String(payload.job_id || '');
      if (!id || !payload.application_fee_json || typeof payload.application_fee_json !== 'object' || Array.isArray(payload.application_fee_json)) {
        throw new Error('Invalid application fee payload.');
      }
      const feeJson = JSON.stringify(payload.application_fee_json);
      if (feeJson.length > 4000) throw new Error('Application fee data is too large.');
      const row = await sqlOne(env,
        'UPDATE job_posts SET application_fee_json = $1, updated_at = $2 WHERE job_id = $3 RETURNING job_id, slug',
        [feeJson, nowIso(), id]);
      if (!row) return null;
      await logAudit(env, admin.email, admin.admin_role, 'UPDATE_JOB_FEE', 'JOB', id);
      return row;
    }

    case 'upsertJobPost': {
      const admin = await requireAdminActor(env, actor, false);
      const now = nowIso();
      const id = payload.job_id || genId('JOB');
      const existing = payload.job_id ? await sqlOne(env, 'SELECT job_id, slug, publication_status, category_vacancies_json FROM job_posts WHERE job_id = $1 LIMIT 1', [id]) : null;
      const orgMeta = payload.organisation_id
        ? await sqlOne(env, 'SELECT organisation_name, abbreviation FROM organisations WHERE organisation_id = $1 LIMIT 1', [String(payload.organisation_id)])
        : null;
      const requestedSlug = existing?.slug && !payload.slug
        ? existing.slug
        : buildJobSlug({
            slug: payload.slug,
            job_id: id,
            job_title: payload.job_title,
            organisation_abbr: orgMeta?.abbreviation || payload.organisation_abbr || '',
            organisation_name: orgMeta?.organisation_name || payload.organisation_name || '',
            application_start_date: payload.application_start_date,
          });
      const computedSlug = existing?.slug === requestedSlug ? requestedSlug : await availableJobSlug(env,id,requestedSlug,payload.advertisement_number);
      const minAge = payload.minimum_age !== '' && payload.minimum_age !== undefined && payload.minimum_age !== null ? Number(payload.minimum_age) : null;
      const maxAge = payload.maximum_age !== '' && payload.maximum_age !== undefined && payload.maximum_age !== null ? Number(payload.maximum_age) : null;
      const salMin = payload.salary_min !== '' && payload.salary_min !== undefined && payload.salary_min !== null ? Number(payload.salary_min) : null;
      const salMax = payload.salary_max !== '' && payload.salary_max !== undefined && payload.salary_max !== null ? Number(payload.salary_max) : null;
      const pubStatus = String(payload.publication_status || 'DRAFT');
      const normalizedVacancies = normalizeCategoryVacancies(payload.category_vacancies);
      const requestedTotalVacancies = Number(payload.total_vacancies || 0);
      if (!Number.isInteger(requestedTotalVacancies) || requestedTotalVacancies < 0) {
        throw invalidVacancyData('Total vacancies must be a non-negative whole number.');
      }
      const totalVacancies = normalizedVacancies.verticalTotal === null
        ? requestedTotalVacancies
        : normalizedVacancies.verticalTotal;
      const streams = payload.category_vacancies?.streams ?? JSON.parse(existing?.category_vacancies_json || '{}').streams;
      if (streams !== undefined) {
        try { validateStreams(streams,totalVacancies); }
        catch (e) { throw invalidVacancyData(e.message); }
        normalizedVacancies.data.streams = streams;
      }
      const selList = Array.isArray(payload.selection_process) ? payload.selection_process : [];
      const selText = selList.join(' ').toLowerCase();

      const rec = await sqlOne(
        env,
        `INSERT INTO job_posts (
           job_id, notification_id, organisation_id, job_title, department, recruitment_category,
           recruitment_scope, employment_type, locations_json, total_vacancies, category_vacancies_json,
           minimum_age, maximum_age, age_cutoff_date, qualification_summary, experience_summary,
           salary_min, salary_max, salary_type, pay_level, selection_process_json, application_fee_json,
           application_start_date, application_end_date, application_end_time, additional_conditions,
           eligibility_rule_version, publication_status, slug, seo_title, meta_description, og_title, og_description,
           og_image_url, indexable, published_at, source_verified_at, official_source_url,
           accepted_qualifications_json, accepted_branches_json, gate_required, interview_required, cbt_only,
           created_at, updated_at, job_description
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,1,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$43,$44)
         ON CONFLICT (job_id) DO UPDATE SET
           notification_id=EXCLUDED.notification_id,
           organisation_id=EXCLUDED.organisation_id,
           job_title=EXCLUDED.job_title,
           department=EXCLUDED.department,
           recruitment_category=EXCLUDED.recruitment_category,
           recruitment_scope=EXCLUDED.recruitment_scope,
           employment_type=EXCLUDED.employment_type,
           locations_json=EXCLUDED.locations_json,
           total_vacancies=EXCLUDED.total_vacancies,
           category_vacancies_json=EXCLUDED.category_vacancies_json,
           minimum_age=EXCLUDED.minimum_age,
           maximum_age=EXCLUDED.maximum_age,
           age_cutoff_date=EXCLUDED.age_cutoff_date,
           qualification_summary=EXCLUDED.qualification_summary,
           experience_summary=EXCLUDED.experience_summary,
           salary_min=EXCLUDED.salary_min,
           salary_max=EXCLUDED.salary_max,
           salary_type=EXCLUDED.salary_type,
           pay_level=EXCLUDED.pay_level,
           selection_process_json=EXCLUDED.selection_process_json,
           application_fee_json=EXCLUDED.application_fee_json,
           application_start_date=EXCLUDED.application_start_date,
           application_end_date=EXCLUDED.application_end_date,
           application_end_time=EXCLUDED.application_end_time,
           additional_conditions=EXCLUDED.additional_conditions,
           eligibility_rule_version=job_posts.eligibility_rule_version + 1,
           publication_status=EXCLUDED.publication_status,
           slug=CASE WHEN job_posts.slug <> '' AND EXCLUDED.slug = job_posts.slug THEN job_posts.slug ELSE EXCLUDED.slug END,
           seo_title=EXCLUDED.seo_title,
           meta_description=EXCLUDED.meta_description,
           og_title=EXCLUDED.og_title,
           og_description=EXCLUDED.og_description,
           og_image_url=EXCLUDED.og_image_url,
           indexable=EXCLUDED.indexable,
           published_at=CASE WHEN job_posts.published_at <> '' THEN job_posts.published_at ELSE EXCLUDED.published_at END,
           source_verified_at=EXCLUDED.source_verified_at,
           official_source_url=EXCLUDED.official_source_url,
           accepted_qualifications_json=EXCLUDED.accepted_qualifications_json,
           accepted_branches_json=EXCLUDED.accepted_branches_json,
           gate_required=EXCLUDED.gate_required,
           interview_required=EXCLUDED.interview_required,
           cbt_only=EXCLUDED.cbt_only,
           job_description=CASE WHEN $45::boolean THEN EXCLUDED.job_description ELSE job_posts.job_description END,
           updated_at=EXCLUDED.updated_at
         RETURNING *`,
        [
          id,
          String(payload.notification_id || ''),
          String(payload.organisation_id || ''),
          String(payload.job_title || ''),
          String(payload.department || ''),
          String(payload.recruitment_category || ''),
          String(payload.recruitment_scope || 'CENTRAL'),
          String(payload.employment_type || 'Permanent'),
          JSON.stringify(payload.locations || ['All India']),
          totalVacancies,
          JSON.stringify(normalizedVacancies.data),
          minAge,
          maxAge,
          String(payload.age_cutoff_date || ''),
          String(payload.qualification_summary || ''),
          String(payload.experience_summary || 'Fresher eligible'),
          salMin,
          salMax,
          String(payload.salary_type || 'Pay Level'),
          String(payload.pay_level || ''),
          JSON.stringify(selList),
          JSON.stringify(payload.application_fee || {}),
          String(payload.application_start_date || ''),
          String(payload.application_end_date || ''),
          String(payload.application_end_time || '23:59'),
          String(payload.additional_conditions || ''),
          pubStatus,
          computedSlug,
          String(payload.seo_title || ''),
          String(payload.meta_description || ''),
          String(payload.og_title || ''),
          String(payload.og_description || ''),
          String(payload.og_image_url || ''),
          payload.indexable !== false,
          pubStatus === 'PUBLISHED' ? now : '',
          String(payload.source_verified_at || (pubStatus === 'PUBLISHED' ? now : '')),
          String(payload.official_source_url || ''),
          JSON.stringify(payload.accepted_qualifications || []),
          JSON.stringify(payload.accepted_branches || []),
          Boolean(payload.gate_required || selText.includes('gate')),
          payload.interview_required !== undefined ? Boolean(payload.interview_required) : selText.includes('interview'),
          Boolean(payload.cbt_only || (selText.includes('cbt') && !selText.includes('interview'))),
          now,
          String(payload.job_description || '').trim().slice(0, 12000),
          payload.job_description !== undefined,
        ]
      );
      if (existing?.slug && existing.slug !== computedSlug) {
        await sqlQuery(
          env,
          `INSERT INTO url_redirects (redirect_id, source_path, target_path, status_code, reason, created_at, updated_at)
           VALUES ($1, $2, $3, 301, 'SLUG_UPDATED', $4, $4)
           ON CONFLICT (source_path) DO UPDATE SET target_path = EXCLUDED.target_path, updated_at = EXCLUDED.updated_at`,
          [genId('RDR'), `/jobs/${existing.slug}`, `/jobs/${computedSlug}`, now]
        ).catch(() => {});
      }
      if (pubStatus === 'PUBLISHED' && computedSlug) {
        await enqueueIndexingEvent(env, {
          url: `${getCanonicalBase(env)}/jobs/${computedSlug}`,
          entityType: 'JOB',
          entityId: id,
          actionType: 'URL_UPDATED',
        }).catch(() => {});
      }
      await sqlQuery(
        env,
        `INSERT INTO recruitment_revisions (revision_id, entity_type, entity_id, revision_number, changed_fields_json, snapshot_json, changed_by, reason, created_at)
         VALUES ($1,'JOB',$2,COALESCE((SELECT MAX(revision_number) + 1 FROM recruitment_revisions WHERE entity_type='JOB' AND entity_id=$2), 1),$3,$4,$5,$6,$7)`,
        [genId('REV'), id, JSON.stringify({ publication_status: pubStatus, slug: computedSlug }), JSON.stringify(rec), String(admin.email || ''), payload.job_id ? 'Admin update' : 'Initial creation', now]
      ).catch(() => {});
      await logAudit(env, admin.email, admin.admin_role, payload.job_id ? 'UPDATE_JOB' : 'CREATE_JOB', 'JOB', id, { slug: computedSlug });
      return rec;
    }

    case 'saveEligibilityRules': {
      const admin = await requireAdminActor(env, actor, false);
      const jobId = String(payload.job_id || '');
      const maxRow = await sqlOne(env, 'SELECT COALESCE(MAX(rule_version), 0)::int AS v FROM eligibility_rules WHERE job_id = $1', [jobId]);
      const nextVersion = Number(maxRow?.v || 0) + 1;
      const now = nowIso();
      const rule = await sqlOne(
        env,
        `INSERT INTO eligibility_rules (rule_id, job_id, rule_version, rule_group_json, source_page_reference, mandatory, verification_status, created_by, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'VERIFIED',$7,$8,$8) RETURNING *`,
        [
          genId('RUL'),
          jobId,
          nextVersion,
          JSON.stringify(payload.rule_group || {}),
          String(payload.source_page_reference || ''),
          payload.mandatory !== false,
          String(admin.email || ''),
          now,
        ]
      );
      await sqlQuery(env, 'UPDATE job_posts SET eligibility_rule_version = $1, updated_at = $2 WHERE job_id = $3', [nextVersion, now, jobId]);
      await logAudit(env, admin.email, admin.admin_role, 'SAVE_RULES', 'JOB', jobId, { version: nextVersion });
      return rule;
    }

    case 'saveAgeRelaxations': {
      const admin = await requireAdminActor(env, actor, false);
      const jobId = String(payload.job_id || '');
      await sqlQuery(env, 'DELETE FROM age_relaxations WHERE job_id = $1', [jobId]);
      const inserted = [];
      for (const item of payload.relaxations || []) {
        const rec = await sqlOne(
          env,
          `INSERT INTO age_relaxations (relaxation_id, job_id, applicable_category, applicable_conditions_json, relaxation_years, maximum_relaxed_age, combination_rules_json, source_reference)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [
            genId('RLX'),
            jobId,
            String(item.applicable_category || ''),
            JSON.stringify(item.applicable_conditions || {}),
            Number(item.relaxation_years || 0),
            item.maximum_relaxed_age ? Number(item.maximum_relaxed_age) : null,
            JSON.stringify(item.combination_rules || {}),
            String(item.source_reference || ''),
          ]
        );
        inserted.push(rec);
      }
      await logAudit(env, admin.email, admin.admin_role, 'SAVE_AGE_RELAXATIONS', 'JOB', jobId, { count: inserted.length });
      return inserted;
    }

    case 'createJobUpdate': {
      const admin = await requireAdminActor(env, actor, false);
      const now = nowIso();
      const updId = genId('UPD');
      const updSlug = await availableUpdateSlug(env,updId,buildUpdateSlug({ update_title: payload.update_title }));
      const update = await sqlOne(
        env,
        `INSERT INTO job_updates (update_id, notification_id, job_id, update_type, update_title, description, official_url, effective_date, published_at, created_by, slug, seo_title, meta_description, indexable)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [
          updId,
          String(payload.notification_id || ''),
          String(payload.job_id || ''),
          String(payload.update_type || 'Corrigendum'),
          String(payload.update_title || ''),
          String(payload.description || ''),
          String(payload.official_url || ''),
          String(payload.effective_date || todayIstStr()),
          now,
          String(admin.email || ''),
          updSlug,
          String(payload.seo_title || ''),
          String(payload.meta_description || ''),
          payload.indexable !== false,
        ]
      );
      if (payload.new_application_end_date && payload.job_id) {
        const updatedJob = await sqlOne(
          env,
          'UPDATE job_posts SET application_end_date = $1, updated_at = $2 WHERE job_id = $3 RETURNING job_id, slug',
          [String(payload.new_application_end_date), now, String(payload.job_id)]
        );
        if (updatedJob?.slug) {
          await enqueueIndexingEvent(env, {
            url: `${getCanonicalBase(env)}/jobs/${updatedJob.slug}`,
            entityType: 'JOB',
            entityId: updatedJob.job_id,
            actionType: 'URL_UPDATED',
          }).catch(() => {});
        }
      }
      await logAudit(env, admin.email, admin.admin_role, 'CREATE_JOB_UPDATE', 'JOB', payload.job_id || payload.notification_id, update);
      return update;
    }

    case 'listAdminUsers': {
      await requireAdminActor(env, actor, false);
      const r = await sqlQuery(
        env,
        `SELECT full_name, email
         FROM users ORDER BY created_at DESC LIMIT 500`
      );
      return r.rows || [];
    }

    case 'listAdminPayments': {
      await requireAdminActor(env, actor, false);
      return (await sqlQuery(env, 'SELECT u.full_name, u.email, p.created_at, p.amount_paise, p.payment_status FROM payments p LEFT JOIN users u ON u.user_id = p.user_id ORDER BY p.created_at DESC LIMIT 500')).rows || [];
    }

    case 'listAdminSubscriptions': {
      await requireAdminActor(env, actor, false);
      return (await sqlQuery(env, 'SELECT u.full_name, u.email, s.start_date, s.expiry_date, s.status FROM subscriptions s LEFT JOIN users u ON u.user_id = s.user_id ORDER BY s.created_at DESC LIMIT 500')).rows || [];
    }

    case 'listEmailQueue': {
      await requireAdminActor(env, actor, false);
      const [qRes, lRes] = await Promise.all([
        sqlQuery(env, 'SELECT * FROM email_queue ORDER BY created_at DESC LIMIT 100'),
        sqlQuery(env, 'SELECT * FROM email_logs ORDER BY sent_at DESC LIMIT 100'),
      ]);
      return {
        queue: qRes.rows || [],
        logs: lRes.rows || [],
        remaining_daily_quota: isResendConfigured(env) ? 100 : 0,
      };
    }

    case 'retryEmailQueueItem': {
      const admin = await requireAdminActor(env, actor, false);
      await sqlQuery(
        env,
        `UPDATE email_queue SET processing_status = 'PENDING', next_retry_at = $1 WHERE queue_id = $2`,
        [nowIso(), String(payload.queue_id || '')]
      );
      await processEmailQueue(env, 10);
      await logAudit(env, admin.email, admin.admin_role, 'RETRY_EMAIL', 'EMAIL_QUEUE', payload.queue_id, {});
      return { retried: true };
    }

    case 'processEmailQueue': {
      await requireAdminActor(env, actor, false);
      return processEmailQueue(env, Number(payload.limit || 25));
    }

    case 'listReports': {
      await requireAdminActor(env, actor, false);
      return (await sqlQuery(env, 'SELECT * FROM reports ORDER BY created_at DESC LIMIT 200')).rows || [];
    }

    case 'resolveReport': {
      const admin = await requireAdminActor(env, actor, false);
      await sqlQuery(
        env,
        `UPDATE reports SET status = $1, resolved_at = $2 WHERE report_id = $3`,
        [String(payload.status || 'RESOLVED'), nowIso(), String(payload.report_id || '')]
      );
      await logAudit(env, admin.email, admin.admin_role, 'RESOLVE_REPORT', 'REPORT', payload.report_id, { status: payload.status });
      return { updated: true };
    }

    case 'listAdmins': {
      await requireAdminActor(env, actor, false);
      return (await sqlQuery(env, 'SELECT * FROM admins ORDER BY created_at ASC')).rows || [];
    }

    case 'upsertAdmin': {
      const superAdmin = await requireAdminActor(env, actor, true);
      const email = String(payload.email || '').toLowerCase().trim();
      if (!email) throw new Error('Email is required.');
      const now = nowIso();
      const rec = await sqlOne(
        env,
        `INSERT INTO admins (admin_id, user_id, email, admin_role, active, created_at, updated_at)
         VALUES ($1, '', $2, $3, $4, $5, $5)
         ON CONFLICT (email) DO UPDATE SET
           admin_role = EXCLUDED.admin_role,
           active = EXCLUDED.active,
           updated_at = EXCLUDED.updated_at
         RETURNING *`,
        [genId('ADM'), email, payload.admin_role || 'ADMIN', payload.active !== false, now]
      );
      await logAudit(env, superAdmin.email, 'SUPER_ADMIN', 'UPSERT_ADMIN', 'ADMIN', email, rec);
      return rec;
    }

    case 'listAuditLogs': {
      await requireAdminActor(env, actor, false);
      return (await sqlQuery(env, 'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200')).rows || [];
    }

    case 'getSettings': {
      await requireAdminActor(env, actor, true);
      return (await sqlQuery(env, 'SELECT * FROM settings ORDER BY setting_key ASC')).rows || [];
    }

    case 'updateSetting': {
      const superAdmin = await requireAdminActor(env, actor, true);
      await sqlQuery(
        env,
        `INSERT INTO settings (setting_key, setting_value, description, updated_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (setting_key) DO UPDATE SET
           setting_value = EXCLUDED.setting_value,
           updated_at = EXCLUDED.updated_at`,
        [String(payload.setting_key || ''), String(payload.setting_value || ''), String(payload.description || ''), nowIso()]
      );
      await logAudit(env, superAdmin.email, 'SUPER_ADMIN', 'UPDATE_SETTING', 'SETTING', payload.setting_key, {});
      return { updated: true };
    }

    case 'getAdminSeoOverview': {
      await requireAdminActor(env, actor, false);
      const todayStr = todayIstStr();
      const [jobsRes, landingsRes, indexingRes, brokenLinksRes, sourcesRes, analyticsRes, quotaRes, auditRes, auditQueueRes] = await Promise.all([
        sqlQuery(
          env,
          `SELECT j.job_id, j.job_title, j.slug, j.seo_title, j.meta_description, j.indexable,
                  j.display_title, j.h1_title, j.content_summary, j.content_sections, j.generated_faqs,
                  j.content_word_count, j.content_hash, j.seo_generation_status, j.seo_model,
                  j.content_updated_at, j.seo_generated_at, j.seo_manual_override, j.indexability_status,
                  j.seo_title_candidates_json, j.seo_warnings_json, j.seo_audit_json,
                  j.publication_status, j.application_end_date, j.source_verified_at, j.official_source_url,
                  COALESCE(o.organisation_name, '') AS organisation_name,
                  COALESCE(n.application_url, '') AS application_url
           FROM job_posts j
           LEFT JOIN organisations o ON j.organisation_id = o.organisation_id
           LEFT JOIN notifications n ON j.notification_id = n.notification_id
           ORDER BY j.updated_at DESC LIMIT 300`
        ),
        sqlQuery(env, 'SELECT * FROM seo_landing_pages ORDER BY updated_at DESC LIMIT 200'),
        sqlQuery(env, 'SELECT * FROM indexing_events ORDER BY updated_at DESC LIMIT 100'),
        sqlQuery(
          env,
          `SELECT COUNT(*)::int AS broken_count FROM job_posts j
           LEFT JOIN notifications n ON j.notification_id = n.notification_id
           WHERE j.publication_status = 'PUBLISHED'
             AND COALESCE(NULLIF(j.official_source_url, ''), n.official_source_url, n.notification_pdf_url, '') = ''`
        ),
        sqlQuery(env, `SELECT COUNT(*)::int AS cnt FROM official_sources`),
        sqlQuery(
          env,
          `SELECT event_type, COUNT(*)::int AS total
           FROM analytics_events
           GROUP BY event_type`
        ),
        sqlQuery(
          env,
          `SELECT setting_key, setting_value, updated_at
           FROM settings
           WHERE setting_key IN ('GOOGLE_INDEXING_USAGE', 'GOOGLE_INDEXING_DAILY_QUOTA')`
        ),
        sqlOne(env, 'SELECT * FROM seo_audit_runs ORDER BY created_at DESC LIMIT 1').catch(() => null),
        sqlOne(
          env,
          `SELECT COUNT(*) FILTER (WHERE seo_generation_status = 'PENDING')::int AS pending_seo,
                  COUNT(*) FILTER (WHERE seo_generation_status = 'FAILED')::int AS failed_seo
           FROM job_posts WHERE publication_status = 'PUBLISHED'`
        ).catch(() => null),
      ]);

      const jobs = jobsRes.rows || [];
      const slugCounts = new Map();
      const titleCounts = new Map();
      const descCounts = new Map();
      const hashCounts = new Map();
      for (const j of jobs) {
        if (j.slug) slugCounts.set(j.slug, (slugCounts.get(j.slug) || 0) + 1);
        if (j.seo_title) {
          const tk = String(j.seo_title).trim().toLowerCase();
          titleCounts.set(tk, (titleCounts.get(tk) || 0) + 1);
        }
        if (j.meta_description) {
          const dk = String(j.meta_description).trim().toLowerCase();
          descCounts.set(dk, (descCounts.get(dk) || 0) + 1);
        }
        if (j.content_hash) {
          hashCounts.set(j.content_hash, (hashCounts.get(j.content_hash) || 0) + 1);
        }
      }

      const publishedJobs = jobs.filter((j) => j.publication_status === 'PUBLISHED');
      const indexableJobs = publishedJobs.filter((j) => j.indexable !== false && j.slug);
      const nonIndexableJobs = publishedJobs.filter((j) => j.indexable === false || !j.slug);
      const missingTitles = publishedJobs.filter((j) => !j.seo_title);
      const missingDescs = publishedJobs.filter((j) => !j.meta_description);
      const missingMeta = publishedJobs.filter((j) => !j.seo_title || !j.meta_description);
      const duplicateSlugs = jobs.filter((j) => j.slug && slugCounts.get(j.slug) > 1);
      const duplicateTitles = jobs.filter((j) => j.seo_title && titleCounts.get(String(j.seo_title).trim().toLowerCase()) > 1);
      const duplicateDescs = jobs.filter((j) => j.meta_description && descCounts.get(String(j.meta_description).trim().toLowerCase()) > 1);
      const duplicateMeta = jobs.filter((j) => j.seo_title && titleCounts.get(String(j.seo_title).trim().toLowerCase()) > 1);
      const thinContent = publishedJobs.filter((j) => Number(j.content_word_count || 0) > 0 && Number(j.content_word_count || 0) < 60);
      const duplicateContent = publishedJobs.filter((j) => j.content_hash && hashCounts.get(j.content_hash) > 1);
      const expiredStillActive = publishedJobs.filter((j) => j.application_end_date && j.application_end_date < todayStr && j.indexability_status === 'INDEX');
      const idxEvents = indexingRes.rows || [];

      const pacificToday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' }).format(new Date());
      const quotaRows = new Map((quotaRes.rows || []).map((r) => [r.setting_key, r]));
      const usageRow = quotaRows.get('GOOGLE_INDEXING_USAGE');
      const googleDailyUsage = usageRow && String(usageRow.updated_at || '').slice(0, 10) === pacificToday
        ? Number(usageRow.setting_value || 0)
        : 0;
      const googleDailyQuota = Number(quotaRows.get('GOOGLE_INDEXING_DAILY_QUOTA')?.setting_value || 200);
      const latestAudit = auditRes || null;

      return {
        metrics: {
          published_jobs: publishedJobs.length,
          indexable_job_pages: indexableJobs.length,
          non_indexable_pages: nonIndexableJobs.length,
          published_landing_pages: (landingsRes.rows || []).filter((l) => l.indexable !== false).length,
          missing_metadata: missingMeta.length,
          missing_titles: missingTitles.length,
          duplicate_titles: duplicateTitles.length,
          missing_descriptions: missingDescs.length,
          duplicate_descriptions: duplicateDescs.length,
          duplicate_metadata: duplicateMeta.length,
          duplicate_slugs: duplicateSlugs.length,
          broken_canonicals: Number(latestAudit?.broken_canonicals ?? duplicateSlugs.length),
          schema_errors: Number(latestAudit?.schema_errors ?? 0),
          thin_content_warnings: Number(latestAudit?.thin_content_warnings ?? thinContent.length),
          duplicate_content_warnings: Number(latestAudit?.duplicate_content_warnings ?? duplicateContent.length),
          broken_official_links: Number(brokenLinksRes.rows?.[0]?.broken_count || 0),
          expired_active_status: expiredStillActive.length,
          seo_generation_queue: Number(auditQueueRes?.pending_seo || 0),
          seo_generation_failures: Number(auditQueueRes?.failed_seo || 0),
          pending_indexing: idxEvents.filter((e) => e.status === 'PENDING').length,
          failed_indexing: idxEvents.filter((e) => e.status === 'FAILED').length,
          submitted_indexing: idxEvents.filter((e) => e.status === 'SUBMITTED').length,
          official_sources_logged: Number(sourcesRes.rows?.[0]?.cnt || 0),
          last_seo_audit_at: latestAudit?.created_at || null,
          sitemap_health: Number(latestAudit?.broken_canonicals || 0) === 0 ? 'HEALTHY' : 'WARNINGS',
        },
        latest_audit: latestAudit,
        jobs,
        landing_pages: landingsRes.rows || [],
        indexing_events: idxEvents,
        indexnow_configured: isIndexNowConfigured(env),
        google_configured: isGoogleIndexingConfigured(env),
        google_auto: env.GOOGLE_INDEXING_AUTO==='true',
        google_daily_usage: googleDailyUsage,
        google_daily_quota: googleDailyQuota,
        analytics_summary: analyticsRes.rows || [],
      };
    }

    case 'updateJobSeoMetadata': {
      const admin = await requireAdminActor(env, actor, false);
      const jobId = String(payload.job_id || '');
      if (!jobId) throw new Error('job_id is required.');
      const existing = await sqlOne(env, 'SELECT * FROM job_posts WHERE job_id = $1 LIMIT 1', [jobId]);
      if (!existing) throw new Error('Job post not found.');
      const now = nowIso();
      const nextSlug = payload.slug ? await availableJobSlug(env,jobId,payload.slug) : existing.slug;
      const canonicalUrl = `${getCanonicalBase(env)}/jobs/${nextSlug}`;
      const isIndexable = payload.indexable !== false;
      const updated = await sqlOne(
        env,
        `UPDATE job_posts
         SET slug = $1, seo_title = $2, meta_description = $3, og_title = $4, og_description = $5,
             display_title = COALESCE(NULLIF($9, ''), display_title),
             h1_title = COALESCE(NULLIF($10, ''), h1_title),
             canonical_slug = $1, canonical_url = $11,
             indexable = $6,
             indexability_status = CASE WHEN $6 THEN 'INDEX' ELSE 'NOINDEX_MANUAL' END,
             seo_manual_override = TRUE,
             seo_generation_status = 'MANUAL_OVERRIDE',
             updated_at = $7
         WHERE job_id = $8
         RETURNING *`,
        [
          nextSlug,
          String(payload.seo_title || ''),
          String(payload.meta_description || ''),
          String(payload.og_title || payload.seo_title || ''),
          String(payload.og_description || payload.meta_description || ''),
          isIndexable,
          now,
          jobId,
          String(payload.display_title || ''),
          String(payload.h1_title || ''),
          canonicalUrl,
        ]
      );
      if (existing.slug && nextSlug && existing.slug !== nextSlug) {
        await sqlQuery(
          env,
          `INSERT INTO url_redirects (redirect_id, source_path, target_path, status_code, reason, created_at, updated_at)
           VALUES ($1, $2, $3, 301, 'ADMIN_SEO_SLUG_CHANGE', $4, $4)
           ON CONFLICT (source_path) DO UPDATE SET target_path = EXCLUDED.target_path, updated_at = EXCLUDED.updated_at`,
          [genId('RDR'), `/jobs/${existing.slug}`, `/jobs/${nextSlug}`, now]
        ).catch(() => {});
      }
      if (updated.publication_status === 'PUBLISHED' && updated.indexable && nextSlug) {
        await enqueueIndexingEvent(env, {
          url: canonicalUrl,
          entityType: 'JOB',
          entityId: jobId,
          actionType: 'URL_UPDATED',
        }).catch(() => {});
      }
      await logAudit(env, admin.email, admin.admin_role, 'UPDATE_JOB_SEO', 'JOB', jobId, { slug: nextSlug, indexable: updated.indexable, manual_override: true });
      return updated;
    }

    case 'processIndexingQueue': {
      const admin = await requireAdminActor(env, actor, false);
      const result = await processIndexingQueue(env, Number(payload.limit || 25));
      await logAudit(env, admin.email, admin.admin_role, 'PROCESS_INDEXING_QUEUE', 'INDEXING', 'BATCH', result);
      return result;
    }

    case 'retryIndexingEvent': {
      const admin = await requireAdminActor(env, actor, false);
      const eventId = String(payload.event_id || '');
      if (!eventId) throw new Error('event_id is required.');
      await sqlQuery(
        env,
        `UPDATE indexing_events SET status = 'PENDING', next_retry_at = '', error_message = '', updated_at = $1 WHERE event_id = $2`,
        [nowIso(), eventId]
      );
      const result = await processIndexingQueue(env, 10);
      await logAudit(env, admin.email, admin.admin_role, 'RETRY_INDEXING_EVENT', 'INDEXING', eventId, result);
      return result;
    }

    case 'upsertSeoLandingPage': {
      const admin = await requireAdminActor(env, actor, false);
      const now = nowIso();
      const id = payload.landing_id || genId('LND');
      const slug = slugify(payload.slug || payload.title, 80);
      const canonicalPath = String(payload.canonical_path || `/${slug}`).startsWith('/')
        ? String(payload.canonical_path || `/${slug}`)
        : `/${slug}`;
      const rec = await sqlOne(
        env,
        `INSERT INTO seo_landing_pages (landing_id, page_type, slug, canonical_path, title, seo_title, meta_description, h1_title, intro_summary, filter_criteria_json, language, indexable, published_at, updated_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)
         ON CONFLICT (landing_id) DO UPDATE SET
           seo_title=EXCLUDED.seo_title,
           meta_description=EXCLUDED.meta_description,
           h1_title=EXCLUDED.h1_title,
           intro_summary=EXCLUDED.intro_summary,
           indexable=EXCLUDED.indexable,
           updated_at=EXCLUDED.updated_at
         RETURNING *`,
        [
          id,
          String(payload.page_type || 'CATEGORY'),
          slug,
          canonicalPath,
          String(payload.title || ''),
          String(payload.seo_title || ''),
          String(payload.meta_description || ''),
          String(payload.h1_title || ''),
          String(payload.intro_summary || ''),
          JSON.stringify(payload.filter_criteria || {}),
          String(payload.language || 'en'),
          payload.indexable !== false,
          now,
          now,
        ]
      );
      await logAudit(env, admin.email, admin.admin_role, 'UPSERT_SEO_LANDING', 'LANDING_PAGE', id, { canonicalPath });
      return rec;
    }

    case 'upsertSeoGuide': {
      const admin = await requireAdminActor(env, actor, false);
      const now = nowIso();
      const id = payload.guide_id || genId('GDE');
      const slug = slugify(payload.slug || payload.title, 90);
      const rec = await sqlOne(
        env,
        `INSERT INTO seo_guides (guide_id, slug, title, seo_title, meta_description, category, summary, body_html, sources_json, related_paths_json, language, indexable, published_at, updated_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)
         ON CONFLICT (slug) DO UPDATE SET
           title=EXCLUDED.title,
           seo_title=EXCLUDED.seo_title,
           meta_description=EXCLUDED.meta_description,
           summary=EXCLUDED.summary,
           body_html=EXCLUDED.body_html,
           sources_json=EXCLUDED.sources_json,
           related_paths_json=EXCLUDED.related_paths_json,
           indexable=EXCLUDED.indexable,
           updated_at=EXCLUDED.updated_at
         RETURNING *`,
        [
          id,
          slug,
          String(payload.title || ''),
          String(payload.seo_title || ''),
          String(payload.meta_description || ''),
          String(payload.category || 'Recruitment Guide'),
          String(payload.summary || ''),
          String(payload.body_html || ''),
          JSON.stringify(payload.sources || []),
          JSON.stringify(payload.related_paths || []),
          String(payload.language || 'en'),
          payload.indexable !== false,
          String(payload.published_at || now),
          now,
        ]
      );
      await logAudit(env, admin.email, admin.admin_role, 'UPSERT_SEO_GUIDE', 'GUIDE', id, { slug });
      return rec;
    }

    default:
      throw new Error(`Unsupported backend action: ${action}`);
  }
}
