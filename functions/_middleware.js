import { jsonResponse } from './_shared/security.js';

/**
 * Cloudflare Pages Functions Global Error Boundary Middleware.
 * Ensures unhandled backend errors always return clean JSON instead of Cloudflare Error 1101 HTML.
 */
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const path = url.pathname;
  // Build artefacts are only served through the canonical publication checks.
  let decoded;
  try { decoded=decodeURIComponent(path); } catch { return new Response('Bad request',{status:400}); }
  if (/(?:^|\/)_snapshots(?:\/|$)/i.test(decoded)) {
    return new Response('Not found',{status:404,headers:{'X-Robots-Tag':'noindex','Cache-Control':'no-store'}});
  }
  const publicApi = context.request.method === 'GET' && !url.search &&
    ['/api/config', '/api/jobs', '/api/jobs/updates', '/api/plans'].includes(path);
  const privatePage = /^\/(?:admin|dashboard|eligible-jobs|onboarding|profile|saved-jobs|applications|calendar|preferences|membership|payments|payment-success|payment-failed|my-exam-scores|login|signup)(?:\/|\.html$|$)/i.test(path) ||
    (path.startsWith('/api/') && !publicApi);
  let response;
  try {
    response = await context.next();
  } catch (err) {
    const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 500;
    response = jsonResponse(
      {
        error: err?.code || 'INTERNAL_ERROR',
        message: status >= 500 ? 'An unexpected server error occurred.' : err?.message || 'Request failed.',
      },
      status
    );
  }
  if (publicApi) {
    const apiResponse = new Response(response.body, response);
    apiResponse.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return apiResponse;
  }
  if (!privatePage) return response;
  const protectedResponse = new Response(response.body, response);
  protectedResponse.headers.set('Cache-Control', 'private, no-store');
  protectedResponse.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return protectedResponse;
}
