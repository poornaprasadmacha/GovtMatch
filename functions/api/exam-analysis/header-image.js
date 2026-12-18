import { jsonResponse } from '../../_shared/security.js';
import { allowExamRequest } from '../../_shared/examAnalyzer/rateLimit.js';
import { isDigiAlmImageUrl } from '../../../public/assets/js/response-sheet-providers.js';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const fail = (error, message, status) => jsonResponse({ error, message }, status, PRIVATE_HEADERS);

async function readLimitedBytes(message, limit) {
  if (Number(message.headers.get('content-length') || 0) > limit || !message.body) return null;
  const reader = message.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

function allowedUrl(value) {
  const url = new URL(value);
  if (!isDigiAlmImageUrl(url)) throw new Error('Unsupported image URL.');
  url.pathname = url.pathname.replace(/\/{2,}/g, '/');
  url.hash = '';
  return url;
}

export async function onRequestPost({ request, env }) {
  if (!String(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
    return fail('CONTENT_TYPE', 'Send a JSON request.', 415);
  }
  const origin = request.headers.get('origin');
  try {
    if (origin && new URL(origin).origin !== new URL(request.url).origin) throw new Error();
  } catch { return fail('CROSS_ORIGIN', 'This request is not allowed.', 403); }
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!await allowExamRequest(env, 'header-image', ip, 30, 60000)) {
    return fail('RATE_LIMITED', 'Please wait a minute and try again.', 429);
  }
  let url;
  try {
    const bytes = await readLimitedBytes(request, 8192);
    if (!bytes) return fail('REQUEST_TOO_LARGE', 'The request is too large.', 413);
    const body = JSON.parse(new TextDecoder().decode(bytes));
    url = allowedUrl(body.image_url);
  } catch { return fail('URL_NOT_ALLOWED', 'This exam header image is not supported.', 400); }
  for (let redirect = 0; redirect < 4; redirect++) {
    let response;
    try {
      response = await fetch(url.toString(), {
        redirect: 'manual', signal: AbortSignal.timeout(10000),
        headers: { Accept: 'image/png,image/jpeg,image/webp,image/gif', 'User-Agent': 'Mozilla/5.0 GovtMatch/1.0' },
      });
    } catch { return fail('FETCH_FAILED', 'The exam header could not be reached.', 502); }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      try {
        const location = response.headers.get('location');
        if (!location) throw new Error();
        url = allowedUrl(new URL(location, url).toString());
      } catch { return fail('REDIRECT_NOT_ALLOWED', 'The image redirected to an unsupported URL.', 403); }
      continue;
    }
    const type = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!response.ok || !IMAGE_TYPES.has(type)) {
      await response.body?.cancel();
      return fail('IMAGE_UNAVAILABLE', 'The exam header is unavailable.', 502);
    }
    try {
      const bytes = await readLimitedBytes(response, MAX_IMAGE_BYTES);
      if (!bytes?.length) return fail('IMAGE_TOO_LARGE', 'The exam header is unavailable or too large.', 502);
      return new Response(bytes, { headers: {
        ...PRIVATE_HEADERS, 'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
      } });
    } catch { return fail('FETCH_FAILED', 'The exam header could not be read.', 502); }
  }
  return fail('REDIRECT_LIMIT', 'The exam header redirected too many times.', 502);
}
