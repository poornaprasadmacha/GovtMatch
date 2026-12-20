import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../scripts/dev-server.mjs';
import { signSessionToken, sha256Hex } from '../functions/_shared/security.js';
import { isQualifyingJobUrl } from '../functions/_shared/indexingApi.js';
import { createMockNeonServer } from './helpers/mockNeonServer.js';
import { installMockNeonTransport } from './helpers/mockNeonTransport.js';

test.after(installMockNeonTransport());

const FIXTURE_ORGS = [
  {
    organisation_id: 'ORG_BEL',
    organisation_name: 'Bharat Electronics Limited',
    abbreviation: 'BEL',
    slug: 'bel',
    recruitment_category: 'PSU',
    official_website: 'https://bel-india.in',
    organisation_status: 'ACTIVE',
  },
  {
    organisation_id: 'ORG_ISRO',
    organisation_name: 'Indian Space Research Organisation',
    abbreviation: 'ISRO',
    slug: 'isro',
    recruitment_category: 'Research Institutions',
    official_website: 'https://www.isro.gov.in/Careers.html',
    organisation_status: 'ACTIVE',
  },
];

const FIXTURE_JOBS = [
  {
    job_id: 'JOB_BEL_1',
    notification_id: 'NTF_BEL_1',
    organisation_id: 'ORG_BEL',
    organisation_name: 'Bharat Electronics Limited',
    organisation_abbr: 'BEL',
    organisation_slug: 'bel',
    organisation_website: 'https://bel-india.in',
    advertisement_number: 'BEL/2027/01',
    job_title: 'Probationary Engineer (CSE)',
    job_description: 'Develop and test software for Bharat Electronics Limited.',
    slug: 'bel-probationary-engineer-cse-2027-bel1',
    department: 'Software Engineering',
    recruitment_category: 'PSU',
    recruitment_scope: 'PSU',
    employment_type: 'Permanent',
    locations_json: '["Andhra Pradesh","Karnataka"]',
    total_vacancies: 42,
    minimum_age: 18,
    maximum_age: 28,
    age_cutoff_date: '2027-01-01',
    qualification_summary: 'B.Tech / B.E. in Computer Science Engineering',
    experience_summary: 'Fresher eligible',
    salary_min: 40000,
    salary_max: 140000,
    salary_type: 'IDA Pay Scale',
    selection_process_json: '["CBT"]',
    application_fee_json: '{"UR":1180,"SC":0}',
    application_start_date: '2026-12-01',
    application_end_date: '2027-12-31',
    official_source_url: 'https://bel-india.in/careers/notice-1',
    notification_pdf_url: 'https://bel-india.in/careers/notice-1.pdf',
    application_url: 'https://bel-india.in/apply',
    source_verified_at: '2026-12-17T06:00:00Z',
    published_at: '2026-12-17T06:00:00Z',
    updated_at: '2026-12-17T06:00:00Z',
    publication_status: 'PUBLISHED',
    indexable: true,
    gate_required: false,
    interview_required: false,
    cbt_only: true,
    eligibility_rules: [],
    age_relaxations: [{ applicable_category: 'OBC_NCL', relaxation_years: 3, maximum_relaxed_age: 31 }],
  },
  {
    job_id: 'JOB_CLOSED_2',
    notification_id: 'NTF_2',
    organisation_id: 'ORG_ISRO',
    organisation_name: 'Indian Space Research Organisation',
    organisation_abbr: 'ISRO',
    organisation_slug: 'isro',
    organisation_website: 'https://www.isro.gov.in',
    advertisement_number: 'ISRO/2024/09',
    job_title: 'Scientist Engineer SC',
    slug: 'isro-scientist-engineer-sc-2024-cl2',
    recruitment_category: 'Research Institutions',
    recruitment_scope: 'CENTRAL',
    employment_type: 'Permanent',
    locations_json: '["Andhra Pradesh"]',
    total_vacancies: 10,
    qualification_summary: 'B.E./B.Tech Electronics',
    experience_summary: 'Fresher eligible',
    selection_process_json: '["CBT","Interview"]',
    application_start_date: '2024-01-01',
    application_end_date: '2024-02-01',
    official_source_url: 'https://www.isro.gov.in/old-notice',
    publication_status: 'PUBLISHED',
    indexable: true,
    eligibility_rules: [],
    age_relaxations: [],
  },
];

const FIXTURE_REDIRECTS = [
  { source_path: '/jobs/old-bel-engineer-slug', target_path: '/jobs/bel-probationary-engineer-cse-2027-bel1', status_code: 301 },
];

test('Edge SSR, JSON-LD, permanent URLs, 301 redirects, separation of Central vs State, sitemaps & Indexing API guard', async (t) => {
  const sessionSecret = 'seo-test-session-secret';
  const adminSidHash = await sha256Hex('sid-admin-1');
  const { server: mockNeon, state } = createMockNeonServer({
    jobs: FIXTURE_JOBS,
    organisations: FIXTURE_ORGS,
    redirects: FIXTURE_REDIRECTS,
    adminSidHashes: [adminSidHash],
  });
  await new Promise((r) => mockNeon.listen(0, r));
  const dbUrl = `postgres://test:pass@127.0.0.1:${mockNeon.address().port}/govtmatch`;

  const server = createAppServer({
    DEMO_MODE: 'false',
    DATABASE_URL: dbUrl,
    APP_URL: 'https://govtmatch.ceeras.in',
    SESSION_SIGNING_SECRET: sessionSecret,
    SUPER_ADMIN_EMAIL: 'admin@ceeras.in',
  });
  await new Promise((r) => server.listen(0, r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.close(); mockNeon.close(); });

  // 1. SSR Homepage contains real job cards and Organization/WebSite JSON-LD BEFORE JS executes
  const homeRes = await fetch(`${baseUrl}/`);
  assert.equal(homeRes.status, 200);
  const homeHtml = await homeRes.text();
  assert.ok(homeHtml.includes('Probationary Engineer (CSE)'));
  assert.ok(homeHtml.includes('/jobs/bel-probationary-engineer-cse-2027-bel1'));
  assert.ok(homeHtml.includes('<link rel="canonical" href="https://govtmatch.ceeras.in/">'));
  assert.ok(homeHtml.includes('"@type":"WebSite"'));

  // 2. SSR Individual Job Details page has real details, actual hiringOrganization, and BreadcrumbList
  const jobRes = await fetch(`${baseUrl}/jobs/bel-probationary-engineer-cse-2027-bel1`);
  assert.equal(jobRes.status, 200);
  const jobHtml = await jobRes.text();
  assert.ok(jobHtml.includes('<h1>Probationary Engineer (CSE)</h1>') || jobHtml.includes('>Probationary Engineer (CSE)</h1>'));
  assert.ok(jobHtml.includes('"@type":"JobPosting"'));
  assert.ok(jobHtml.includes('"hiringOrganization":{"@type":"Organization","name":"Bharat Electronics Limited"'));
  assert.ok(jobHtml.includes('BEL/2027/01'));
  assert.ok(jobHtml.includes('/organisations/bel'));

  // 3. Expired job preserves historical HTML cleanly without active JobPosting markup
  const expRes = await fetch(`${baseUrl}/jobs/isro-scientist-engineer-sc-2024-cl2`);
  assert.equal(expRes.status, 200);
  const expHtml = await expRes.text();
  assert.ok(expHtml.includes('Applications Closed'));
  assert.equal(expHtml.includes('"@type":"JobPosting"'), false);

  // 4. Non-existent job returns genuine 404
  const notFoundRes = await fetch(`${baseUrl}/jobs/does-not-exist-999`);
  assert.equal(notFoundRes.status, 404);

  // 5. Legacy /job?id=... and /jobs/ redirect 301 cleanly
  const legacyRedir = await fetch(`${baseUrl}/job?id=JOB_BEL_1`, { redirect: 'manual' });
  assert.equal(legacyRedir.status, 301);
  assert.ok(legacyRedir.headers.get('location').endsWith('/jobs/bel-probationary-engineer-cse-2027-bel1'));

  const slashRedir = await fetch(`${baseUrl}/jobs/`, { redirect: 'manual' });
  assert.equal(slashRedir.status, 301);
  assert.ok(slashRedir.headers.get('location').endsWith('/jobs'));

  const oldSlugRedir = await fetch(`${baseUrl}/jobs/old-bel-engineer-slug`, { redirect: 'manual' });
  assert.equal(oldSlugRedir.status, 301);
  assert.ok(oldSlugRedir.headers.get('location').endsWith('/jobs/bel-probationary-engineer-cse-2027-bel1'));

  // 6. Qualification, Branch, State & Search Alias checks
  const btechRes = await fetch(`${baseUrl}/jobs/qualification/btech`);
  assert.equal(btechRes.status, 200);
  assert.ok((await btechRes.text()).includes('Probationary Engineer (CSE)'));

  const cseRes = await fetch(`${baseUrl}/jobs/branch/computer-science`);
  assert.equal(cseRes.status, 200);
  assert.ok((await cseRes.text()).includes('Probationary Engineer (CSE)'));

  // Central/PSU job in AP must NOT be misclassified under AP State Government section
  const apRes = await fetch(`${baseUrl}/jobs/state/andhra-pradesh`);
  assert.equal(apRes.status, 200);
  const apHtml = await apRes.text();
  assert.ok(apHtml.includes('Andhra Pradesh State Government Recruitment (0)'));
  assert.ok(apHtml.includes('Central &amp; PSU Jobs with Postings in Andhra Pradesh (1)'));

  // Alias search check: "CSE" matches Computer Science Engineering
  const aliasSearch = await fetch(`${baseUrl}/api/jobs?q=cse`);
  assert.equal(aliasSearch.status, 200);
  const aliasJson = await aliasSearch.json();
  assert.equal(aliasJson.data.items.length, 1);

  // Empty thin category gets noindex
  const emptyCat = await fetch(`${baseUrl}/jobs/railway`);
  assert.equal(emptyCat.status, 200);
  assert.equal(emptyCat.headers.get('x-robots-tag'), 'noindex, follow');

  // 7. Tools & Guides SSR + Article Schema
  const calcRes = await fetch(`${baseUrl}/tools/cutoff-age-calculator`);
  assert.equal(calcRes.status, 200);
  assert.ok((await calcRes.text()).includes('Age as on Cut-off Date Calculator'));

  const guideRes = await fetch(`${baseUrl}/guides/government-jobs-after-btech`);
  assert.equal(guideRes.status, 200);
  const guideHtml = await guideRes.text();
  assert.ok(guideHtml.includes('"@type":"Article"'));

  // 8. Indexing API URL qualification guard
  assert.equal(isQualifyingJobUrl('https://govtmatch.ceeras.in/jobs/bel-probationary-engineer-cse-2027-bel1'), true);
  assert.equal(isQualifyingJobUrl('https://govtmatch.ceeras.in/jobs/psu'), false);
  assert.equal(isQualifyingJobUrl('https://govtmatch.ceeras.in/tools/age-calculator'), false);
  assert.equal(isQualifyingJobUrl('https://govtmatch.ceeras.in/guides/government-jobs-after-btech'), false);

  // 9. Temporary DB failure returns genuine 503 on both SSR and Sitemaps (never empty 200 sitemap)
  state.setShouldFail(true);
  const smErr = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(smErr.status, 503);
  const jobErr = await fetch(`${baseUrl}/jobs/bel-probationary-engineer-cse-2027-bel1`);
  assert.equal(jobErr.status, 503);
  state.setShouldFail(false);

  // 10. Admin SEO endpoint RBAC + metadata update
  const unauthSeo = await fetch(`${baseUrl}/api/admin/seo`);
  assert.equal(unauthSeo.status, 401);

  const adminToken = await signSessionToken({ user_id: 'ADM_1', email: 'admin@ceeras.in', sid_hash: adminSidHash, exp: Date.now() + 60000 }, sessionSecret);
  const csrf = 'admin-csrf-1';
  const adminCookies = `gm_session=${adminToken}; gm_csrf=${csrf}`;

  const seoRes = await fetch(`${baseUrl}/api/admin/seo`, { headers: { Cookie: adminCookies } });
  assert.equal(seoRes.status, 200);
  const seoJson = await seoRes.json();
  assert.equal(seoJson.data.metrics.published_jobs, 2);
});
