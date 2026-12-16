import { jsonResponse } from '../../_shared/security.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';
import { getEdgeCachedResponse, putEdgeCachedResponse } from '../../_shared/edgeCache.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const cacheKey = new URL('/__edge_cache/api/jobs/updates', request.url).toString();
  const cached = await getEdgeCachedResponse(cacheKey);
  if (cached) return cached;

  try {
    const res = await callAppsScript(env, 'listUpdates', {});
    const resp = jsonResponse({ data: res.data || [] }, 200, { 'Cache-Control': 'public, max-age=120, stale-while-revalidate=240' });
    await putEdgeCachedResponse(cacheKey, resp, 120, waitUntil);
    return resp;
  } catch (err) {
    return jsonResponse({ error: err.code || 'BACKEND_ERROR', message: err.message }, err.status || 503);
  }
}
