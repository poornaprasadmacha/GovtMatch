import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { sqlOne } from '../../../_shared/databaseClient.js';
import { getAutomationConfig, getGeminiQuotaUsage } from '../../../_shared/automation/geminiService.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;

  const [cfg, quota, settingsRow, srcStats, docStats, jobStats, updStats] = await Promise.all([
    getAutomationConfig(env),
    getGeminiQuotaUsage(env),
    sqlOne(env, "SELECT last_scheduler_run_at, last_scheduler_status, last_scheduler_summary_json FROM automation_settings WHERE id = 'main'"),
    sqlOne(
      env,
      `SELECT COUNT(*)::int AS total_sources,
              COUNT(*) FILTER (WHERE active)::int AS active_sources,
              COUNT(*) FILTER (WHERE active AND health_status = 'HEALTHY')::int AS healthy_sources,
              COUNT(*) FILTER (WHERE health_status IN ('DEGRADED', 'FAILING'))::int AS failed_sources,
              COUNT(*) FILTER (WHERE last_checked_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'))::int AS checked_today
       FROM recruitment_sources`
    ),
    sqlOne(
      env,
      `SELECT COUNT(*) FILTER (WHERE first_seen_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'))::int AS new_detected,
              COUNT(*) FILTER (WHERE status = 'PUBLISHED' AND document_type = 'RECRUITMENT')::int AS published_recruitments,
              COUNT(*) FILTER (WHERE document_type = 'UPDATE')::int AS updates_detected
       FROM discovered_documents`
    ),
    sqlOne(
      env,
      `SELECT COUNT(*) FILTER (WHERE status IN ('PENDING', 'LEASED'))::int AS pending_extractions,
              COUNT(*) FILTER (WHERE status = 'NEEDS_REVIEW')::int AS pending_verification,
              COUNT(*) FILTER (WHERE status IN ('FAILED', 'DEAD_LETTER'))::int AS failed_jobs
       FROM extraction_jobs`
    ),
    sqlOne(
      env,
      `SELECT COUNT(*) FILTER (WHERE publish_recommendation = 'MANUAL_REVIEW')::int AS awaiting_review
       FROM extraction_results WHERE record_id = '' OR record_id IS NULL`
    ),
  ]);

  const lastRun = settingsRow?.last_scheduler_run_at ? new Date(settingsRow.last_scheduler_run_at) : null;
  const nextRun = lastRun ? new Date(lastRun.getTime() + 5 * 60000).toISOString() : null;

  return jsonResponse({
    data: {
      metrics: {
        total_sources: Number(srcStats?.total_sources || 0),
        active_sources: Number(srcStats?.active_sources || 0),
        healthy_sources: Number(srcStats?.healthy_sources || 0),
        failed_sources: Number(srcStats?.failed_sources || 0),
        sources_checked_today: Number(srcStats?.checked_today || 0),
        new_notifications_detected: Number(docStats?.new_detected || 0),
        new_recruitments_published: Number(docStats?.published_recruitments || 0),
        recruitment_updates_detected: Number(docStats?.updates_detected || 0),
        pending_extraction_jobs: Number(jobStats?.pending_extractions || 0),
        pending_verification_jobs: Math.max(Number(jobStats?.pending_verification || 0), Number(updStats?.awaiting_review || 0)),
        failed_processing_jobs: Number(jobStats?.failed_jobs || 0),
        gemini_requests_today: quota.requests_today,
        gemini_daily_quota: cfg.requests_per_day,
        gemini_remaining_quota: Math.max(0, cfg.requests_per_day - quota.requests_today),
        gemini_requests_minute: quota.requests_minute,
        gemini_tokens_minute: quota.tokens_minute,
        gemini_month_cost_usd: quota.month_cost_usd,
      },
      scheduler: {
        automation_enabled: cfg.automation_enabled,
        publishing_mode: cfg.publishing_mode,
        gemini_configured: Boolean(env?.GEMINI_API_KEY),
        gemini_model: cfg.gemini_model,
        last_run_at: settingsRow?.last_scheduler_run_at || null,
        last_status: settingsRow?.last_scheduler_status || 'IDLE',
        last_summary: settingsRow?.last_scheduler_summary_json || {},
        next_run_at: nextRun,
      },
    },
  });
}
