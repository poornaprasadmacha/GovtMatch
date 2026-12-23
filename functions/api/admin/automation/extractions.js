import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { sqlOne, sqlQuery } from '../../../_shared/databaseClient.js';
import { invalidatePublicJobsEdgeCache } from '../../../_shared/dataCache.js';
import { refreshPublished } from '../../../_shared/generatePages.js';
import { triggerAutoIndexing } from '../../../_shared/indexingApi.js';
import { validateExtractionPayload } from '../../../_shared/automation/validator.js';
import { publishExtractedRecord } from '../../../_shared/automation/publisher.js';
import {
  claimPendingExtractionJobs,
  processSingleExtractionJob,
  dispatchTargetedAutomationPush,
  runAutonomousPipelineTick,
} from '../../../_shared/automation/pipeline.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;

  const [resultsRes, jobsRes, unresolvedRes, failedRes, evidenceRes] = await Promise.all([
    sqlQuery(
      env,
      `SELECT r.*, d.canonical_url, d.official_pdf_url, d.title AS doc_title, d.event_type, d.document_type,
              s.organisation_name AS source_org_name, j.status AS job_status, j.attempt_count, j.error_message
       FROM extraction_results r
       LEFT JOIN discovered_documents d ON d.document_id = r.document_id
       LEFT JOIN extraction_jobs j ON j.extraction_job_id = r.extraction_job_id
       LEFT JOIN recruitment_sources s ON s.source_id = d.source_id
       ORDER BY r.created_at DESC
       LIMIT 60`
    ),
    sqlQuery(
      env,
      `SELECT j.*, d.canonical_url, d.title AS doc_title, d.event_type, s.organisation_name AS source_org_name
       FROM extraction_jobs j
       LEFT JOIN discovered_documents d ON d.document_id = j.document_id
       LEFT JOIN recruitment_sources s ON s.source_id = j.source_id
       WHERE j.status IN ('PENDING', 'LEASED', 'NEEDS_REVIEW', 'FAILED', 'DEAD_LETTER')
       ORDER BY j.updated_at DESC
       LIMIT 60`
    ),
    sqlQuery(
      env,
      `SELECT e.*, o.organisation_name
       FROM recruitment_events e
       LEFT JOIN organisations o ON o.organisation_id = e.organisation_id
       WHERE e.resolution_status = 'UNRESOLVED'
       ORDER BY e.created_at DESC
       LIMIT 40`
    ),
    sqlQuery(
      env,
      `SELECT * FROM failed_processing_jobs
       WHERE status IN ('FAILED', 'DEAD_LETTER')
       ORDER BY last_failed_at DESC
       LIMIT 40`
    ),
    sqlQuery(
      env,
      `SELECT * FROM extraction_evidence
       WHERE extraction_result_id IN (SELECT extraction_result_id FROM extraction_results ORDER BY created_at DESC LIMIT 60)`
    ),
  ]);

  const evByResult = new Map();
  for (const row of evidenceRes.rows || []) {
    if (!evByResult.has(row.extraction_result_id)) evByResult.set(row.extraction_result_id, []);
    evByResult.get(row.extraction_result_id).push(row);
  }

  return jsonResponse({
    data: {
      results: (resultsRes.rows || []).map((r) => ({ ...r, evidence: evByResult.get(r.extraction_result_id) || [] })),
      jobs: jobsRes.rows || [],
      unresolved_events: unresolvedRes.rows || [],
      failed_jobs: failedRes.rows || [],
    },
  });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();

  if (body.action === 'runTick') {
    const out = await runAutonomousPipelineTick(env, {
      phase: body.phase || 'all',
      requestUrl: request.url,
      waitUntil,
      bypassEnabledCheck: true,
    });
    return jsonResponse({ data: out, message: 'Pipeline tick executed.' });
  }

  if (body.action === 'saveEdits' || body.action === 'approvePublish') {
    const resultId = String(body.extraction_result_id || '');
    const resRow = await sqlOne(env, 'SELECT * FROM extraction_results WHERE extraction_result_id = $1 LIMIT 1', [resultId]);
    if (!resRow) return jsonResponse({ error: 'NOT_FOUND', message: 'Extraction result not found.' }, 404);

    const doc = await sqlOne(env, 'SELECT * FROM discovered_documents WHERE document_id = $1 LIMIT 1', [resRow.document_id]) || {};
    const source = await sqlOne(env, 'SELECT * FROM recruitment_sources WHERE source_id = $1 LIMIT 1', [doc.source_id || '']) || {};
    const payload = body.extracted_json
      ? (typeof body.extracted_json === 'string' ? JSON.parse(body.extracted_json) : body.extracted_json)
      : (typeof resRow.extracted_json === 'string' ? JSON.parse(resRow.extracted_json) : resRow.extracted_json);

    const val = validateExtractionPayload(payload, { source, document: doc, publishingMode: 'AUTO_VALIDATED' });

    await sqlQuery(
      env,
      `UPDATE extraction_results
       SET extracted_json = $2::jsonb,
           validation_status = $3,
           validation_flags_json = $4::jsonb,
           reviewer_id = $5,
           reviewed_at = now(),
           review_notes = $6,
           updated_at = now()
       WHERE extraction_result_id = $1`,
      [resultId, JSON.stringify(val.normalized || payload), val.validation_status, JSON.stringify(val.flags), auth.actor.email || auth.actor.user_id, String(body.review_notes || '')]
    );

    if (body.action === 'saveEdits') {
      return jsonResponse({ data: { validation_status: val.validation_status, flags: val.flags }, message: 'Extracted changes validated and saved.' });
    }

    const published = await publishExtractedRecord(env, {
      extractionResultId: resultId,
      document: doc,
      source,
      extracted: val.normalized || payload,
      publishPublicly: true,
      actorEmail: auth.actor.email || 'admin',
    });

    await sqlQuery(env, "UPDATE extraction_jobs SET status = 'PUBLISHED', updated_at = now() WHERE extraction_job_id = $1", [resRow.extraction_job_id]);
    await sqlQuery(env, "UPDATE discovered_documents SET status = 'PUBLISHED', updated_at = now() WHERE document_id = $1", [resRow.document_id]);
    await invalidatePublicJobsEdgeCache(request.url);
    await refreshPublished(env, waitUntil);
    triggerAutoIndexing(env, request.url, waitUntil);
    const pushOut = await dispatchTargetedAutomationPush(env, {
      jobIds: published.job_ids || [],
      updateEvent: published.entry_kind === 'UPDATE' ? published : null,
    }).catch(() => ({ queued: 0, sent: 0 }));

    return jsonResponse({
      data: { ...published, push: pushOut },
      message: `Approved & published (${published.job_ids?.length || 0} job post(s)).`,
    });
  }

  if (body.action === 'reject') {
    const resultId = String(body.extraction_result_id || '');
    const resRow = await sqlOne(
      env,
      `UPDATE extraction_results
       SET publish_recommendation = 'REJECT', reviewer_id = $2, reviewed_at = now(), review_notes = $3, updated_at = now()
       WHERE extraction_result_id = $1 RETURNING *`,
      [resultId, auth.actor.email || auth.actor.user_id, String(body.review_notes || 'Rejected by admin')]
    );
    if (resRow?.extraction_job_id) {
      await sqlQuery(env, "UPDATE extraction_jobs SET status = 'REJECTED', updated_at = now() WHERE extraction_job_id = $1", [resRow.extraction_job_id]);
    }
    return jsonResponse({ data: resRow, message: 'Extraction rejected.' });
  }

  if (body.action === 'retry' || body.action === 'reprocess') {
    const jobId = String(body.extraction_job_id || '');
    const jobRow = await sqlOne(
      env,
      `UPDATE extraction_jobs
       SET status = 'PENDING', attempt_count = 0, error_code = '', error_message = '',
           next_retry_at = now(), lease_owner = '', lease_until = NULL, updated_at = now()
       WHERE extraction_job_id = $1
       RETURNING *`,
      [jobId]
    );
    if (!jobRow) return jsonResponse({ error: 'NOT_FOUND', message: 'Extraction job not found.' }, 404);
    await sqlQuery(env, "UPDATE failed_processing_jobs SET status = 'RESOLVED', resolved_at = now() WHERE extraction_job_id = $1", [jobId]).catch(() => {});

    if (body.run_now) {
      const claimed = await claimPendingExtractionJobs(env, { limit: 1 });
      const target = claimed.find((c) => c.extraction_job_id === jobId) || jobRow;
      const out = await processSingleExtractionJob(env, target);
      return jsonResponse({ data: out, message: `Re-extraction complete: ${out.status}` });
    }
    return jsonResponse({ data: jobRow, message: 'Re-queued for extraction.' });
  }

  return jsonResponse({ error: 'BAD_REQUEST', message: 'Unsupported extraction action.' }, 400);
}
