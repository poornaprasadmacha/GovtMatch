/**
 * GovtMatch — Shared Edge SSR Route Helpers (Canonical Redirects, Caching & Safe DB Loading)
 */

import { isDatabaseConfigured, executeDbAction } from './database.js';
import { getCachedPublicJobs } from './dataCache.js';
import { getEdgeCachedResponse, putEdgeCachedResponse } from './edgeCache.js';
import { getCanonicalBase } from './seoCatalog.js';
import { enrichJobForSeo, todayIstDateStr } from './jobMatcher.js';
import { htmlResponse, renderStatusPage } from './ssr.js';

export function checkCanonicalUrlRedirect(request, env, { preserveQuery = false } = {}) {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const baseUrl = getCanonicalBase(env);
  let targetHost = host;
  try {
    targetHost = new URL(baseUrl).hostname.toLowerCase();
  } catch {}

  const isLocal = host === 'localhost' || host === '127.0.0.1';
  const needsHostRedirect = !isLocal && host !== targetHost && (host.endsWith('.pages.dev') || host === `www.${targetHost}`);

  let cleanPath = url.pathname;
  if (cleanPath.length > 1 && cleanPath.endsWith('/')) {
    cleanPath = cleanPath.replace(/\/+$/, '');
  }
  const lowerPath = cleanPath.toLowerCase();
  const needsPathNormalize = cleanPath !== url.pathname || lowerPath !== cleanPath;

  if (needsHostRedirect || needsPathNormalize) {
    const destOrigin = isLocal ? url.origin : baseUrl;
    const dest = new URL(`${lowerPath}${preserveQuery ? url.search : ''}`, destOrigin);
    return Response.redirect(dest.toString(), 301);
  }
  return null;
}

export async function loadAllPublicJobsSafe(env, requestUrl, waitUntil, includeStats = false) {
  if (!isDatabaseConfigured(env)) {
    return { jobs: [], stats: null, dbConfigured: false, dbError: null };
  }
  try {
    const [jobsRes, statsRes] = await Promise.all([
      getCachedPublicJobs(env, requestUrl, waitUntil),
      includeStats ? executeDbAction(env, 'getPublicStats', {}).catch(() => ({ data: null })) : null,
    ]);
    const todayStr = todayIstDateStr();
    const enriched = (jobsRes.data || []).map((j) => enrichJobForSeo(j, env, todayStr))
      .filter(job => job.computed_application_status !== 'UPDATE');
    return { jobs: enriched, stats: statsRes?.data, dbConfigured: true, dbError: null };
  } catch (err) {
    return { jobs: [], stats: null, dbConfigured: true, dbError: err };
  }
}

export async function serveCachedSsr(request, cacheKeySuffix, ttlSeconds, waitUntil, producerFn) {
  const cacheKey = new URL(`/__edge_cache/ssr/v2/${cacheKeySuffix}`, request.url).toString();
  const cached = await getEdgeCachedResponse(cacheKey);
  if (cached) return cached;

  const response = await producerFn();
  if (response && response.status === 200) {
    await putEdgeCachedResponse(cacheKey, response, ttlSeconds, waitUntil);
  }
  return response;
}

export function temporaryDbUnavailableResponse(env) {
  return renderStatusPage({
    status: 503,
    title: 'Service Temporarily Unavailable',
    heading: 'Recruitment records are temporarily unavailable',
    message: 'Please retry in a moment. Official recruitment links remain preserved and will load shortly.',
    env,
  });
}

export function notFoundResponse(env, heading = 'Page not found', message = 'The requested recruitment page or resource does not exist.') {
  return renderStatusPage({
    status: 404,
    title: 'Not Found',
    heading,
    message,
    env,
  });
}

export function cachedHtmlResponse(html, ttlSeconds = 180, indexable = true) {
  return htmlResponse(html, 200, {
    'Cache-Control': `public, max-age=${ttlSeconds}, stale-while-revalidate=${ttlSeconds * 3}`,
    ...(indexable ? {} : { 'X-Robots-Tag': 'noindex, follow' }),
  });
}
