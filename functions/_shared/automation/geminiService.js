/**
 * GovtMatch Autonomous Engine — Google Gemini API Integration & Free-Tier Quota Guard (Sections 3, 11, 12)
 * Zero paid-billing escalation, model auto-discovery for free-tier Flash-Lite,
 * transient PDF/HTML handling (zero persistent PDF download), caching, and backoff.
 */

import { sqlOne, sqlQuery } from '../databaseClient.js';
import { bytesToBase64 } from '../notificationProviders.js';
import { EXTRACTION_RESPONSE_JSON_SCHEMA, GEMINI_EXTRACTION_SYSTEM_INSTRUCTION } from './geminiSchema.js';
import { detectPromptInjectionSignals, stripHtmlNoise } from './security.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MODEL_CACHE = new Map();

function pacificCalendarDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function isFreeTierEligibleModel(modelId) {
  const id = String(modelId || '').toLowerCase();
  if (!id.includes('flash-lite') && !id.includes('flash')) return false;
  if (/(?:pro|ultra|imagen|veo|deep-research)/.test(id)) return false;
  return id.includes('flash-lite');
}

export async function getAutomationConfig(env) {
  const row = await sqlOne(env, "SELECT * FROM automation_settings WHERE id = 'main' LIMIT 1").catch(() => null);
  const envDaily = Number(env?.GEMINI_DAILY_REQUEST_LIMIT);
  const envRpm = Number(env?.GEMINI_REQUESTS_PER_MINUTE);
  const envBudget = Number(env?.GEMINI_MONTHLY_BUDGET);
  const envAuto = env?.AUTOMATION_ENABLED === 'false' ? false : env?.AUTOMATION_ENABLED === 'true' ? true : null;
  const envAutoPub = env?.AUTO_PUBLISH_ENABLED === 'false' ? false : env?.AUTO_PUBLISH_ENABLED === 'true' ? true : null;
  const envGemini = env?.GEMINI_ENABLED === 'false' ? false : env?.GEMINI_ENABLED === 'true' ? true : null;
  const rowAuto = row ? Boolean(row.automation_enabled) : false;
  const rowAutoPub = row ? Boolean(row.auto_publish_enabled) : false;
  const rowGemini = row ? Boolean(row.gemini_enabled) : true;
  return {
    automation_enabled: envAuto === false ? false : row ? rowAuto || envAuto === true : envAuto === true,
    publishing_mode: row?.publishing_mode || ((envAutoPub === true) ? 'AUTO_VALIDATED' : 'MANUAL_APPROVAL'),
    auto_publish_enabled: envAutoPub === false ? false : row ? rowAutoPub || envAutoPub === true : envAutoPub === true,
    gemini_enabled: envGemini === false ? false : row ? rowGemini && envGemini !== false : (envGemini ?? true),
    gemini_model: String(env?.GEMINI_MODEL || row?.gemini_model || 'AUTO_FLASH_LITE').trim(),
    free_tier_only: row ? Boolean(row.free_tier_only) : true,
    requests_per_minute: Number.isFinite(envRpm) && envRpm > 0 ? envRpm : Number(row?.requests_per_minute || 15),
    requests_per_day: Number.isFinite(envDaily) && envDaily > 0 ? envDaily : Number(row?.requests_per_day || 500),
    tokens_per_minute: Number(row?.tokens_per_minute || 250000),
    monthly_budget_usd: Number.isFinite(envBudget) && envBudget >= 0 ? envBudget : Number(row?.monthly_budget_usd || 0),
    max_input_bytes: Number(row?.max_input_bytes || 4 * 1024 * 1024),
    max_output_tokens: Number(row?.max_output_tokens || 8192),
    max_concurrent_jobs: Number(row?.max_concurrent_jobs || 2),
    retry_limit: Number(row?.retry_limit || 4),
    extraction_timeout_ms: Number(row?.extraction_timeout_ms || 25000),
    default_frequency_minutes: Number(row?.default_frequency_minutes || 60),
    max_sources_per_tick: Number(row?.max_sources_per_tick || 2),
    notifications_enabled: row ? Boolean(row.notifications_enabled) : true,
  };
}

/**
 * Dynamically discovers the latest Flash-Lite model enabled on the configured AI Studio API key
 * without hardcoding an unverified model string (Section 11).
 */
export async function resolveFlashLiteModel(env, cfg, fetcher = fetch) {
  const configured = String(cfg?.gemini_model || 'AUTO_FLASH_LITE').trim();
  if (configured && configured !== 'AUTO_FLASH_LITE' && configured !== 'AUTO') {
    if (cfg?.free_tier_only && !isFreeTierEligibleModel(configured)) {
      throw Object.assign(new Error('Configured model is outside Flash-Lite free-tier policy; paid model escalation blocked.'), {
        status: 400, code: 'PAID_MODEL_BLOCKED',
      });
    }
    return configured.replace(/^models\//, '');
  }

  const cached = MODEL_CACHE.get('default');
  if (cached && cached.expiresAt > Date.now()) return cached.model;

  const apiKey = String(env?.GEMINI_API_KEY || '').trim();
  if (!apiKey) throw Object.assign(new Error('GEMINI_API_KEY not configured.'), { status: 503, code: 'GEMINI_UNCONFIGURED' });

  const resp = await fetcher(`${GEMINI_BASE}/models?key=${encodeURIComponent(apiKey)}`, {
    method: 'GET',
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) {
    throw Object.assign(new Error(`Gemini models list failed (HTTP ${resp.status}).`), {
      status: resp.status, code: resp.status === 429 ? 'GEMINI_QUOTA_EXHAUSTED' : 'GEMINI_MODELS_UNAVAILABLE',
    });
  }
  const payload = await resp.json();
  const models = Array.isArray(payload.models) ? payload.models : [];
  const flashLite = models
    .filter((m) => {
      const name = String(m?.name || '').replace(/^models\//, '').toLowerCase();
      const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      return name.includes('flash-lite') && methods.includes('generateContent') && !/(?:deprecated|legacy|001$)/.test(name);
    })
    .map((m) => String(m.name).replace(/^models\//, ''))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

  if (!flashLite.length) {
    throw Object.assign(new Error('No active Gemini Flash-Lite model found in configured project.'), {
      status: 503, code: 'NO_FLASH_LITE_MODEL',
    });
  }
  const chosen = flashLite[0];
  MODEL_CACHE.set('default', { model: chosen, expiresAt: Date.now() + 3600 * 1000 });
  return chosen;
}

export async function getGeminiQuotaUsage(env, now = new Date()) {
  const dayKey = pacificCalendarDate(now);
  const monthKey = dayKey.slice(0, 7);
  const minuteKey = now.toISOString().slice(0, 16);
  const row = await sqlOne(
    env,
    `SELECT
       COUNT(*) FILTER (WHERE period_day = $1 AND status <> 'CACHE_HIT')::int AS requests_today,
       COUNT(*) FILTER (WHERE period_minute = $2 AND status <> 'CACHE_HIT')::int AS requests_minute,
       COALESCE(SUM(total_tokens) FILTER (WHERE period_minute = $2), 0)::bigint AS tokens_minute,
       COALESCE(SUM(estimated_cost_usd) FILTER (WHERE period_month = $3), 0)::numeric AS month_cost_usd
     FROM ai_usage_logs
     WHERE provider = 'gemini'`,
    [dayKey, minuteKey, monthKey]
  );
  return {
    dayKey,
    monthKey,
    minuteKey,
    requests_today: Number(row?.requests_today || 0),
    requests_minute: Number(row?.requests_minute || 0),
    tokens_minute: Number(row?.tokens_minute || 0),
    month_cost_usd: Number(row?.month_cost_usd || 0),
  };
}

export async function logAiUsage(env, entry) {
  const now = new Date();
  const dayKey = pacificCalendarDate(now);
  const monthKey = dayKey.slice(0, 7);
  const minuteKey = now.toISOString().slice(0, 16);
  await sqlQuery(
    env,
    `INSERT INTO ai_usage_logs (
       usage_log_id, extraction_job_id, provider, model_id, period_day, period_month, period_minute,
       prompt_tokens, candidate_tokens, total_tokens, estimated_cost_usd, http_status, latency_ms, status, error_code
     ) VALUES ($1,$14,'gemini',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      'AIU_' + crypto.randomUUID().replace(/-/g, '').slice(0, 14),
      String(entry.model_id || ''),
      dayKey,
      monthKey,
      minuteKey,
      Number(entry.prompt_tokens || 0),
      Number(entry.candidate_tokens || 0),
      Number(entry.total_tokens || 0),
      Number(entry.estimated_cost_usd || 0),
      entry.http_status ?? null,
      Math.max(0, Number(entry.latency_ms || 0)),
      String(entry.status || 'SUCCESS'),
      String(entry.error_code || ''),
      String(entry.extraction_job_id || ''),
    ]
  ).catch(() => {});
}

export async function findCachedExtractionByHash(env, contentHash) {
  if (!contentHash) return null;
  return sqlOne(
    env,
    `SELECT extraction_result_id, extracted_json, validation_status, validation_flags_json, model_id
     FROM extraction_results
     WHERE content_hash = $1 AND schema_version = '1.0' AND validation_status <> 'INVALID'
     ORDER BY created_at DESC LIMIT 1`,
    [contentHash]
  );
}

/**
 * Call Gemini Flash-Lite with strict JSON schema & anti-injection guard.
 * Accepts either inline PDF bytes (transiently base64-encoded and immediately dropped)
 * or cleaned HTML/text (stripped of scripts, menus, and footers).
 */
export async function extractWithGemini(
  env,
  {
    extractionJobId = '',
    document = {},
    source = {},
    pdfBytes = null,
    htmlOrText = '',
    fetcher = fetch,
    cfg = null,
  }
) {
  cfg ||= await getAutomationConfig(env);
  if (!cfg.gemini_enabled) {
    throw Object.assign(new Error('Gemini extraction is disabled in automation settings.'), { status: 503, code: 'GEMINI_DISABLED' });
  }
  const apiKey = String(env?.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw Object.assign(new Error('GEMINI_API_KEY not configured.'), { status: 503, code: 'GEMINI_UNCONFIGURED' });
  }

  // Quota & free-tier protection checks (Section 12)
  const usage = await getGeminiQuotaUsage(env);
  if (usage.requests_today >= cfg.requests_per_day) {
    throw Object.assign(new Error('Configured Gemini daily free-tier limit reached; queued for reset.'), {
      status: 429, code: 'GEMINI_DAILY_QUOTA_EXHAUSTED', retryAfterSeconds: 3600,
    });
  }
  if (usage.requests_minute >= cfg.requests_per_minute || usage.tokens_minute >= cfg.tokens_per_minute) {
    throw Object.assign(new Error('Configured Gemini per-minute rate limit reached; backoff scheduled.'), {
      status: 429, code: 'GEMINI_MINUTE_QUOTA_EXHAUSTED', retryAfterSeconds: 65,
    });
  }
  if (!cfg.free_tier_only && cfg.monthly_budget_usd > 0 && usage.month_cost_usd >= cfg.monthly_budget_usd) {
    throw Object.assign(new Error('Configured Gemini monthly budget cap reached.'), {
      status: 429, code: 'GEMINI_BUDGET_REACHED', retryAfterSeconds: 3600,
    });
  }

  const modelId = await resolveFlashLiteModel(env, cfg, fetcher);
  const parts = [];
  let injectionSignals = [];

  if (pdfBytes && pdfBytes.byteLength > 0) {
    if (pdfBytes.byteLength > cfg.max_input_bytes) {
      throw Object.assign(new Error('PDF exceeds configured maximum input size for free-tier extraction.'), {
        status: 413, code: 'INPUT_TOO_LARGE',
      });
    }
    const asciiSample = new TextDecoder().decode(pdfBytes.subarray(0, Math.min(pdfBytes.byteLength, 120000)));
    injectionSignals = detectPromptInjectionSignals(asciiSample);
    parts.push({
      inlineData: {
        mimeType: 'application/pdf',
        data: bytesToBase64(pdfBytes),
      },
    });
  }

  const cleanedText = htmlOrText ? stripHtmlNoise(htmlOrText).slice(0, 60000) : '';
  if (cleanedText) {
    injectionSignals = [...new Set([...injectionSignals, ...detectPromptInjectionSignals(cleanedText)])];
  }

  const metadataHeader = {
    source_organisation: source?.organisation_name || '',
    source_abbreviation: source?.abbreviation || '',
    source_scope: source?.recruitment_scope || '',
    source_state: source?.state || '',
    official_page_url: document?.official_page_url || document?.canonical_url || '',
    official_pdf_url: document?.official_pdf_url || '',
    listing_title: document?.title || '',
    detected_event_type: document?.event_type || '',
  };

  parts.push({
    text: `OFFICIAL CONTEXT METADATA:\n${JSON.stringify(metadataHeader)}\n\n` +
      (cleanedText ? `<<<BEGIN_UNTRUSTED_PAGE_CONTENT>>>\n${cleanedText}\n<<<END_UNTRUSTED_PAGE_CONTENT>>>\n\n` : '') +
      `Extract structured recruitment data strictly matching the JSON schema. For missing facts return null. Provide source excerpts in evidence[].`,
  });

  const startedAt = Date.now();
  let resp;
  try {
    resp = await fetcher(`${GEMINI_BASE}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(cfg.extraction_timeout_ms),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: GEMINI_EXTRACTION_SYSTEM_INSTRUCTION }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: cfg.max_output_tokens,
          responseMimeType: 'application/json',
          responseJsonSchema: EXTRACTION_RESPONSE_JSON_SCHEMA,
        },
      }),
    });
  } catch (err) {
    await logAiUsage(env, {
      extraction_job_id: extractionJobId,
      model_id: modelId,
      latency_ms: Date.now() - startedAt,
      status: 'FAILED',
      error_code: err?.name === 'TimeoutError' ? 'GEMINI_TIMEOUT' : 'GEMINI_NETWORK_ERROR',
    });
    throw Object.assign(new Error('Gemini API request failed or timed out.'), {
      status: 503,
      code: err?.name === 'TimeoutError' ? 'GEMINI_TIMEOUT' : 'GEMINI_NETWORK_ERROR',
      retryAfterSeconds: 60,
    });
  } finally {
    // Discard inline base64 payload buffer reference immediately (Section 3)
    parts.length = 0;
  }

  const rawBody = await resp.json().catch(() => null);
  const latencyMs = Date.now() - startedAt;
  const usageMeta = rawBody?.usageMetadata || {};
  const promptTokens = Number(usageMeta.promptTokenCount || 0);
  const candidateTokens = Number(usageMeta.candidatesTokenCount || 0);
  const totalTokens = Number(usageMeta.totalTokenCount || promptTokens + candidateTokens);
  // Under Google AI Studio free tier cost is $0.00 USD; track actual reported token counts
  const estimatedCost = cfg.free_tier_only ? 0 : 0;

  if (!resp.ok) {
    const code = resp.status === 429 ? 'GEMINI_QUOTA_EXHAUSTED' : `GEMINI_HTTP_${resp.status}`;
    await logAiUsage(env, {
      extraction_job_id: extractionJobId,
      model_id: modelId,
      prompt_tokens: promptTokens,
      candidate_tokens: candidateTokens,
      total_tokens: totalTokens,
      estimated_cost_usd: estimatedCost,
      http_status: resp.status,
      latency_ms: latencyMs,
      status: 'FAILED',
      error_code: code,
    });
    throw Object.assign(new Error(`Gemini returned HTTP ${resp.status}.`), {
      status: resp.status,
      code,
      retryAfterSeconds: Number(resp.headers.get('retry-after')) || (resp.status === 429 ? 120 : 60),
    });
  }

  const rawText = rawBody?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    await logAiUsage(env, {
      extraction_job_id: extractionJobId,
      model_id: modelId,
      prompt_tokens: promptTokens,
      candidate_tokens: candidateTokens,
      total_tokens: totalTokens,
      http_status: resp.status,
      latency_ms: latencyMs,
      status: 'INVALID_JSON',
      error_code: 'GEMINI_INVALID_JSON',
    });
    throw Object.assign(new Error('Gemini returned malformed JSON output.'), {
      status: 422,
      code: 'GEMINI_INVALID_JSON',
      retryAfterSeconds: 60,
    });
  }

  await logAiUsage(env, {
    extraction_job_id: extractionJobId,
    model_id: modelId,
    prompt_tokens: promptTokens,
    candidate_tokens: candidateTokens,
    total_tokens: totalTokens,
    estimated_cost_usd: estimatedCost,
    http_status: resp.status,
    latency_ms: latencyMs,
    status: 'SUCCESS',
    error_code: '',
  });

  return {
    model_id: modelId,
    extracted: parsed,
    injection_signals: injectionSignals,
    usage: { prompt_tokens: promptTokens, candidate_tokens: candidateTokens, total_tokens: totalTokens, latency_ms: latencyMs },
  };
}
