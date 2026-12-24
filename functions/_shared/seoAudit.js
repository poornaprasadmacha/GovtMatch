/**
 * GovtMatch — Automated SEO Auditor & On-Demand Regeneration Engine (Sections 27 & 29)
 * Periodically checks published jobs, updates, metadata uniqueness, canonical integrity,
 * structured data compliance, expired JobPosting status, and official links.
 * Preserves manual SEO overrides and falls back deterministically when Gemini is unavailable.
 */

import { sqlOne, sqlQuery } from './databaseClient.js';
import { getCanonicalBase, CATEGORY_LANDINGS, slugify } from './seoCatalog.js';
import { enrichJobForSeo, todayIstDateStr } from './jobMatcher.js';
import { buildJobPostingSchema } from './structuredData.js';
import {
  buildHybridJobSeoPackage,
  hasBannedAiFluff,
  estimateTitlePixelWidth,
} from './seoContentEngine.js';
import { availableJobSlug } from './jobSlugs.js';

function genId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

async function fetchFullJobForSeo(env, jobId) {
  const job = await sqlOne(
    env,
    `SELECT j.*,
            COALESCE(o.organisation_name, '') AS organisation_name,
            COALESCE(o.abbreviation, '') AS organisation_abbr,
            COALESCE(o.slug, '') AS organisation_slug,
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
     LEFT JOIN organisations o ON o.organisation_id = j.organisation_id
     LEFT JOIN notifications n ON n.notification_id = j.notification_id
     WHERE j.job_id = $1 LIMIT 1`,
    [jobId]
  );
  if (!job) return null;
  const [rulesRes, relaxRes, updRes] = await Promise.all([
    sqlQuery(env, 'SELECT * FROM eligibility_rules WHERE job_id = $1', [jobId]),
    sqlQuery(env, 'SELECT * FROM age_relaxations WHERE job_id = $1', [jobId]),
    sqlQuery(env, 'SELECT * FROM job_updates WHERE job_id = $1 ORDER BY published_at DESC', [jobId]),
  ]);
  return {
    ...job,
    eligibility_rules: rulesRes.rows || [],
    age_relaxations: relaxRes.rows || [],
    updates: updRes.rows || [],
  };
}

/**
 * Rebuilds SEO content & metadata for a published job (respecting manual overrides unless forced).
 */
export async function regenerateJobSeoById(
  env,
  jobId,
  { forceOverride = false, aiSeo = {}, seoModel = '' } = {}
) {
  const rawJob = await fetchFullJobForSeo(env, jobId);
  if (!rawJob) throw new Error('Job post not found.');
  if (rawJob.seo_manual_override && !forceOverride) {
    return { skipped: true, reason: 'MANUAL_OVERRIDE_PRESERVED', job_id: jobId };
  }

  const enriched = enrichJobForSeo(rawJob, env);
  const slug = enriched.slug || await availableJobSlug(env, jobId, slugify(rawJob.job_title, 84), rawJob.advertisement_number || '', true);
  const canonicalUrl = `${getCanonicalBase(env)}/jobs/${slug}`;
  const pkg = await buildHybridJobSeoPackage(
    { ...enriched, slug },
    { aiSeo, relatedUpdates: rawJob.updates || [], seoModel }
  );

  await sqlQuery(
    env,
    `UPDATE job_posts
     SET slug = CASE WHEN $20 THEN $2 ELSE COALESCE(NULLIF(slug, ''), $2) END,
         display_title = CASE WHEN $20 THEN $3 ELSE COALESCE(NULLIF(display_title, ''), $3) END,
         h1_title = CASE WHEN $20 THEN $4 ELSE COALESCE(NULLIF(h1_title, ''), $4) END,
         seo_title = CASE WHEN $20 THEN $5 ELSE COALESCE(NULLIF(seo_title, ''), $5) END,
         meta_description = CASE WHEN $20 THEN $6 ELSE COALESCE(NULLIF(meta_description, ''), $6) END,
         og_title = CASE WHEN $20 THEN $7 ELSE COALESCE(NULLIF(og_title, ''), $7) END,
         og_description = CASE WHEN $20 THEN $8 ELSE COALESCE(NULLIF(og_description, ''), $8) END,
         canonical_slug = $2,
         canonical_url = $9,
         content_summary = $10,
         content_sections = $11::jsonb,
         generated_faqs = $12::jsonb,
         content_word_count = $13,
         seo_generation_status = $14,
         seo_generated_at = $15,
         seo_model = $16,
         content_updated_at = CASE WHEN content_hash IS DISTINCT FROM $17 THEN $18 ELSE COALESCE(NULLIF(content_updated_at, ''), $18) END,
         content_hash = $17,
         indexability_status = $19,
         seo_manual_override = CASE WHEN $20 THEN FALSE ELSE seo_manual_override END,
         seo_title_candidates_json = $21::jsonb,
         seo_warnings_json = $22::jsonb,
         updated_at = $15
     WHERE job_id = $1`,
    [
      jobId,
      slug,
      pkg.display_title,
      pkg.h1_title,
      pkg.seo_title,
      pkg.meta_description,
      pkg.og_title,
      pkg.og_description,
      canonicalUrl,
      pkg.content_summary,
      JSON.stringify(pkg.content_sections),
      JSON.stringify(pkg.generated_faqs),
      pkg.content_word_count,
      pkg.seo_generation_status,
      pkg.seo_generated_at,
      pkg.seo_model,
      pkg.content_hash,
      pkg.content_updated_at,
      pkg.indexability_status,
      Boolean(forceOverride),
      JSON.stringify(pkg.seo_title_candidates || []),
      JSON.stringify(pkg.warnings || []),
    ]
  );

  return { updated: true, job_id: jobId, slug, seo_title: pkg.seo_title, word_count: pkg.content_word_count, warnings: pkg.warnings };
}

/**
 * Periodic & on-demand technical SEO audit (Section 27 & 29).
 * Safely repairs missing fallback metadata/content and marks expired active states without touching manual overrides.
 */
export async function runAutomatedSeoAudit(env, { triggerType = 'CRON', autoFixSafe = true, maxAutoFixes = null } = {}) {
  const todayStr = todayIstDateStr();
  const base = getCanonicalBase(env);
  const fixBudget = Math.max(0, Number(maxAutoFixes ?? (triggerType === 'CRON' ? 2 : 10)));

  const [jobsRes, updatesRes] = await Promise.all([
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
       LEFT JOIN organisations o ON o.organisation_id = j.organisation_id
       LEFT JOIN notifications n ON n.notification_id = j.notification_id
       WHERE j.publication_status = 'PUBLISHED'
       ORDER BY j.updated_at DESC LIMIT 300`
    ),
    sqlQuery(env, `SELECT update_id, slug, update_title, seo_title, meta_description, indexable FROM job_updates LIMIT 300`),
  ]);

  const jobs = jobsRes.rows || [];
  const updates = updatesRes.rows || [];
  const issues = [];
  const titleMap = new Map();
  const descMap = new Map();
  const hashMap = new Map();
  const slugMap = new Map();

  let missingTitles = 0;
  let duplicateTitles = 0;
  let missingDescriptions = 0;
  let duplicateDescriptions = 0;
  let brokenCanonicals = 0;
  let schemaErrors = 0;
  let thinContentWarnings = 0;
  let duplicateContentWarnings = 0;
  let expiredJobPostingFlags = 0;
  let brokenOfficialLinks = 0;
  let autoFixedCount = 0;
  let autoRegenCount = 0;
  const expiredFixIds = [];
  const auditUpdates = [];

  for (const raw of jobs) {
    const ej = enrichJobForSeo(raw, env, todayStr);
    const active = ['OPEN', 'CLOSING_SOON'].includes(ej.computed_application_status);
    const jobIssues = [];

    if (!raw.seo_title) {
      missingTitles++;
      jobIssues.push('MISSING_SEO_TITLE');
    } else {
      const k = String(raw.seo_title).trim().toLowerCase();
      titleMap.set(k, (titleMap.get(k) || 0) + 1);
      if (raw.seo_title.length > 75 || estimateTitlePixelWidth(raw.seo_title) > 610) {
        jobIssues.push('SEO_TITLE_WIDE');
      }
      if (hasBannedAiFluff(raw.seo_title)) {
        jobIssues.push('BANNED_AI_PHRASE_IN_TITLE');
      }
    }

    if (!raw.meta_description) {
      missingDescriptions++;
      jobIssues.push('MISSING_META_DESCRIPTION');
    } else {
      const dk = String(raw.meta_description).trim().toLowerCase();
      descMap.set(dk, (descMap.get(dk) || 0) + 1);
    }

    if (!raw.slug || Object.hasOwn(CATEGORY_LANDINGS, raw.slug)) {
      brokenCanonicals++;
      jobIssues.push('BROKEN_OR_RESERVED_SLUG');
    } else {
      slugMap.set(raw.slug, (slugMap.get(raw.slug) || 0) + 1);
    }
    if (raw.canonical_url && !raw.canonical_url.startsWith(`${base}/jobs/`)) {
      brokenCanonicals++;
      jobIssues.push('CANONICAL_URL_MISMATCH');
    }

    const hasOfficial = /^https?:\/\/[^\s]+$/i.test(ej.official_source_url || ej.notification_pdf_url || '');
    if (!hasOfficial) {
      brokenOfficialLinks++;
      jobIssues.push('MISSING_OFFICIAL_SOURCE_LINK');
    }

    if (active && ej.indexable !== false && !buildJobPostingSchema(ej, env)) {
      schemaErrors++;
      jobIssues.push('JOBPOSTING_SCHEMA_INCOMPLETE');
    }

    if (!active && ej.computed_application_status === 'CLOSED' && (ej.indexability_status === 'INDEX' || ej.indexable !== false)) {
      expiredJobPostingFlags++;
      jobIssues.push('EXPIRED_STILL_MARKED_INDEX');
      if (autoFixSafe) {
        expiredFixIds.push(raw.job_id);
        autoFixedCount++;
      }
    }

    if (active && (!raw.content_sections || (Array.isArray(raw.content_sections) && raw.content_sections.length === 0) || Number(raw.content_word_count || 0) < 45)) {
      if (ej.job_description || ej.qualification_summary) {
        thinContentWarnings++;
        jobIssues.push('THIN_OR_PENDING_CONTENT');
      }
    }

    if (raw.content_hash) {
      hashMap.set(raw.content_hash, (hashMap.get(raw.content_hash) || 0) + 1);
    }

    // Safe auto-regeneration ONLY if manual override is false, metadata/content missing, and budget allows
    if (autoFixSafe && autoRegenCount < fixBudget && !raw.seo_manual_override && (!raw.seo_title || !raw.meta_description || !raw.canonical_url)) {
      try {
        await regenerateJobSeoById(env, raw.job_id, { forceOverride: false });
        autoFixedCount++;
        autoRegenCount++;
      } catch {}
    }

    if (jobIssues.length) {
      auditUpdates.push({
        job_id: raw.job_id,
        audit: JSON.stringify({ issues: jobIssues, checked_at: new Date().toISOString() }),
      });
      if (issues.length < 100) {
        issues.push({ entity_id: raw.job_id, slug: raw.slug || ej.slug, title: raw.job_title, issues: jobIssues });
      }
    }
  }

  const nowIso = new Date().toISOString();
  if (expiredFixIds.length) {
    await sqlQuery(
      env,
      "UPDATE job_posts SET indexability_status = 'NOINDEX_EXPIRED', indexable = FALSE, last_seo_audited_at = $2 WHERE job_id = ANY($1::text[])",
      [expiredFixIds, nowIso]
    ).catch(() => {});
  }
  if (auditUpdates.length) {
    await sqlQuery(
      env,
      `UPDATE job_posts AS j
       SET seo_audit_json = v.audit::jsonb,
           last_seo_audited_at = $3
       FROM UNNEST($1::text[], $2::text[]) AS v(job_id, audit)
       WHERE j.job_id = v.job_id`,
      [auditUpdates.map((u) => u.job_id), auditUpdates.map((u) => u.audit), nowIso]
    ).catch(() => {});
  }

  for (const [, count] of titleMap) if (count > 1) duplicateTitles += count - 1;
  for (const [, count] of descMap) if (count > 1) duplicateDescriptions += count - 1;
  for (const [, count] of hashMap) if (count > 1) duplicateContentWarnings += count - 1;
  for (const [, count] of slugMap) if (count > 1) brokenCanonicals += count - 1;

  const auditRunId = genId('AUD');
  await sqlQuery(
    env,
    `INSERT INTO seo_audit_runs (
       audit_run_id, trigger_type, audited_jobs, audited_updates, missing_titles, duplicate_titles,
       missing_descriptions, duplicate_descriptions, broken_canonicals, schema_errors,
       thin_content_warnings, duplicate_content_warnings, expired_jobposting_flags,
       broken_official_links, auto_fixed_count, issues_json
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb)`,
    [
      auditRunId, triggerType, jobs.length, updates.length, missingTitles, duplicateTitles,
      missingDescriptions, duplicateDescriptions, brokenCanonicals, schemaErrors,
      thinContentWarnings, duplicateContentWarnings, expiredJobPostingFlags,
      brokenOfficialLinks, autoFixedCount, JSON.stringify(issues),
    ]
  ).catch(() => {});

  return {
    audit_run_id: auditRunId,
    audited_jobs: jobs.length,
    audited_updates: updates.length,
    missing_titles: missingTitles,
    duplicate_titles: duplicateTitles,
    missing_descriptions: missingDescriptions,
    duplicate_descriptions: duplicateDescriptions,
    broken_canonicals: brokenCanonicals,
    schema_errors: schemaErrors,
    thin_content_warnings: thinContentWarnings,
    duplicate_content_warnings: duplicateContentWarnings,
    expired_jobposting_flags: expiredJobPostingFlags,
    broken_official_links: brokenOfficialLinks,
    auto_fixed_count: autoFixedCount,
    issues,
  };
}
