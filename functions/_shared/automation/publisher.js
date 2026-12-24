/**
 * GovtMatch Autonomous Engine — Relational Publisher, Versioning & Revision Keeper
 * Maps validated extraction payloads into normalized Section 14 tables AND existing
 * public SSR tables (notifications, job_posts, eligibility_rules, age_relaxations, job_updates)
 * while maintaining full revision history and never inventing unverified fields.
 */

import { sqlOne, sqlQuery } from '../databaseClient.js';
import { availableJobSlug, availableUpdateSlug } from '../jobSlugs.js';
import { buildJobSlug, buildOrgSlug, buildUpdateSlug, getCanonicalBase } from '../seoCatalog.js';
import { enqueueIndexingEvent } from '../indexingApi.js';
import { sha256HexBytes } from './security.js';
import { resolveParentRecruitment } from './lifecycleMonitor.js';
import { recalculateMatchesForJob } from './matchingService.js';
import { buildHybridJobSeoPackage, buildUpdateSeoPackage } from '../seoContentEngine.js';
import { regenerateJobSeoById } from '../seoAudit.js';
import { inferExperienceSpec } from '../../../public/assets/js/streams.js';
import { extractDepartmentalRestriction } from '../departmental.js';

function genId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

async function ensureOrganisationForRecord(env, general = {}, source = {}) {
  const name = String(general.organisation_name || source.organisation_name || 'Official Authority').trim().slice(0, 180);
  const abbr = String(general.organisation_abbreviation || source.abbreviation || '').trim().slice(0, 40);
  const existing = await sqlOne(
    env,
    `SELECT * FROM organisations
     WHERE ($1 <> '' AND organisation_id = $1)
        OR lower(organisation_name) = lower($2)
        OR ($3 <> '' AND lower(abbreviation) = lower($3))
     LIMIT 1`,
    [source.organisation_id || '', name, abbr]
  );
  if (existing) return existing;

  const id = source.organisation_id || genId('ORG');
  const slug = buildOrgSlug({ abbreviation: abbr, organisation_name: name, organisation_id: id });
  const now = new Date().toISOString();
  return sqlOne(
    env,
    `INSERT INTO organisations (
       organisation_id, organisation_name, abbreviation, recruitment_category, state,
       official_website, recruitment_page_url, organisation_status, slug, indexable, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'ACTIVE',$8,TRUE,$9,$9)
     ON CONFLICT (organisation_id) DO UPDATE SET updated_at = EXCLUDED.updated_at
     RETURNING *`,
    [
      id,
      name,
      abbr,
      String(general.organisation_category || source.recruitment_category || 'Central Government').slice(0, 80),
      String(source.state || 'All India').slice(0, 80),
      String(general.official_website || source.official_website || ''),
      String(general.official_notification_url || source.recruitment_page_url || ''),
      slug,
      now,
    ]
  );
}

async function recordRevisionSnapshot(env, { entityType, entityId, documentId = '', previousSnapshot, nextSnapshot, changedFields, actor = 'system:automation', reason = 'AUTOMATED_UPDATE' }) {
  const prevRev = await sqlOne(
    env,
    'SELECT COALESCE(MAX(revision_number), 0)::int AS max_rev FROM recruitment_revisions WHERE entity_type = $1 AND entity_id = $2',
    [entityType, entityId]
  );
  const nextNum = Number(prevRev?.max_rev || 0) + 1;
  await sqlQuery(
    env,
    `INSERT INTO recruitment_revisions (
       revision_id, entity_type, entity_id, revision_number, changed_fields_json,
       snapshot_json, changed_by, reason, document_id, summary, created_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      genId('REV'),
      entityType,
      entityId,
      nextNum,
      JSON.stringify(changedFields || {}),
      JSON.stringify({ previous: previousSnapshot || null, current: nextSnapshot || null }),
      actor,
      reason,
      documentId,
      `Revision #${nextNum}: ${reason}`.slice(0, 220),
      new Date().toISOString(),
    ]
  );
  return nextNum;
}

function buildRuleGroupFromPost(post, dates, context = {}) {
  const edu = post.education || {};
  const exp = post.experience || {};
  const add = post.additional_eligibility || {};
  const inferredExp = inferExperienceSpec(exp.original_wording || edu.original_wording || '');
  const resolvedMinExp = Number(exp.min_experience_months || 0) > 0
    ? Number(exp.min_experience_months)
    : (exp.freshers_eligible === true ? 0 : inferredExp.min_experience_months);
  const resolvedDomains = Array.isArray(exp.required_domains) && exp.required_domains.length
    ? exp.required_domains
    : inferredExp.allowed_domains;
  const deptRestriction = extractDepartmentalRestriction({
    job_title: post.post_name || context.recruitment_title || '',
    qualification_summary: edu.original_wording || '',
    additional_conditions: Array.isArray(add.other_mandatory_conditions) ? add.other_mandatory_conditions.join('; ') : '',
    department: post.department || context.ministry_department || '',
    organisation_name: context.organisation_name || '',
    organisation_abbr: context.organisation_abbreviation || '',
  }, {
    departmental_only: add.departmental_only,
    eligible_departments: add.eligible_departments,
  });

  let educationRule = edu.rule_tree && (edu.rule_tree.operator || edu.rule_tree.type)
    ? edu.rule_tree
    : Array.isArray(edu.accepted_degrees) && edu.accepted_degrees.length
      ? {
          type: 'QUALIFICATION',
          qualification_types: edu.accepted_levels || [],
          degrees: edu.accepted_degrees,
          specialisations: edu.accepted_branches || [],
          min_percentage: edu.min_percentage ?? undefined,
          min_percentage_by_category: edu.category_marks_relaxation || undefined,
          mandatory_subjects: edu.mandatory_subjects || [],
          study_modes: edu.study_modes_allowed || [],
          completion_cutoff_date: edu.completion_cutoff_date || dates.qualification_cutoff_date || undefined,
          final_year_allowed: Boolean(edu.final_year_allowed),
          require_recognition: edu.recognition_required !== false,
          higher_qualification_allowed: edu.higher_qualification_allowed,
          allow_branch_aliases: edu.branch_equivalence_explicit !== false,
        }
      : {
          type: 'MANUAL_VERIFICATION',
          description: edu.original_wording || 'Verify exact educational qualification in official notification PDF.',
        };

  return {
    education: educationRule,
    experience: {
      mandatory: Boolean(exp.mandatory || resolvedMinExp > 0),
      freshers_eligible: exp.freshers_eligible !== false && !(resolvedMinExp > 0),
      min_experience_months: resolvedMinExp,
      max_experience_months: exp.max_experience_months ?? null,
      post_qualification_only: Boolean(exp.post_qualification_only || inferredExp.post_qualification_only),
      cutoff_date: exp.experience_cutoff_date || dates.experience_cutoff_date || undefined,
      full_time_only: exp.full_time_only !== false,
      internship_accepted: Boolean(exp.internship_accepted),
      apprenticeship_accepted: Boolean(exp.apprenticeship_accepted),
      freelance_accepted: Boolean(exp.freelance_accepted),
      contractual_accepted: exp.contractual_accepted !== false,
      self_employment_accepted: Boolean(exp.self_employment_accepted),
      allowed_sectors: exp.allowed_sectors || [],
      allowed_domains: resolvedDomains || [],
      required_industries: exp.required_industries || [],
      required_job_roles: exp.required_job_roles || [],
      required_skills: exp.required_skills || [],
      required_pay_scale: exp.required_pay_scale || null,
      required_grade: exp.required_grade || null,
      supervisory_months: exp.supervisory_months ?? 0,
      managerial_months: exp.managerial_months ?? 0,
      teaching_months: exp.teaching_months ?? 0,
      research_months: exp.research_months ?? 0,
      components: Array.isArray(exp.components) ? exp.components : [],
      category_relaxation: exp.category_relaxation || {},
    },
    meta: {
      required_citizenship: add.nationality || 'Indian',
      required_domicile_states: Array.isArray(add.domicile_states) ? add.domicile_states : [],
      disability_suitability: Array.isArray(add.disability_suitability) ? add.disability_suitability : [],
      languages_required: Array.isArray(add.languages_required) ? add.languages_required : [],
      gender_restriction: add.gender_restriction || '',
      gate_required: Boolean(add.gate_required),
      gate_paper_codes: Array.isArray(add.gate_paper_codes) ? add.gate_paper_codes : [],
      min_gate_score: add.min_gate_score ?? null,
      net_set_required: Boolean(add.net_set_required),
      departmental_only: Boolean(deptRestriction.departmental_only),
      eligible_departments: deptRestriction.eligible_departments || [],
      allow_govt_deputation: Boolean(deptRestriction.allow_govt_deputation),
    },
  };
}

/**
 * Publish (or store as DRAFT in COLLECT_ONLY / MANUAL_APPROVAL) a validated extraction result.
 */
export async function publishExtractedRecord(env, {
  extractionResultId,
  document = {},
  source = {},
  extracted,
  publishPublicly = false,
  actorEmail = 'system:automation',
  seoModel = '',
}) {
  if (!extracted || !extracted.general) throw new Error('Extracted payload missing general metadata.');
  const now = new Date().toISOString();
  const org = await ensureOrganisationForRecord(env, extracted.general, source);
  const pubStatus = publishPublicly ? 'PUBLISHED' : 'DRAFT';
  const gen = extracted.general;
  const dates = extracted.dates || {};

  // Handle Lifecycle Update separately without spawning duplicate job_posts
  if (extracted.entry_kind === 'UPDATE') {
    const parent = await resolveParentRecruitment(env, {
      organisationId: org.organisation_id,
      advertisementNumber: gen.advertisement_number || document.advertisement_number || '',
      year: gen.recruitment_year || '',
      url: document.canonical_url || '',
      title: gen.recruitment_title || document.title || '',
    });

    const eventFp = await sha256HexBytes(
      new TextEncoder().encode(JSON.stringify([org.organisation_id, extracted.event_type, gen.advertisement_number || '', document.canonical_url || '', dates.application_end_date || '']))
    );
    const updateId = 'UPD_AUT_' + eventFp.slice(0, 14);
    const slug = await availableUpdateSlug(env, updateId, buildUpdateSlug({ update_id: updateId, update_title: gen.recruitment_title || document.title }));
    const effectiveDate = dates.application_end_date || dates.examination_dates?.[0] || dates.notification_release_date || now.slice(0, 10);
    const updateDesc = String(extracted.update_summary || `${org.organisation_name} published ${extracted.event_type || 'update'}.`).slice(0, 1200);
    const changed = extracted.changed_fields || {};
    const updTitle = String(gen.recruitment_title || document.title || '').slice(0, 220);
    const updSeoPkg = await buildUpdateSeoPackage(
      {
        update_id: updateId,
        update_type: String(extracted.event_type || 'Corrigendum'),
        update_title: updTitle,
        description: updateDesc,
        effective_date: effectiveDate,
      },
      {
        relatedJob: parent.job_id ? { recruitment_year: gen.recruitment_year || '' } : null,
        aiSeo: extracted.seo || {},
      }
    );

    const updIndexable = Boolean(parent.job_id || (String(gen.advertisement_number || '').trim() && updTitle.length >= 24 && !/\.{2,}$/.test(updTitle)));
    if (publishPublicly) {
      await sqlQuery(
        env,
        `INSERT INTO job_updates (
           update_id, notification_id, job_id, update_type, update_title, description,
           official_url, effective_date, published_at, created_by, slug, seo_title, meta_description, indexable,
           display_title, h1_title, og_title, og_description, content_summary, content_sections, content_hash, content_updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$22,$14,$15,$16,$17,$18,$19::jsonb,$20,$21)
         ON CONFLICT (update_id) DO UPDATE SET
           notification_id = CASE WHEN job_updates.notification_id = '' THEN EXCLUDED.notification_id ELSE job_updates.notification_id END,
           job_id = CASE WHEN job_updates.job_id = '' THEN EXCLUDED.job_id ELSE job_updates.job_id END,
           description = EXCLUDED.description,
           effective_date = EXCLUDED.effective_date,
           official_url = EXCLUDED.official_url,
           indexable = EXCLUDED.indexable,
           seo_title = CASE WHEN job_updates.seo_manual_override THEN job_updates.seo_title ELSE EXCLUDED.seo_title END,
           meta_description = CASE WHEN job_updates.seo_manual_override THEN job_updates.meta_description ELSE EXCLUDED.meta_description END,
           display_title = CASE WHEN job_updates.seo_manual_override THEN job_updates.display_title ELSE EXCLUDED.display_title END,
           h1_title = CASE WHEN job_updates.seo_manual_override THEN job_updates.h1_title ELSE EXCLUDED.h1_title END,
           content_summary = EXCLUDED.content_summary,
           content_sections = EXCLUDED.content_sections,
           content_updated_at = CASE WHEN job_updates.content_hash IS DISTINCT FROM EXCLUDED.content_hash THEN EXCLUDED.content_updated_at ELSE job_updates.content_updated_at END,
           content_hash = EXCLUDED.content_hash`,
        [
          updateId, parent.notification_id || '', parent.job_id || '',
          String(extracted.event_type || 'Corrigendum'),
          updTitle,
          updateDesc,
          gen.official_notification_url || document.canonical_url || '',
          effectiveDate,
          now,
          actorEmail,
          slug,
          updSeoPkg.seo_title,
          updSeoPkg.meta_description,
          updSeoPkg.display_title,
          updSeoPkg.h1_title,
          updSeoPkg.og_title,
          updSeoPkg.og_description,
          updSeoPkg.content_summary,
          JSON.stringify(updSeoPkg.content_sections || []),
          updSeoPkg.content_hash,
          updSeoPkg.content_updated_at,
          updIndexable,
        ]
      );
    }

    const recEventId = 'REV_EVT_' + eventFp.slice(0, 14);
    await sqlQuery(
      env,
      `INSERT INTO recruitment_events (
         recruitment_event_id, record_id, notification_id, job_id, update_id, document_id, source_id,
         event_type, event_title, advertisement_number, organisation_id, recruitment_year,
         effective_date, official_url, summary, changed_fields_json, resolution_status, event_fingerprint, published_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19)
       ON CONFLICT (event_fingerprint) DO UPDATE SET
         resolution_status = EXCLUDED.resolution_status,
         changed_fields_json = EXCLUDED.changed_fields_json,
         published_at = COALESCE(recruitment_events.published_at, EXCLUDED.published_at),
         updated_at = now()`,
      [
        recEventId, parent.record_id || '', parent.notification_id || '', parent.job_id || '',
        publishPublicly ? updateId : '', document.document_id || '', source.source_id || '',
        String(extracted.event_type || 'Corrigendum'),
        String(gen.recruitment_title || document.title || '').slice(0, 240),
        String(gen.advertisement_number || ''),
        org.organisation_id,
        String(gen.recruitment_year || ''),
        effectiveDate,
        gen.official_notification_url || document.canonical_url || '',
        updateDesc,
        JSON.stringify(changed),
        parent.resolution_status,
        eventFp,
        publishPublicly ? now : null,
      ]
    );

    // Apply verified deadline extension / vacancy revision / cancellation to parent notification & job_posts safely
    const impactedJobs = [];
    if (publishPublicly && parent.notification_id) {
      if (changed.new_application_end_date) {
        await sqlQuery(
          env,
          'UPDATE notifications SET application_end_date = $2, updated_at = $3 WHERE notification_id = $1',
          [parent.notification_id, changed.new_application_end_date, now]
        );
        const updJobs = await sqlQuery(
          env,
          'UPDATE job_posts SET application_end_date = $2, updated_at = $3 WHERE notification_id = $1 RETURNING job_id',
          [parent.notification_id, changed.new_application_end_date, now]
        );
        impactedJobs.push(...(updJobs.rows || []).map((r) => r.job_id));
      }
      if (changed.revised_total_vacancies != null && parent.job_id) {
        await sqlQuery(
          env,
          'UPDATE job_posts SET total_vacancies = $2, eligibility_rule_version = eligibility_rule_version + 1, updated_at = $3 WHERE job_id = $1',
          [parent.job_id, Number(changed.revised_total_vacancies), now]
        );
        impactedJobs.push(parent.job_id);
      }
      if (changed.cancelled === true) {
        await sqlQuery(
          env,
          "UPDATE notifications SET publication_status = 'CANCELLED', updated_at = $2 WHERE notification_id = $1",
          [parent.notification_id, now]
        );
        await sqlQuery(
          env,
          "UPDATE job_posts SET publication_status = 'CANCELLED', updated_at = $2 WHERE notification_id = $1",
          [parent.notification_id, now]
        );
      }
      await recordRevisionSnapshot(env, {
        entityType: 'NOTIFICATION',
        entityId: parent.notification_id,
        documentId: document.document_id || '',
        previousSnapshot: null,
        nextSnapshot: extracted,
        changedFields: changed,
        actor: actorEmail,
        reason: String(extracted.event_type || 'LIFECYCLE_UPDATE'),
      });
    }

    for (const jId of [...new Set(impactedJobs)]) {
      await recalculateMatchesForJob(env, jId).catch(() => {});
      await regenerateJobSeoById(env, jId, { forceOverride: false }).catch(() => {});
    }

    return {
      entry_kind: 'UPDATE',
      resolution_status: parent.resolution_status,
      recruitment_event_id: recEventId,
      update_id: publishPublicly ? updateId : null,
      notification_id: parent.notification_id || '',
      job_ids: impactedJobs,
      published: publishPublicly,
    };
  }

  // RECRUITMENT RECORD + MULTI-POST UPSERT
  const rawRecFp = document.document_fingerprint || document.content_hash || await sha256HexBytes(
    new TextEncoder().encode(JSON.stringify([org.organisation_id, gen.advertisement_number || '', gen.recruitment_title || '', document.canonical_url || '']))
  );
  const recFp = /^[a-f0-9]{20,}$/i.test(rawRecFp) ? rawRecFp : await sha256HexBytes(new TextEncoder().encode(String(rawRecFp)));
  const existingRecord = await sqlOne(
    env,
    `SELECT * FROM recruitment_records
     WHERE document_fingerprint = $1
        OR (organisation_id = $2 AND $3 <> '' AND lower(btrim(advertisement_number)) = lower(btrim($3)) AND ($4 = '' OR recruitment_year = $4))
     LIMIT 1`,
    [recFp, org.organisation_id, gen.advertisement_number || '', gen.recruitment_year || '']
  );

  const recordId = existingRecord?.record_id || ('RCD_' + recFp.slice(0, 14));
  const notifId = existingRecord?.notification_id || ('NTF_AUT_' + recFp.slice(0, 14));

  await sqlQuery(
    env,
    `INSERT INTO notifications (
       notification_id, organisation_id, advertisement_number, notification_title, recruitment_year,
       notification_pdf_url, official_source_url, application_url, notification_date,
       application_start_date, application_end_date, application_end_time, publication_status,
       published_at, source_verified_at, created_by, source_id, document_id, recruitment_record_id,
       recruitment_type, employment_type, application_mode, ministry_department, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$15,$15)
     ON CONFLICT (notification_id) DO UPDATE SET
       notification_title = EXCLUDED.notification_title,
       advertisement_number = COALESCE(NULLIF(EXCLUDED.advertisement_number, ''), notifications.advertisement_number),
       notification_pdf_url = COALESCE(NULLIF(EXCLUDED.notification_pdf_url, ''), notifications.notification_pdf_url),
       official_source_url = EXCLUDED.official_source_url,
       application_url = COALESCE(NULLIF(EXCLUDED.application_url, ''), notifications.application_url),
       application_start_date = COALESCE(NULLIF(EXCLUDED.application_start_date, ''), notifications.application_start_date),
       application_end_date = COALESCE(NULLIF(EXCLUDED.application_end_date, ''), notifications.application_end_date),
       publication_status = CASE WHEN $13 = 'PUBLISHED' THEN 'PUBLISHED' ELSE notifications.publication_status END,
       published_at = CASE WHEN notifications.published_at = '' AND $13 = 'PUBLISHED' THEN $15 ELSE notifications.published_at END,
       source_verified_at = $15,
       updated_at = $15`,
    [
      notifId,
      org.organisation_id,
      String(gen.advertisement_number || '').slice(0, 100),
      String(gen.recruitment_title || '').slice(0, 220),
      String(gen.recruitment_year || '').slice(0, 20),
      String(document.official_pdf_url || ''),
      String(gen.official_notification_url || document.canonical_url || ''),
      String(gen.official_application_url || ''),
      String(dates.notification_release_date || now.slice(0, 10)),
      String(dates.application_start_date || ''),
      String(dates.application_end_date || ''),
      String(dates.application_end_time || '23:59'),
      pubStatus,
      publishPublicly ? now : '',
      now,
      actorEmail,
      source.source_id || '',
      document.document_id || '',
      recordId,
      String(gen.recruitment_type || 'Direct Recruitment'),
      String(gen.employment_type || 'Permanent'),
      String(gen.application_mode || 'Online'),
      String(gen.ministry_department || ''),
    ]
  );

  await sqlQuery(
    env,
    `INSERT INTO recruitment_records (
       record_id, notification_id, document_id, source_id, organisation_id, organisation_name,
       organisation_abbreviation, ministry_department, advertisement_number, recruitment_title,
       recruitment_year, recruitment_type, employment_type, recruitment_scope, organisation_category,
       application_mode, official_notification_url, notification_pdf_url, official_application_url,
       official_website, recruitment_status, publication_status, total_advertised_vacancies,
       important_dates_json, document_fingerprint, last_verified_at, published_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25,now(),$26)
     ON CONFLICT (record_id) DO UPDATE SET
       recruitment_title = EXCLUDED.recruitment_title,
       advertisement_number = COALESCE(NULLIF(EXCLUDED.advertisement_number, ''), recruitment_records.advertisement_number),
       official_application_url = COALESCE(NULLIF(EXCLUDED.official_application_url, ''), recruitment_records.official_application_url),
       total_advertised_vacancies = COALESCE(EXCLUDED.total_advertised_vacancies, recruitment_records.total_advertised_vacancies),
       important_dates_json = EXCLUDED.important_dates_json,
       publication_status = CASE WHEN $22 = 'PUBLISHED' THEN 'PUBLISHED' ELSE recruitment_records.publication_status END,
       version_number = recruitment_records.version_number + 1,
       last_verified_at = now(),
       published_at = COALESCE(recruitment_records.published_at, EXCLUDED.published_at),
       updated_at = now()`,
    [
      recordId,
      notifId,
      document.document_id || '',
      source.source_id || '',
      org.organisation_id,
      org.organisation_name,
      org.abbreviation || '',
      String(gen.ministry_department || ''),
      String(gen.advertisement_number || ''),
      String(gen.recruitment_title || '').slice(0, 240),
      String(gen.recruitment_year || ''),
      String(gen.recruitment_type || 'Direct Recruitment'),
      String(gen.employment_type || 'Permanent'),
      String(gen.recruitment_scope || source.recruitment_scope || 'CENTRAL'),
      String(gen.organisation_category || source.recruitment_category || 'Central Government'),
      String(gen.application_mode || 'Online'),
      String(gen.official_notification_url || document.canonical_url || ''),
      String(document.official_pdf_url || ''),
      String(gen.official_application_url || ''),
      String(gen.official_website || org.official_website || ''),
      String(gen.recruitment_status || 'OPEN'),
      pubStatus,
      gen.total_advertised_vacancies ?? null,
      JSON.stringify(dates),
      recFp,
      publishPublicly ? now : null,
    ]
  );

  const posts = Array.isArray(extracted.posts) && extracted.posts.length > 0
    ? extracted.posts
    : [{ post_name: gen.recruitment_title, total_vacancies: gen.total_advertised_vacancies ?? 0 }];

  const publishedJobIds = [];
  const baseUrl = getCanonicalBase(env);

  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    const postFp = await sha256HexBytes(new TextEncoder().encode(JSON.stringify([recordId, i, post.post_code || post.post_name])));
    const postId = 'PST_' + postFp.slice(0, 14);
    const jobId = 'JOB_AUT_' + postFp.slice(0, 14);

    await sqlQuery(
      env,
      `INSERT INTO recruitment_posts (
         post_id, record_id, job_id, post_name, post_code, discipline, department, grade,
         group_classification, pay_level, employment_type, total_vacancies, job_location,
         posting_region, training_period, probation_period, contract_duration, service_bond,
         promotion_info, salary_benefits_json, selection_process_json, exam_pattern_json, eligibility_summary_json
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21::jsonb,$22::jsonb,$23::jsonb)
       ON CONFLICT (post_id) DO UPDATE SET
         total_vacancies = EXCLUDED.total_vacancies,
         salary_benefits_json = EXCLUDED.salary_benefits_json,
         selection_process_json = EXCLUDED.selection_process_json,
         exam_pattern_json = EXCLUDED.exam_pattern_json,
         eligibility_summary_json = EXCLUDED.eligibility_summary_json,
         updated_at = now()`,
      [
        postId,
        recordId,
        jobId,
        String(post.post_name || gen.recruitment_title).slice(0, 200),
        String(post.post_code || '').slice(0, 60),
        String(post.discipline || '').slice(0, 120),
        String(post.department || gen.ministry_department || '').slice(0, 140),
        String(post.grade || '').slice(0, 60),
        String(post.group_classification || '').slice(0, 40),
        String(post.pay_level || post.salary_benefits?.pay_level || '').slice(0, 120),
        String(post.employment_type || gen.employment_type || 'Permanent').slice(0, 60),
        post.total_vacancies ?? null,
        String(post.job_location || source.state || 'All India').slice(0, 140),
        String(post.posting_region || '').slice(0, 140),
        String(post.training_period || '').slice(0, 140),
        String(post.probation_period || '').slice(0, 140),
        String(post.contract_duration || '').slice(0, 140),
        String(post.service_bond || '').slice(0, 200),
        String(post.promotion_info || '').slice(0, 200),
        JSON.stringify(post.salary_benefits || {}),
        JSON.stringify(post.selection_process?.stages || []),
        JSON.stringify(post.selection_process?.exam_pattern || {}),
        JSON.stringify({ education: post.education || {}, experience: post.experience || {}, age: post.age || {} }),
      ]
    );

    const ruleGroup = buildRuleGroupFromPost(post, dates, {
      recruitment_title: gen.recruitment_title,
      ministry_department: gen.ministry_department,
      organisation_name: org.organisation_name,
      organisation_abbreviation: org.abbreviation,
    });
    const vac = post.vacancies || {};
    const vCounts = vac.vertical_counts || {};
    const hCounts = vac.horizontal_counts || {};

    // Replace normalized sub-rules idempotently for this post
    await sqlQuery(env, 'DELETE FROM post_vacancies WHERE post_id = $1', [postId]);
    for (const [cat, count] of Object.entries(vCounts)) {
      if (count !== null && count !== undefined) {
        await sqlQuery(
          env,
          `INSERT INTO post_vacancies (vacancy_id, post_id, reservation_type, vacancy_drive, category_code, branch_discipline, state_region_zone, vacancy_count, is_additional_to_vertical)
           VALUES ($1,$2,'VERTICAL','FRESH',$3,$4,$5,$6,FALSE)`,
          [genId('VAC'), postId, cat, String(post.discipline || ''), String(post.job_location || 'All India'), Number(count)]
        );
      }
    }
    for (const [hCat, hVal] of Object.entries(hCounts)) {
      if (hVal !== null && hVal !== undefined) {
        await sqlQuery(
          env,
          `INSERT INTO post_vacancies (vacancy_id, post_id, reservation_type, vacancy_drive, category_code, branch_discipline, state_region_zone, vacancy_count, is_additional_to_vertical, disability_suitability_json)
           VALUES ($1,$2,'HORIZONTAL','FRESH',$3,$4,$5,$6,$7,$8::jsonb)`,
          [genId('VAC'), postId, hCat, String(post.discipline || ''), String(post.job_location || 'All India'), Number(hVal), Boolean(vac.horizontal_is_additional), JSON.stringify(vac.pwbd_subcategories || [])]
        );
      }
    }

    const edu = post.education || {};
    await sqlQuery(
      env,
      `INSERT INTO qualification_rules (
         qual_rule_id, post_id, rule_tree_json, higher_qualification_allowed, branch_equivalence_explicit,
         final_year_allowed, completion_cutoff_date, min_percentage, min_cgpa, category_marks_relaxation_json,
         mandatory_subjects_json, study_mode_restriction, original_wording
       ) VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13)
       ON CONFLICT (qual_rule_id) DO UPDATE SET
         rule_tree_json = EXCLUDED.rule_tree_json,
         original_wording = EXCLUDED.original_wording,
         updated_at = now()`,
      [
        'QR_' + postId, postId, JSON.stringify(ruleGroup.education),
        edu.higher_qualification_allowed ?? null, Boolean(edu.branch_equivalence_explicit),
        Boolean(edu.final_year_allowed), String(edu.completion_cutoff_date || dates.qualification_cutoff_date || ''),
        edu.min_percentage ?? null, edu.min_cgpa ?? null,
        JSON.stringify(edu.category_marks_relaxation || {}),
        JSON.stringify(edu.mandatory_subjects || []),
        Array.isArray(edu.study_modes_allowed) ? edu.study_modes_allowed.join(', ') : '',
        String(edu.original_wording || '').slice(0, 1200),
      ]
    );

    const exp = post.experience || {};
    await sqlQuery(
      env,
      `INSERT INTO experience_rules (
         exp_rule_id, post_id, experience_mandatory, freshers_eligible, min_experience_months, max_experience_months,
         post_qualification_only, experience_cutoff_date, full_time_only, internship_accepted,
         apprenticeship_accepted, freelance_accepted, contractual_accepted, self_employment_accepted,
         certificate_required, rules_json, original_wording
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17)
       ON CONFLICT (exp_rule_id) DO UPDATE SET rules_json = EXCLUDED.rules_json, updated_at = now()`,
      [
        'ER_' + postId, postId, Boolean(exp.mandatory), exp.freshers_eligible !== false && !(Number(exp.min_experience_months) > 0),
        Number(exp.min_experience_months || 0), exp.max_experience_months ?? null,
        Boolean(exp.post_qualification_only), String(exp.experience_cutoff_date || dates.experience_cutoff_date || ''),
        exp.full_time_only !== false, Boolean(exp.internship_accepted), Boolean(exp.apprenticeship_accepted),
        Boolean(exp.freelance_accepted), exp.contractual_accepted !== false, Boolean(exp.self_employment_accepted),
        Boolean(exp.certificate_required), JSON.stringify(ruleGroup.experience),
        String(exp.original_wording || '').slice(0, 1200),
      ]
    );

    const age = post.age || {};
    await sqlQuery(
      env,
      `INSERT INTO age_rules (
         age_rule_id, post_id, minimum_age, maximum_age, age_cutoff_date, dob_min, dob_max,
         relaxations_json, max_cumulative_relaxation_years, original_wording
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)
       ON CONFLICT (age_rule_id) DO UPDATE SET relaxations_json = EXCLUDED.relaxations_json, updated_at = now()`,
      [
        'AR_' + postId, postId, age.minimum_age ?? null, age.maximum_age ?? null,
        String(age.age_cutoff_date || dates.age_cutoff_date || ''), String(age.dob_min || ''), String(age.dob_max || ''),
        JSON.stringify(Array.isArray(age.relaxations) ? age.relaxations : []),
        age.max_cumulative_relaxation_years ?? null, String(age.original_wording || '').slice(0, 800),
      ]
    );

    const add = post.additional_eligibility || {};
    await sqlQuery(
      env,
      `INSERT INTO additional_eligibility_rules (
         additional_rule_id, post_id, nationality, domicile_states_json, local_candidate_requirement,
         languages_required_json, gender_restriction, gate_requirement_json, net_set_requirement_json, conditions_json
       ) VALUES ($1,$2,$3,$4::jsonb,$5,$6::jsonb,$7,$8::jsonb,$9::jsonb,$10::jsonb)
       ON CONFLICT (additional_rule_id) DO UPDATE SET conditions_json = EXCLUDED.conditions_json, updated_at = now()`,
      [
        'ADR_' + postId, postId, String(add.nationality || 'Indian'),
        JSON.stringify(add.domicile_states || []), String(add.local_candidate_requirement || ''),
        JSON.stringify(add.languages_required || []), String(add.gender_restriction || ''),
        JSON.stringify({ required: Boolean(add.gate_required), papers: add.gate_paper_codes || [], min_score: add.min_gate_score ?? null }),
        JSON.stringify({ required: Boolean(add.net_set_required) }),
        JSON.stringify(add.other_mandatory_conditions || []),
      ]
    );

    const fee = post.application_fee || {};
    await sqlQuery(
      env,
      `INSERT INTO application_fee_rules (fee_rule_id, post_id, record_id, fee_by_category_json, processing_charges, exemption_conditions, refund_conditions, payment_methods_json)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8::jsonb)
       ON CONFLICT (fee_rule_id) DO NOTHING`,
      [
        'FR_' + postId, postId, recordId, JSON.stringify(fee),
        String(fee.processing_charges || ''), String(fee.exemption_conditions || ''),
        String(fee.refund_conditions || ''), JSON.stringify(fee.payment_methods || []),
      ]
    );

    // Mirror to live job_posts + eligibility_rules + age_relaxations for GovtMatch SSR pages & eligibility engine
    const slug = await availableJobSlug(
      env,
      jobId,
      buildJobSlug({
        job_id: jobId,
        job_title: post.post_name || gen.recruitment_title,
        organisation_abbr: org.abbreviation || '',
        organisation_name: org.organisation_name,
        recruitment_year: gen.recruitment_year || '',
        application_start_date: dates.application_start_date || '',
      }),
      gen.advertisement_number || '',
      true
    );

    const catVacJson = {
      total: vCounts,
      ...(Object.keys(hCounts).length ? { horizontal: hCounts } : {}),
      ...(Array.isArray(vac.pwbd_subcategories) && vac.pwbd_subcategories.length ? { pwbd_suitability: vac.pwbd_subcategories } : {}),
    };

    const jobTitle = String(post.post_name || gen.recruitment_title).slice(0, 180);
    const totalVac = post.total_vacancies !== null && post.total_vacancies !== undefined ? Number(post.total_vacancies) : 0;
    const jobDescriptionText = `${org.organisation_name} recruitment for ${jobTitle}${gen.advertisement_number ? ` (Advt No. ${gen.advertisement_number})` : ''}.`;
    const qualSummary = String(edu.original_wording || '').slice(0, 600);
    const expSummary = String(exp.original_wording || (Number(exp.min_experience_months) > 0 ? `Minimum ${exp.min_experience_months} months experience` : 'Fresher eligible')).slice(0, 300);

    const seoPkg = await buildHybridJobSeoPackage(
      {
        job_id: jobId,
        slug,
        job_title: jobTitle,
        organisation_name: org.organisation_name,
        organisation_abbr: org.abbreviation || '',
        organisation_website: gen.official_website || org.official_website || '',
        advertisement_number: gen.advertisement_number || '',
        recruitment_year: gen.recruitment_year || '',
        recruitment_scope: String(gen.recruitment_scope || source.recruitment_scope || 'CENTRAL'),
        employment_type: String(post.employment_type || gen.employment_type || 'Permanent'),
        total_vacancies: totalVac,
        minimum_age: age.minimum_age ?? null,
        maximum_age: age.maximum_age ?? null,
        age_cutoff_date: String(age.age_cutoff_date || dates.age_cutoff_date || ''),
        qualification_summary: qualSummary,
        experience_summary: expSummary,
        salary_min: post.salary_benefits?.salary_min ?? null,
        salary_max: post.salary_benefits?.salary_max ?? null,
        salary_type: 'Pay Level',
        pay_level: String(post.pay_level || post.salary_benefits?.pay_level || ''),
        selection_process_json: post.selection_process?.stages || [],
        application_fee_json: fee,
        notification_date: String(dates.notification_release_date || now.slice(0, 10)),
        application_start_date: String(dates.application_start_date || ''),
        application_end_date: String(dates.application_end_date || ''),
        application_end_time: String(dates.application_end_time || '23:59'),
        official_source_url: String(gen.official_notification_url || document.canonical_url || ''),
        notification_pdf_url: String(document.official_pdf_url || ''),
        application_url: String(gen.official_application_url || ''),
        job_description: jobDescriptionText,
        eligibility_rules: [{ rule_group_json: ruleGroup }],
        publication_status: pubStatus,
        indexable: true,
      },
      {
        aiSeo: extracted.seo || {},
        seoModel,
      }
    );

    const canonicalJobUrl = `${baseUrl}/jobs/${slug}`;

    await sqlQuery(
      env,
      `INSERT INTO job_posts (
         job_id, notification_id, organisation_id, job_title, department, recruitment_category,
         recruitment_scope, employment_type, locations_json, total_vacancies, category_vacancies_json,
         minimum_age, maximum_age, age_cutoff_date, qualification_summary, experience_summary,
         salary_min, salary_max, salary_type, pay_level, selection_process_json, application_fee_json,
         application_start_date, application_end_date, application_end_time, additional_conditions,
         eligibility_rule_version, publication_status, slug, indexable, published_at, source_verified_at,
         official_source_url, accepted_qualifications_json, accepted_branches_json,
         gate_required, interview_required, cbt_only, job_description, post_code,
         recruitment_record_id, recruitment_post_id, last_verified_at, created_at, updated_at,
         display_title, h1_title, seo_title, meta_description, og_title, og_description,
         canonical_slug, canonical_url, content_summary, content_sections, generated_faqs,
         content_word_count, content_hash, seo_generation_status, seo_generated_at, seo_model,
         content_updated_at, indexability_status, structured_data_version, seo_title_candidates_json, seo_warnings_json
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,1,$27,$28,$41,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$30,$30,$30,
         $42,$43,$44,$45,$46,$47,$48,$49,$50,$51::jsonb,$52::jsonb,$53,$54,$55,$56,$57,$58,$59,'2.0',$60::jsonb,$61::jsonb)
       ON CONFLICT (job_id) DO UPDATE SET
         total_vacancies = CASE WHEN EXCLUDED.total_vacancies > 0 THEN EXCLUDED.total_vacancies ELSE job_posts.total_vacancies END,
         category_vacancies_json = CASE WHEN job_posts.category_vacancies_json LIKE '%"streams"%' THEN job_posts.category_vacancies_json ELSE EXCLUDED.category_vacancies_json END,
         application_start_date = COALESCE(NULLIF(EXCLUDED.application_start_date, ''), job_posts.application_start_date),
         application_end_date = COALESCE(NULLIF(EXCLUDED.application_end_date, ''), job_posts.application_end_date),
         qualification_summary = EXCLUDED.qualification_summary,
         experience_summary = EXCLUDED.experience_summary,
         eligibility_rule_version = job_posts.eligibility_rule_version + 1,
         publication_status = CASE WHEN $27 = 'PUBLISHED' THEN 'PUBLISHED' ELSE job_posts.publication_status END,
         published_at = CASE WHEN job_posts.published_at = '' AND $27 = 'PUBLISHED' THEN $30 ELSE job_posts.published_at END,
         last_verified_at = $30,
         updated_at = $30,
         display_title = CASE WHEN job_posts.seo_manual_override THEN job_posts.display_title ELSE EXCLUDED.display_title END,
         h1_title = CASE WHEN job_posts.seo_manual_override THEN job_posts.h1_title ELSE EXCLUDED.h1_title END,
         seo_title = CASE WHEN job_posts.seo_manual_override THEN job_posts.seo_title ELSE EXCLUDED.seo_title END,
         meta_description = CASE WHEN job_posts.seo_manual_override THEN job_posts.meta_description ELSE EXCLUDED.meta_description END,
         og_title = CASE WHEN job_posts.seo_manual_override THEN job_posts.og_title ELSE EXCLUDED.og_title END,
         og_description = CASE WHEN job_posts.seo_manual_override THEN job_posts.og_description ELSE EXCLUDED.og_description END,
         canonical_slug = CASE WHEN job_posts.seo_manual_override THEN job_posts.canonical_slug ELSE EXCLUDED.canonical_slug END,
         canonical_url = CASE WHEN job_posts.seo_manual_override THEN job_posts.canonical_url ELSE EXCLUDED.canonical_url END,
         indexability_status = CASE WHEN job_posts.seo_manual_override THEN job_posts.indexability_status ELSE EXCLUDED.indexability_status END,
         content_summary = CASE WHEN job_posts.seo_manual_override THEN job_posts.content_summary ELSE EXCLUDED.content_summary END,
         content_sections = EXCLUDED.content_sections,
         generated_faqs = EXCLUDED.generated_faqs,
         content_word_count = EXCLUDED.content_word_count,
         seo_generation_status = CASE WHEN job_posts.seo_manual_override THEN 'MANUAL_OVERRIDE' ELSE EXCLUDED.seo_generation_status END,
         seo_generated_at = EXCLUDED.seo_generated_at,
         seo_model = EXCLUDED.seo_model,
         content_version = CASE WHEN job_posts.content_hash IS DISTINCT FROM EXCLUDED.content_hash THEN job_posts.content_version + 1 ELSE job_posts.content_version END,
         content_updated_at = CASE WHEN job_posts.content_hash IS DISTINCT FROM EXCLUDED.content_hash THEN EXCLUDED.content_updated_at ELSE COALESCE(NULLIF(job_posts.content_updated_at, ''), EXCLUDED.content_updated_at) END,
         content_hash = EXCLUDED.content_hash,
         seo_title_candidates_json = EXCLUDED.seo_title_candidates_json,
         seo_warnings_json = EXCLUDED.seo_warnings_json`,
      [
        jobId, notifId, org.organisation_id, jobTitle,
        String(post.department || ''), org.recruitment_category || 'Central Government',
        String(gen.recruitment_scope || source.recruitment_scope || 'CENTRAL'),
        String(post.employment_type || gen.employment_type || 'Permanent'),
        JSON.stringify([post.job_location || source.state || 'All India']),
        totalVac,
        JSON.stringify(catVacJson),
        age.minimum_age ?? null, age.maximum_age ?? null, String(age.age_cutoff_date || dates.age_cutoff_date || ''),
        qualSummary,
        expSummary,
        post.salary_benefits?.salary_min ?? null, post.salary_benefits?.salary_max ?? null,
        'Pay Level', String(post.pay_level || post.salary_benefits?.pay_level || ''),
        JSON.stringify(post.selection_process?.stages || []), JSON.stringify(fee),
        String(dates.application_start_date || ''), String(dates.application_end_date || ''),
        String(dates.application_end_time || '23:59'),
        Array.isArray(add.other_mandatory_conditions) ? add.other_mandatory_conditions.join('; ') : '',
        pubStatus, slug, publishPublicly ? now : '', now,
        String(gen.official_notification_url || document.canonical_url || ''),
        JSON.stringify(edu.accepted_degrees || []), JSON.stringify(edu.accepted_branches || []),
        Boolean(add.gate_required),
        Array.isArray(post.selection_process?.stages) && post.selection_process.stages.some((s) => /interview/i.test(String(s))),
        Array.isArray(post.selection_process?.stages) && post.selection_process.stages.every((s) => /cbt/i.test(String(s))),
        jobDescriptionText,
        String(post.post_code || ''), recordId, postId,
        seoPkg.indexable,
        seoPkg.display_title, seoPkg.h1_title, seoPkg.seo_title, seoPkg.meta_description, seoPkg.og_title, seoPkg.og_description,
        slug, canonicalJobUrl, seoPkg.content_summary, JSON.stringify(seoPkg.content_sections), JSON.stringify(seoPkg.generated_faqs),
        seoPkg.content_word_count, seoPkg.content_hash, seoPkg.seo_generation_status, seoPkg.seo_generated_at, seoPkg.seo_model,
        seoPkg.content_updated_at, seoPkg.indexability_status, JSON.stringify(seoPkg.seo_title_candidates), JSON.stringify(seoPkg.warnings),
      ]
    );

    if (i === 0) {
      await sqlQuery(
        env,
        `UPDATE recruitment_records
         SET display_title = CASE WHEN seo_manual_override THEN display_title ELSE $2 END,
             h1_title = CASE WHEN seo_manual_override THEN h1_title ELSE $3 END,
             seo_title = CASE WHEN seo_manual_override THEN seo_title ELSE $4 END,
             meta_description = CASE WHEN seo_manual_override THEN meta_description ELSE $5 END,
             canonical_slug = CASE WHEN seo_manual_override THEN canonical_slug ELSE $6 END,
             canonical_url = CASE WHEN seo_manual_override THEN canonical_url ELSE $7 END,
             og_title = CASE WHEN seo_manual_override THEN og_title ELSE $8 END,
             og_description = CASE WHEN seo_manual_override THEN og_description ELSE $9 END,
             content_summary = CASE WHEN seo_manual_override THEN content_summary ELSE $10 END,
             content_sections = $11::jsonb,
             generated_faqs = $12::jsonb,
             content_word_count = $13,
             content_hash = $14,
             seo_generation_status = $15,
             seo_generated_at = $16,
             seo_model = $17,
             content_updated_at = $18,
             source_verified_at = $16,
             indexability_status = $19
         WHERE record_id = $1`,
        [
          recordId, seoPkg.display_title, seoPkg.h1_title, seoPkg.seo_title, seoPkg.meta_description,
          slug, canonicalJobUrl, seoPkg.og_title, seoPkg.og_description, seoPkg.content_summary,
          JSON.stringify(seoPkg.content_sections), JSON.stringify(seoPkg.generated_faqs), seoPkg.content_word_count,
          seoPkg.content_hash, seoPkg.seo_generation_status, seoPkg.seo_generated_at, seoPkg.seo_model,
          seoPkg.content_updated_at, seoPkg.indexability_status,
        ]
      ).catch(() => {});
    }

    await sqlQuery(
      env,
      `INSERT INTO eligibility_rules (
         rule_id, job_id, rule_version, rule_group_json, source_page_reference, mandatory,
         verification_status, created_by, created_at, updated_at
       ) VALUES ($1,$2,1,$3,$4,TRUE,$5,$6,$7,$7)
       ON CONFLICT (rule_id) DO UPDATE SET
         rule_group_json = EXCLUDED.rule_group_json,
         rule_version = eligibility_rules.rule_version + 1,
         updated_at = EXCLUDED.updated_at`,
      ['RUL_' + jobId, jobId, JSON.stringify(ruleGroup), String(edu.original_wording || '').slice(0, 200), publishPublicly ? 'VERIFIED' : 'COLLECTED', actorEmail, now]
    );

    await sqlQuery(env, 'DELETE FROM age_relaxations WHERE job_id = $1', [jobId]);
    for (const rel of Array.isArray(age.relaxations) ? age.relaxations : []) {
      await sqlQuery(
        env,
        `INSERT INTO age_relaxations (
           relaxation_id, job_id, applicable_category, applicable_conditions_json,
           relaxation_years, maximum_relaxed_age, combination_rules_json, source_reference
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          genId('RLX'),
          jobId,
          String(rel.category || ''),
          JSON.stringify(rel.conditions || {}),
          Number(rel.years || 0),
          rel.max_age ?? null,
          JSON.stringify({ stackable: Boolean(rel.stackable) }),
          String(age.original_wording || '').slice(0, 180),
        ]
      );
    }

    await sqlQuery(
      env,
      `INSERT INTO official_sources (source_id, entity_type, entity_id, source_title, source_url, source_type, verified_at, verified_by, status, created_at)
       VALUES ($1,'JOB',$2,$3,$4,'OFFICIAL_NOTIFICATION',$5,$6,'VERIFIED',$5)
       ON CONFLICT (source_id) DO NOTHING`,
      ['SRC_' + jobId, jobId, jobTitle, String(gen.official_notification_url || document.canonical_url || ''), now, actorEmail]
    );

    if (publishPublicly) {
      publishedJobIds.push(jobId);
      await enqueueIndexingEvent(env, {
        url: `${baseUrl}/jobs/${slug}`,
        entityType: 'JOB',
        entityId: jobId,
        actionType: 'URL_UPDATED',
      }).catch(() => {});
      await recalculateMatchesForJob(env, jobId).catch(() => {});
    }
  }

  await recordRevisionSnapshot(env, {
    entityType: 'RECRUITMENT_RECORD',
    entityId: recordId,
    documentId: document.document_id || '',
    previousSnapshot: existingRecord || null,
    nextSnapshot: extracted,
    changedFields: { posts: posts.length, status: pubStatus },
    actor: actorEmail,
    reason: existingRecord ? 'UPDATED_EXTRACTION' : 'INITIAL_EXTRACTION',
  });

  if (extractionResultId) {
    await sqlQuery(env, 'UPDATE extraction_results SET record_id = $2, updated_at = now() WHERE extraction_result_id = $1', [extractionResultId, recordId]);
  }

  return {
    entry_kind: 'RECRUITMENT',
    record_id: recordId,
    notification_id: notifId,
    job_ids: publishedJobIds,
    published: publishPublicly,
  };
}
