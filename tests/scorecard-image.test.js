import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/exam-analysis/header-image.js';
import { getScorecardDetails } from '../public/assets/js/cbt-scorecard-image.js';
import { isDigiAlmImageUrl } from '../public/assets/js/response-sheet-providers.js';

const imageUrl = 'https://cdn.digialm.com/per/g01/pub/123/banner.png';
let requestNumber = 0;
function request(image_url = imageUrl, origin = 'https://govtmatch.test') {
  return new Request('https://govtmatch.test/api/exam-analysis/header-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': 'test-' + (++requestNumber) },
    body: JSON.stringify({ image_url }),
  });
}

test('scorecard details retain available sheet fields and the selected category', () => {
  const details = getScorecardDetails({
    candidate_name: 'Test Candidate', roll_number: '00123', participant_id: '456',
    center: 'Test Centre', exam_date: '12/01/2026', exam_time: '09:00 - 11:00',
    category: 'UR', gender: 'Female', state: 'Karnataka',
  }, 'OBC-NCL');
  const fields = Object.fromEntries(details);
  assert.equal(fields['Candidate name'], 'Test Candidate');
  assert.equal(fields['Roll number'], '00123');
  assert.equal(fields['Participant ID'], '456');
  assert.equal(fields['Exam center'], 'Test Centre');
  assert.equal(fields.Category, 'OBC-NCL');
  assert.equal(fields['State / UT'], 'Karnataka');
  assert.equal('Registration number' in fields, false);
  assert.deepEqual(getScorecardDetails({ category: 'SC' }), [['Category', 'SC']]);
});

test('header image URLs are restricted to the trusted HTTPS hosts and path', () => {
  assert.equal(isDigiAlmImageUrl(new URL(imageUrl)), true);
  assert.equal(isDigiAlmImageUrl(new URL('https://www.digialm.com/EForms/images/onlineAppForm/form1258/banner.jpg')), true);
  for (const value of [
    'http://cdn.digialm.com/per/g01/pub/123/banner.png',
    'https://cdn.digialm.com.evil.test/per/g01/pub/123/banner.png',
    'https://user@cdn.digialm.com/per/g01/pub/123/banner.png',
    'https://cdn.digialm.com:8443/per/g01/pub/123/banner.png',
    'https://cdn.digialm.com/private/banner.png',
    'https://www.digialm.com/EForms/images/onlineAppForm/form1258/other.jpg',
    'https://www.digialm.com/EForms/images/onlineAppForm/form1258/banner.jpg?target=other',
  ]) assert.equal(isDigiAlmImageUrl(new URL(value)), false, value);
});

test('header proxy validates origin, redirects and content before returning an image', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      calls++;
      assert.equal(options.redirect, 'manual');
      if (calls === 1) {
        assert.equal(url, imageUrl);
        return new Response(null, { status: 302, headers: { location: '/per/g01/pub/123/other.png' } });
      }
      assert.equal(url, 'https://cdn.digialm.com/per/g01/pub/123/other.png');
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/png' } });
    };
    let response = await onRequestPost({ request: request(), env: {} });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/png');
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1, 2, 3]);
    assert.equal(calls, 2);

    response = await onRequestPost({ request: request(imageUrl, 'https://evil.test'), env: {} });
    assert.equal(response.status, 403);
    response = await onRequestPost({ request: request('https://evil.test/banner.png'), env: {} });
    assert.equal(response.status, 400);
    assert.equal(calls, 2);

    globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: 'https://evil.test/image.png' } });
    response = await onRequestPost({ request: request(), env: {} });
    assert.equal(response.status, 403);
    globalThis.fetch = async () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } });
    response = await onRequestPost({ request: request(), env: {} });
    assert.equal(response.status, 502);
    globalThis.fetch = async () => new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'image/png' } });
    response = await onRequestPost({ request: request(), env: {} });
    assert.equal(response.status, 502);
  } finally { globalThis.fetch = originalFetch; }
});
