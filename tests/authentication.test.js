import test from 'node:test';
import assert from 'node:assert/strict';
import { signSessionToken, verifySessionToken } from '../functions/_shared/security.js';
import { onRequestPost as demoLoginHandler } from '../functions/api/auth/demo.js';
import { onRequestGet as dashboardHandler } from '../functions/api/dashboard.js';
import { onRequestGet as adminDashHandler } from '../functions/api/admin/dashboard.js';

test('session token signing, verification, expiry, and tampering', async () => {
  const secret = 'session-secret-xyz';
  const token = await signSessionToken({ user_id: 'U1', role: 'USER', exp: Date.now() + 10000 }, secret);
  const decoded = await verifySessionToken(token, secret);
  assert.equal(decoded.user_id, 'U1');

  // Tampered payload
  const parts = token.split('.');
  const tampered = parts[0] + 'a.' + parts[1];
  assert.equal(await verifySessionToken(tampered, secret), null);

  // Expired
  const expired = await signSessionToken({ user_id: 'U1', exp: Date.now() - 1000 }, secret);
  assert.equal(await verifySessionToken(expired, secret), null);
});

test('production mode blocks demo login (403)', async () => {
  const req = new Request('https://govtmatch.ceeras.in/api/auth/demo', { method: 'POST' });
  const res = await demoLoginHandler({ request: req, env: { DEMO_MODE: 'false' } });
  assert.equal(res.status, 403);
});

test('unauthenticated user is rejected from dashboard (401)', async () => {
  const req = new Request('http://localhost:8788/api/dashboard');
  const res = await dashboardHandler({ request: req, env: { DEMO_MODE: 'false' } });
  assert.equal(res.status, 401);
});

test('non-admin user is rejected from admin dashboard (403)', async () => {
  const secret = 'test-sec';
  const token = await signSessionToken({ user_id: 'U1', email: 'u@test.in', role: 'PREMIUM', admin_role: null, exp: Date.now() + 60000 }, secret);
  const req = new Request('http://localhost:8788/api/admin/dashboard', {
    headers: { Cookie: `gm_session=${token}` },
  });
  const res = await adminDashHandler({ request: req, env: { SESSION_SIGNING_SECRET: secret, DEMO_MODE: 'false' } });
  assert.equal(res.status, 403);
});
