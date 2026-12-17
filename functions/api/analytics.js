import { jsonResponse, checkRateLimit } from '../_shared/security.js';
import { executeDbAction, isDatabaseConfigured } from '../_shared/database.js';

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const rl = checkRateLimit(`anl:${ip}`, 60, 60000);
  if (!rl.allowed) {
    return jsonResponse({ error: 'RATE_LIMITED', message: 'Rate limit reached.' }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'Invalid JSON payload.' }, 400);
  }

  if (!isDatabaseConfigured(env)) {
    return jsonResponse({ data: { recorded: false } }, 200);
  }

  try {
    const res = await executeDbAction(env, 'recordAnalyticsEvent', {
      event_type: body.event_type,
      path: body.path,
      entity_type: body.entity_type,
      entity_id: body.entity_id,
      metadata: body.metadata || {},
    });
    return jsonResponse({ data: res.data }, 200);
  } catch {
    return jsonResponse({ data: { recorded: false } }, 200);
  }
}
