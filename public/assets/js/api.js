/**
 * GovtMatch - Fetch API Client with Automatic CSRF & Error Handling
 */

import { getCookie } from './utils.js?v=20261231a';

let cachedConfig = null;
let configPromise = null;
const inFlightGets = new Map();
const CONFIG_STORAGE_KEY = 'gm_public_config_v2';
const CONFIG_MAX_AGE_MS = 10 * 60 * 1000;

export function readSwrCache(key, maxAgeMs = 15 * 60 * 1000) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > maxAgeMs) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeSwrCache(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {}
}

export function removeSwrCache(key) {
  try {
    localStorage.removeItem(key);
  } catch {}
}

export async function fetchSwrJson(path, { cacheKey, maxAgeMs = 10 * 60 * 1000, onData } = {}) {
  const key = cacheKey || `gm_swr_${path}`;
  const cached = readSwrCache(key, maxAgeMs);
  if (cached && typeof onData === 'function') {
    onData(cached, { fromCache: true });
  }
  const fresh = await apiRequest(path);
  writeSwrCache(key, fresh);
  if (typeof onData === 'function') {
    onData(fresh, { fromCache: false });
  }
  return fresh;
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const canDedupe = method === 'GET' && !options.signal && !options.headers && !options.body;
  if (canDedupe && inFlightGets.has(path)) {
    return inFlightGets.get(path);
  }

  const run = (async () => {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
      headers.set('Content-Type', 'application/json');
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      let csrf = getCookie('gm_csrf');
      if (!csrf) {
        await fetch('/api/auth/session', { credentials: 'include' }).catch(() => null);
        csrf = getCookie('gm_csrf');
      }
      if (csrf) headers.set('X-CSRF-Token', csrf);
    }

    const resp = await fetch(path, {
      ...options,
      method,
      headers,
      credentials: 'include',
    });

    let payload = null;
    try {
      payload = await resp.json();
    } catch {
      payload = { success: false, error: 'INVALID_RESPONSE', message: `Server returned HTTP ${resp.status}.` };
    }

    if (!resp.ok || payload.success === false) {
      const err = new Error(payload.message || `Request failed (${resp.status}).`);
      err.status = resp.status;
      err.code = payload.error || 'API_ERROR';
      err.payload = payload;
      throw err;
    }

    return payload;
  })();

  if (canDedupe) {
    inFlightGets.set(path, run);
    run.finally(() => {
      if (inFlightGets.get(path) === run) inFlightGets.delete(path);
    }).catch(() => {});
  }

  return run;
}

export async function getConfig({ includeStats = false } = {}) {
  if (includeStats) return (await apiRequest('/api/config')).data;
  if (cachedConfig) return cachedConfig;
  const stored = readSwrCache(CONFIG_STORAGE_KEY, CONFIG_MAX_AGE_MS);
  if (stored) return (cachedConfig = stored);
  if (configPromise) return configPromise;
  configPromise = apiRequest('/api/config?light=1')
    .then((res) => {
      cachedConfig = res.data;
      writeSwrCache(CONFIG_STORAGE_KEY, res.data);
      return cachedConfig;
    })
    .finally(() => {
      configPromise = null;
    });
  return configPromise;
}
