import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lintCanonicalJob, buildExpiryManifest } from '../scripts/build-jobs.mjs';
import { applyExactIstExpiry, isJobExpired } from '../functions/_shared/jobExpiryRewriter.js';
import {
  buildPersonalizedMatchSummary,
  renderMatchedJobEmailHtml,
  buildMatchedWebPushPayload,
} from '../functions/_shared/personalizedAlerts.js';

test('build-jobs linter passes ICAR JSON, blocks false fresher on retired notice, and builds IST manifest', () => {
  const icar = JSON.parse(fs.readFileSync(path.resolve('content/jobs/icar-asrb-t3-t4-2026.json'), 'utf8'));
  assert.deepEqual(lintCanonicalJob(icar), []);

  const badRetired = {
    job_id: 'esic-retired-test',
    post_title: 'Junior Engineer (Retired)',
    organization_name: 'ESIC',
    apply_last_date: '2027-01-20T17:00:00+05:30',
    posts: [{ post_name: 'JE Civil', experience_required_years: 0 }],
  };
  const errs = lintCanonicalJob(badRetired);
  assert.ok(errs.length >= 1);
  assert.match(errs[0], /FRESHERS_ELIGIBLE/);

  const manifest = buildExpiryManifest([icar]);
  const entry = manifest['/jobs/icar-asrb-t3-t4-2026'];
  assert.ok(entry);
  assert.equal(entry.closes_at_utc_ms, Date.parse('2027-01-06T23:59:00+05:30'));
});

test('jobExpiryRewriter preserves open pages and strips JobPosting + sets noindex at exact IST cut-off', async () => {
  const sampleHtml = `<!DOCTYPE html><html><head>
    <meta name="robots" content="index, follow">
    <script type="application/ld+json">{"@type":"JobPosting","title":"Sample"}</script>
  </head><body><span class="status-badge status-badge--open"><span>Open</span></span></body></html>`;
  const entry = { closes_at_utc_ms: Date.parse('2027-01-06T23:59:00+05:30'), status: 'Open' };

  assert.equal(isJobExpired(entry, entry.closes_at_utc_ms - 1000), false);
  const openRes = await applyExactIstExpiry(
    new Response(sampleHtml, { status: 200, headers: { 'Content-Type': 'text/html' } }),
    entry,
    entry.closes_at_utc_ms - 1000
  );
  const openText = await openRes.text();
  assert.ok(openText.includes('application/ld+json'));
  assert.equal(openRes.headers.get('X-Robots-Tag'), null);

  assert.equal(isJobExpired(entry, entry.closes_at_utc_ms), true);
  const closedRes = await applyExactIstExpiry(
    new Response(sampleHtml, { status: 200, headers: { 'Content-Type': 'text/html' } }),
    entry,
    entry.closes_at_utc_ms
  );
  const closedText = await closedRes.text();
  assert.equal(closedRes.headers.get('X-Robots-Tag'), 'noindex, follow');
  assert.equal(closedText.includes('application/ld+json'), false);
  assert.ok(closedText.includes('content="noindex, follow"'));
  assert.ok(closedText.includes('Closed'));
});

test('personalizedAlerts filters ICAR streams to B.Tech Computer Engineering OBC-NCL match only', () => {
  const icarJob = {
    job_id: 'JOB_FJA_d17f5e89fc3e',
    slug: 'icar-asrb-t3-t4-2026',
    recruitment_scope: 'CENTRAL',
    organisation_name: 'Agricultural Scientists Recruitment Board',
    job_title: 'Technical Assistant (T-3) and Senior Technical Assistant (T-4)',
    total_vacancies: 1393,
    minimum_age: 21,
    maximum_age: 30,
    age_cutoff_date: '2026-12-17',
    application_end_date: '2027-01-06',
    application_end_time: '23:59',
    application_url: 'https://asrb.gov.in/',
    notification_pdf_url: 'https://asrb.gov.in/notice.pdf',
    application_fee_json: JSON.stringify({ general: 300, obc: 150, ews: 150, sc: 0, st: 0 }),
    category_vacancies_json: JSON.stringify({
      streams: [
        {
          name: 'Information Technology (T-3 & T-4)',
          seats: 181,
          categories: { UR: 95, OBC_NCL: 41, SC: 18, ST: 11, EWS: 16 },
          routes: [{ name: 'IT', degrees: ['B.Tech', 'B.E.', 'BCA', 'B.Sc'], branches: ['Computer Science and Engineering', 'Information Technology'] }],
        },
        {
          name: 'Field Farm & Lab Technician (Agriculture)',
          seats: 772,
          routes: [{ name: 'Agriculture', degrees: ['B.Sc'], branches: ['Agriculture'] }],
        },
      ],
    }),
    eligibility_rules: [{ rule_group_json: JSON.stringify({ education: { use_streams: true }, experience: { min_experience_months: 0, freshers_eligible: true } }) }],
    age_relaxations: [{ category: 'OBC_NCL', applicable_category: 'OBC_NCL', relaxation_years: 3 }],
  };

  const candidate = {
    profile: { user_id: 'USR_TEST', date_of_birth: '2003-07-07', central_category: 'OBC', obc_ncl_status: 'YES' },
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Engineering', percentage: 80.5, completion_status: 'Completed', completion_date: '2025-05-01' }],
    experience: [],
    certifications: [],
  };

  const summary = buildPersonalizedMatchSummary(candidate, icarJob);
  assert.ok(summary);
  assert.equal(summary.matched_post_name, 'Information Technology (T-3 & T-4)');
  assert.equal(summary.fee_label, 'Rs. 150');
  assert.match(summary.category_vacancies, /OBC-NCL: 41/);
  assert.match(summary.age_limit_label, /33 years/);

  const html = renderMatchedJobEmailHtml(summary);
  assert.ok(Buffer.byteLength(html, 'utf8') < 25000);
  assert.ok(html.includes('Information Technology (T-3 &amp; T-4)'));
  assert.equal(html.includes('Agriculture'), false);
  assert.ok(html.includes('Read Post'));
  assert.ok(html.includes('Apply Online'));
  assert.ok(html.includes('Official Notification PDF'));

  const push = buildMatchedWebPushPayload(summary);
  assert.ok(Buffer.byteLength(JSON.stringify(push), 'utf8') < 3993);
  assert.equal(push.actions.length, 2);

  // Ineligible candidate gets null (no alert spam)
  const ineligible = buildPersonalizedMatchSummary({
    profile: { user_id: 'USR_2', date_of_birth: '2003-07-07', central_category: 'UR' },
    qualifications: [{ degree_name: 'B.Com', specialisation: 'Accounting', percentage: 70, completion_status: 'Completed', completion_date: '2025-05-01' }],
  }, icarJob);
  assert.equal(ineligible, null);
});
