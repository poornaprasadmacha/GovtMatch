import test from 'node:test';
import { installMockNeonTransport } from './helpers/mockNeonTransport.js';
import assert from 'node:assert/strict';
import { createAppServer } from '../scripts/dev-server.mjs';
import { buildJobPostingSchema } from '../functions/_shared/structuredData.js';
import { renderJobDetailSsrPage } from '../functions/_shared/ssr.js';
import { filterJobsByCategory, filterJobsByExperience, filterJobsByQualification, filterJobsByState, enrichJobForSeo, todayIstDateStr } from '../functions/_shared/jobMatcher.js';
import { safeAnalyticsPayload } from '../functions/_shared/analyticsPrivacy.js';
import { onRequest as middleware } from '../functions/_middleware.js';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { executeNeonAction } from '../functions/_shared/neonDataStore.js';
import { generateSubSitemap } from '../functions/_shared/sitemaps.js';
import { onRequestGet as guidePage } from '../functions/guides/[slug].js';
import { onRequestGet as guideDirectory } from '../functions/guides/index.js';

test.after(installMockNeonTransport());

const futureDate = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const job = {
  job_id: 'JOB_abcdef123456', slug: 'coal-india-management-trainee-2026',
  job_title: 'Management Trainee (System)', organisation_name: 'Coal India Limited',
  organisation_abbr: 'CIL', organisation_slug: 'coal-india', recruitment_year: 2026,
  publication_status: 'PUBLISHED', indexable: true, computed_application_status: 'OPEN',
  application_start_date: futureDate(-2), application_end_date: futureDate(3),
  published_at: futureDate(-2), application_url: 'https://example.gov.in/apply',
  qualification_summary: 'B.Tech in Computer Science', minimum_age: 18, maximum_age: 30,
  job_description: 'Maintain system applications and support the organisation’s IT operations.',
  official_source_url: 'https://example.gov.in/notice', source_verified_at: futureDate(-2),
  locations_list: ['Andhra Pradesh'], recruitment_scope: 'PSU',
};

test('JobPosting requires an open, published vacancy with real facts and an application route', () => {
  const schema = buildJobPostingSchema(job);
  assert.equal(schema['@type'], 'JobPosting');
  assert.equal(schema.hiringOrganization.name, 'Coal India Limited');
  assert.equal(schema.jobLocation[0].address.addressRegion, 'Andhra Pradesh');
  assert.equal(schema.directApply, undefined);
  assert.equal(schema.baseSalary, undefined);
  for (const override of [
    { publication_status: 'DRAFT' }, { indexable: false }, { application_url: '' },
    { application_url: 'javascript:alert(1)' }, { application_end_date: futureDate(-1) },
    { application_start_date: futureDate(2) }, { locations_list: [] }, { job_description: '' },
    { source_verified_at: '' }, { official_source_url: '' }, { published_at: '', application_start_date: '' },
  ]) assert.equal(buildJobPostingSchema({ ...job, ...override }), null, JSON.stringify(override));
  const html = renderJobDetailSsrPage({ job });
  assert.ok(html.includes('class="job-facts"'));
  assert.ok(html.includes('/organisations/coal-india'));
  assert.ok(html.includes('/answer-key-calculator/cil/management-trainee'));
  assert.ok(html.includes('"@type":"JobPosting"'));
  assert.ok(!renderJobDetailSsrPage({ job: { ...job, computed_application_status: 'CLOSED' } }).includes('"@type":"JobPosting"'));
});

test('collections exclude closed and non-indexable records', () => {
  const source = { ...job, locations_json: ['Andhra Pradesh'] };
  const closed = { ...source, application_end_date: futureDate(-1) };
  const hidden = { ...source, indexable: false };
  const today = todayIstDateStr();
  assert.equal(filterJobsByQualification([source, closed, hidden], 'btech', today).length, 1);
  assert.equal(filterJobsByState([source, closed, hidden], 'andhra-pradesh', today).centralPostedHere.length, 1);
});

test('private responses and analytics do not expose candidate data', async () => {
  const response = await middleware({
    request: new Request('https://govtmatch.ceeras.in/my-exam-scores'),
    next: () => new Response('private', { headers: { 'Cache-Control': 'public, max-age=3600' } }),
  });
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(safeAnalyticsPayload({ path: '/my-exam-scores?email=person@example.com' }), null);
  assert.equal(safeAnalyticsPayload(null), null);
  assert.deepEqual(safeAnalyticsPayload({
    event_type: 'APPLY_CLICK', path: '/jobs/example?email=person@example.com#score',
    entity_type: 'USER', entity_id: 'person@example.com',
    metadata: { slug: 'person@example.com', device: 'mobile', filter_count: 3 },
  }), {
    event_type: 'APPLY_CLICK', path: '/jobs/example', entity_type: '', entity_id: '',
    metadata: { device: 'mobile', filter_count: 3 },
  });
});

test('service worker never stores private pages, filtered searches or private responses', async () => {
  const worker = { self: { addEventListener() {} }, URL, Response };
  runInNewContext(readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8'), worker);
  const url = (path) => new URL(path, 'https://govtmatch.ceeras.in');
  assert.equal(worker.isSensitiveRequest(url('/my-exam-scores')), true);
  assert.equal(worker.isSensitiveRequest(url('/api/jobs?age=25')), true);
  assert.equal(worker.isSensitiveRequest(url('/api/jobs')), false);
  assert.equal(worker.isPublicNavigation(url('/jobs?q=person%40example.com')), false);
  assert.equal(worker.isPublicNavigation(url('/jobs/example')), true);
  for (const value of ['private, no-store', 'no-cache', 'max-age=0, must-revalidate']) {
    assert.equal(worker.canStorePublicResponse(new Response('data', { headers: { 'Cache-Control': value } })), false);
  }
  assert.equal(worker.canStorePublicResponse(new Response('data', { headers: { 'Cache-Control': 'public, max-age=60' } })), true);
  const privateApi = await middleware({
    request: new Request('https://govtmatch.ceeras.in/api/jobs'),
    next: () => new Response('data', { headers: { 'Cache-Control': 'private, no-store' } }),
  });
  assert.equal(privateApi.headers.get('Cache-Control'), 'private, no-store');
  const filteredApi = await middleware({
    request: new Request('https://govtmatch.ceeras.in/api/jobs?age=25'),
    next: () => new Response('data'),
  });
  assert.equal(filteredApi.headers.get('Cache-Control'), 'private, no-store');
});

test('admin job descriptions use parameterised writes and preserve omitted descriptions', async (t) => {
  const calls = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const call = JSON.parse(body);
    calls.push(call);
    const rows = /INSERT INTO job_posts|UPDATE job_posts SET job_description/.test(call.query)
      ? [{ job_id: 'JOB_abcdef123456', slug: 'example-job' }] : [];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ rows }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const env = { DATABASE_URL: 'postgres://test:pass@127.0.0.1:' + server.address().port + '/db',
    SUPER_ADMIN_EMAIL: 'admin@example.com' };
  const actor = { email: 'admin@example.com' };
  await executeNeonAction(env, 'upsertJobPost', {
    job_title: 'Engineer', slug: 'example-job', publication_status: 'DRAFT',
    total_vacancies: 1, job_description: 'Maintain equipment.',
  }, actor);
  const insert = calls.find((call) => /INSERT INTO job_posts/.test(call.query));
  assert.ok(insert);
  assert.equal(insert.params.length, 45);
  assert.equal(insert.params[43], 'Maintain equipment.');
  assert.equal(insert.params[44], 'true'); // PostgreSQL HTTP parameters use text encoding.
  assert.ok(insert.query.includes('WHEN $45::boolean'));
  const updated = await executeNeonAction(env, 'updateJobDescription', {
    job_id: 'JOB_abcdef123456', job_description: 'Test equipment.',
  }, actor);
  assert.equal(updated.slug, 'example-job');
  const update = calls.find((call) => /UPDATE job_posts SET job_description/.test(call.query));
  assert.equal(update.params[0], 'Test equipment.');
  await assert.rejects(() => executeNeonAction(env, 'updateJobDescription', {
    job_id: 'JOB_abcdef123456', job_description: 'Forbidden',
  }, { email: 'user@example.com' }), /Administrator privileges/);
});

test('hidden guide overrides stay out of pages and sitemaps, including on database failure', async (t) => {
  let unavailable = false;
  const server = createServer(async (req, res) => {
    res.writeHead(unavailable ? 503 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unavailable ? { message: 'Unavailable' } : {
      rows: [{ slug: 'government-jobs-after-btech', indexable: false }],
    }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const env = { DATABASE_URL: 'postgres://test:pass@127.0.0.1:' + server.address().port + '/db' };
  const request = new Request('https://govtmatch.ceeras.in/guides/government-jobs-after-btech');
  const context = { env, request, params: { slug: 'government-jobs-after-btech' } };
  assert.equal((await guidePage(context)).status, 404);
  assert.ok(!(await (await guideDirectory(context)).text()).includes('/guides/government-jobs-after-btech'));
  assert.ok(!(await (await generateSubSitemap('guides', env)).text()).includes('/guides/government-jobs-after-btech'));
  unavailable = true;
  assert.equal((await guidePage(context)).status, 503);
  assert.equal((await guideDirectory(context)).status, 503);
  assert.equal((await generateSubSitemap('guides', env)).status, 503);
});

test('every no-database sitemap URL returns a distinct indexable HTML page', async (t) => {
  const server = createAppServer({ DATABASE_URL: '', APP_URL: 'https://govtmatch.ceeras.in' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const local = 'http://127.0.0.1:' + server.address().port;
  const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const index = await fetch(local + '/sitemap.xml');
  assert.equal(index.status, 200);
  const sitemapUrls = locs(await index.text());
  assert.ok(sitemapUrls.length > 0);
  const urls = [];
  for (const sitemap of sitemapUrls) {
    const res = await fetch(local + new URL(sitemap).pathname);
    assert.equal(res.status, 200, sitemap);
    urls.push(...locs(await res.text()));
  }
  assert.equal(new Set(urls).size, urls.length, 'duplicate sitemap URLs');
  const titles = new Set();
  const descriptions = new Set();
  for (const url of urls) {
    const res = await fetch(local + new URL(url).pathname, { redirect: 'manual' });
    assert.equal(res.status, 200, url);
    const html = await res.text();
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title, url + ' title');
    assert.ok(!titles.has(title), url + ' duplicate title');
    titles.add(title);
    assert.ok(html.includes('rel="canonical" href="' + url + '"'), url + ' canonical');
    const description = html.match(/<meta name="description" content="([^"]+)">/)?.[1];
    assert.ok(description, url + ' description');
    assert.ok(!descriptions.has(description), url + ' duplicate description');
    descriptions.add(description);
    assert.ok(html.includes('property="og:title"'), url + ' social preview');
    assert.ok(html.includes('id="site-header" class="site-header"'), url + ' initial navigation');
    assert.equal(/name="robots" content="noindex/.test(html), false, url + ' noindex');
  }
  assert.equal((await fetch(local + '/jobs/no-such-vacancy')).status, 404);
  assert.equal((await fetch(local + '/answer-key-calculator/no-such-exam')).status, 404);
  const search = await fetch(local + '/jobs?q=person%40example.com');
  assert.equal(search.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(search.headers.get('X-Robots-Tag'), 'noindex, follow');
  assert.ok(!(await search.text()).includes('<title>Search Results for'));
});

test('fresher matching honors structured rules while rejecting experience-mandatory or restricted posts, and enrichJobForSeo handles empty locations_json', () => {
  const today = todayIstDateStr();
  const baseValid = {
    publication_status: 'PUBLISHED',
    indexable: true,
    application_start_date: futureDate(-2),
    application_end_date: futureDate(5),
    published_at: futureDate(-2),
    application_url: 'https://example.gov.in/apply',
    official_source_url: 'https://example.gov.in/notice.pdf',
    source_verified_at: futureDate(-1),
    job_description: 'Official public recruitment notification.',
    recruitment_scope: 'PSU',
    organisation_name: 'Sample PSU',
    organisation_state: 'All India',
    locations_json: '[]',
  };

  // Empty locations_json falls back cleanly via organisation_state / scope for JobPosting schema
  const emptyLocJob = enrichJobForSeo({ ...baseValid, job_id: 'J_LOC', slug: 'sample-psu-trainee-2026', job_title: 'Trainee Engineer' }, {}, today);
  assert.deepEqual(emptyLocJob.locations_list, ['All India']);
  const schema = buildJobPostingSchema(emptyLocJob);
  assert.equal(schema?.['@type'], 'JobPosting');
  assert.equal(schema?.jobLocation?.[0]?.address?.addressCountry, 'IN');

  // Blank experience_summary + freshers_eligible: true matches freshers
  const trueFresher = {
    ...baseValid,
    job_id: 'J_FRESH',
    slug: 'nhpc-trainee-2026',
    job_title: 'Trainee Engineer',
    employment_type: 'Trainee',
    experience_summary: '',
    qualification_summary: 'BE or BTech in Mechanical Engineering with valid GATE score.',
    eligibility_rules: [{ rule_group_json: JSON.stringify({ experience: { mandatory: false, freshers_eligible: true, min_experience_months: 0 } }) }],
  };

  // Stale freshers_eligible: true contradicted by qualification text / employment type must NOT leak into /freshers
  const hiddenFiveYr = {
    ...baseValid,
    job_id: 'J_EXP5',
    slug: 'npc-technical-assistant-2026',
    job_title: 'Technical Assistant',
    experience_summary: 'See the role requirements above.',
    qualification_summary: 'Relevant bachelor degree with five years of qualifying paid experience after graduation.',
    eligibility_rules: [{ rule_group_json: JSON.stringify({ experience: { mandatory: false, freshers_eligible: true, min_experience_months: 0, post_qualification_only: true } }) }],
  };
  const retiredAdvisor = {
    ...baseValid,
    job_id: 'J_RET',
    slug: 'sbi-circle-advisor-2026',
    job_title: 'Circle Advisor',
    experience_summary: '',
    qualification_summary: 'Retired Army Major General or Brigadier with qualifying service.',
    eligibility_rules: [{ rule_group_json: JSON.stringify({ experience: { mandatory: false, freshers_eligible: true, min_experience_months: 0 } }) }],
  };
  const deputationPost = {
    ...baseValid,
    job_id: 'J_DEP',
    slug: 'ippb-deputation-2026',
    job_title: 'Assistant Manager',
    employment_type: 'Deputation',
    experience_summary: 'See the role requirements above.',
    qualification_summary: 'Deputation for eligible serving staff only.',
    eligibility_rules: [{ rule_group_json: JSON.stringify({ experience: { mandatory: false, freshers_eligible: true, min_experience_months: 0 } }) }],
  };
  const facultyVaryPost = {
    ...baseValid,
    job_id: 'J_FAC',
    slug: 'nit-faculty-2026',
    job_title: 'Faculty Recruitment',
    employment_type: 'Mixed',
    experience_summary: '',
    qualification_summary: 'PhD in relevant area. Experience and credit points vary by faculty grade.',
    eligibility_rules: [{ rule_group_json: JSON.stringify({ experience: { mandatory: false, freshers_eligible: true, min_experience_months: 0 } }) }],
  };

  const sample = [trueFresher, hiddenFiveYr, retiredAdvisor, deputationPost, facultyVaryPost];
  assert.deepEqual(filterJobsByCategory(sample, 'freshers', today).map((j) => j.job_id), ['J_FRESH']);
  assert.deepEqual(filterJobsByExperience(sample, 'freshers', today).map((j) => j.job_id), ['J_FRESH']);
});
