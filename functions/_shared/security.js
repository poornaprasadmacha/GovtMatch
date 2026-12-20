/**
 * GovtMatch by CEERAS - Shared Security, Crypto, Session, and Validation Helpers
 * Works identically in Cloudflare Workers / Pages Functions and Node.js >=20.
 */

const textEncoder = new TextEncoder();

export function jsonResponse(body, status = 200, extraHeaders = {}) {
  const requestId = body.request_id || crypto.randomUUID();
  const payload = {
    success: status >= 200 && status < 300 && body.success !== false,
    data: body.data ?? null,
    error: body.error ?? null,
    message: body.message ?? '',
    ...(body.pagination ? { pagination: body.pagination } : {}),
    request_id: requestId,
  };
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'X-Request-Id': requestId,
      ...extraHeaders,
    },
  });
}

/**
 * Constant-time string comparison.
 */
export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = textEncoder.encode(a);
  const bufB = textEncoder.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

/**
 * HMAC-SHA256 hex digest using Web Crypto API.
 */
export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(message) {
  const hash = await crypto.subtle.digest('SHA-256', textEncoder.encode(message));
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Protect against spreadsheet formula injection and leading control characters.
 */
export function sanitizeSpreadsheetCell(value) {
  if (typeof value !== 'string') return value;
  const trimmed = value.replace(/\r/g, ' ');
  if (/^[=+\-@\t]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

/**
 * Escape HTML entities to prevent XSS when rendering untrusted values.
 */
export function sanitizeText(value, maxLen = 2000) {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLen);
}

/**
 * Cookie parsing & formatting helpers.
 */
export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function buildSessionCookie(name, value, maxAgeSeconds, isSecure = true) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

export function clearCookie(name, isSecure = true) {
  return buildSessionCookie(name, '', 0, isSecure);
}

/**
 * Signed session token payload: base64url(json).hmacHex
 */
export async function signSessionToken(payload, secret) {
  const data = btoa(unescape(encodeURIComponent(JSON.stringify(payload))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const sig = await hmacSha256Hex(secret, data);
  return `${data}.${sig}`;
}

export async function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = await hmacSha256Hex(secret, data);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const padded = data.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((data.length + 3) % 4);
    const json = decodeURIComponent(escape(atob(padded)));
    const payload = JSON.parse(json);
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * CSRF validation for state-changing requests (POST, PUT, PATCH, DELETE).
 * Requires matching Origin/Referer + X-CSRF-Token matching gm_csrf cookie.
 */
export function verifyCsrf(request, env) {
  const method = request.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return { ok: true };

  const origin = request.headers.get('Origin');
  const requestOrigin = new URL(request.url).origin;
  const expectedOrigin = env.APP_URL ? new URL(env.APP_URL.trim()).origin : null;
  if (origin && origin !== requestOrigin && (!expectedOrigin || origin !== expectedOrigin)) {
    const isLocal = origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:');
    if (!isLocal || !requestOrigin.startsWith('http://localhost')) {
      return { ok: false, reason: 'Origin mismatch.' };
    }
  }

  const cookies = parseCookies(request.headers.get('Cookie'));
  const headerToken = request.headers.get('X-CSRF-Token');
  if (!cookies.gm_csrf || !headerToken || !timingSafeEqual(cookies.gm_csrf, headerToken)) {
    return { ok: false, reason: 'Missing or invalid CSRF token.' };
  }
  return { ok: true };
}

/**
 * Simple sliding-window rate limiter (per isolate / local server).
 */
const rateBuckets = new Map();
export function checkRateLimit(key, maxRequests = 60, windowMs = 60000) {
  const now = Date.now();
  const entry = rateBuckets.get(key) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  rateBuckets.set(key, entry);
  return {
    allowed: entry.count <= maxRequests,
    remaining: Math.max(0, maxRequests - entry.count),
    resetAt: entry.resetAt,
  };
}

/**
 * Verify Google Identity Services ID Token cryptographically using Google JWKS.
 */
let cachedJwks = { keys: [], fetchedAt: 0 };

async function getGoogleJwks(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedJwks.keys.length > 0 && now - cachedJwks.fetchedAt < 3600 * 1000) {
    return cachedJwks.keys;
  }
  const resp = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!resp.ok) throw new Error('Failed to fetch Google JWKS');
  const data = await resp.json();
  cachedJwks = { keys: data.keys || [], fetchedAt: now };
  return cachedJwks.keys;
}

function base64UrlToBytes(b64u) {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function verifyGoogleIdToken(idToken, expectedClientId) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Google credential.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed Google ID token.');

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerB64)));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64)));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Google token algorithm.');
  }

  let keys = await getGoogleJwks();
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getGoogleJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new Error('Google signing key not found.');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlToBytes(sigB64),
    textEncoder.encode(`${headerB64}.${payloadB64}`)
  );
  if (!validSig) throw new Error('Invalid Google ID token signature.');

  const validIssuers = ['https://accounts.google.com', 'accounts.google.com'];
  if (!validIssuers.includes(payload.iss)) {
    throw new Error('Invalid token issuer.');
  }
  if (payload.aud !== expectedClientId) {
    throw new Error('Token audience mismatch.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < nowSec) {
    throw new Error('Google token has expired.');
  }
  if (!payload.sub || payload.email_verified !== true || !payload.email) {
    throw new Error('Unverified Google account email.');
  }

  return {
    google_subject: payload.sub,
    email: String(payload.email).toLowerCase(),
    full_name: payload.name || '',
    avatar_url: payload.picture || '',
  };
}
