/**
 * GovtMatch by CEERAS - Neon Serverless Postgres Data Layer
 * Mirrors the full backend contract so all Cloudflare Pages Functions work
 * seamlessly at ~20-100ms query latency.
 */

import { neonQuery, neonOne } from './neonClient.js';
import { isResendConfigured, renderEmailTemplate, sendResendEmail } from './resendEmail.js';
import { buildJobSlug, buildOrgSlug, buildUpdateSlug, getCanonicalBase, slugify } from './seoCatalog.js';
import { enqueueIndexingEvent, processIndexingQueueNeon } from './indexingApi.js';

function genId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

function nowIso() {
  return new Date().toISOString();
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

async function resolveAdminRoleForEmail(env, email) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail) return null;

  const superAdmins = String(env?.SUPER_ADMIN_EMAIL || '')
    .split(',')
    .map((e) => e.toLowerCase().trim())
    .filter(Boolean);
  if (superAdmins.includes(cleanEmail)) return 'SUPER_ADMIN';

  const row = await neonOne(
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
    const u = await neonOne(env, 'SELECT email, role FROM users WHERE user_id = $1 LIMIT 1', [actor.user_id]);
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
    await neonQuery(
      env,
      `INSERT INTO audit_logs (audit_id, actor_user_id, actor_role, action_type, target_type, target_id, metadata_json, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [genId('AUD'), String(actorId || ''), String(actorRole || ''), actionType, targetType, String(targetId || ''), JSON.stringify(meta), nowIso()]
    );
  } catch {}
}

async function queueEmailInternal(env, userId, emailType, jobIds = [], dedupKey, priority = 5) {
  const qid = genId('EMQ');
  const now = nowIso();
  try {
    await neonQuery(
      env,
      `INSERT INTO email_queue (queue_id, user_id, email_type, job_ids_json, deduplication_key, scheduled_at, priority, processing_status, retry_count, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', 0, $8)
       ON CONFLICT (deduplication_key) DO NOTHING`,
      [qid, userId, emailType, JSON.stringify(jobIds || []), dedupKey, now, priority, now]
    );
  } catch {}
}

async function tryImmediateEmailSend(env, user, emailType, jobs = [], dedupKey) {
  if (!user?.email || !isResendConfigured(env)) return;
  const appUrl = String(env?.APP_URL || 'https://govtmatch.ceeras.in').trim();
  try {
    const { subject, html } = renderEmailTemplate({ emailType, user, jobs, appUrl });
    const sent = await sendResendEmail(env, { to: user.email, subject, html });
    if (sent.sent) {
      await neonQuery(
        env,
        `UPDATE email_queue SET processing_status = 'SENT', processed_at = $1 WHERE deduplication_key = $2`,
        [nowIso(), dedupKey]
      );
      await neonQuery(
        env,
        `INSERT INTO email_logs (email_log_id, queue_id, user_id, email_type, delivery_status, provider_message_id, error_code, sent_at)
         VALUES ($1, $2, $3, $4, 'SENT', $5, '', $6)`,
        [genId('ELG'), dedupKey, user.user_id, emailType, sent.id || '', nowIso()]
      );
    }
  } catch (err) {
    await neonQuery(
      env,
      `UPDATE email_queue SET retry_count = retry_count + 1 WHERE deduplication_key = $1`,
      [dedupKey]
    ).catch(() => {});
  }
}

export async function processEmailQueueNeon(env, limit = 25) {
  if (!isResendConfigured(env)) {
    return { processed: 0, sent: 0, failed: 0, skipped: true, reason: 'RESEND_API_KEY not configured' };
  }
  const appUrl = String(env?.APP_URL || 'https://govtmatch.ceeras.in').trim();
  const res = await neonQuery(
    env,
    `SELECT * FROM email_queue WHERE processing_status = 'PENDING' ORDER BY priority ASC, created_at ASC LIMIT $1`,
    [limit]
  );
  const items = res.rows || [];
  let sentCount = 0;
  let failedCount = 0;

  for (const item of items) {
    const user = await neonOne(env, 'SELECT user_id, email, full_name, account_status FROM users WHERE user_id = $1 LIMIT 1', [item.user_id]);
    if (!user || user.account_status !== 'ACTIVE' || !user.email) {
      await neonQuery(env, `UPDATE email_queue SET processing_status = 'SKIPPED', processed_at = $1 WHERE queue_id = $2`, [nowIso(), item.queue_id]);
      continue;
    }
    let jobIds = [];
    try { jobIds = JSON.parse(item.job_ids_json || '[]'); } catch {}
    let jobs = [];
    if (Array.isArray(jobIds) && jobIds.length > 0) {
      const jr = await neonQuery(
        env,
        `SELECT j.*, COALESCE(o.organisation_name, '') AS organisation_name
         FROM job_posts j LEFT JOIN organisations o ON j.organisation_id = o.organisation_id
         WHERE j.job_id = ANY($1::text[])`,
        [jobIds]
      );
      jobs = jr.rows || [];
    }
    try {
      const { subject, html } = renderEmailTemplate({ emailType: item.email_type, user, jobs, appUrl });
      const sent = await sendResendEmail(env, { to: user.email, subject, html });
      const now = nowIso();
      await neonQuery(env, `UPDATE email_queue SET processing_status = 'SENT', processed_at = $1 WHERE queue_id = $2`, [now, item.queue_id]);
      await neonQuery(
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
      await neonQuery(
        env,
        `UPDATE email_queue SET processing_status = $1, retry_count = $2, next_retry_at = $3 WHERE queue_id = $4`,
        [status, nextRetry, nowIso(), item.queue_id]
      );
      await neonQuery(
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
  const res = await neonQuery(
    env,
    'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY expiry_date DESC, created_at DESC LIMIT 10',
    [userId]
  );
  const subs = res.rows || [];
  if (subs.length === 0) return null;
  const today = todayIstStr();
  const active = subs.find((s) => s.status === 'ACTIVE' && s.expiry_date >= today);
  return active || subs[0];
}

async function hasActiveSubscription(env, userId) {
  const today = todayIstStr();
  const row = await neonOne(
    env,
    `SELECT subscription_id FROM subscriptions WHERE user_id = $1 AND status = 'ACTIVE' AND expiry_date >= $2 LIMIT 1`,
    [userId, today]
  );
  return Boolean(row);
}

async function listPublishedJobsEnriched(env) {
  const [jobsRes, rulesRes, relaxRes] = await Promise.all([
    neonQuery(
      env,
      `SELECT j.*,
              COALESCE(o.organisation_name, '') AS organisation_name,
              COALESCE(o.abbreviation, '') AS organisation_abbr,
              COALESCE(o.slug, '') AS organisation_slug,
              COALESCE(o.official_website, '') AS organisation_website,
              COALESCE(n.advertisement_number, '') AS advertisement_number,
              COALESCE(n.notification_pdf_url, '') AS notification_pdf_url,
              COALESCE(NULLIF(j.official_source_url, ''), n.official_source_url, '') AS official_source_url,
              COALESCE(n.application_url, '') AS application_url,
              COALESCE(NULLIF(j.source_verified_at, ''), n.source_verified_at, '') AS source_verified_at
       FROM job_posts j
       LEFT JOIN organisations o ON j.organisation_id = o.organisation_id
       LEFT JOIN notifications n ON j.notification_id = n.notification_id
       WHERE j.publication_status = 'PUBLISHED'
       ORDER BY j.created_at DESC`
    ),
    neonQuery(
      env,
      `SELECT r.* FROM eligibility_rules r
       INNER JOIN job_posts j ON r.job_id = j.job_id
       WHERE j.publication_status = 'PUBLISHED'`
    ),
    neonQuery(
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

export async function executeNeonAction(env, action, payload = {}, actor = {}) {
  switch (action) {
    case 'health': {
      await neonQuery(env, 'SELECT 1 AS ok');
      return {
        status: 'ok',
        database: 'neon-postgresql',
        schema_version: '3.0.0-neon-seo',
        timezone: 'Asia/Kolkata',
        email_provider: isResendConfigured(env) ? 'resend' : 'unconfigured',
        timestamp: nowIso(),
      };
    }

    case 'getPublicStats': {
      const today = todayIstStr();
      const sevenDays = addDaysIso(today, 7);
      const row = await neonOne(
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
      const existing = await neonOne(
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
        const newUser = await neonOne(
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
        await queueEmailInternal(env, userId, 'WELCOME', [], dedup, 2);
        await tryImmediateEmailSend(env, newUser, 'WELCOME', [], dedup);
        return { user: newUser, is_new: true, admin_role: adminRole };
      }

      if (existing.account_status === 'DELETED') {
        throw new Error('This account has been deleted.');
      }

      let effectiveRole = adminRole || existing.role || 'USER';
      if (!adminRole && (await hasActiveSubscription(env, existing.user_id))) {
        effectiveRole = 'PREMIUM';
      }

      const updated = await neonOne(
        env,
        `UPDATE users
         SET clerk_user_id = COALESCE($1, clerk_user_id),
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
      await neonQuery(
        env,
        `INSERT INTO sessions (session_id_hash, user_id, created_at, expires_at, revoked_at)
         VALUES ($1, $2, $3, $4, '')
         ON CONFLICT (session_id_hash) DO NOTHING`,
        [payload.session_id_hash, payload.user_id, nowIso(), payload.expires_at]
      );
      return { created: true };
    }

    case 'validateSession': {
      const hash = String(payload.session_id_hash || '');
      const sess = await neonOne(env, 'SELECT * FROM sessions WHERE session_id_hash = $1 LIMIT 1', [hash]);
      if (!sess) return { valid: false, reason: 'NOT_FOUND' };
      if (sess.revoked_at) return { valid: false, reason: 'REVOKED' };
      if (sess.expires_at && sess.expires_at < nowIso()) return { valid: false, reason: 'EXPIRED' };

      const user = await neonOne(env, 'SELECT * FROM users WHERE user_id = $1 LIMIT 1', [sess.user_id]);
      if (!user || user.account_status !== 'ACTIVE') return { valid: false, reason: 'INACTIVE_USER' };

      const adminRole = await resolveAdminRoleForEmail(env, user.email);
      const isPremium = await hasActiveSubscription(env, user.user_id);
      return { valid: true, user, admin_role: adminRole, is_premium: isPremium };
    }

    case 'revokeSession': {
      await neonQuery(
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
      await Promise.all([
        neonQuery(
          env,
          `UPDATE users SET full_name = 'Deleted User', avatar_url = '', account_status = 'DELETED', deleted_at = $1, updated_at = $1 WHERE user_id = $2`,
          [now, userId]
        ),
        neonQuery(env, `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at = ''`, [now, userId]),
        neonQuery(env, `UPDATE user_preferences SET email_enabled = FALSE, updated_at = $1 WHERE user_id = $2`, [now, userId]),
      ]);
      await logAudit(env, userId, actor.role || 'USER', 'ACCOUNT_DELETED', 'USER', userId, {});
      return { deleted: true };
    }

    case 'getUserFullProfile': {
      const userId = actor.user_id;
      if (!userId) throw new Error('Authentication required.');
      const [user, profile, qualRes, expRes, certRes, prefs, subscription] = await Promise.all([
        neonOne(env, 'SELECT * FROM users WHERE user_id = $1 LIMIT 1', [userId]),
        neonOne(env, 'SELECT * FROM user_profiles WHERE user_id = $1 LIMIT 1', [userId]),
        neonQuery(env, 'SELECT * FROM user_qualifications WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        neonQuery(env, 'SELECT * FROM user_experience WHERE user_id = $1 ORDER BY start_date DESC', [userId]),
        neonQuery(env, 'SELECT * FROM user_certifications WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        neonOne(env, 'SELECT * FROM user_preferences WHERE user_id = $1 LIMIT 1', [userId]),
        getActiveOrLatestSubscription(env, userId),
      ]);
      return {
        user,
        profile,
        qualifications: qualRes.rows || [],
        experience: expRes.rows || [],
        certifications: certRes.rows || [],
        preferences: prefs,
        subscription,
      };
    }

    case 'updateUserProfile': {
      const userId = actor.user_id;
      if (!userId) throw new Error('Authentication required.');
      const now = nowIso();
      if (payload.full_name || payload.onboarding_completed !== undefined) {
        await neonQuery(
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

      const row = await neonOne(
        env,
        `INSERT INTO user_profiles (
           profile_id, user_id, date_of_birth, gender, nationality, domicile_state,
           central_category, state_category, obc_ncl_status, pwbd_status, disability_category,
           ex_serviceman, government_employee, departmental_candidate, other_conditions_json, profile_version, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,1,$16)
         ON CONFLICT (user_id) DO UPDATE SET
           date_of_birth = EXCLUDED.date_of_birth,
           gender = EXCLUDED.gender,
           nationality = EXCLUDED.nationality,
           domicile_state = EXCLUDED.domicile_state,
           central_category = EXCLUDED.central_category,
           state_category = EXCLUDED.state_category,
           obc_ncl_status = EXCLUDED.obc_ncl_status,
           pwbd_status = EXCLUDED.pwbd_status,
           disability_category = EXCLUDED.disability_category,
           ex_serviceman = EXCLUDED.ex_serviceman,
           government_employee = EXCLUDED.government_employee,
           departmental_candidate = EXCLUDED.departmental_candidate,
           other_conditions_json = EXCLUDED.other_conditions_json,
           profile_version = user_profiles.profile_version + 1,
           updated_at = EXCLUDED.updated_at
         RETURNING *`,
        [
          genId('PRF'),
          userId,
          String(payload.date_of_birth || ''),
          String(payload.gender || ''),
          String(payload.nationality || 'Indian'),
          String(payload.domicile_state || ''),
          String(payload.central_category || ''),
          String(payload.state_category || ''),
          String(payload.obc_ncl_status || ''),
          String(payload.pwbd_status || 'NO'),
          String(payload.disability_category || ''),
          String(payload.ex_serviceman || 'NO'),
          String(payload.government_employee || 'NO'),
          String(payload.departmental_candidate || 'NO'),
          JSON.stringify(payload.other_conditions || {}),
          now,
        ]
      );
      return row;
    }

    case 'upsertQualification': {
      const userId = actor.user_id;
      const now = nowIso();
      const id = payload.qualification_id ? String(payload.qualification_id) : genId('QUL');
      if (payload.qualification_id) {
        const res = await neonOne(
          env,
          `UPDATE user_qualifications SET
             qualification_type=$1, degree_name=$2, specialisation=$3, institution=$4,
             completion_status=$5, passing_year=$6, completion_date=$7, percentage=$8,
             cgpa=$9, cgpa_scale=$10, study_mode=$11, recognition_status=$12, updated_at=$13
           WHERE qualification_id=$14 AND user_id=$15 RETURNING *`,
          [
            String(payload.qualification_type || ''), String(payload.degree_name || ''),
            String(payload.specialisation || ''), String(payload.institution || ''),
            String(payload.completion_status || 'Completed'), String(payload.passing_year || ''),
            String(payload.completion_date || ''), String(payload.percentage ?? ''),
            String(payload.cgpa ?? ''), String(payload.cgpa_scale ?? ''),
            String(payload.study_mode || 'Full-time'), String(payload.recognition_status || 'Recognised'),
            now, id, userId,
          ]
        );
        if (!res) throw new Error('Qualification record not found.');
        return res;
      }
      return neonOne(
        env,
        `INSERT INTO user_qualifications (
           qualification_id, user_id, qualification_type, degree_name, specialisation, institution,
           completion_status, passing_year, completion_date, percentage, cgpa, cgpa_scale,
           study_mode, recognition_status, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15) RETURNING *`,
        [
          id, userId, String(payload.qualification_type || ''), String(payload.degree_name || ''),
          String(payload.specialisation || ''), String(payload.institution || ''),
          String(payload.completion_status || 'Completed'), String(payload.passing_year || ''),
          String(payload.completion_date || ''), String(payload.percentage ?? ''),
          String(payload.cgpa ?? ''), String(payload.cgpa_scale ?? ''),
          String(payload.study_mode || 'Full-time'), String(payload.recognition_status || 'Recognised'), now,
        ]
      );
    }

    case 'deleteQualification': {
      const r = await neonQuery(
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
      if (payload.experience_id) {
        const res = await neonOne(
          env,
          `UPDATE user_experience SET
             organisation=$1, designation=$2, employment_sector=$3, employment_type=$4,
             experience_domain=$5, start_date=$6, end_date=$7, currently_working=$8, description=$9, updated_at=$10
           WHERE experience_id=$11 AND user_id=$12 RETURNING *`,
          [
            String(payload.organisation || ''), String(payload.designation || ''),
            String(payload.employment_sector || ''), String(payload.employment_type || 'Regular'),
            String(payload.experience_domain || ''), String(payload.start_date || ''),
            String(payload.end_date || ''), Boolean(payload.currently_working),
            String(payload.description || ''), now, id, userId,
          ]
        );
        if (!res) throw new Error('Experience record not found.');
        return res;
      }
      return neonOne(
        env,
        `INSERT INTO user_experience (
           experience_id, user_id, organisation, designation, employment_sector, employment_type,
           experience_domain, start_date, end_date, currently_working, description, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12) RETURNING *`,
        [
          id, userId, String(payload.organisation || ''), String(payload.designation || ''),
          String(payload.employment_sector || ''), String(payload.employment_type || 'Regular'),
          String(payload.experience_domain || ''), String(payload.start_date || ''),
          String(payload.end_date || ''), Boolean(payload.currently_working),
          String(payload.description || ''), now,
        ]
      );
    }

    case 'deleteExperience': {
      const r = await neonQuery(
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
      return neonOne(
        env,
        `INSERT INTO user_certifications (
           certification_id, user_id, certification_type, certification_name, score, paper,
           examination_year, issue_date, expiry_date, metadata_json, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
         ON CONFLICT (certification_id) DO UPDATE SET
           certification_type=EXCLUDED.certification_type,
           certification_name=EXCLUDED.certification_name,
           score=EXCLUDED.score,
           paper=EXCLUDED.paper,
           examination_year=EXCLUDED.examination_year,
           issue_date=EXCLUDED.issue_date,
           expiry_date=EXCLUDED.expiry_date,
           metadata_json=EXCLUDED.metadata_json,
           updated_at=EXCLUDED.updated_at
         RETURNING *`,
        [
          id, userId, String(payload.certification_type || ''), String(payload.certification_name || ''),
          String(payload.score ?? ''), String(payload.paper || ''), String(payload.examination_year || ''),
          String(payload.issue_date || ''), String(payload.expiry_date || ''),
          typeof payload.metadata_json === 'string' ? payload.metadata_json : JSON.stringify(payload.metadata || {}),
          now,
        ]
      );
    }

    case 'deleteCertification': {
      const r = await neonQuery(
        env,
        'DELETE FROM user_certifications WHERE certification_id = $1 AND user_id = $2',
        [String(payload.certification_id || ''), actor.user_id]
      );
      if (r.rowCount === 0) throw new Error('Certification record not found.');
      return { deleted: true };
    }

    case 'updateUserPreferences': {
      const userId = actor.user_id;
      const now = nowIso();
      const emailEnabled = Boolean(payload.email_enabled);
      return neonOne(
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
      const res = await neonQuery(
        env,
        `SELECT j.*,
                COALESCE(o.organisation_name, '') AS organisation_name,
                COALESCE(o.abbreviation, '') AS organisation_abbr,
                COALESCE(o.slug, '') AS organisation_slug,
                COALESCE(o.official_website, '') AS organisation_website,
                COALESCE(n.advertisement_number, '') AS advertisement_number,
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
         WHERE j.publication_status = 'PUBLISHED'
           AND (
             to_tsvector('english', COALESCE(j.job_title,'') || ' ' || COALESCE(j.department,'') || ' ' || COALESCE(j.qualification_summary,'') || ' ' || COALESCE(j.recruitment_category,'') || ' ' || COALESCE(j.locations_json,'')) @@ websearch_to_tsquery('english', $1)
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
      const job = await neonOne(
        env,
        `SELECT j.*,
                COALESCE(o.organisation_name, '') AS organisation_name,
                COALESCE(o.abbreviation, '') AS organisation_abbr,
                COALESCE(o.slug, '') AS organisation_slug,
                COALESCE(o.official_website, '') AS organisation_website,
                COALESCE(n.advertisement_number, '') AS advertisement_number,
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
        neonQuery(env, 'SELECT * FROM eligibility_rules WHERE job_id = $1', [job.job_id]),
        neonQuery(env, 'SELECT * FROM age_relaxations WHERE job_id = $1', [job.job_id]),
        neonQuery(env, 'SELECT * FROM job_updates WHERE job_id = $1 ORDER BY published_at DESC', [job.job_id]),
        neonQuery(env, `SELECT * FROM official_sources WHERE entity_type = 'JOB' AND entity_id = $1 ORDER BY created_at DESC`, [job.job_id]),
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
      return neonOne(env, 'SELECT * FROM url_redirects WHERE source_path = $1 LIMIT 1', [sourcePath]);
    }

    case 'listPublicOrganisations': {
      const res = await neonQuery(env, `SELECT * FROM organisations WHERE organisation_status = 'ACTIVE' ORDER BY organisation_name ASC`);
      return res.rows || [];
    }

    case 'listPublicGuides': {
      const res = await neonQuery(env, `SELECT * FROM seo_guides WHERE indexable = TRUE ORDER BY updated_at DESC`);
      return res.rows || [];
    }

    case 'listSeoLandingPages': {
      const res = await neonQuery(env, `SELECT * FROM seo_landing_pages WHERE indexable = TRUE ORDER BY updated_at DESC`);
      return res.rows || [];
    }

    case 'recordAnalyticsEvent': {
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
      await neonQuery(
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
      const res = await neonQuery(env, 'SELECT * FROM job_updates ORDER BY published_at DESC LIMIT 100');
      return res.rows || [];
    }

    case 'getDashboardSummary': {
      const userId = actor.user_id;
      const [profileBundle, jobs, savedRes, appsRes, updRes] = await Promise.all([
        executeNeonAction(env, 'getUserFullProfile', {}, actor),
        listPublishedJobsEnriched(env),
        neonQuery(env, 'SELECT * FROM saved_jobs WHERE user_id = $1 ORDER BY saved_at DESC', [userId]),
        neonQuery(env, 'SELECT * FROM applications WHERE user_id = $1 ORDER BY updated_at DESC', [userId]),
        neonQuery(env, 'SELECT * FROM job_updates ORDER BY published_at DESC LIMIT 15'),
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
      return neonOne(
        env,
        `INSERT INTO saved_jobs (saved_id, user_id, job_id, saved_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, job_id) DO UPDATE SET saved_at = saved_jobs.saved_at
         RETURNING *`,
        [genId('SAV'), userId, jobId, nowIso()]
      );
    }

    case 'unsaveJob': {
      await neonQuery(
        env,
        'DELETE FROM saved_jobs WHERE user_id = $1 AND job_id = $2',
        [actor.user_id, String(payload.job_id || '')]
      );
      return { removed: true };
    }

    case 'listSavedJobs': {
      const r = await neonQuery(env, 'SELECT * FROM saved_jobs WHERE user_id = $1 ORDER BY saved_at DESC', [actor.user_id]);
      return r.rows || [];
    }

    case 'listApplications': {
      const r = await neonQuery(env, 'SELECT * FROM applications WHERE user_id = $1 ORDER BY updated_at DESC', [actor.user_id]);
      return r.rows || [];
    }

    case 'upsertApplication': {
      const userId = actor.user_id;
      const now = nowIso();
      if (payload.application_id) {
        const res = await neonOne(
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
      return neonOne(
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
      const r = await neonQuery(
        env,
        'DELETE FROM applications WHERE application_id = $1 AND user_id = $2',
        [String(payload.application_id || ''), actor.user_id]
      );
      if (r.rowCount === 0) throw new Error('Application record not found.');
      return { deleted: true };
    }

    case 'submitReport': {
      return neonOne(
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
      const r = await neonQuery(env, 'SELECT * FROM plans WHERE active = TRUE ORDER BY price_paise ASC');
      return r.rows || [];
    }

    case 'getSubscriptionStatus':
      return getActiveOrLatestSubscription(env, actor.user_id);

    case 'listPayments': {
      const r = await neonQuery(env, 'SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC', [actor.user_id]);
      return r.rows || [];
    }

    case 'createPendingPayment': {
      return neonOne(
        env,
        `INSERT INTO payments (
           payment_record_id, user_id, plan_id, razorpay_order_id, razorpay_payment_id,
           amount_paise, currency, payment_status, verification_status, refund_status, created_at, verified_at
         ) VALUES ($1,$2,$3,$4,'',$5,$6,'CREATED','PENDING','NONE',$7,'') RETURNING *`,
        [
          genId('PAY'),
          payload.user_id,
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
      const payRec = await neonOne(env, 'SELECT * FROM payments WHERE razorpay_order_id = $1 LIMIT 1', [orderId]);
      if (!payRec) throw new Error('Order record not found: ' + orderId);
      if (payload.user_id && payRec.user_id !== payload.user_id) throw new Error('Order ownership mismatch.');

      if (payRec.verification_status === 'VERIFIED' && payRec.razorpay_payment_id === paymentId) {
        return {
          payment: payRec,
          subscription: await getActiveOrLatestSubscription(env, payRec.user_id),
          idempotent: true,
        };
      }

      const plan = await neonOne(env, 'SELECT * FROM plans WHERE plan_id = $1 LIMIT 1', [payRec.plan_id]);
      if (!plan || Number(plan.price_paise) !== Number(payload.amount_paise)) {
        throw new Error('Payment amount mismatch.');
      }

      const now = nowIso();
      const updatedPay = await neonOne(
        env,
        `UPDATE payments SET razorpay_payment_id = $1, payment_status = 'CAPTURED', verification_status = 'VERIFIED', verified_at = $2
         WHERE payment_record_id = $3 RETURNING *`,
        [paymentId, now, payRec.payment_record_id]
      );

      const todayStr = todayIstStr();
      const existingSub = await neonOne(
        env,
        `SELECT * FROM subscriptions WHERE user_id = $1 AND status = 'ACTIVE' AND expiry_date >= $2 ORDER BY expiry_date DESC LIMIT 1`,
        [payRec.user_id, todayStr]
      );

      let subRecord;
      if (existingSub) {
        const newExpiry = addCalendarYearsIso(existingSub.expiry_date, Number(plan.duration_value || 1));
        subRecord = await neonOne(
          env,
          `UPDATE subscriptions SET payment_id = $1, expiry_date = $2, updated_at = $3 WHERE subscription_id = $4 RETURNING *`,
          [payRec.payment_record_id, newExpiry, now, existingSub.subscription_id]
        );
      } else {
        const newExpiry = addCalendarYearsIso(todayStr, Number(plan.duration_value || 1));
        subRecord = await neonOne(
          env,
          `INSERT INTO subscriptions (subscription_id, user_id, plan_id, payment_id, start_date, expiry_date, status, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',$7,$7) RETURNING *`,
          [genId('SUB'), payRec.user_id, payRec.plan_id, payRec.payment_record_id, todayStr, newExpiry, now]
        );
      }

      await neonQuery(
        env,
        `UPDATE users SET role = 'PREMIUM', updated_at = $1 WHERE user_id = $2 AND role = 'USER'`,
        [now, payRec.user_id]
      );

      const dedup = `PAYCONF_${paymentId}`;
      await queueEmailInternal(env, payRec.user_id, 'PAYMENT_CONFIRMATION', [], dedup, 1);
      const userObj = await neonOne(env, 'SELECT user_id, email, full_name FROM users WHERE user_id = $1 LIMIT 1', [payRec.user_id]);
      if (userObj) await tryImmediateEmailSend(env, userObj, 'PAYMENT_CONFIRMATION', [], dedup);

      return { payment: updatedPay, subscription: subRecord, idempotent: false };
    }

    case 'recordPaymentEvent': {
      const existing = await neonOne(
        env,
        `SELECT event_id FROM payment_events WHERE payload_hash = $1 AND provider_payment_id = $2 LIMIT 1`,
        [String(payload.payload_hash || ''), String(payload.provider_payment_id || '')]
      );
      if (existing) return { duplicate: true };
      await neonQuery(
        env,
        `INSERT INTO payment_events (event_id, provider, event_type, provider_payment_id, provider_order_id, payload_hash, processing_status, received_at, processed_at)
         VALUES ($1,'razorpay',$2,$3,$4,$5,'PROCESSED',$6,$6)`,
        [
          genId('EVT'),
          String(payload.event_type || ''),
          String(payload.provider_payment_id || ''),
          String(payload.provider_order_id || ''),
          String(payload.payload_hash || ''),
          nowIso(),
        ]
      );
      return { duplicate: false };
    }

    case 'updatePaymentRefund': {
      await neonQuery(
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
      const row = await neonOne(
        env,
        `SELECT
           (SELECT COUNT(*)::int FROM users WHERE account_status <> 'DELETED') AS total_users,
           (SELECT COUNT(*)::int FROM users WHERE SUBSTRING(created_at, 1, 10) >= $1) AS new_registrations_7d,
           (SELECT COUNT(*)::int FROM users WHERE role = 'USER' AND account_status = 'ACTIVE') AS free_users,
           (SELECT COUNT(*)::int FROM subscriptions WHERE status = 'ACTIVE' AND expiry_date >= $2) AS active_premium_users,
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
      return (await neonQuery(env, 'SELECT * FROM organisations ORDER BY organisation_name ASC')).rows || [];
    }

    case 'upsertOrganisation': {
      const admin = await requireAdminActor(env, actor, false);
      const now = nowIso();
      const id = payload.organisation_id || genId('ORG');
      const orgSlug = buildOrgSlug({ slug: payload.slug, abbreviation: payload.abbreviation, organisation_name: payload.organisation_name, organisation_id: id });
      const rec = await neonOne(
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

    case 'listAdminNotifications': {
      await requireAdminActor(env, actor, false);
      return (await neonQuery(env, 'SELECT * FROM notifications ORDER BY created_at DESC')).rows || [];
    }

    case 'upsertNotification': {
      const admin = await requireAdminActor(env, actor, false);
      const now = nowIso();
      const id = payload.notification_id || genId('NTF');
      const rec = await neonOne(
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
      const found = await neonOne(env, 'SELECT * FROM notifications WHERE notification_id = $1 LIMIT 1', [notifId]);
      if (!found) throw new Error('Notification not found.');
      if (!found.notification_title || !found.official_source_url) {
        throw new Error('Notification title and official source URL are required before publishing.');
      }
      const now = nowIso();
      await neonQuery(
        env,
        `UPDATE notifications SET publication_status = 'PUBLISHED', source_verified_at = $1, published_at = CASE WHEN published_at = '' THEN $1 ELSE published_at END, updated_at = $1 WHERE notification_id = $2`,
        [now, notifId]
      );
      const jobsUpdated = await neonQuery(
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
        const finalSlug = jr.slug || buildJobSlug({ job_id: jr.job_id, job_title: jr.job_title });
        if (!jr.slug) {
          await neonQuery(env, 'UPDATE job_posts SET slug = $1 WHERE job_id = $2', [finalSlug, jr.job_id]);
        }
        await enqueueIndexingEvent(env, {
          url: `${base}/jobs/${finalSlug}`,
          entityType: 'JOB',
          entityId: jr.job_id,
          actionType: 'URL_UPDATED',
        }).catch(() => {});
      }
      if (publishedJobIds.length > 0) {
        const optedIn = await neonQuery(
          env,
          `SELECT u.user_id FROM users u
           INNER JOIN user_preferences p ON u.user_id = p.user_id
           WHERE u.account_status = 'ACTIVE' AND p.email_enabled = TRUE`
        );
        for (const u of optedIn.rows || []) {
          await queueEmailInternal(env, u.user_id, 'DAILY_DIGEST', publishedJobIds, `DIGEST_${u.user_id}_${notifId}`, 3);
        }
      }
      await logAudit(env, admin.email, admin.admin_role, 'PUBLISH_NOTIFICATION', 'NOTIFICATION', notifId, { published_jobs: publishedJobIds });
      return { published: true, notification_id: notifId, job_ids: publishedJobIds };
    }

    case 'archiveNotification': {
      const admin = await requireAdminActor(env, actor, false);
      const status = payload.status === 'CANCELLED' ? 'CANCELLED' : 'ARCHIVED';
      const now = nowIso();
      const notifId = String(payload.notification_id || '');
      await neonQuery(env, 'UPDATE notifications SET publication_status = $1, updated_at = $2 WHERE notification_id = $3', [status, now, notifId]);
      const affected = await neonQuery(env, 'UPDATE job_posts SET publication_status = $1, updated_at = $2 WHERE notification_id = $3 RETURNING job_id, slug', [status, now, notifId]);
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
      return (await neonQuery(env, 'SELECT * FROM job_posts ORDER BY created_at DESC')).rows || [];
    }

    case 'upsertJobPost': {
      const admin = await requireAdminActor(env, actor, false);
      const now = nowIso();
      const id = payload.job_id || genId('JOB');
      const existing = payload.job_id ? await neonOne(env, 'SELECT job_id, slug, publication_status FROM job_posts WHERE job_id = $1 LIMIT 1', [id]) : null;
      const orgMeta = payload.organisation_id
        ? await neonOne(env, 'SELECT organisation_name, abbreviation FROM organisations WHERE organisation_id = $1 LIMIT 1', [String(payload.organisation_id)])
        : null;
      const computedSlug = existing?.slug && !payload.slug
        ? existing.slug
        : buildJobSlug({
            slug: payload.slug,
            job_id: id,
            job_title: payload.job_title,
            organisation_abbr: orgMeta?.abbreviation || payload.organisation_abbr || '',
            organisation_name: orgMeta?.organisation_name || payload.organisation_name || '',
            application_start_date: payload.application_start_date,
          });
      const minAge = payload.minimum_age !== '' && payload.minimum_age !== undefined && payload.minimum_age !== null ? Number(payload.minimum_age) : null;
      const maxAge = payload.maximum_age !== '' && payload.maximum_age !== undefined && payload.maximum_age !== null ? Number(payload.maximum_age) : null;
      const salMin = payload.salary_min !== '' && payload.salary_min !== undefined && payload.salary_min !== null ? Number(payload.salary_min) : null;
      const salMax = payload.salary_max !== '' && payload.salary_max !== undefined && payload.salary_max !== null ? Number(payload.salary_max) : null;
      const pubStatus = String(payload.publication_status || 'DRAFT');
      const selList = Array.isArray(payload.selection_process) ? payload.selection_process : [];
      const selText = selList.join(' ').toLowerCase();

      const rec = await neonOne(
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
           created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,1,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$43)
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
          Number(payload.total_vacancies || 0),
          JSON.stringify(payload.category_vacancies || {}),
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
        ]
      );
      if (existing?.slug && existing.slug !== computedSlug) {
        await neonQuery(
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
      await neonQuery(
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
      const maxRow = await neonOne(env, 'SELECT COALESCE(MAX(rule_version), 0)::int AS v FROM eligibility_rules WHERE job_id = $1', [jobId]);
      const nextVersion = Number(maxRow?.v || 0) + 1;
      const now = nowIso();
      const rule = await neonOne(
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
      await neonQuery(env, 'UPDATE job_posts SET eligibility_rule_version = $1, updated_at = $2 WHERE job_id = $3', [nextVersion, now, jobId]);
      await logAudit(env, admin.email, admin.admin_role, 'SAVE_RULES', 'JOB', jobId, { version: nextVersion });
      return rule;
    }

    case 'saveAgeRelaxations': {
      const admin = await requireAdminActor(env, actor, false);
      const jobId = String(payload.job_id || '');
      await neonQuery(env, 'DELETE FROM age_relaxations WHERE job_id = $1', [jobId]);
      const inserted = [];
      for (const item of payload.relaxations || []) {
        const rec = await neonOne(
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
      const updSlug = buildUpdateSlug({ update_id: updId, update_title: payload.update_title });
      const update = await neonOne(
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
        const updatedJob = await neonOne(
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
      const r = await neonQuery(
        env,
        `SELECT user_id, email, full_name, role, account_status, onboarding_completed, created_at, last_login_at
         FROM users ORDER BY created_at DESC LIMIT 500`
      );
      return r.rows || [];
    }

    case 'listAdminPayments': {
      await requireAdminActor(env, actor, false);
      return (await neonQuery(env, 'SELECT * FROM payments ORDER BY created_at DESC LIMIT 500')).rows || [];
    }

    case 'listAdminSubscriptions': {
      await requireAdminActor(env, actor, false);
      return (await neonQuery(env, 'SELECT * FROM subscriptions ORDER BY created_at DESC LIMIT 500')).rows || [];
    }

    case 'listEmailQueue': {
      await requireAdminActor(env, actor, false);
      const [qRes, lRes] = await Promise.all([
        neonQuery(env, 'SELECT * FROM email_queue ORDER BY created_at DESC LIMIT 100'),
        neonQuery(env, 'SELECT * FROM email_logs ORDER BY sent_at DESC LIMIT 100'),
      ]);
      return {
        queue: qRes.rows || [],
        logs: lRes.rows || [],
        remaining_daily_quota: isResendConfigured(env) ? 100 : 0,
      };
    }

    case 'retryEmailQueueItem': {
      const admin = await requireAdminActor(env, actor, false);
      await neonQuery(
        env,
        `UPDATE email_queue SET processing_status = 'PENDING', next_retry_at = $1 WHERE queue_id = $2`,
        [nowIso(), String(payload.queue_id || '')]
      );
      await processEmailQueueNeon(env, 10);
      await logAudit(env, admin.email, admin.admin_role, 'RETRY_EMAIL', 'EMAIL_QUEUE', payload.queue_id, {});
      return { retried: true };
    }

    case 'processEmailQueue': {
      await requireAdminActor(env, actor, false);
      return processEmailQueueNeon(env, Number(payload.limit || 25));
    }

    case 'listReports': {
      await requireAdminActor(env, actor, false);
      return (await neonQuery(env, 'SELECT * FROM reports ORDER BY created_at DESC LIMIT 200')).rows || [];
    }

    case 'resolveReport': {
      const admin = await requireAdminActor(env, actor, false);
      await neonQuery(
        env,
        `UPDATE reports SET status = $1, resolved_at = $2 WHERE report_id = $3`,
        [String(payload.status || 'RESOLVED'), nowIso(), String(payload.report_id || '')]
      );
      await logAudit(env, admin.email, admin.admin_role, 'RESOLVE_REPORT', 'REPORT', payload.report_id, { status: payload.status });
      return { updated: true };
    }

    case 'listAdmins': {
      await requireAdminActor(env, actor, false);
      return (await neonQuery(env, 'SELECT * FROM admins ORDER BY created_at ASC')).rows || [];
    }

    case 'upsertAdmin': {
      const superAdmin = await requireAdminActor(env, actor, true);
      const email = String(payload.email || '').toLowerCase().trim();
      if (!email) throw new Error('Email is required.');
      const now = nowIso();
      const rec = await neonOne(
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
      return (await neonQuery(env, 'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200')).rows || [];
    }

    case 'getSettings': {
      await requireAdminActor(env, actor, true);
      return (await neonQuery(env, 'SELECT * FROM settings ORDER BY setting_key ASC')).rows || [];
    }

    case 'updateSetting': {
      const superAdmin = await requireAdminActor(env, actor, true);
      await neonQuery(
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
      const [jobsRes, landingsRes, indexingRes, brokenLinksRes, sourcesRes, analyticsRes] = await Promise.all([
        neonQuery(
          env,
          `SELECT j.job_id, j.job_title, j.slug, j.seo_title, j.meta_description, j.indexable,
                  j.publication_status, j.application_end_date, j.source_verified_at, j.official_source_url,
                  COALESCE(o.organisation_name, '') AS organisation_name,
                  COALESCE(n.application_url, '') AS application_url
           FROM job_posts j
           LEFT JOIN organisations o ON j.organisation_id = o.organisation_id
           LEFT JOIN notifications n ON j.notification_id = n.notification_id
           ORDER BY j.updated_at DESC LIMIT 300`
        ),
        neonQuery(env, 'SELECT * FROM seo_landing_pages ORDER BY updated_at DESC LIMIT 200'),
        neonQuery(env, 'SELECT * FROM indexing_events ORDER BY created_at DESC LIMIT 100'),
        neonQuery(
          env,
          `SELECT COUNT(*)::int AS broken_count FROM job_posts j
           LEFT JOIN notifications n ON j.notification_id = n.notification_id
           WHERE j.publication_status = 'PUBLISHED'
             AND COALESCE(NULLIF(j.official_source_url, ''), n.official_source_url, '') = ''`
        ),
        neonQuery(env, `SELECT COUNT(*)::int AS cnt FROM official_sources`),
        neonQuery(
          env,
          `SELECT event_type, COUNT(*)::int AS total
           FROM analytics_events
           GROUP BY event_type`
        ),
      ]);

      const jobs = jobsRes.rows || [];
      const slugCounts = new Map();
      const titleCounts = new Map();
      for (const j of jobs) {
        if (j.slug) slugCounts.set(j.slug, (slugCounts.get(j.slug) || 0) + 1);
        if (j.seo_title) titleCounts.set(j.seo_title, (titleCounts.get(j.seo_title) || 0) + 1);
      }

      const publishedJobs = jobs.filter((j) => j.publication_status === 'PUBLISHED');
      const indexableJobs = publishedJobs.filter((j) => j.indexable !== false && j.slug);
      const missingMeta = publishedJobs.filter((j) => !j.seo_title || !j.meta_description);
      const duplicateSlugs = jobs.filter((j) => j.slug && slugCounts.get(j.slug) > 1);
      const duplicateMeta = jobs.filter((j) => j.seo_title && titleCounts.get(j.seo_title) > 1);
      const expiredStillActive = publishedJobs.filter((j) => j.application_end_date && j.application_end_date < todayStr);
      const idxEvents = indexingRes.rows || [];

      return {
        metrics: {
          published_jobs: publishedJobs.length,
          indexable_job_pages: indexableJobs.length,
          published_landing_pages: (landingsRes.rows || []).filter((l) => l.indexable !== false).length,
          missing_metadata: missingMeta.length,
          duplicate_metadata: duplicateMeta.length,
          duplicate_slugs: duplicateSlugs.length,
          broken_official_links: Number(brokenLinksRes.rows?.[0]?.broken_count || 0),
          expired_active_status: expiredStillActive.length,
          pending_indexing: idxEvents.filter((e) => e.status === 'PENDING').length,
          failed_indexing: idxEvents.filter((e) => e.status === 'FAILED').length,
          submitted_indexing: idxEvents.filter((e) => e.status === 'SUBMITTED').length,
          official_sources_logged: Number(sourcesRes.rows?.[0]?.cnt || 0),
        },
        jobs,
        landing_pages: landingsRes.rows || [],
        indexing_events: idxEvents,
        analytics_summary: analyticsRes.rows || [],
      };
    }

    case 'updateJobSeoMetadata': {
      const admin = await requireAdminActor(env, actor, false);
      const jobId = String(payload.job_id || '');
      if (!jobId) throw new Error('job_id is required.');
      const existing = await neonOne(env, 'SELECT * FROM job_posts WHERE job_id = $1 LIMIT 1', [jobId]);
      if (!existing) throw new Error('Job post not found.');
      const now = nowIso();
      const nextSlug = payload.slug ? slugify(payload.slug, 110) : existing.slug;
      const updated = await neonOne(
        env,
        `UPDATE job_posts
         SET slug = $1, seo_title = $2, meta_description = $3, og_title = $4, og_description = $5,
             indexable = $6, updated_at = $7
         WHERE job_id = $8
         RETURNING *`,
        [
          nextSlug,
          String(payload.seo_title || ''),
          String(payload.meta_description || ''),
          String(payload.og_title || ''),
          String(payload.og_description || ''),
          payload.indexable !== false,
          now,
          jobId,
        ]
      );
      if (existing.slug && nextSlug && existing.slug !== nextSlug) {
        await neonQuery(
          env,
          `INSERT INTO url_redirects (redirect_id, source_path, target_path, status_code, reason, created_at, updated_at)
           VALUES ($1, $2, $3, 301, 'ADMIN_SEO_SLUG_CHANGE', $4, $4)
           ON CONFLICT (source_path) DO UPDATE SET target_path = EXCLUDED.target_path, updated_at = EXCLUDED.updated_at`,
          [genId('RDR'), `/jobs/${existing.slug}`, `/jobs/${nextSlug}`, now]
        ).catch(() => {});
      }
      if (updated.publication_status === 'PUBLISHED' && updated.indexable && nextSlug) {
        await enqueueIndexingEvent(env, {
          url: `${getCanonicalBase(env)}/jobs/${nextSlug}`,
          entityType: 'JOB',
          entityId: jobId,
          actionType: 'URL_UPDATED',
        }).catch(() => {});
      }
      await logAudit(env, admin.email, admin.admin_role, 'UPDATE_JOB_SEO', 'JOB', jobId, { slug: nextSlug, indexable: updated.indexable });
      return updated;
    }

    case 'processIndexingQueue': {
      const admin = await requireAdminActor(env, actor, false);
      const result = await processIndexingQueueNeon(env, Number(payload.limit || 25));
      await logAudit(env, admin.email, admin.admin_role, 'PROCESS_INDEXING_QUEUE', 'INDEXING', 'BATCH', result);
      return result;
    }

    case 'retryIndexingEvent': {
      const admin = await requireAdminActor(env, actor, false);
      const eventId = String(payload.event_id || '');
      if (!eventId) throw new Error('event_id is required.');
      await neonQuery(
        env,
        `UPDATE indexing_events SET status = 'PENDING', next_retry_at = '', error_message = '', updated_at = $1 WHERE event_id = $2`,
        [nowIso(), eventId]
      );
      const result = await processIndexingQueueNeon(env, 10);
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
      const rec = await neonOne(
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
      const rec = await neonOne(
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
