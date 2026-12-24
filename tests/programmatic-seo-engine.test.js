import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { neonConfig } from '@neondatabase/serverless';
import { initializeEmptyDatabase } from '../functions/_shared/neonSchemaInit.js';
import { sqlOne, sqlQuery } from '../functions/_shared/databaseClient.js';
import {
  buildSeoTitleBundle,
  buildMetaDescription,
  buildHybridJobSeoPackage,
  validateAiSeoAgainstJob,
  estimateTitlePixelWidth,
  hasBannedAiFluff,
} from '../functions/_shared/seoContentEngine.js';
import { publishExtractedRecord } from '../functions/_shared/automation/publisher.js';
import { seedDefaultSources } from '../functions/_shared/automation/sourceRegistry.js';
import { renderJobDetailSsrPage, renderUpdateDetailSsrPage } from '../functions/_shared/ssr.js';
import { buildJobPostingSchema, buildFaqSchema, buildUpdateArticleSchema } from '../functions/_shared/structuredData.js';
import { enrichJobForSeo, filterJobsByExperience, todayIstDateStr } from '../functions/_shared/jobMatcher.js';
import { generateSitemapIndex, generateSubSitemap } from '../functions/_shared/sitemaps.js';
import { runAutomatedSeoAudit, regenerateJobSeoById } from '../functions/_shared/seoAudit.js';
import { executeRelationalAction } from '../functions/_shared/relationalStore.js';
import { createAppServer } from '../scripts/dev-server.mjs';
import { onRequestGet as experiencePageHandler } from '../functions/jobs/experience/[slug].js';
import { onRequestGet as ogSvgHandler } from '../functions/api/og/job.js';

function createPgliteNeonBridge(db) {
  const prev = { fetchEndpoint: neonConfig.fetchEndpoint, fetchFunction: neonConfig.fetchFunction };
  neonConfig.fetchEndpoint = (host, port) => `http://${host}:${port}/sql`;
  neonConfig.fetchFunction = async (_url, options) => {
    const { query, params = [] } = JSON.parse(options.body || '{}');
    const result = await db.query(query, params);
    const fields = (result.fields || []).map((f) => ({ name: f.name, dataTypeID: f.dataTypeID || 25 }));
    const rows = (result.rows || []).map((row) =>
      fields.map((f) => {
        const v = row[f.name];
        if (v === null || v === undefined) return null;
        if (v instanceof Date) return v.toISOString().replace('T', ' ').replace('Z', '+00');
        if (typeof v === 'boolean') return v ? 't' : 'f';
        if (typeof v === 'object') return JSON.stringify(v);
        return String(v);
      })
    );
    return Response.json({ fields, rows, rowAsArray: true, rowCount: result.affectedRows ?? rows.length });
  };
  return () => Object.assign(neonConfig, prev);
}

const futureDate = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

test('Programmatic SEO Engine: Title Width, AI Validation, Hybrid Content, Override Preservation, Experience Hubs & Audit', { timeout: 120000 }, async (t) => {
  const db = await PGlite.create();
  const restoreNeon = createPgliteNeonBridge(db);
  t.after(async () => {
    restoreNeon();
    await db.close();
  });

  await initializeEmptyDatabase(db);
  const env = {
    DATABASE_URL: 'postgres://pglite:pass@127.0.0.1:5432/govtmatch',
    APP_URL: 'https://govtmatch.ceeras.in',
    SUPER_ADMIN_EMAIL: 'admin@ceeras.in',
    SESSION_SIGNING_SECRET: 'seo-engine-test-secret-0123456789abcdef',
  };
  await seedDefaultSources(env);

  // 1. SEO Title 3 candidates, pixel width estimation, Apply Online gating when closed, and H1 separation
  const openJobFixture = {
    job_id: 'JOB_CIL_TEST1',
    slug: 'cil-mt-system-recruitment-2026',
    job_title: 'Management Trainee (Systems) 2026',
    organisation_name: 'Coal India Limited',
    organisation_abbr: 'CIL',
    organisation_slug: 'coal-india',
    recruitment_year: '2026',
    total_vacancies: 54,
    qualification_summary: 'B.Tech / B.E. in Computer Science Engineering with minimum 60% marks',
    experience_summary: 'Fresher eligible (0 years required)',
    minimum_age: 18,
    maximum_age: 30,
    age_cutoff_date: '2026-08-01',
    application_start_date: '2026-01-10',
    application_end_date: futureDate(25),
    application_url: 'https://www.coalindia.in/apply-mt',
    official_source_url: 'https://www.coalindia.in/careers',
    notification_pdf_url: 'https://www.coalindia.in/mt-2026.pdf',
    source_verified_at: '2026-01-10',
    locations_list: ['All India'],
    job_description: 'Coal India Limited invites applications for 54 Management Trainee (Systems) vacancies through CBT.',
    selection_process_json: ['Computer-Based Test (CBT)', 'Document Verification'],
    application_fee_json: { General: 1180, SC: 0, ST: 0 },
    publication_status: 'PUBLISHED',
    indexable: true,
    eligibility_rules: [{
      rule_group_json: {
        education: { type: 'QUALIFICATION', degrees: ['B.Tech', 'B.E.'], specialisations: ['Computer Science Engineering'], min_percentage: 60 },
        experience: { mandatory: false, freshers_eligible: true, min_experience_months: 0 },
      },
    }],
    age_relaxations: [{ applicable_category: 'OBC_NCL', relaxation_years: 3, maximum_relaxed_age: 33 }],
  };

  const titleBundle = buildSeoTitleBundle(openJobFixture, {
    seo_title_candidates: [
      'Coal India MT Systems Recruitment 2026 – 54 Posts, Eligibility & Apply',
      'Coal India Management Trainee 2026 – Eligibility & Important Dates',
      'CIL MT Recruitment 2026 – Qualification, Age Limit & Apply Online',
    ],
    selected_seo_title: 'Coal India MT Systems Recruitment 2026 – 54 Posts, Eligibility & Apply',
    h1_title: 'Coal India MT Systems Recruitment 2026',
  });
  assert.equal(titleBundle.seo_title_candidates.length, 3);
  assert.ok(titleBundle.seo_title_length <= 70);
  assert.ok(titleBundle.seo_title_pixels <= 580);
  assert.equal(estimateTitlePixelWidth(titleBundle.seo_title), titleBundle.seo_title_pixels);
  assert.notEqual(titleBundle.seo_title, titleBundle.h1_title); // Separation between SEO title and H1
  const detDesc = buildMetaDescription(openJobFixture, {});
  assert.ok(detDesc.length >= 90 && detDesc.length <= 160);

  // Closed recruitment MUST NOT contain "Apply Online" in selected SEO title even if AI tries to put it
  const closedJobFixture = {
    ...openJobFixture,
    job_id: 'JOB_CLOSED_SEO',
    application_end_date: '2024-02-01',
    application_url: '',
  };
  const closedBundle = buildSeoTitleBundle(closedJobFixture, {
    seo_title_candidates: ['Coal India MT 2024 – Apply Online Now'],
    selected_seo_title: 'Coal India MT 2024 – Apply Online Now',
  });
  assert.equal(/\bapply online\b/i.test(closedBundle.seo_title), false);
  assert.ok(closedBundle.warnings.some((w) => /Apply Online/i.test(w)));

  // 2. AI Quality Validator rejects factual contradictions & banned AI clichés (Section 24)
  const expJob = {
    ...openJobFixture,
    experience_summary: 'Minimum 5 years mandatory post-qualification experience in Cybersecurity',
    eligibility_rules: [{ rule_group_json: { experience: { mandatory: true, freshers_eligible: false, min_experience_months: 60 } } }],
  };
  const badAiCheck = validateAiSeoAgainstJob({
    selected_seo_title: 'Coal India MT Recruitment 2029 – 999 Posts',
    meta_description: 'Golden opportunity! In today\'s competitive world, read this article until the end.',
    content_summary: 'This role requires no experience and freshers are eligible with a total of 120 posts. Apply at https://unofficial-spam.example/apply.',
  }, expJob);
  assert.equal(badAiCheck.accepted, false);
  assert.ok(badAiCheck.rejected.has('selected_seo_title'));
  assert.ok(badAiCheck.rejected.has('meta_description'));
  assert.ok(badAiCheck.rejected.has('content_summary'));

  // Deterministic fallback package on Gemini outage contains zero banned phrases & builds clean 140-160 desc
  const fallbackPkg = await buildHybridJobSeoPackage(openJobFixture, { aiSeo: {}, seoModel: '' });
  assert.equal(fallbackPkg.seo_generation_status, 'DETERMINISTIC');
  assert.equal(hasBannedAiFluff(fallbackPkg.content_summary), false);
  assert.ok(fallbackPkg.meta_description.length >= 80 && fallbackPkg.meta_description.length <= 165);
  assert.ok(fallbackPkg.content_sections.some((s) => s.id === 'eligibility-guide'));
  assert.ok(fallbackPkg.content_sections.some((s) => s.id === 'how-to-apply'));
  assert.ok(fallbackPkg.generated_faqs.length >= 3);

  // 3. End-to-End Publisher stores SEO fields & caches content_hash without losing overrides
  const extractedSample = {
    entry_kind: 'RECRUITMENT',
    event_type: 'New recruitment',
    general: {
      organisation_name: 'Bharat Electronics Limited',
      organisation_abbreviation: 'BEL',
      advertisement_number: 'BEL/2026/CSE',
      recruitment_title: 'Probationary Engineer (Computer Science) 2026',
      recruitment_year: '2026',
      recruitment_scope: 'PSU',
      employment_type: 'Permanent',
      official_notification_url: 'https://bel-india.in/notices/pe-2026',
      official_application_url: 'https://bel-india.in/apply/pe-2026',
      official_website: 'https://bel-india.in',
      recruitment_status: 'OPEN',
      total_advertised_vacancies: 30,
    },
    dates: {
      notification_release_date: '2026-12-01',
      application_start_date: '2026-12-05',
      application_end_date: futureDate(30),
      age_cutoff_date: '2026-12-01',
    },
    posts: [{
      post_name: 'Probationary Engineer (CSE)',
      post_code: 'PE-CSE',
      discipline: 'Computer Science',
      job_location: 'Bengaluru',
      total_vacancies: 30,
      salary_benefits: { salary_min: 40000, salary_max: 140000, pay_level: 'E-II Grade' },
      education: {
        accepted_levels: ['Bachelor'],
        accepted_degrees: ['B.Tech', 'B.E.'],
        accepted_branches: ['Computer Science and Engineering'],
        min_percentage: 55,
        branch_equivalence_explicit: false,
        original_wording: 'B.E./B.Tech in Computer Science with 55% marks (CSE only).',
      },
      experience: { mandatory: false, freshers_eligible: true, min_experience_months: 0, original_wording: 'Fresher eligible (0 years)' },
      age: { minimum_age: 18, maximum_age: 28, age_cutoff_date: '2026-12-01', relaxations: [{ category: 'OBC_NCL', years: 3, max_age: 31 }] },
      selection_process: { stages: ['Computer-Based Test', 'Interview'] },
      application_fee: { general: 1180, sc: 0, st: 0 },
    }],
    evidence: [{ field_path: 'posts[0].education', excerpt: 'B.E./B.Tech in CSE 55%', confidence: 0.96 }],
    quality: { contradictions: [], ambiguities: [], prompt_injection_detected: false },
    seo: {
      seo_title_candidates: [
        'BEL Probationary Engineer CSE 2026 – 30 Posts & Eligibility',
        'BEL PE CSE Recruitment 2026 – Eligibility, Dates & Apply',
        'BEL Computer Science Engineer 2026 – Official Notice',
      ],
      selected_seo_title: 'BEL Probationary Engineer CSE 2026 – 30 Posts & Eligibility',
      display_title: 'BEL Probationary Engineer (CSE) 2026',
      h1_title: 'BEL Probationary Engineer (CSE) 2026',
      meta_description: 'Check BEL Probationary Engineer CSE Recruitment 2026 eligibility, 30 vacancies, B.Tech CSE 55% criteria, age limit and online apply details on GovtMatch.',
      content_summary: 'Bharat Electronics Limited has announced 30 Probationary Engineer (CSE) posts for B.Tech Computer Science graduates without prior experience.',
      eligibility_explanation: 'Only Computer Science and Engineering graduates with 55% marks are eligible; Information Technology is not listed as equivalent.',
      experience_explanation: 'Freshers are eligible with zero prior experience mandatory.',
      faqs: [
        { question: 'How many vacancies are advertised for BEL PE CSE 2026?', answer: 'There are 30 advertised vacancies across Bengaluru postings.' },
        { question: 'Are freshers eligible for BEL Probationary Engineer 2026?', answer: 'Yes, no prior work experience is required for this post.' },
      ],
    },
  };

  const pub1 = await publishExtractedRecord(env, {
    source: { source_id: 'SRC_BEL', organisation_id: 'ORG_BEL', organisation_name: 'Bharat Electronics Limited', abbreviation: 'BEL', state: 'Karnataka' },
    document: { document_id: 'DOC_BEL_1', canonical_url: 'https://bel-india.in/notices/pe-2026', official_pdf_url: 'https://bel-india.in/pe-2026.pdf', document_fingerprint: 'fp_bel_seo_01' },
    extracted: extractedSample,
    publishPublicly: true,
    seoModel: 'gemini-3.1-flash-lite',
  });
  assert.equal(pub1.published, true);
  assert.equal(pub1.job_ids.length, 1);
  const belJobId = pub1.job_ids[0];

  const storedJob = await sqlOne(env, 'SELECT * FROM job_posts WHERE job_id = $1', [belJobId]);
  assert.equal(storedJob.seo_generation_status, 'AI_GENERATED');
  assert.equal(storedJob.seo_title, 'BEL Probationary Engineer CSE 2026 – 30 Posts & Eligibility');
  assert.equal(storedJob.h1_title, 'BEL Probationary Engineer (CSE) 2026');
  assert.ok(storedJob.canonical_url.startsWith('https://govtmatch.ceeras.in/jobs/'));
  assert.ok(storedJob.content_hash.length === 64);
  const savedUpdatedAt1 = storedJob.content_updated_at;

  // Republishing identical content preserves content_updated_at (meaningful lastmod stability, Section 15)
  const storedBeforeRe = await sqlOne(env, 'SELECT * FROM job_posts WHERE job_id = $1', [belJobId]);
  await regenerateJobSeoById(env, belJobId, { forceOverride: false, aiSeo: extractedSample.seo, seoModel: 'gemini-3.1-flash-lite' });
  const storedAfterRe = await sqlOne(env, 'SELECT * FROM job_posts WHERE job_id = $1', [belJobId]);
  assert.equal(storedAfterRe.content_hash, storedBeforeRe.content_hash);
  assert.equal(storedAfterRe.content_updated_at, savedUpdatedAt1);

  // 4. Seed a CyberSecurity Experienced Job (5 yrs) + Slug collision check to test Experience Landings & Collisions
  const secPub = await publishExtractedRecord(env, {
    source: { source_id: 'SRC_CERT', organisation_id: 'ORG_BEL', organisation_name: 'Bharat Electronics Limited', abbreviation: 'BEL', state: 'Karnataka' },
    document: { document_id: 'DOC_SEC_1', canonical_url: 'https://bel-india.in/notices/sec-2026', document_fingerprint: 'fp_sec_seo_01' },
    extracted: {
      ...extractedSample,
      general: { ...extractedSample.general, recruitment_title: 'Deputy Manager Cybersecurity 2026', advertisement_number: 'BEL/2026/SEC', total_advertised_vacancies: 4 },
      posts: [{
        ...extractedSample.posts[0],
        post_name: 'Deputy Manager Cybersecurity',
        post_code: 'DM-SEC',
        total_vacancies: 4,
        experience: {
          mandatory: true,
          freshers_eligible: false,
          min_experience_months: 24,
          required_domains: ['Cybersecurity', 'Incident Response'],
          original_wording: 'Minimum 2 years mandatory experience in Cybersecurity & SOC operations.',
        },
      }],
    },
    publishPublicly: true,
  });
  const secJobId = secPub.job_ids[0];

  // Slug collision check for same post name under different advertisement number
  const dupPub = await publishExtractedRecord(env, {
    source: { source_id: 'SRC_BEL', organisation_id: 'ORG_BEL', organisation_name: 'Bharat Electronics Limited', abbreviation: 'BEL', state: 'Karnataka' },
    document: { document_id: 'DOC_BEL_DUP', canonical_url: 'https://bel-india.in/notices/pe-2026-2', document_fingerprint: 'fp_bel_seo_02' },
    extracted: {
      ...extractedSample,
      general: { ...extractedSample.general, advertisement_number: 'BEL/2026/99' },
    },
    publishPublicly: true,
  });
  const dupJob = await sqlOne(env, 'SELECT slug FROM job_posts WHERE job_id = $1', [dupPub.job_ids[0]]);
  assert.notEqual(dupJob.slug, storedJob.slug);
  assert.ok(dupJob.slug.includes('bel-2026-99'));

  // 5. Render SSR HTML & Verify Schema + Expandable Accordions + No PII + Taxonomy Links (Sections 9, 10, 14, 18, 23)
  const fullBelJob = await executeRelationalAction(env, 'getJobBySlugOrId', { job_id: belJobId }, {});
  const enrichedBel = enrichJobForSeo(fullBelJob, env);
  const belHtml = renderJobDetailSsrPage({ job: enrichedBel, env });
  assert.ok(belHtml.includes(`<title>BEL Probationary Engineer CSE 2026 – 30 Posts &amp; Eligibility</title>`));
  assert.ok(belHtml.includes('<h1>BEL Probationary Engineer (CSE) 2026</h1>'));
  assert.ok(belHtml.includes('"@type":"JobPosting"'));
  assert.ok(belHtml.includes('"@type":"EducationalOccupationalCredential"'));
  assert.ok(belHtml.includes('"@type":"FAQPage"'));
  assert.equal(belHtml.includes('data-expand-all-sections'), false);
  assert.ok(belHtml.includes('<section class="notice-info-section"'));
  assert.ok(belHtml.includes('Important dates and cut-offs</h2>'));
  assert.ok(belHtml.includes('<div class="notice-faq-box">'));
  assert.ok(belHtml.includes('<details class="notice-faq-item" data-seo-section>'));
  // Verify deterministic GEO FAQs include last date, fee, official apply link, correction window, and selection process when provided
  const geoPkg = await buildHybridJobSeoPackage({
    ...enrichedBel,
    advertisement_number: 'BEL/2026/CSE',
    correction_start_date: '2099-12-26',
    correction_end_date: '2099-12-28',
    application_fee_json: { general: 1180, sc: 0 },
    selection_process_json: ['CBT', 'Interview'],
  }, { relatedUpdates: [] });
  const qTexts = geoPkg.generated_faqs.map((f) => f.question).join(' | ');
  assert.match(qTexts, /last date to apply/i);
  assert.match(qTexts, /application fee/i);
  assert.match(qTexts, /official apply link/i);
  assert.match(qTexts, /selection process/i);
  assert.match(qTexts, /correction window/i);
  assert.match(qTexts, /qualification and experience/i);
  assert.match(qTexts, /age limit/i);
  assert.ok(belHtml.includes('/jobs/branch/computer-science'));
  assert.ok(belHtml.includes('/jobs/experience/freshers'));
  assert.ok(belHtml.includes('GovtMatch is an independent information platform'));
  // Privacy: no candidate email or personal score injected into public SSR HTML
  assert.equal(/aspirant@example\.in|candidate_match_results|overall_status/.test(belHtml), false);

  // 6. Lifecycle Update (/updates/[slug]) gets BlogPosting/WebPage without JobPosting
  const updPub = await publishExtractedRecord(env, {
    source: { source_id: 'SRC_BEL', organisation_id: 'ORG_BEL', organisation_name: 'Bharat Electronics Limited', abbreviation: 'BEL' },
    document: { document_id: 'DOC_BEL_UPD', canonical_url: 'https://bel-india.in/updates/admit-card-2026', document_fingerprint: 'fp_bel_upd_01' },
    extracted: {
      entry_kind: 'UPDATE',
      event_type: 'Admit Card',
      update_summary: 'BEL has released the Computer-Based Test admit card and reporting schedule for Probationary Engineer CSE 2026.',
      general: {
        organisation_name: 'Bharat Electronics Limited',
        organisation_abbreviation: 'BEL',
        advertisement_number: 'BEL/2026/CSE',
        recruitment_title: 'BEL Probationary Engineer CSE Admit Card 2026 Released',
        recruitment_year: '2026',
        official_notification_url: 'https://bel-india.in/updates/admit-card-2026',
      },
      dates: { notification_release_date: '2026-12-20' },
      posts: [],
      evidence: [],
      quality: { contradictions: [], ambiguities: [], prompt_injection_detected: false },
    },
    publishPublicly: true,
  });
  assert.equal(updPub.entry_kind, 'UPDATE');
  const updRow = await sqlOne(env, 'SELECT * FROM job_updates WHERE update_id = $1', [updPub.update_id]);
  const updHtml = renderUpdateDetailSsrPage({ update: updRow, relatedJob: enrichedBel, env });
  assert.ok(updHtml.includes('"@type":"BlogPosting"'));
  assert.equal(updHtml.includes('"@type":"JobPosting"'), false);

  // 7. Experience Discovery Landings strictly separate fresher vs mandatory-experience & cybersecurity
  const { data: pubJobsList } = { data: await executeRelationalAction(env, 'listPublicJobs', {}, {}) };
  const fresherMatches = filterJobsByExperience(pubJobsList, 'freshers', todayIstDateStr());
  const cyberMatches = filterJobsByExperience(pubJobsList, 'cybersecurity', todayIstDateStr());
  const twoYrMatches = filterJobsByExperience(pubJobsList, '2-years', todayIstDateStr());
  assert.ok(fresherMatches.some((j) => j.job_id === belJobId));
  assert.equal(fresherMatches.some((j) => j.job_id === secJobId), false); // Experienced role excluded from freshers
  assert.ok(cyberMatches.some((j) => j.job_id === secJobId));
  assert.equal(cyberMatches.some((j) => j.job_id === belJobId), false); // Generic CSE fresher excluded from cybersecurity
  assert.ok(twoYrMatches.some((j) => j.job_id === secJobId));

  // Experience SSR route test + Empty landing returns noindex
  const cyberPage = await experiencePageHandler({
    request: new Request('https://govtmatch.ceeras.in/jobs/experience/cybersecurity'),
    env,
    params: { slug: 'cybersecurity' },
  });
  assert.equal(cyberPage.status, 200);
  assert.equal(cyberPage.headers.get('X-Robots-Tag'), null);
  const cyberHtml = await cyberPage.text();
  assert.ok(cyberHtml.includes('Deputy Manager Cybersecurity'));

  const emptyDiplomaFreshers = await experiencePageHandler({
    request: new Request('https://govtmatch.ceeras.in/jobs/experience/diploma-freshers'),
    env,
    params: { slug: 'diploma-freshers' },
  });
  assert.equal(emptyDiplomaFreshers.status, 200);
  assert.equal(emptyDiplomaFreshers.headers.get('X-Robots-Tag'), 'noindex, follow');

  // 8. Sitemap index & experience/jobs XML verification
  const smIdxXml = await (await generateSitemapIndex(env)).text();
  assert.ok(smIdxXml.includes('sitemap-experience.xml'));
  const smExpXml = await (await generateSubSitemap('experience', env)).text();
  assert.ok(smExpXml.includes('/jobs/experience/freshers'));
  assert.ok(smExpXml.includes('/jobs/experience/cybersecurity'));
  assert.equal(smExpXml.includes('/jobs/experience/diploma-freshers'), false);
  const smJobsXml = await (await generateSubSitemap('jobs', env)).text();
  assert.ok(smJobsXml.includes(`/jobs/${storedJob.slug}`));
  assert.ok(smJobsXml.includes(`<lastmod>${savedUpdatedAt1.slice(0, 10)}</lastmod>`));

  // 9. Deterministic Social SVG card endpoint works without Gemini
  const ogRes = await ogSvgHandler({ request: new Request(`https://govtmatch.ceeras.in/api/og/job?slug=${storedJob.slug}`), env });
  assert.equal(ogRes.status, 200);
  assert.match(ogRes.headers.get('Content-Type'), /image\/svg\+xml/);
  const ogSvg = await ogRes.text();
  assert.ok(ogSvg.includes('Govt'));
  assert.ok(ogSvg.includes('Bharat Electronics Limited'));

  // 10. Manual SEO Override Preservation (Section 27) & Automated SEO Audit (Section 29)
  await executeRelationalAction(
    env,
    'updateJobSeoMetadata',
    {
      job_id: belJobId,
      slug: storedJob.slug,
      seo_title: 'BEL PE CSE 2026 Custom Admin SEO Title',
      meta_description: 'Admin curated meta description for BEL Probationary Engineer CSE 2026 recruitment.',
      indexable: true,
    },
    { email: 'admin@ceeras.in' }
  );
  const regenSkipped = await regenerateJobSeoById(env, belJobId, { forceOverride: false });
  assert.equal(regenSkipped.skipped, true);
  const afterSkip = await sqlOne(env, 'SELECT seo_title, seo_manual_override FROM job_posts WHERE job_id = $1', [belJobId]);
  assert.equal(afterSkip.seo_title, 'BEL PE CSE 2026 Custom Admin SEO Title');
  assert.equal(afterSkip.seo_manual_override, true);

  // Simulate an expired active job + missing meta on another job to verify audit fixes
  await sqlQuery(env, "UPDATE job_posts SET application_end_date = '2023-01-01', indexability_status = 'INDEX' WHERE job_id = $1", [secJobId]);
  const auditOut = await runAutomatedSeoAudit(env, { triggerType: 'ADMIN', autoFixSafe: true });
  assert.ok(auditOut.audited_jobs >= 3);
  assert.ok(auditOut.expired_jobposting_flags >= 1);
  assert.ok(auditOut.auto_fixed_count >= 1);
  const expiredAfterAudit = await sqlOne(env, 'SELECT indexability_status, indexable FROM job_posts WHERE job_id = $1', [secJobId]);
  assert.equal(expiredAfterAudit.indexability_status, 'NOINDEX_EXPIRED');
  assert.equal(expiredAfterAudit.indexable, false);

  // Verify buildJobPostingSchema excludes the expired job cleanly
  const fullExpired = await executeRelationalAction(env, 'getJobBySlugOrId', { job_id: secJobId }, {});
  assert.equal(buildJobPostingSchema(enrichJobForSeo(fullExpired, env), env), null);

  // 11. Admin SEO Overview returns all Section 27 telemetry fields cleanly
  const adminSeoOverview = await executeRelationalAction(env, 'getAdminSeoOverview', {}, { email: 'admin@ceeras.in' });
  assert.ok(adminSeoOverview.metrics.published_jobs >= 3);
  assert.ok(adminSeoOverview.metrics.last_seo_audit_at);
  assert.equal(typeof adminSeoOverview.metrics.missing_titles, 'number');
  assert.equal(typeof adminSeoOverview.metrics.duplicate_titles, 'number');
  assert.equal(typeof adminSeoOverview.metrics.schema_errors, 'number');

  // 12. Verify mobile CSS responsiveness & strict design/CSP compliance (zero box-shadow)
  const jobsCss = fs.readFileSync('public/assets/css/jobs.css', 'utf8');
  assert.equal(/box-shadow/i.test(jobsCss), false);
  assert.ok(jobsCss.includes('.notice-seo-sections'));

  // Clean HTTP check via createAppServer for unauthenticated public SSR availability
  const appServer = createAppServer({ DEMO_MODE: 'false', ...env, SESSION_SIGNING_SECRET: env.SESSION_SIGNING_SECRET });
  await new Promise((r) => appServer.listen(0, r));
  t.after(() => appServer.close());
  const localBase = `http://127.0.0.1:${appServer.address().port}`;
  const liveJobRes = await fetch(`${localBase}/jobs/${storedJob.slug}`);
  assert.equal(liveJobRes.status, 200);
  const liveHtml = await liveJobRes.text();
  assert.ok(liveHtml.includes('BEL PE CSE 2026 Custom Admin SEO Title'));
  assert.ok(liveHtml.includes('viewport'));
  assert.equal(buildFaqSchema([{ question: 'Q1?', answer: 'A1.' }, { question: 'Q2?', answer: 'A2.' }])?.['@type'], 'FAQPage');
  assert.equal(buildUpdateArticleSchema({ update_id: 'U1', update_title: 'Test', description: 'Short.' }, null, env)['@type'], 'WebPage');
});
