import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createAppServer } from '../scripts/dev-server.mjs';

test('local sign-in uses the deployed content security policy', async () => {
  const server = createAppServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/login`);
    const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
    const expected = headers.match(/^[ \t]*Content-Security-Policy:[ \t]*(.+)$/mi)?.[1].trim();
    assert.equal(response.status, 200);
    assert.ok(expected);
    assert.equal(response.headers.get('content-security-policy'), expected);
    assert.match(expected, /https:\/\/\*\.clerk\.accounts\.dev/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
