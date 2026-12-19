/**
 * GovtMatch by CEERAS - Cloudflare Edge Cache Helper (caches.default)
 * Safely no-ops in Node.js local tests where globalThis.caches is undefined.
 */

export async function getEdgeCachedResponse(cacheKeyUrl) {
  if (typeof caches === 'undefined' || !caches.default) return null;
  try {
    const req = new Request(cacheKeyUrl, { method: 'GET' });
    return await caches.default.match(req);
  } catch {
    return null;
  }
}

export async function putEdgeCachedResponse(cacheKeyUrl, response, ttlSeconds = 120, waitUntilFn = null) {
  if (typeof caches === 'undefined' || !caches.default) return;
  if (response.status !== 200 || /(?:private|no-store)/i.test(response.headers.get('Cache-Control') || '') ||
      response.headers.has('Set-Cookie')) return;
  try {
    const req = new Request(cacheKeyUrl, { method: 'GET' });
    const headers = new Headers(response.headers);
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json; charset=utf-8');
    headers.set('Cache-Control', `public, max-age=${ttlSeconds}, stale-while-revalidate=${ttlSeconds * 2}`);
    const cloned = new Response(response.clone().body, {
      status: response.status,
      headers,
    });
    const op = caches.default.put(req, cloned);
    if (typeof waitUntilFn === 'function') waitUntilFn(op);
    else await op;
  } catch {}
}

export async function deleteEdgeCachedResponse(cacheKeyUrl) {
  if (typeof caches === 'undefined' || !caches.default) return;
  try {
    await caches.default.delete(new Request(cacheKeyUrl, { method: 'GET' }));
  } catch {}
}
