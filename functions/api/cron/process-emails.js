/**
 * Legacy email queue processor
 * Protect with CRON_SECRET or SESSION_SIGNING_SECRET in Authorization header.
 */
import { jsonResponse, timingSafeEqual } from '../../_shared/security.js';
import { processEmailQueue } from '../../_shared/relationalStore.js';
import { isSqlConfigured } from '../../_shared/databaseClient.js';

export async function onRequestPost({ request, env }) {
  const expected = String(env.CRON_SECRET || env.SESSION_SIGNING_SECRET || '').trim();
  const auth = request.headers.get('Authorization') || '';
  const supplied = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';

  if (!expected || !supplied || !timingSafeEqual(supplied, expected)) {
    return jsonResponse({ error: 'UNAUTHORIZED', message: 'Valid cron bearer token required.' }, 401);
  }
  if (!isSqlConfigured(env)) {
    return jsonResponse({ error: 'BACKEND_UNCONFIGURED', message: 'Database not configured.' }, 503);
  }

  if (isSqlConfigured(env)) return jsonResponse({ error: 'LEGACY_DISABLED', message: 'Use the notification scheduler.' }, 410);
  const result = await processEmailQueue(env, 30);
  return jsonResponse({ data: result, message: 'Email queue processed.' });
}
