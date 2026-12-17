/**
 * GovtMatch — Google Indexing API v3 & IndexNow Queue Integration
 * Handles OAuth2 Service Account JWT signing using Web Crypto API (Cloudflare Workers compatible).
 * Only submits qualifying individual job detail URLs (/jobs/{slug}).
 */

import { neonQuery, neonOne } from './neonClient.js';
import { getCanonicalBase } from './seoCatalog.js';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_INDEXING_URL = 'https://indexing.googleapis.com/v3/urlNotifications:publish';
const GOOGLE_INDEXING_SCOPE = 'https://www.googleapis.com/auth/indexing';

function genEventId(prefix = 'IDX') {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const normalized = String(pem || '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(normalized);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export function isGoogleIndexingConfigured(env) {
  const email = String(env?.GOOGLE_INDEXING_SERVICE_ACCOUNT_EMAIL || '').trim();
  const key = String(env?.GOOGLE_INDEXING_PRIVATE_KEY || '').trim();
  return Boolean(email && key && email.includes('@') && key.includes('PRIVATE KEY'));
}

export function isIndexNowConfigured(env) {
  const key = String(env?.INDEXNOW_KEY || '').trim();
  return Boolean(key && key.length >= 8 && !key.includes('YOUR_'));
}

export function isQualifyingJobUrl(url, env = {}) {
  try {
    const u = new URL(url, getCanonicalBase(env));
    // Strictly allow only individual job URLs /jobs/{slug} (never category, state, branch, qual, tools, guides)
    const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length !== 2 || parts[0] !== 'jobs') return false;
    const reserved = new Set([
      'latest', 'central-government', 'state-government', 'psu', 'banking',
      'railway', 'freshers', 'without-interview', 'without-gate', 'cbt-only', 'closing-soon',
      'qualification', 'branch', 'state',
    ]);
    return Boolean(parts[1]) && !reserved.has(parts[1]);
  } catch {
    return false;
  }
}

export async function createGoogleServiceAccountJwt(env) {
  const email = String(env.GOOGLE_INDEXING_SERVICE_ACCOUNT_EMAIL || '').trim();
  const privateKeyPem = String(env.GOOGLE_INDEXING_PRIVATE_KEY || '').trim();
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(JSON.stringify({
    iss: email,
    scope: GOOGLE_INDEXING_SCOPE,
    aud: GOOGLE_TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  }));
  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

async function fetchGoogleIndexingAccessToken(env) {
  const assertion = await createGoogleServiceAccountJwt(env);
  const resp = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `OAuth2 token request failed (${resp.status})`);
  }
  return data.access_token;
}

export async function submitGoogleIndexingRequest(env, url, actionType = 'URL_UPDATED', accessToken = null) {
  if (!isQualifyingJobUrl(url, env)) {
    throw new Error('Google Indexing API is restricted to qualifying individual job posting URLs.');
  }
  const token = accessToken || (await fetchGoogleIndexingAccessToken(env));
  const resp = await fetch(GOOGLE_INDEXING_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      url,
      type: actionType === 'URL_DELETED' ? 'URL_DELETED' : 'URL_UPDATED',
    }),
  });
  const text = await resp.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 300) }; }
  return { ok: resp.ok, status: resp.status, body: json };
}

export async function enqueueIndexingEvent(env, { url, entityType = 'JOB', entityId = '', actionType = 'URL_UPDATED', dedupWindowKey = '' }) {
  if (!isQualifyingJobUrl(url, env)) return { queued: false, reason: 'NON_QUALIFYING_URL' };
  const now = new Date().toISOString();
  const dateKey = now.slice(0, 13); // hourly dedup bucket unless explicit key supplied
  const dedupBase = dedupWindowKey || `${actionType}:${url}:${dateKey}`;
  const inserted = [];

  for (const provider of ['google', ...(isIndexNowConfigured(env) ? ['indexnow'] : [])]) {
    const dedupKey = `${provider}:${dedupBase}`;
    const res = await neonOne(
      env,
      `INSERT INTO indexing_events (
         event_id, url, entity_type, entity_id, action_type, provider, deduplication_key,
         status, retry_count, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',0,$8,$8)
       ON CONFLICT (deduplication_key) DO NOTHING
       RETURNING *`,
      [genEventId('IDX'), url, entityType, String(entityId || ''), actionType, provider, dedupKey, now]
    );
    if (res) inserted.push(res);
  }
  return { queued: inserted.length > 0, events: inserted };
}

export async function processIndexingQueueNeon(env, limit = 25) {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const dailyQuotaRow = await neonOne(env, `SELECT setting_value FROM settings WHERE setting_key = 'GOOGLE_INDEXING_DAILY_QUOTA' LIMIT 1`);
  const dailyQuota = Math.max(1, Number(dailyQuotaRow?.setting_value || 200));

  const usedTodayRow = await neonOne(
    env,
    `SELECT COUNT(*)::int AS cnt FROM indexing_events WHERE provider = 'google' AND status = 'SUBMITTED' AND SUBSTRING(submitted_at, 1, 10) = $1`,
    [todayPrefix]
  );
  const remainingQuota = Math.max(0, dailyQuota - Number(usedTodayRow?.cnt || 0));

  const pendingRes = await neonQuery(
    env,
    `SELECT * FROM indexing_events WHERE status = 'PENDING' ORDER BY created_at ASC LIMIT $1`,
    [limit]
  );
  const pending = pendingRes.rows || [];
  const googleConfigured = isGoogleIndexingConfigured(env);
  const indexNowConfigured = isIndexNowConfigured(env);

  let googleToken = null;
  let submitted = 0;
  let failed = 0;
  let skipped = 0;
  let googleQuotaLeft = remainingQuota;

  for (const ev of pending) {
    const now = new Date().toISOString();
    if (!isQualifyingJobUrl(ev.url, env)) {
      await neonQuery(
        env,
        `UPDATE indexing_events SET status = 'SKIPPED', error_message = 'URL ineligible for Indexing API', updated_at = $1 WHERE event_id = $2`,
        [now, ev.event_id]
      );
      skipped++;
      continue;
    }

    if (ev.provider === 'google') {
      if (!googleConfigured) {
        skipped++;
        continue;
      }
      if (googleQuotaLeft <= 0) {
        await neonQuery(
          env,
          `UPDATE indexing_events SET error_message = 'Daily Google Indexing quota reached; deferred', next_retry_at = $1, updated_at = $2 WHERE event_id = $3`,
          [todayPrefix + 'T23:59:59Z', now, ev.event_id]
        );
        skipped++;
        continue;
      }
      try {
        if (!googleToken) googleToken = await fetchGoogleIndexingAccessToken(env);
        const result = await submitGoogleIndexingRequest(env, ev.url, ev.action_type, googleToken);
        if (result.ok) {
          googleQuotaLeft--;
          submitted++;
          await neonQuery(
            env,
            `UPDATE indexing_events SET status = 'SUBMITTED', http_status = $1, response_json = $2, error_message = '', submitted_at = $3, updated_at = $3 WHERE event_id = $4`,
            [result.status, JSON.stringify(result.body), now, ev.event_id]
          );
        } else {
          failed++;
          const retries = Number(ev.retry_count || 0) + 1;
          const nextStatus = retries >= 3 ? 'FAILED' : 'PENDING';
          await neonQuery(
            env,
            `UPDATE indexing_events SET status = $1, http_status = $2, response_json = $3, error_message = $4, retry_count = $5, updated_at = $6 WHERE event_id = $7`,
            [nextStatus, result.status, JSON.stringify(result.body), result.body?.error?.message || `HTTP ${result.status}`, retries, now, ev.event_id]
          );
        }
      } catch (err) {
        failed++;
        const retries = Number(ev.retry_count || 0) + 1;
        const nextStatus = retries >= 3 ? 'FAILED' : 'PENDING';
        await neonQuery(
          env,
          `UPDATE indexing_events SET status = $1, error_message = $2, retry_count = $3, updated_at = $4 WHERE event_id = $5`,
          [nextStatus, String(err.message || 'INDEXING_ERROR').slice(0, 240), retries, now, ev.event_id]
        );
      }
    } else if (ev.provider === 'indexnow' && indexNowConfigured) {
      try {
        const base = getCanonicalBase(env);
        const host = new URL(base).host;
        const resp = await fetch('https://api.indexnow.org/indexnow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host,
            key: String(env.INDEXNOW_KEY).trim(),
            keyLocation: `${base}/indexnow.txt`,
            urlList: [ev.url],
          }),
        });
        if (resp.ok) {
          submitted++;
          await neonQuery(
            env,
            `UPDATE indexing_events SET status = 'SUBMITTED', http_status = $1, submitted_at = $2, updated_at = $2 WHERE event_id = $3`,
            [resp.status, now, ev.event_id]
          );
        } else {
          failed++;
          const retries = Number(ev.retry_count || 0) + 1;
          await neonQuery(
            env,
            `UPDATE indexing_events SET status = $1, http_status = $2, error_message = $3, retry_count = $4, updated_at = $5 WHERE event_id = $6`,
            [retries >= 3 ? 'FAILED' : 'PENDING', resp.status, `IndexNow HTTP ${resp.status}`, retries, now, ev.event_id]
          );
        }
      } catch (err) {
        failed++;
        const retries = Number(ev.retry_count || 0) + 1;
        await neonQuery(
          env,
          `UPDATE indexing_events SET status = $1, error_message = $2, retry_count = $3, updated_at = $4 WHERE event_id = $5`,
          [retries >= 3 ? 'FAILED' : 'PENDING', String(err.message || 'INDEXNOW_ERROR').slice(0, 200), retries, now, ev.event_id]
        );
      }
    }
  }

  return {
    processed: pending.length,
    submitted,
    failed,
    skipped,
    google_configured: googleConfigured,
    indexnow_configured: indexNowConfigured,
    remaining_daily_quota: googleQuotaLeft,
  };
}
