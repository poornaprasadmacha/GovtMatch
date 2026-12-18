import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseClerkFrontendApi, verifyClerkJwt } from '../functions/_shared/clerkAuth.js';
import { isNeonConfigured } from '../functions/_shared/neonClient.js';
import { renderEmailTemplate } from '../functions/_shared/resendEmail.js';

function toBase64Url(input) {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input);
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

test('Clerk publishable key decodes Frontend API hostname accurately', () => {
  const fakeFapi = 'smiling-fox-42.clerk.accounts.dev$';
  const pk = `pk_test_${Buffer.from(fakeFapi, 'utf8').toString('base64')}`;
  assert.equal(parseClerkFrontendApi(pk), 'smiling-fox-42.clerk.accounts.dev');
  assert.equal(parseClerkFrontendApi('invalid_key'), '');
});

test('Clerk RS256 JWT verification validates signature against remote JWKS and rejects tampering', async (t) => {
  // Generate ephemeral RSA-2048 keypair in test using Web Crypto API
  const keyPair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  publicJwk.kid = 'test-key-1';
  publicJwk.use = 'sig';
  publicJwk.alg = 'RS256';

  const now = Math.floor(Date.now() / 1000);
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key-1' }));
  const payloadB64 = toBase64Url(JSON.stringify({
    sub: 'user_2abc123',
    iss: 'https://clerk.example.test',
    exp: now + 300,
    nbf: now - 10,
  }));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, new TextEncoder().encode(signingInput));
  const validJwt = `${signingInput}.${toBase64Url(sigBuf)}`;

  // Intercept JWKS fetch cleanly for this test
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/.well-known/jwks.json')) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return origFetch(url);
  };
  t.after(() => { globalThis.fetch = origFetch; });

  const env = { CLERK_FRONTEND_API: 'clerk.example.test' };
  const verified = await verifyClerkJwt(validJwt, env);
  assert.equal(verified.sub, 'user_2abc123');

  // Tampered payload rejected
  const tamperedPayload = toBase64Url(JSON.stringify({ sub: 'user_hacker', iss: 'https://clerk.example.test', exp: now + 300 }));
  await assert.rejects(() => verifyClerkJwt(`${headerB64}.${tamperedPayload}.${toBase64Url(sigBuf)}`, env), /signature/i);
});

test('Neon configuration validation and Resend branded email template formatting', () => {
  assert.equal(isNeonConfigured({ DATABASE_URL: 'postgres://u:p@ep-abc-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require' }), true);
  assert.equal(isNeonConfigured({ DATABASE_URL: 'postgres://user:password@YOUR_NEON_HOST/neondb' }), false);
  assert.equal(isNeonConfigured({}), false);

  const tpl = renderEmailTemplate({
    emailType: 'PAYMENT_CONFIRMATION',
    user: { full_name: 'Aarav Sharma' },
    appUrl: 'https://govtmatch.ceeras.in',
  });
  assert.equal(tpl.subject, 'Your GovtMatch Premium is active');
  assert.match(tpl.html, /₹49/);
  assert.match(tpl.html, /#027F81/);
  assert.ok(!/box-shadow/i.test(tpl.html));
  assert.ok(!/by CEERAS/i.test(tpl.html));

  const keyUpdate = renderEmailTemplate({
    emailType: 'EXAM_ANSWER_KEY_UPDATE', user: { full_name: 'Candidate' }, appUrl: 'https://govtmatch.ceeras.in',
    jobs: [{ exam_name: 'CIL MT', key_status: 'FINAL', version_label: 'v2' }],
  });
  assert.match(keyUpdate.html, /href="https:\/\/govtmatch\.ceeras\.in\/marks-calculator\/"/);
  assert.doesNotMatch(keyUpdate.html, /undefined/);
});
