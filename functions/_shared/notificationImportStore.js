import { sqlQuery } from './databaseClient.js';
import { sha256Hex } from './security.js';
import { buildJobSlug } from './seoCatalog.js';

// One PostgreSQL statement makes each accepted batch atomic. Existing notices
// are skipped, including published notices. No update or alert queue runs here.
const IMPORT_SQL = `
WITH incoming_notifications AS (
  SELECT value AS n FROM jsonb_array_elements($1::jsonb->'notifications')
), inserted_notifications AS (
  INSERT INTO notifications (
    notification_id, organisation_id, advertisement_number, notification_title, recruitment_year,
    notification_pdf_url, official_source_url, application_url, notification_date,
    application_start_date, application_end_date, application_end_time, publication_status,
    source_verified_at, created_by, created_at, updated_at
  )
  SELECT n->>'notification_id', n->>'organisation_id', n->>'advertisement_number',
    n->>'notification_title', n->>'recruitment_year', COALESCE(n->>'notification_pdf_url',''),
    n->>'official_source_url', COALESCE(n->>'application_url',''), COALESCE(n->>'notification_date',''),
    COALESCE(n->>'application_start_date',''), COALESCE(n->>'application_end_date',''),
    COALESCE(NULLIF(n->>'application_end_time',''),'23:59'), 'DRAFT', '', $2, $3, $3
  FROM incoming_notifications
  WHERE EXISTS (SELECT 1 FROM organisations o WHERE o.organisation_id = n->>'organisation_id'
    AND upper(o.organisation_status) = 'ACTIVE')
    AND NOT EXISTS (
      SELECT 1 FROM notifications old WHERE old.organisation_id = n->>'organisation_id'
      AND lower(btrim(old.advertisement_number)) = lower(btrim(n->>'advertisement_number'))
      AND old.recruitment_year = n->>'recruitment_year'
    )
  ON CONFLICT (notification_id) DO NOTHING
  RETURNING notification_id
), incoming_jobs AS (
  SELECT value AS j FROM jsonb_array_elements($1::jsonb->'jobs')
), inserted_jobs AS (
  INSERT INTO job_posts (
    job_id, notification_id, organisation_id, job_title, department, recruitment_category,
    recruitment_scope, employment_type, locations_json, total_vacancies, category_vacancies_json,
    minimum_age, maximum_age, age_cutoff_date, qualification_summary, experience_summary,
    salary_min, salary_max, salary_type, pay_level, selection_process_json, application_fee_json,
    application_start_date, application_end_date, application_end_time, additional_conditions,
    eligibility_rule_version, publication_status, slug, official_source_url,
    accepted_qualifications_json, accepted_branches_json, gate_required, interview_required, cbt_only,
    job_description, created_at, updated_at
  )
  SELECT j->>'job_id', j->>'notification_id', j->>'organisation_id', j->>'job_title',
    COALESCE(j->>'department',''), j->>'recruitment_category', j->>'recruitment_scope',
    j->>'employment_type', (j->'locations')::text, (j->>'total_vacancies')::int,
    (j->'category_vacancies')::text, (j->>'minimum_age')::int, (j->>'maximum_age')::int,
    COALESCE(j->>'age_cutoff_date',''), COALESCE(j->>'qualification_summary',''),
    COALESCE(j->>'experience_summary',''), (j->>'salary_min')::numeric, (j->>'salary_max')::numeric,
    COALESCE(NULLIF(j->>'salary_type',''),'Pay Level'), COALESCE(j->>'pay_level',''),
    (j->'selection_process')::text, (j->'application_fee')::text,
    COALESCE(j->>'application_start_date',''), COALESCE(j->>'application_end_date',''),
    COALESCE(NULLIF(j->>'application_end_time',''),'23:59'), COALESCE(j->>'additional_conditions',''),
    1, 'DRAFT', j->>'slug', j->>'official_source_url', (j->'accepted_qualifications')::text,
    (j->'accepted_branches')::text, (j->>'gate_required')::boolean, (j->>'interview_required')::boolean,
    (j->>'cbt_only')::boolean, COALESCE(j->>'job_description',''), $3, $3
  FROM incoming_jobs JOIN inserted_notifications i ON i.notification_id = j->>'notification_id'
  RETURNING job_id
), inserted_rules AS (
  INSERT INTO eligibility_rules (
    rule_id, job_id, rule_version, rule_group_json, source_page_reference, mandatory,
    verification_status, created_by, created_at, updated_at
  )
  SELECT 'RUL_' || i.job_id, i.job_id, 1, (j->'rule_group')::text,
    COALESCE(j->>'source_page_reference',''), true, 'IMPORTED', $2, $3, $3
  FROM incoming_jobs JOIN inserted_jobs i ON i.job_id = j->>'job_id'
  RETURNING rule_id
), inserted_relaxations AS (
  INSERT INTO age_relaxations (
    relaxation_id, job_id, applicable_category, applicable_conditions_json, relaxation_years,
    maximum_relaxed_age, combination_rules_json, source_reference
  )
  SELECT 'RLX_' || i.job_id || '_' || r.ordinality, i.job_id, COALESCE(r.value->>'applicable_category',''),
    COALESCE((r.value->'applicable_conditions')::text,'{}'), (r.value->>'relaxation_years')::int,
    (r.value->>'maximum_relaxed_age')::int, COALESCE((r.value->'combination_rules')::text,'{}'),
    COALESCE(r.value->>'source_reference','')
  FROM incoming_jobs JOIN inserted_jobs i ON i.job_id = j->>'job_id'
    CROSS JOIN LATERAL jsonb_array_elements(j->'age_relaxations') WITH ORDINALITY AS r(value, ordinality)
  RETURNING relaxation_id
)
SELECT COALESCE((SELECT jsonb_agg(notification_id) FROM inserted_notifications), '[]'::jsonb) AS notification_ids,
  (SELECT count(*)::int FROM inserted_jobs) AS posts_created,
  (SELECT count(*)::int FROM inserted_rules) AS rules_created,
  (SELECT count(*)::int FROM inserted_relaxations) AS relaxations_created
`;

export async function importNotificationDrafts(env, groups, admin) {
  const notifications = [], jobs = [];
  for (const group of groups) {
    const notificationId = 'NTF_IMP_' + await sha256Hex(group.key);
    notifications.push({ ...group.notification, notification_id: notificationId });
    for (const post of group.posts) {
      const hash = await sha256Hex(JSON.stringify([group.key, post.key]));
      const jobId = 'JOB_IMP_' + hash;
      const selection = post.job.selection_process.join(' ').toLowerCase();
      const baseSlug = buildJobSlug({ job_id: jobId, job_title: post.job.job_title,
        organisation_name: group.organisation, recruitment_year: group.notification.recruitment_year,
        application_start_date: group.notification.application_start_date });
      jobs.push({ ...post.job, job_id: jobId, notification_id: notificationId,
        organisation_id: group.notification.organisation_id, slug: baseSlug.slice(0, 96) + '-' + hash.slice(0, 12),
        official_source_url: group.notification.official_source_url,
        application_start_date: group.notification.application_start_date,
        application_end_date: group.notification.application_end_date,
        application_end_time: group.notification.application_end_time,
        gate_required: selection.includes('gate'), interview_required: selection.includes('interview') && !selection.includes('no interview'),
        cbt_only: selection.includes('cbt') && !selection.includes('interview'),
        rule_group: post.rule_group, age_relaxations: post.age_relaxations, source_page_reference: post.source_page_reference });
    }
  }
  const result = await sqlQuery(env, IMPORT_SQL, [JSON.stringify({ notifications, jobs }), String(admin.email || ''), new Date().toISOString()]);
  const row = result.rows?.[0];
  if (!row) throw new Error('The import did not return a result. Check the notifications list before retrying.');
  const ids = typeof row.notification_ids === 'string' ? JSON.parse(row.notification_ids) : row.notification_ids;
  const inserted = new Set(ids || []);
  return { notifications_created: inserted.size, posts_created: Number(row.posts_created || 0),
    skipped: notifications.filter(n => !inserted.has(n.notification_id)).map(n => ({
      advertisement_number: n.advertisement_number, notification_title: n.notification_title,
    })), notification_ids: [...inserted] };
}
