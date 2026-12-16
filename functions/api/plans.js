import { jsonResponse } from '../_shared/security.js';
import { callAppsScript } from '../_shared/appsScriptClient.js';
import { getEdgeCachedResponse, putEdgeCachedResponse } from '../_shared/edgeCache.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const cacheKey = new URL('/__edge_cache/api/plans', request.url).toString();
  const cached = await getEdgeCachedResponse(cacheKey);
  if (cached) return cached;

  const res = await callAppsScript(env, 'listPlans', {});
  const resp = jsonResponse({ data: res.data || [] }, 200, { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=600' });
  await putEdgeCachedResponse(cacheKey, resp, 300, waitUntil);
  return resp;
}
