/**
 * GovtMatch by CEERAS - Edge-Cached Data Fetchers & Invalidators
 * Keeps Google Sheets reads off the hot path for sub-50ms responses.
 */

import { executeDbAction } from './database.js';
import { getEdgeCachedResponse, putEdgeCachedResponse, deleteEdgeCachedResponse } from './edgeCache.js';

export async function getCachedPublicJobs(env, requestUrl, waitUntil) {
  const key = new URL('/__edge_cache/data/public_jobs', requestUrl).toString();
  const cached = await getEdgeCachedResponse(key);
  if (cached) {
    try {
      return { data: await cached.json(), from_edge_cache: true };
    } catch {}
  }
  const res = await executeDbAction(env, 'listPublicJobs', {});
  await putEdgeCachedResponse(key, new Response(JSON.stringify(res.data || [])), 120, waitUntil);
  return { data: res.data || [], from_edge_cache: false };
}

export async function getCachedUserProfileBundle(env, requestUrl, actor, waitUntil) {
  const key = new URL(`/__edge_cache/data/profile/${encodeURIComponent(actor.user_id)}`, requestUrl).toString();
  const cached = await getEdgeCachedResponse(key);
  if (cached) {
    try {
      return await cached.json();
    } catch {}
  }
  const res = await executeDbAction(env, 'getUserFullProfile', {}, actor);
  await putEdgeCachedResponse(key, new Response(JSON.stringify(res.data)), 120, waitUntil);
  return res.data;
}

export async function getCachedDashboardSummary(env, requestUrl, actor, waitUntil) {
  const key = new URL(`/__edge_cache/data/dash/${encodeURIComponent(actor.user_id)}`, requestUrl).toString();
  const cached = await getEdgeCachedResponse(key);
  if (cached) {
    try {
      return await cached.json();
    } catch {}
  }
  const res = await executeDbAction(env, 'getDashboardSummary', {}, actor);
  await putEdgeCachedResponse(key, new Response(JSON.stringify(res.data)), 60, waitUntil);
  return res.data;
}

export async function invalidateUserEdgeCaches(requestUrl, userId) {
  if (!userId) return;
  await Promise.all([
    deleteEdgeCachedResponse(new URL(`/__edge_cache/data/profile/${encodeURIComponent(userId)}`, requestUrl).toString()),
    deleteEdgeCachedResponse(new URL(`/__edge_cache/data/dash/${encodeURIComponent(userId)}`, requestUrl).toString()),
  ]);
}

export async function invalidatePublicJobsEdgeCache(requestUrl, slug = '') {
  if (!requestUrl) return;
  const tasks = [
    deleteEdgeCachedResponse(new URL('/__edge_cache/data/public_jobs', requestUrl).toString()),
    deleteEdgeCachedResponse(new URL('/__edge_cache/api/config', requestUrl).toString()),
    deleteEdgeCachedResponse(new URL('/__edge_cache/api/jobs/updates', requestUrl).toString()),
    deleteEdgeCachedResponse(new URL('/__edge_cache/ssr/home', requestUrl).toString()),
    deleteEdgeCachedResponse(new URL('/__edge_cache/ssr/jobs', requestUrl).toString()),
    deleteEdgeCachedResponse(new URL('/__edge_cache/ssr/updates/index', requestUrl).toString()),
  ];
  if (slug) {
    tasks.push(deleteEdgeCachedResponse(new URL(`/__edge_cache/ssr/job/${encodeURIComponent(slug)}`, requestUrl).toString()));
    tasks.push(deleteEdgeCachedResponse(new URL(`/__edge_cache/api/jobs/${encodeURIComponent(slug)}`, requestUrl).toString()));
  }
  await Promise.all(tasks);
}
