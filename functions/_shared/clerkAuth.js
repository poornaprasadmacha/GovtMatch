/**
 * GovtMatch by CEERAS - Zero-Dependency Clerk JWT & Backend Verification
 * Verifies RS256 Clerk session JWTs using Web Crypto API + remote JWKS,
 * and fetches verified user attributes from Clerk Backend API (/v1/users).
 */

import { getEdgeCachedResponse, putEdgeCachedResponse } from './edgeCache.js';

const memoryJwksCache = new Map();

function base64UrlToUint8Array(str) {
  let b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function decodeBase64UrlJson(str) {
  const bytes = base64UrlToUint8Array(str);
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function isClerkConfigured(env) {
  const pk = String(env?.CLERK_PUBLISHABLE_KEY || '').trim();
  const sk = String(env?.CLERK_SECRET_KEY || '').trim();
  return Boolean(
    pk && sk &&
    (pk.startsWith('pk_test_') || pk.startsWith('pk_live_')) &&
    (sk.startsWith('sk_test_') || sk.startsWith('sk_live_')) &&
    !pk.includes('YOUR_') && !sk.includes('YOUR_')
  );
}

/**
 * Clerk publishable keys encode the Frontend API hostname in base64 after pk_test_ / pk_live_
 * followed by a trailing '$'.
 */
export function parseClerkFrontendApi(publishableKey) {
  const pk = String(publishableKey || '').trim();
  const stripped = pk.replace(/^(pk_test_|pk_live_)/, '');
  if (!stripped || stripped === pk) return '';
  try {
    let b64 = stripped.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const decoded = atob(b64).replace(/\$$/, '').trim();
    return /^[a-zA-Z0-9.-]+$/.test(decoded) ? decoded : '';
  } catch {
    return '';
  }
}

async function getClerkJwks(fapiHost, requestUrl) {
  const now = Date.now();
  const mem = memoryJwksCache.get(fapiHost);
  if (mem && mem.expiresAt > now) return mem.keys;

  const jwksUrl = `https://${fapiHost}/.well-known/jwks.json`;
  const edgeKey = requestUrl ? new URL(`/__edge_cache/clerk_jwks/${encodeURIComponent(fapiHost)}`, requestUrl).toString() : null;
  if (edgeKey) {
    const cached = await getEdgeCachedResponse(edgeKey);
    if (cached) {
      const json = await cached.json().catch(() => null);
      if (json && Array.isArray(json.keys)) {
        memoryJwksCache.set(fapiHost, { keys: json.keys, expiresAt: now + 3600_000 });
        return json.keys;
      }
    }
  }

  const resp = await fetch(jwksUrl, { headers: { Accept: 'application/json' } });
  if (!resp.ok) {
    throw new Error(`Unable to fetch Clerk JWKS (${resp.status}).`);
  }
  const json = await resp.json();
  const keys = Array.isArray(json.keys) ? json.keys : [];
  memoryJwksCache.set(fapiHost, { keys, expiresAt: now + 3600_000 });
  if (edgeKey) {
    await putEdgeCachedResponse(edgeKey, new Response(JSON.stringify({ keys })), 3600);
  }
  return keys;
}

export async function verifyClerkJwt(token, env, requestUrl = '') {
  if (!token || typeof token !== 'string') throw new Error('Missing Clerk session token.');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed Clerk JWT.');

  const header = decodeBase64UrlJson(parts[0]);
  const payload = decodeBase64UrlJson(parts[1]);
  if (header.alg !== 'RS256') throw new Error('Unsupported Clerk JWT algorithm.');

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < nowSec - 15) {
    throw new Error('Clerk session token expired.');
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) {
    throw new Error('Clerk session token is not valid yet.');
  }
  if (!payload.sub) {
    throw new Error('Clerk token missing user subject.');
  }

  const fapiHost = String(env.CLERK_FRONTEND_API || parseClerkFrontendApi(env.CLERK_PUBLISHABLE_KEY) || '').trim();
  if (!fapiHost) throw new Error('Unable to resolve Clerk Frontend API domain from CLERK_PUBLISHABLE_KEY.');

  if (!/^[a-zA-Z0-9.-]+$/.test(fapiHost) || payload.iss !== 'https://' + fapiHost) {
    throw new Error('Clerk token issuer mismatch.');
  }

  const parties=[String(env.APP_URL || ''),...String(env.CLERK_AUTHORIZED_PARTIES || '').split(',')].filter(Boolean).map(x=>{try{return new URL(x.trim()).origin;}catch{return '';}}).filter(Boolean);
  if (parties.length && (!payload.azp || !parties.includes(payload.azp))) throw new Error('Clerk token authorized party mismatch.');

  const keys = await getClerkJwks(fapiHost, requestUrl);
  const jwk = keys.find((k) => !header.kid || k.kid === header.kid);
  if (!jwk) throw new Error('Matching Clerk signing key not found in JWKS.');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signatureBytes = base64UrlToUint8Array(parts[2]);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signatureBytes, signingInput);
  if (!valid) throw new Error('Invalid Clerk session signature.');

  return payload;
}

export async function fetchClerkUserProfile(clerkUserId, env) {
  const secretKey = String(env?.CLERK_SECRET_KEY || '').trim();
  if (!secretKey) throw new Error('CLERK_SECRET_KEY is not configured.');

  const resp = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(clerkUserId)}`, {
    headers: {
      Authorization: `Bearer ${secretKey}`,
      Accept: 'application/json',
    },
  });
  if (!resp.ok) {
    throw new Error(`Clerk user lookup failed (${resp.status}).`);
  }
  const user = await resp.json();
  if (user.banned || user.locked) throw new Error('This Clerk account is blocked.');
  const emails = Array.isArray(user.email_addresses) ? user.email_addresses : [];
  const primary = emails.find((e) => e.id === user.primary_email_address_id)
    || emails.find((e) => e.verification?.status === 'verified')
    || emails[0];

  if (!primary || !primary.email_address) {
    throw new Error('Your Clerk account must have a primary email address.');
  }
  if (primary.verification?.status !== 'verified') {
    throw new Error('Please verify your email address in sign-in before continuing.');
  }

  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim()
    || user.username
    || primary.email_address.split('@')[0];

  return {
    clerk_user_id: user.id,
    email: String(primary.email_address).toLowerCase().trim(),
    full_name: fullName,
    avatar_url: user.image_url || '',
  };
}

export async function verifyClerkSession(sessionId,userId,env) {
  if (!/^sess_[a-zA-Z0-9]+$/.test(String(sessionId || ''))) throw new Error('Missing Clerk session.');
  const resp=await fetch('https://api.clerk.com/v1/sessions/'+encodeURIComponent(sessionId),{
    headers:{Authorization:'Bearer '+env.CLERK_SECRET_KEY,Accept:'application/json'}
  });
  if (!resp.ok) throw new Error('Clerk session is unavailable.');
  const session=await resp.json();
  if (session.id!==sessionId || session.user_id!==userId || session.status!=='active') throw new Error('Clerk session is inactive.');
}
