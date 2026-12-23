import { timingSafeEqual } from '../../_shared/security.js';
import { privateJson } from '../../_shared/notificationApi.js';
import { getCanonicalBase } from '../../_shared/seoCatalog.js';
import { isSqlConfigured } from '../../_shared/databaseClient.js';
import { runAutonomousPipelineTick } from '../../_shared/automation/pipeline.js';

export async function onRequestPost({ request, env, waitUntil }) {
  const expected = String(env.CRON_SECRET || '');
  const auth = request.headers.get('Authorization') || '';
  if (expected.length < 32 || !auth.startsWith('Bearer ') || !timingSafeEqual(auth.slice(7), expected)) {
    return privateJson({ error: 'UNAUTHORIZED' }, 401);
  }
  if (!isSqlConfigured(env)) {
    return privateJson({ error: 'BACKEND_UNCONFIGURED', data: { enabled: false } }, 503);
  }
  if (new URL(request.url).origin !== getCanonicalBase(env)) {
    return privateJson({ error: 'WRONG_HOST' }, 403);
  }

  const phase = new URL(request.url).searchParams.get('phase') || 'all';
  if (!['all', 'discover', 'extract', 'retry', 'audit'].includes(phase)) {
    return privateJson({ error: 'INVALID_PHASE' }, 400);
  }

  try {
    const data = await runAutonomousPipelineTick(env, { phase, requestUrl: request.url, waitUntil });
    return privateJson({ data });
  } catch {
    return privateJson({ error: 'AUTOMATION_TICK_FAILED' }, 503);
  }
}
