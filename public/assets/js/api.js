/**
 * GovtMatch by CEERAS - Fetch API Client with Automatic CSRF & Error Handling
 */

import { getCookie } from './utils.js';

let cachedConfig = null;

export async function apiRequest(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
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
}

export async function getConfig() {
  if (cachedConfig) return cachedConfig;
  const res = await apiRequest('/api/config');
  cachedConfig = res.data;
  return cachedConfig;
}
