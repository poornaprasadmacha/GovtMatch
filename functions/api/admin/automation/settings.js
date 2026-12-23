import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { sqlOne, sqlQuery } from '../../../_shared/databaseClient.js';
import { getAutomationConfig } from '../../../_shared/automation/geminiService.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;

  const cfg = await getAutomationConfig(env);
  return jsonResponse({
    data: {
      ...cfg,
      // Never return actual secret values to the browser
      gemini_api_key_configured: Boolean(String(env?.GEMINI_API_KEY || '').trim()),
      cron_secret_configured: String(env?.CRON_SECRET || '').length >= 32,
      fcm_configured: Boolean(env?.FCM_PROJECT_ID && env?.FCM_CLIENT_EMAIL && env?.FCM_PRIVATE_KEY),
    },
  });
}

export async function onRequestPut({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true, requireSuperAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();

  const pubMode = ['MANUAL_APPROVAL', 'AUTO_VALIDATED', 'COLLECT_ONLY'].includes(String(body.publishing_mode || ''))
    ? String(body.publishing_mode)
    : 'MANUAL_APPROVAL';
  const model = String(body.gemini_model || 'AUTO_FLASH_LITE').trim().slice(0, 100);
  const freeTierOnly = body.free_tier_only !== false;
  if (freeTierOnly && /(?:pro|ultra)/i.test(model)) {
    return jsonResponse({
      error: 'PAID_MODEL_BLOCKED',
      message: 'Free-tier protection blocks Pro/Ultra models. Use AUTO_FLASH_LITE or a free Flash-Lite model ID.',
    }, 400);
  }

  const rpm = Math.max(1, Math.min(60, Number(body.requests_per_minute) || 15));
  const rpd = Math.max(1, Math.min(5000, Number(body.requests_per_day) || 500));
  const tpm = Math.max(10000, Math.min(2000000, Number(body.tokens_per_minute) || 250000));
  const budget = Math.max(0, Math.min(500, Number(body.monthly_budget_usd) || 0));
  const maxBytes = Math.max(102400, Math.min(12 * 1024 * 1024, Number(body.max_input_bytes) || 4 * 1024 * 1024));
  const maxOut = Math.max(512, Math.min(32768, Number(body.max_output_tokens) || 8192));
  const concurrent = Math.max(1, Math.min(5, Number(body.max_concurrent_jobs) || 2));
  const retries = Math.max(1, Math.min(10, Number(body.retry_limit) || 4));
  const timeoutMs = Math.max(5000, Math.min(30000, Number(body.extraction_timeout_ms) || 25000));
  const defaultFreq = Math.max(15, Math.min(1440, Number(body.default_frequency_minutes) || 60));
  const maxSources = Math.max(1, Math.min(20, Number(body.max_sources_per_tick) || 6));

  const updated = await sqlOne(
    env,
    `INSERT INTO automation_settings (
       id, automation_enabled, publishing_mode, auto_publish_enabled, gemini_enabled, gemini_model,
       free_tier_only, requests_per_minute, requests_per_day, tokens_per_minute, monthly_budget_usd,
       max_input_bytes, max_output_tokens, max_concurrent_jobs, retry_limit, extraction_timeout_ms,
       default_frequency_minutes, max_sources_per_tick, notifications_enabled, updated_at
     ) VALUES ('main',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,now())
     ON CONFLICT (id) DO UPDATE SET
       automation_enabled = EXCLUDED.automation_enabled,
       publishing_mode = EXCLUDED.publishing_mode,
       auto_publish_enabled = EXCLUDED.auto_publish_enabled,
       gemini_enabled = EXCLUDED.gemini_enabled,
       gemini_model = EXCLUDED.gemini_model,
       free_tier_only = EXCLUDED.free_tier_only,
       requests_per_minute = EXCLUDED.requests_per_minute,
       requests_per_day = EXCLUDED.requests_per_day,
       tokens_per_minute = EXCLUDED.tokens_per_minute,
       monthly_budget_usd = EXCLUDED.monthly_budget_usd,
       max_input_bytes = EXCLUDED.max_input_bytes,
       max_output_tokens = EXCLUDED.max_output_tokens,
       max_concurrent_jobs = EXCLUDED.max_concurrent_jobs,
       retry_limit = EXCLUDED.retry_limit,
       extraction_timeout_ms = EXCLUDED.extraction_timeout_ms,
       default_frequency_minutes = EXCLUDED.default_frequency_minutes,
       max_sources_per_tick = EXCLUDED.max_sources_per_tick,
       notifications_enabled = EXCLUDED.notifications_enabled,
       updated_at = now()
     RETURNING *`,
    [
      Boolean(body.automation_enabled),
      pubMode,
      pubMode === 'AUTO_VALIDATED',
      body.gemini_enabled !== false,
      model || 'AUTO_FLASH_LITE',
      freeTierOnly,
      rpm,
      rpd,
      tpm,
      budget,
      maxBytes,
      maxOut,
      concurrent,
      retries,
      timeoutMs,
      defaultFreq,
      maxSources,
      body.notifications_enabled !== false,
    ]
  );

  await sqlQuery(
    env,
    "INSERT INTO audit_logs (audit_id, actor_user_id, actor_role, action_type, target_type, target_id, metadata_json, created_at) VALUES ($1,$2,$3,'UPDATE_AUTOMATION_SETTINGS','AUTOMATION','main',$4,$5)",
    [
      'AUD_' + crypto.randomUUID().replace(/-/g, '').slice(0, 14),
      auth.actor.email || auth.actor.user_id,
      auth.actor.admin_role,
      JSON.stringify({ publishing_mode: pubMode, automation_enabled: Boolean(body.automation_enabled) }),
      new Date().toISOString(),
    ]
  ).catch(() => {});

  return jsonResponse({ data: updated, message: 'Automation settings updated.' });
}
