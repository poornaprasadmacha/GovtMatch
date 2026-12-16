import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createAppServer } from '../scripts/dev-server.mjs';
import { signSessionToken, sha256Hex, hmacSha256Hex } from '../functions/_shared/security.js';

test('Production API integration with signed Apps Script backend', async (t) => {
  const sharedSecret = 'test-apps-script-secret';
  const sessionSecret = 'test-session-secret';
  const savedSet = new Set();

  // Mock Google Apps Script endpoint verifying HMAC signature & timestamp
  const mockGas = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const envelope = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const canonical = `${envelope.timestamp}.${envelope.nonce}.${envelope.action}.${JSON.stringify(envelope.payload || {})}`;
    const expectedSig = await hmacSha256Hex(sharedSecret, canonical);
    if (envelope.signature !== expectedSig) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'UNAUTHORIZED', message: 'Invalid HMAC' }));
      return;
    }

    let data = null;
    if (envelope.action === 'getPublicStats') {
      data = { published_jobs: 1, closing_soon: 0, central_jobs: 1, state_jobs: 0, psu_jobs: 0 };
    } else if (envelope.action === 'listPublicJobs') {
      data = [{
        job_id: 'JOB_101',
        organisation_name: 'Union Public Service Commission',
        organisation_abbr: 'UPSC',
        job_title: 'Technical Officer',
        recruitment_category: 'Central Government',
        recruitment_scope: 'CENTRAL',
        employment_type: 'Permanent',
        locations_json: '["All India"]',
        total_vacancies: 25,
        minimum_age: 21,
        maximum_age: 30,
        age_cutoff_date: '2026-08-01',
        qualification_summary: 'B.E./B.Tech in Computer Science',
        experience_summary: 'Fresher eligible',
        publication_status: 'PUBLISHED',
        eligibility_rules: [{ mandatory: true, rule_group_json: { education: { type: 'QUALIFICATION', degrees: ['B.Tech'], specialisations: ['Computer Science and Engineering'] } } }],
        age_relaxations: [],
      }];
    } else if (envelope.action === 'validateSession') {
      data = { valid: true, user: { user_id: 'USR_1', email: 'aspirant@example.in', full_name: 'Test User', role: 'PREMIUM', onboarding_completed: true }, is_premium: true, admin_role: null };
    } else if (envelope.action === 'getDashboardSummary') {
      data = {
        profileBundle: { user: { user_id: 'USR_1', full_name: 'Test User' }, profile: { date_of_birth: '2000-01-01', central_category: 'UR', nationality: 'Indian' }, qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', completion_status: 'Completed' }], experience: [], certifications: [], subscription: { status: 'ACTIVE', is_active: true } },
        jobs: [{ job_id: 'JOB_101', minimum_age: 21, maximum_age: 30, age_cutoff_date: '2026-08-01', recruitment_scope: 'CENTRAL', eligibility_rules: [{ mandatory: true, rule_group_json: { education: { type: 'QUALIFICATION', degrees: ['B.Tech'], specialisations: ['Computer Science and Engineering'] } } }], age_relaxations: [] }],
        savedJobs: [],
        applications: [],
        updates: [],
      };
    } else if (envelope.action === 'saveJob') {
      savedSet.add(envelope.payload.job_id);
      data = { saved_id: 'SAV_1', job_id: envelope.payload.job_id };
    } else if (envelope.action === 'unsaveJob') {
      savedSet.delete(envelope.payload.job_id);
      data = { removed: true };
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data }));
  });

  await new Promise((r) => mockGas.listen(0, r));
  const gasUrl = `http://127.0.0.1:${mockGas.address().port}/exec`;

  const server = createAppServer({
    DEMO_MODE: 'false',
    APPS_SCRIPT_URL: gasUrl,
    APPS_SCRIPT_SHARED_SECRET: sharedSecret,
    SESSION_SIGNING_SECRET: sessionSecret,
  });
  await new Promise((r) => server.listen(0, r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.close(); mockGas.close(); });

  // 1. Config & Public Jobs
  const cfgRes = await fetch(`${baseUrl}/api/config`);
  assert.equal(cfgRes.status, 200);
  const cfg = await cfgRes.json();
  assert.equal(cfg.data.masters.locations.length, 36);
  assert.equal(cfg.data.demo_mode, false);

  const jobsRes = await fetch(`${baseUrl}/api/jobs?scope=CENTRAL`);
  assert.equal(jobsRes.status, 200);
  const jobsJson = await jobsRes.json();
  assert.equal(jobsJson.data.items.length, 1);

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
  assert.equal(savedSet.has('JOB_101'), true);

  const unsaveRes = await fetch(`${baseUrl}/api/saved/JOB_101`, {
    method: 'DELETE',
    headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
  });
  assert.equal(unsaveRes.status, 200);
  assert.equal(savedSet.has('JOB_101'), false);

  // 3. Sitemap XML
  const smRes = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(smRes.status, 200);
  const smText = await smRes.text();
  assert.ok(smText.includes('<urlset'));
});

test('Production mode with unconfigured backend returns 503 cleanly and blocks demo login', async (t) => {
  const server = createAppServer({ DEMO_MODE: 'false', APPS_SCRIPT_URL: '', APPS_SCRIPT_SHARED_SECRET: '' });
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => server.close());

  const demoAttempt = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
  assert.equal(demoAttempt.status, 403);

  const jobsAttempt = await fetch(`${baseUrl}/api/jobs`);
  assert.equal(jobsAttempt.status, 503);
});
