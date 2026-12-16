/**
 * Scheduled/Cron Email Queue Processor via Resend
 * Protect with CRON_SECRET or SESSION_SIGNING_SECRET in Authorization header.
 */
import { jsonResponse, timingSafeEqual } from '../../_shared/security.js';
import { processEmailQueueNeon } from '../../_shared/neonDataStore.js';
import { isNeonConfigured } from '../../_shared/neonClient.js';

export async function onRequestPost({ request, env }) {
  const expected = String(env.CRON_SECRET || env.SESSION_SIGNING_SECRET || '').trim();
  const auth = request.headers.get('Authorization') || '';
  const supplied = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';

  if (!expected || !supplied || !timingSafeEqual(supplied, expected)) {
    return jsonResponse({ error: 'UNAUTHORIZED', message: 'Valid cron bearer token required.' }, 401);
  }
  if (!isNeonConfigured(env)) {
    return jsonResponse({ error: 'BACKEND_UNCONFIGURED', message: 'Neon DATABASE_URL not configured.' }, 503);
  }

  const result = await processEmailQueueNeon(env, 30);
  return jsonResponse({ data: result, message: 'Email queue processed.' });
}
