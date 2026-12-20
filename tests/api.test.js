import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../scripts/dev-server.mjs';
import { signSessionToken, sha256Hex } from '../functions/_shared/security.js';
import { createMockNeonServer } from './helpers/mockNeonServer.js';
import { installMockNeonTransport } from './helpers/mockNeonTransport.js';

test.after(installMockNeonTransport());

const SAMPLE_ORGS = [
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
    organisation_id: 'ORG_UPSC',
    organisation_name: 'Union Public Service Commission',
    abbreviation: 'UPSC',
    slug: 'upsc',
    recruitment_category: 'Central Government',
    official_website: 'https://upsc.gov.in',
    organisation_status: 'ACTIVE',
  },
];

const SAMPLE_JOBS = [
  {
    job_id: 'JOB_101',
    notification_id: 'NTF_101',
    organisation_id: 'ORG_UPSC',
    organisation_name: 'Union Public Service Commission',
    organisation_abbr: 'UPSC',
    organisation_slug: 'upsc',
    organisation_website: 'https://upsc.gov.in',
    advertisement_number: 'UPSC-TECH-2027',
    job_title: 'Technical Officer',
    slug: 'upsc-technical-officer-2027-job101',
    department: 'Ministry of Electronics',
    recruitment_category: 'Central Government',
    recruitment_scope: 'CENTRAL',
    employment_type: 'Permanent',
    locations_json: '["All India"]',
    total_vacancies: 25,
    minimum_age: 21,
    maximum_age: 30,
    age_cutoff_date: '2026-08-01',
    qualification_summary: 'B.E./B.Tech in Computer Science and Engineering',
    experience_summary: 'Fresher eligible',
    selection_process_json: '["CBT"]',
    application_start_date: '2026-12-01',
    application_end_date: '2027-12-31',
    official_source_url: 'https://upsc.gov.in/notice-101',
    application_url: 'https://upsconline.nic.in',
    publication_status: 'PUBLISHED',
    indexable: true,
    eligibility_rules: [{ mandatory: true, rule_group_json: { education: { type: 'QUALIFICATION', degrees: ['B.Tech'], specialisations: ['Computer Science and Engineering'] } } }],
    age_relaxations: [],
  },
];

test('Production API integration with Neon PostgreSQL HTTP SQL backend', async (t) => {
  const sessionSecret = 'test-session-secret';
  const { server: mockNeon, state } = createMockNeonServer({ jobs: SAMPLE_JOBS, organisations: SAMPLE_ORGS });
  await new Promise((r) => mockNeon.listen(0, r));
  const dbUrl = `postgres://test:pass@127.0.0.1:${mockNeon.address().port}/govtmatch`;

  const server = createAppServer({
    DEMO_MODE: 'false',
    DATABASE_URL: dbUrl,
    SESSION_SIGNING_SECRET: sessionSecret,
  });
  await new Promise((r) => server.listen(0, r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.close(); mockNeon.close(); });

  // 1. Config & Public Jobs
  const cfgRes = await fetch(`${baseUrl}/api/config`);
  assert.equal(cfgRes.status, 200);
  const cfg = await cfgRes.json();
  assert.equal(cfg.data.masters.locations.length, 36);
  assert.equal(cfg.data.demo_mode, false);
  assert.equal(cfg.data.backend_configured, true);

  const jobsRes = await fetch(`${baseUrl}/api/jobs?scope=CENTRAL`);
  assert.equal(jobsRes.status, 200);
  const jobsJson = await jobsRes.json();
  assert.equal(jobsJson.data.items.length, 1);
  assert.equal(jobsJson.data.items[0].slug, 'upsc-technical-officer-2027-job101');

  // 2. Signed session -> literal /api/jobs/eligible + save/unsave
  const sidHash = await sha256Hex('sid-test-1');
  const sessionCookie = await signSessionToken({ user_id: 'USR_1', email: 'aspirant@example.in', sid_hash: sidHash, exp: Date.now() + 60000 }, sessionSecret);
  const csrf = 'csrf-token-123';
  const cookieHeader = `gm_session=${sessionCookie}; gm_csrf=${csrf}`;

  const eligRes = await fetch(`${baseUrl}/api/jobs/eligible`, { headers: { Cookie: cookieHeader } });
  assert.equal(eligRes.status, 200);
  const eligJson = await eligRes.json();
  assert.equal(eligJson.data.counts.eligible, 1);

  const saveRes = await fetch(`${baseUrl}/api/saved`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader, 'X-CSRF-Token': csrf },
    body: JSON.stringify({ job_id: 'JOB_101' }),
  });
  assert.equal(saveRes.status, 201);
  assert.equal(state.savedSet.has('JOB_101'), true);

  const unsaveRes = await fetch(`${baseUrl}/api/saved/JOB_101`, {
    method: 'DELETE',
    headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
  });
  assert.equal(unsaveRes.status, 200);
  assert.equal(state.savedSet.has('JOB_101'), false);

  const userRequest = path => fetch(baseUrl + path, { headers: { Cookie: cookieHeader }, redirect: 'manual' });
  const userData = async path => (await (await userRequest(path)).json()).data;
  const home = await userRequest('/');
  assert.equal(home.status, 302);
  assert.equal(home.headers.get('location'), '/dashboard');
  assert.match(home.headers.get('cache-control'), /no-store/);
  const session = await userData('/api/auth/session');
  assert.equal(session.user.avatar, 'female');
  assert.equal(session.user.is_premium, true);
  assert.equal(session.user.sid_hash, undefined);
  assert.equal((await userData('/api/subscription')).is_active, true);
  const duplicate = await fetch(baseUrl + '/api/payments/create-order', {
    method: 'POST', headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
  });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error, 'ALREADY_ACTIVE');
  state.subscribed = false;
  state.gender = '';
  const expired = (await userData('/api/auth/session')).user;
  assert.equal(expired.avatar, 'tiger');
  assert.equal(expired.is_premium, false);
  assert.equal(expired.role, 'USER');
  assert.equal((await userData('/api/subscription')).is_active, false);
  const preview = await userData('/api/jobs/eligible');
  assert.equal(preview.items[0].eligibility.preview_only, true);
  assert.deepEqual(preview.saved_job_ids, []);
  assert.equal((await userRequest('/api/admin/dashboard')).status, 403);

  // 3. Sitemap Index & Jobs Sub-Sitemap XML
  const smRes = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(smRes.status, 200);
  const smText = await smRes.text();
  assert.ok(smText.includes('<sitemapindex'));
  assert.ok(smText.includes('/sitemap-jobs.xml'));

  const smJobsRes = await fetch(`${baseUrl}/sitemap-jobs.xml`);
  assert.equal(smJobsRes.status, 200);
  const smJobsText = await smJobsRes.text();
  assert.ok(smJobsText.includes('/jobs/upsc-technical-officer-2027-job101'));
});

test('Production mode with unconfigured database returns 503 cleanly and blocks demo login', async (t) => {
  const server = createAppServer({ DEMO_MODE: 'false', DATABASE_URL: '' });
  await new Promise((resolve) => server.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(() => server.close());

  const demoAttempt = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
  assert.equal(demoAttempt.status, 403);

  const jobsAttempt = await fetch(`${baseUrl}/api/jobs`);
  assert.equal(jobsAttempt.status, 503);

  // Public homepage renders cleanly without leaking database config errors
  const homeRes = await fetch(`${baseUrl}/`);
  assert.equal(homeRes.status, 200);
  const homeHtml = await homeRes.text();
  assert.ok(!homeHtml.includes('DATABASE_URL'));
  assert.ok(homeHtml.includes('GovtMatch'));
});
