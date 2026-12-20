import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  sanitizeSpreadsheetCell,
  verifyCsrf,
  checkRateLimit,
  hmacSha256Hex,
} from '../functions/_shared/security.js';
import { onRequestPost as saveJobHandler } from '../functions/api/saved.js';
import { signSessionToken } from '../functions/_shared/security.js';

test('spreadsheet formula injection protection neutralizes leading formula characters', () => {
  assert.equal(sanitizeSpreadsheetCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
  assert.equal(sanitizeSpreadsheetCell('+1+1'), "'+1+1");
  assert.equal(sanitizeSpreadsheetCell('-2+3'), "'-2+3");
  assert.equal(sanitizeSpreadsheetCell('@SUM(A1:A5)'), "'@SUM(A1:A5)");
  assert.equal(sanitizeSpreadsheetCell('\t=1'), "'\t=1");
  assert.equal(sanitizeSpreadsheetCell('Normal text 123'), 'Normal text 123');
});

test('CSRF rejects state-changing POST without matching token or wrong origin', async () => {
  const secret = 'sec1';
  const token = await signSessionToken({ user_id: 'U1', exp: Date.now() + 60000 }, secret);

  const missingCsrf = new Request('https://govtmatch.ceeras.in/api/saved', {
    method: 'POST',
    headers: { Cookie: `gm_session=${token}; gm_csrf=abc` },
    body: JSON.stringify({ job_id: 'J1' }),
  });
  const res1 = await saveJobHandler({
    request: missingCsrf,
    env: { APP_URL: 'https://govtmatch.ceeras.in', SESSION_SIGNING_SECRET: secret },
  });
  assert.equal(res1.status, 403);

  const badOrigin = verifyCsrf(
    new Request('https://govtmatch.ceeras.in/api/saved', {
      method: 'POST',
      headers: { Origin: 'https://evil.example', Cookie: 'gm_csrf=abc', 'X-CSRF-Token': 'abc' },
    }),
    { APP_URL: 'https://govtmatch.ceeras.in' }
  );
  assert.equal(badOrigin.ok, false);
});

test('rate limiter blocks excess requests', () => {
  const key = 'test-rl-' + Date.now();
  assert.equal(checkRateLimit(key, 3, 60000).allowed, true);
  assert.equal(checkRateLimit(key, 3, 60000).allowed, true);
  assert.equal(checkRateLimit(key, 3, 60000).allowed, true);
  assert.equal(checkRateLimit(key, 3, 60000).allowed, false);
});

test('signed request canonical payload produces deterministic HMAC', async () => {
  const sig = await hmacSha256Hex('shared-secret', '1700000000000.nonce-1.health.{}');
  assert.equal(sig.length, 64);
});

test('strict design, branding & CSP compliance: zero shadows, zero emojis, zero inline executable scripts', () => {
  const root = path.resolve('.');
  const scanDirs = ['public', 'templates'];
  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

  function scanDir(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) scanDir(full);
      else if (/\.(html|css|js|svg)$/i.test(ent.name)) {
        const content = fs.readFileSync(full, 'utf8');
        assert.equal(/box-shadow\s*:/i.test(content), false, `Found box-shadow in ${full}`);
        assert.equal(/text-shadow\s*:/i.test(content), false, `Found text-shadow in ${full}`);
        assert.equal(/feDropShadow/i.test(content), false, `Found feDropShadow in ${full}`);
        assert.equal(emojiRegex.test(content), false, `Found emoji character in ${full}`);
        if (dir.startsWith(path.join(root, 'templates'))) {
          assert.equal(/CEERAS/i.test(content), false, `Found CEERAS branding in email template ${full}`);
        }
        if (dir.startsWith(path.join(root, 'public')) && /\.html$/i.test(ent.name)) {
          // Executable scripts must load from disk; inert JSON-LD data blocks are allowed for structured metadata.
          const scriptTags = content.match(/<script\b[^>]*>/gi) || [];
          for (const tag of scriptTags) {
            const isJsonLd = /\btype\s*=\s*(["'])application\/ld\+json\1/i.test(tag);
            assert.equal(/\bsrc\s*=/i.test(tag) || isJsonLd, true, `Found inline executable <script> in ${full}: ${tag}`);
            const srcMatch = /\bsrc\s*=\s*"([^"]+)"/i.exec(tag);
            if (srcMatch && srcMatch[1].startsWith('/')) {
              const cleanSrc = srcMatch[1].split('?')[0].split('#')[0];
              const targetPath = path.join(root, 'public', cleanSrc.slice(1));
              assert.equal(fs.existsSync(targetPath), true, `Missing referenced script ${srcMatch[1]} in ${full}`);
            }
          }
        }
      }
    }
  }
  scanDirs.forEach((d) => scanDir(path.join(root, d)));
});
