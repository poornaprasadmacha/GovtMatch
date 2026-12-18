import { jsonResponse } from '../../_shared/security.js';
import { allowExamRequest } from '../../_shared/examAnalyzer/rateLimit.js';
import { validateResponseSheetUrl } from '../../_shared/examAnalyzer/secureFetch.js';

const MAX_BYTES = 3 * 1024 * 1024;
const allowlist = { allowedHostnames: ['cdn.digialm.com'], allowedUrlPrefixes: ['/per/', '//per/'] };

export function onRequestGet() {
  return jsonResponse({ data: { version: 'preview-stream-3', database_required: false } });
}

export async function onRequestPost({ request, env }) {
  if (!String(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) return jsonResponse({ error: 'CONTENT_TYPE', message: 'Send a JSON request.' }, 415);
  if (Number(request.headers.get('content-length') || 0) > 8192) return jsonResponse({ error: 'REQUEST_TOO_LARGE', message: 'The request is too large.' }, 413);
  const origin = request.headers.get('Origin');
  try {
    if (origin && new URL(origin).origin !== new URL(request.url).origin) return jsonResponse({ error: 'CROSS_ORIGIN', message: 'This request is not allowed.' }, 403);
  } catch { return jsonResponse({ error: 'CROSS_ORIGIN', message: 'This request is not allowed.' }, 403); }
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!await allowExamRequest(env, 'sheet-preview', ip, 12, 60000)) return jsonResponse({ error: 'RATE_LIMITED', message: 'Please wait a minute and try again.' }, 429);
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'BAD_REQUEST', message: 'Send valid JSON.' }, 400); }
  let url;
  try {
    url = validateResponseSheetUrl(body.response_sheet_url, allowlist);
    if (!/^\/+per\/g\d+\/pub\/\d+\/touchstone\/AssessmentQPHTMLMode1\//i.test(url.pathname)) throw new Error('Unsupported path.');
  } catch { return jsonResponse({ error: 'URL_NOT_ALLOWED', message: 'Enter a public DigiAlm response sheet link.' }, 400); }
  url.pathname = url.pathname.replace(/\/{2,}/g, '/');
  for (let redirect = 0; redirect < 4; redirect++) {
    let response;
    try {
      response = await fetch(url.toString(), { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 GovtMatch/1.0' } });
    } catch { return jsonResponse({ error: 'FETCH_FAILED', message: 'DigiAlm could not be reached. Try again or choose a downloaded HTML sheet.' }, 502); }
    if (new URL(request.url).searchParams.get('diagnostic') === '1') {
      return jsonResponse({ data: { version: 'preview-stream-3', upstream_status: response.status, content_type: response.headers.get('content-type') } });
    }
    if ([301,302,303,307,308].includes(response.status)) {
      try {
        url = validateResponseSheetUrl(new URL(response.headers.get('location'), url).toString(), allowlist);
        if (!/^\/+per\/g\d+\/pub\/\d+\/touchstone\/AssessmentQPHTMLMode1\//i.test(url.pathname)) throw new Error();
      } catch { return jsonResponse({ error: 'REDIRECT_NOT_ALLOWED', message: 'DigiAlm redirected to an unsupported link.' }, 403); }
      continue;
    }
    if (!response.ok || !response.body) return jsonResponse({ error: 'SHEET_UNAVAILABLE', message: 'DigiAlm could not provide this sheet. Try a downloaded HTML file.' }, 502);
    if (!String(response.headers.get('content-type') || '').toLowerCase().includes('text/html')) return jsonResponse({ error: 'INVALID_CONTENT_TYPE', message: 'DigiAlm did not return an HTML sheet.' }, 415);
    if (Number(response.headers.get('content-length') || 0) > MAX_BYTES) return jsonResponse({ error: 'SHEET_TOO_LARGE', message: 'The sheet exceeds 3 MB.' }, 413);
    // Pass the upstream stream directly through the runtime. Processing each chunk
    // in JavaScript consumes the Free plan's CPU budget on larger sheets.
    return new Response(response.body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' } });
  }
  return jsonResponse({ error: 'REDIRECT_LIMIT', message: 'DigiAlm redirected too many times.' }, 400);
}
