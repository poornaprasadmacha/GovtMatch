/**
 * GovtMatch Autonomous Engine — End-to-End Orchestrator, Retry Queue, Dead-Letter Handling
 * and Targeted Firebase FCM Notification Dispatch (Sections 4, 15, 17, 18, 19).
 */

import { sqlOne, sqlQuery } from '../databaseClient.js';
import { invalidatePublicJobsEdgeCache } from '../dataCache.js';
import { refreshPublished } from '../generatePages.js';
import { triggerAutoIndexing } from '../indexingApi.js';
import { decryptPushToken, firebaseConfigured, sendPush } from '../notificationProviders.js';
import { seedDefaultSources, claimDueSources, recordSourceRunAndRelease } from './sourceRegistry.js';
import { crawlSingleSource } from './lifecycleMonitor.js';
import { extractWithGemini, findCachedExtractionByHash, getAutomationConfig } from './geminiService.js';
import { runRuleBasedExtraction } from './ruleExtractor.js';
import { validateExtractionPayload } from './validator.js';
import { safeFetchPublicResource, detectPromptInjectionSignals, stripHtmlNoise, sha256HexBytes } from './security.js';
import { publishExtractedRecord } from './publisher.js';
import { runAutomatedSeoAudit } from '../seoAudit.js';

function genId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

async function recordFailure(env, { stage, sourceId = '', documentId = '', extractionJobId = '', key = '', payload = {}, errorCode = '', errorMessage = '', attempts = 1, deadLetter = false, retryMinutes = 15 }) {
  const status = deadLetter ? 'DEAD_LETTER' : 'FAILED';
  await sqlQuery(
    env,
    `INSERT INTO failed_processing_jobs (
       failed_job_id, job_stage, source_id, document_id, extraction_job_id, idempotency_key,
       payload_json, error_code, error_message, attempt_count, status, next_retry_at, last_failed_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,now() + ($12::int * INTERVAL '1 minute'),now())`,
    [
      genId('FAIL'),
      stage,
      sourceId,
      documentId,
      extractionJobId,
      key,
      JSON.stringify(payload || {}),
      String(errorCode || 'PROCESSING_ERROR').slice(0, 80),
      String(errorMessage || 'Error').slice(0, 400),
      Number(attempts || 1),
      status,
      Math.max(1, Number(retryMinutes) || 15),
    ]
  ).catch(() => {});
}

export async function recoverStuckJobs(env) {
  const srcReleased = await sqlQuery(
    env,
    "UPDATE recruitment_sources SET lease_owner = '', lease_until = NULL, updated_at = now() WHERE lease_until IS NOT NULL AND lease_until < now() RETURNING source_id"
  );
  const extRecovered = await sqlQuery(
    env,
    `UPDATE extraction_jobs
     SET status = CASE WHEN attempt_count >= max_attempts THEN 'DEAD_LETTER' ELSE 'PENDING' END,
         lease_owner = '',
         lease_until = NULL,
         error_code = 'LEASE_EXPIRED',
         next_retry_at = now() + INTERVAL '5 minutes',
         updated_at = now()
     WHERE status = 'LEASED' AND lease_until < now()
     RETURNING extraction_job_id, document_id, source_id, status`
  );
  for (const row of extRecovered.rows || []) {
    if (row.status === 'DEAD_LETTER') {
      await recordFailure(env, {
        stage: 'EXTRACT', sourceId: row.source_id, documentId: row.document_id,
        extractionJobId: row.extraction_job_id, errorCode: 'MAX_RETRIES_EXCEEDED', deadLetter: true,
      });
    }
  }
  return {
    sources_unlocked: srcReleased.rowCount || 0,
    jobs_recovered: extRecovered.rowCount || 0,
  };
}

export async function claimPendingExtractionJobs(env, { limit = 2, leaseOwner = genId('WKR') } = {}) {
  const safeLimit = Math.max(1, Math.min(10, Number(limit) || 2));
  // Use a MATERIALIZED CTE so PostgreSQL never re-evaluates LIMIT + FOR UPDATE SKIP LOCKED per outer row in a Nested Loop Semi Join.
  const res = await sqlQuery(
    env,
    `WITH claimed AS MATERIALIZED (
       SELECT extraction_job_id
       FROM extraction_jobs
       WHERE status = 'PENDING' AND next_retry_at <= now() AND (lease_until IS NULL OR lease_until < now())
       ORDER BY priority ASC, next_retry_at ASC, created_at ASC
       LIMIT $2::int
       FOR UPDATE SKIP LOCKED
     )
     UPDATE extraction_jobs AS e
     SET status = 'LEASED',
         lease_owner = $1,
         lease_until = now() + INTERVAL '5 minutes',
         attempt_count = attempt_count + 1,
         updated_at = now()
     FROM claimed
     WHERE e.extraction_job_id = claimed.extraction_job_id
       AND e.status = 'PENDING'
     RETURNING e.*`,
    [leaseOwner, safeLimit]
  );
  return res.rows || [];
}

/**
 * Process one claimed extraction_job safely with transient fetch, cache lookup,
 * rule-based extraction, Gemini API fallback, strict schema + evidence validation,
 * and immediate temporary buffer disposal (no PDF storage).
 */
export async function processSingleExtractionJob(env, jobRow, { fetcher = fetch, cfg = null, robotsCache = null } = {}) {
  cfg ||= await getAutomationConfig(env);
  const doc = await sqlOne(env, 'SELECT * FROM discovered_documents WHERE document_id = $1 LIMIT 1', [jobRow.document_id]);
  if (!doc) {
    await sqlQuery(env, "UPDATE extraction_jobs SET status = 'FAILED', error_message = 'Missing document row', lease_owner = '', lease_until = NULL WHERE extraction_job_id = $1", [jobRow.extraction_job_id]);
    return { status: 'FAILED', reason: 'MISSING_DOCUMENT' };
  }
  const source = await sqlOne(env, 'SELECT * FROM recruitment_sources WHERE source_id = $1 LIMIT 1', [doc.source_id]) || {};

  let pdfBytes = null;
  let htmlOrText = '';
  let contentHash = doc.content_hash || '';
  let finalUrl = doc.official_pdf_url || doc.canonical_url;

  try {
    // 1. Check Extraction Cache by content_hash before doing expensive remote AI calls
    if (contentHash) {
      const cached = await findCachedExtractionByHash(env, contentHash);
      if (cached) {
        const resultId = genId('EXR');
        const extractedObj = typeof cached.extracted_json === 'string' ? JSON.parse(cached.extracted_json) : cached.extracted_json;
        const val = validateExtractionPayload(extractedObj, { source, document: doc, publishingMode: cfg.publishing_mode });
        await sqlQuery(
          env,
          `INSERT INTO extraction_results (
             extraction_result_id, extraction_job_id, document_id, schema_version, extraction_source,
             model_id, content_hash, extracted_json, validation_status, validation_flags_json, publish_recommendation
           ) VALUES ($1,$2,$3,'1.0','CACHE',$4,$5,$6::jsonb,$7,$8::jsonb,$9)`,
          [
            resultId, jobRow.extraction_job_id, doc.document_id, cached.model_id || '', contentHash,
            JSON.stringify(val.normalized || extractedObj), val.validation_status, JSON.stringify(val.flags), val.publish_recommendation,
          ]
        );
        await sqlQuery(
          env,
          `UPDATE extraction_jobs SET status = 'VALIDATED', model_used = 'CACHE', lease_owner = '', lease_until = NULL, completed_at = now(), updated_at = now() WHERE extraction_job_id = $1`,
          [jobRow.extraction_job_id]
        );
        return { status: 'VALIDATED', extraction_result_id: resultId, cached: true, publish_recommendation: val.publish_recommendation };
      }
    }

    // 2. Transiently fetch document bytes in memory (NEVER persisted to R2 or disk)
    const targetUrl = doc.official_pdf_url || doc.canonical_url;
    const fetched = await safeFetchPublicResource(targetUrl, {
      fetcher,
      robotsCache,
      includeDiscoveryBoards: source.source_kind === 'discovery',
      maxBytes: Math.min(cfg.max_input_bytes, 10 * 1024 * 1024),
      timeoutMs: 12000,
    });
    finalUrl = fetched.url;
    if (fetched.status === 200 && fetched.bytes.byteLength > 0) {
      contentHash = await sha256HexBytes(fetched.bytes);
      const isPdf = fetched.bytes.byteLength >= 5 && new TextDecoder().decode(fetched.bytes.subarray(0, 5)) === '%PDF-';
      if (isPdf) {
        pdfBytes = fetched.bytes;
      } else {
        htmlOrText = new TextDecoder().decode(fetched.bytes);
      }
      await sqlQuery(
        env,
        `UPDATE discovered_documents SET content_hash = $2, official_pdf_url = CASE WHEN $3 THEN $4 ELSE official_pdf_url END, last_verified_at = now(), updated_at = now() WHERE document_id = $1`,
        [doc.document_id, contentHash, isPdf, isPdf ? finalUrl : '']
      );

      // If discovery deferred hashing, check cache by contentHash now before spending Gemini quota on duplicate/mirror PDFs
      if (!doc.content_hash) {
        const cachedAfterFetch = await findCachedExtractionByHash(env, contentHash);
        if (cachedAfterFetch) {
          const resultId = genId('EXR');
          const extractedObj = typeof cachedAfterFetch.extracted_json === 'string'
            ? JSON.parse(cachedAfterFetch.extracted_json)
            : cachedAfterFetch.extracted_json;
          const val = validateExtractionPayload(extractedObj, { source, document: doc, publishingMode: cfg.publishing_mode });
          await sqlQuery(
            env,
            `INSERT INTO extraction_results (
               extraction_result_id, extraction_job_id, document_id, schema_version, extraction_source,
               model_id, content_hash, extracted_json, validation_status, validation_flags_json, publish_recommendation
             ) VALUES ($1,$2,$3,'1.0','CACHE',$4,$5,$6::jsonb,$7,$8::jsonb,$9)`,
            [
              resultId, jobRow.extraction_job_id, doc.document_id, cachedAfterFetch.model_id || '', contentHash,
              JSON.stringify(val.normalized || extractedObj), val.validation_status, JSON.stringify(val.flags), val.publish_recommendation,
            ]
          );
          await sqlQuery(
            env,
            `UPDATE extraction_jobs SET status = 'VALIDATED', model_used = 'CACHE', lease_owner = '', lease_until = NULL, completed_at = now(), updated_at = now() WHERE extraction_job_id = $1`,
            [jobRow.extraction_job_id]
          );
          await sqlQuery(env, "UPDATE discovered_documents SET status = 'EXTRACTED', updated_at = now() WHERE document_id = $1", [doc.document_id]);
          return { status: 'VALIDATED', extraction_result_id: resultId, cached: true, publish_recommendation: val.publish_recommendation };
        }
      }
    }

    // 3. Rule-based extraction first (conserves free-tier quota)
    const ruleAttempt = runRuleBasedExtraction({ document: { ...doc, official_pdf_url: pdfBytes ? finalUrl : doc.official_pdf_url }, source, htmlOrText, isPdf: Boolean(pdfBytes) });
    let extractedPayload = ruleAttempt.extracted;
    let modelUsed = 'RULE_EXTRACTOR';
    let extractionSource = 'RULE';
    let injectionSignals = ruleAttempt.injection_signals || [];

    // 4. Invoke Gemini Flash-Lite when notification requires AI extraction
    if (!ruleAttempt.sufficient || jobRow.extraction_mode === 'GEMINI') {
      if (!cfg.gemini_enabled) {
        await sqlQuery(
          env,
          `UPDATE extraction_jobs
           SET status = 'PENDING', attempt_count = GREATEST(0, attempt_count - 1),
               error_code = 'GEMINI_DISABLED',
               error_message = 'Gemini extraction is paused in automation settings.',
               lease_owner = '', lease_until = NULL,
               next_retry_at = now() + INTERVAL '30 minutes', updated_at = now()
           WHERE extraction_job_id = $1`,
          [jobRow.extraction_job_id]
        );
        return { status: 'PAUSED_GEMINI_DISABLED', skipped: true };
      }
      const geminiRes = await extractWithGemini(env, {
        extractionJobId: jobRow.extraction_job_id,
        document: { ...doc, official_pdf_url: pdfBytes ? finalUrl : doc.official_pdf_url },
        source,
        pdfBytes,
        htmlOrText,
        fetcher,
        cfg,
      });
      extractedPayload = geminiRes.extracted;
      modelUsed = geminiRes.model_id;
      extractionSource = 'GEMINI';
      injectionSignals = [...new Set([...injectionSignals, ...(geminiRes.injection_signals || [])])];
    }

    const cleanEvidenceText = htmlOrText ? stripHtmlNoise(htmlOrText) : '';
    const validated = validateExtractionPayload(extractedPayload, {
      source,
      document: { ...doc, official_pdf_url: pdfBytes ? finalUrl : doc.official_pdf_url },
      publishingMode: cfg.publishing_mode,
      injectionSignals,
      sourceText: cleanEvidenceText,
    });

    const resultId = genId('EXR');
    await sqlQuery(
      env,
      `INSERT INTO extraction_results (
         extraction_result_id, extraction_job_id, document_id, schema_version, extraction_source,
         model_id, content_hash, extracted_json, validation_status, validation_flags_json, publish_recommendation
       ) VALUES ($1,$2,$3,'1.0',$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10)`,
      [
        resultId, jobRow.extraction_job_id, doc.document_id, extractionSource,
        modelUsed, contentHash,
        JSON.stringify(validated.normalized || extractedPayload),
        validated.validation_status, JSON.stringify(validated.flags), validated.publish_recommendation,
      ]
    );

    const evidenceRows = Array.isArray(extractedPayload?.evidence) ? extractedPayload.evidence.slice(0, 25) : [];
    if (evidenceRows.length) {
      const evParams = [];
      const evTuples = evidenceRows.map((ev, idx) => {
        const base = idx * 9;
        evParams.push(
          genId('EVD'),
          resultId,
          doc.document_id,
          String(ev.field_path || 'general').slice(0, 120),
          finalUrl,
          ev.page_number ?? null,
          String(ev.section_heading || '').slice(0, 160),
          String(ev.excerpt || '').slice(0, 500),
          ev.confidence ?? null
        );
        return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9})`;
      });
      await sqlQuery(
        env,
        `INSERT INTO extraction_evidence (evidence_id, extraction_result_id, document_id, field_path, source_url, page_number, section_heading, excerpt, confidence)
         VALUES ${evTuples.join(',')}`,
        evParams
      );
    }

    await sqlQuery(
      env,
      `UPDATE extraction_jobs
       SET status = $2, model_used = $3, error_code = '', error_message = '', lease_owner = '', lease_until = NULL, completed_at = now(), updated_at = now()
       WHERE extraction_job_id = $1`,
      [jobRow.extraction_job_id, validated.validation_status === 'INVALID' ? 'NEEDS_REVIEW' : 'VALIDATED', modelUsed]
    );
    await sqlQuery(env, "UPDATE discovered_documents SET status = 'EXTRACTED', updated_at = now() WHERE document_id = $1", [doc.document_id]);

    return {
      status: validated.validation_status === 'INVALID' ? 'NEEDS_REVIEW' : 'VALIDATED',
      extraction_result_id: resultId,
      publish_recommendation: validated.publish_recommendation,
      flags: validated.flags,
    };
  } catch (err) {
    const code = String(err?.code || 'EXTRACTION_ERROR').slice(0, 60);
    const exhausted = Number(jobRow.attempt_count || 1) >= Number(jobRow.max_attempts || cfg.retry_limit || 4);
    const retrySec = Number(err?.retryAfterSeconds || 60 * 2 ** Math.min(4, Number(jobRow.attempt_count || 1)));
    const nextStatus = ['INPUT_TOO_LARGE', 'PAID_MODEL_BLOCKED'].includes(code)
      ? 'NEEDS_REVIEW'
      : exhausted
        ? 'DEAD_LETTER'
        : 'PENDING';

    await sqlQuery(
      env,
      `UPDATE extraction_jobs
       SET status = $2, error_code = $3, error_message = $4, lease_owner = '', lease_until = NULL,
           next_retry_at = now() + ($5::int * INTERVAL '1 second'), updated_at = now()
       WHERE extraction_job_id = $1`,
      [jobRow.extraction_job_id, nextStatus, code, String(err?.message || '').slice(0, 350), Math.max(30, Math.round(retrySec))]
    );

    if (nextStatus === 'DEAD_LETTER' || nextStatus === 'NEEDS_REVIEW') {
      await recordFailure(env, {
        stage: 'EXTRACT',
        sourceId: doc.source_id,
        documentId: doc.document_id,
        extractionJobId: jobRow.extraction_job_id,
        errorCode: code,
        errorMessage: String(err?.message || ''),
        attempts: jobRow.attempt_count || 1,
        deadLetter: nextStatus === 'DEAD_LETTER',
      });
    }
    return { status: nextStatus, error: code };
  } finally {
    // Discard transient memory references immediately (Section 3)
    pdfBytes = null;
    htmlOrText = '';
    void detectPromptInjectionSignals;
  }
}

/**
 * Targeted Firebase Cloud Messaging Push Notification Dispatch (Section 18).
 * Sends notifications only to eligible matching candidates or users tracking the job/update.
 */
export async function dispatchTargetedAutomationPush(env, { jobIds = [], updateEvent = null, sendNow = true, fetcher = fetch } = {}) {
  const cfg = await getAutomationConfig(env);
  if (!cfg.notifications_enabled) return { sent: 0, queued: 0, skipped: 'notifications_disabled' };

  const targetList = [];

  // 1. Newly published jobs -> matched ELIGIBLE candidates ONLY
  for (const jobId of jobIds) {
    const job = await sqlOne(
      env,
      `SELECT j.job_id, j.job_title, j.slug, o.organisation_name
       FROM job_posts j LEFT JOIN organisations o ON o.organisation_id = j.organisation_id
       WHERE j.job_id = $1 AND j.publication_status = 'PUBLISHED' LIMIT 1`,
      [jobId]
    );
    if (!job || !job.slug) continue;

    const usersRes = await sqlQuery(
      env,
      `SELECT DISTINCT u.user_id, d.token_hash, d.token_ciphertext
       FROM candidate_match_results m
       JOIN users u ON u.user_id = m.user_id
       JOIN notification_preferences p ON p.user_id = u.user_id
       JOIN push_devices d ON d.user_id = u.user_id AND d.active = TRUE
       WHERE m.job_id = $1
         AND m.overall_status = 'ELIGIBLE'
         AND u.account_status = 'ACTIVE'
         AND p.push_enabled = TRUE
         AND p.push_consent_at IS NOT NULL`,
      [jobId]
    );
    for (const u of usersRes.rows || []) {
      targetList.push({
        user_id: u.user_id,
        token_hash: u.token_hash,
        token_ciphertext: u.token_ciphertext,
        job_id: jobId,
        category: 'NEW_JOB',
        title: `New eligible post: ${job.job_title}`.slice(0, 140),
        body: `${job.organisation_name || 'GovtMatch'} — You satisfy the eligibility conditions.`,
        path: `/jobs/${job.slug}`,
        dedupe_key: `auto_job:${jobId}:${u.token_hash}`,
      });
    }
  }

  // 2. Lifecycle updates (Admit Card / Result / Deadline Extension / Exam Date / Answer Key / Interview)
  // Targets ONLY candidates tracking/saving the job, or matching eligibility for this job (never spam all users).
  if (updateEvent && updateEvent.update_id) {
    const notifId = updateEvent.notification_id || '';
    const linkedJobId = updateEvent.job_ids?.[0] || '';
    const trackersRes = await sqlQuery(
      env,
      `SELECT DISTINCT u.user_id, d.token_hash, d.token_ciphertext
       FROM users u
       JOIN notification_preferences p ON p.user_id = u.user_id
       JOIN push_devices d ON d.user_id = u.user_id AND d.active = TRUE
       LEFT JOIN saved_jobs sj ON sj.user_id = u.user_id AND ($1 <> '' AND sj.job_id = $1)
       LEFT JOIN applications app ON app.user_id = u.user_id AND ($1 <> '' AND app.job_id = $1)
       LEFT JOIN candidate_match_results cm ON cm.user_id = u.user_id AND ($1 <> '' AND cm.job_id = $1 AND cm.overall_status = 'ELIGIBLE')
       WHERE u.account_status = 'ACTIVE'
         AND p.push_enabled = TRUE
         AND p.push_consent_at IS NOT NULL
         AND (sj.saved_id IS NOT NULL OR app.application_id IS NOT NULL OR cm.match_id IS NOT NULL)`,
      [linkedJobId || (notifId ? '' : '')]
    );
    const updRow = await sqlOne(env, 'SELECT slug, update_type, update_title FROM job_updates WHERE update_id = $1 LIMIT 1', [updateEvent.update_id]);
    for (const u of trackersRes.rows || []) {
      targetList.push({
        user_id: u.user_id,
        token_hash: u.token_hash,
        token_ciphertext: u.token_ciphertext,
        job_id: linkedJobId,
        category: updRow?.update_type || 'UPDATE',
        title: String(updRow?.update_title || 'Recruitment Update').slice(0, 140),
        body: 'Important update on a recruitment you follow in GovtMatch.',
        path: updRow?.slug ? `/updates/${updRow.slug}` : '/updates',
        dedupe_key: `auto_upd:${updateEvent.update_id}:${u.token_hash}`,
      });
    }
  }

  let queued = 0;
  let sent = 0;
  const fcmReady = firebaseConfigured(env);

  for (const item of targetList) {
    const deliveryId = crypto.randomUUID();
    const inserted = await sqlOne(
      env,
      `INSERT INTO notification_jobs (delivery_id, dedupe_key, user_id, token_hash, kind, payload_json, status)
       VALUES ($1,$2,$3,$4,'PUSH',$5,'PENDING')
       ON CONFLICT (dedupe_key) DO NOTHING
       RETURNING delivery_id`,
      [deliveryId, item.dedupe_key, item.user_id, item.token_hash, JSON.stringify({ path: item.path, title: item.title, category: item.category })]
    );
    if (!inserted) continue;
    queued++;

    let logStatus = 'QUEUED';
    let msgId = '';
    let errCode = '';
    if (sendNow && fcmReady) {
      try {
        const token = await decryptPushToken(env, item.token_ciphertext);
        msgId = await sendPush(env, token, { title: item.title, body: item.body, path: item.path, delivery_id: deliveryId });
        logStatus = 'SENT';
        sent++;
        await sqlQuery(env, "UPDATE notification_jobs SET status = 'SENT', sent_at = now() WHERE delivery_id = $1", [deliveryId]);
      } catch (err) {
        errCode = String(err?.code || 'FCM_ERROR').slice(0, 60);
        logStatus = errCode === 'UNREGISTERED' ? 'FAILED' : 'PENDING';
        if (errCode === 'UNREGISTERED') {
          await sqlQuery(env, 'DELETE FROM push_devices WHERE token_hash = $1', [item.token_hash]);
          await sqlQuery(env, "UPDATE notification_jobs SET status = 'FAILED', error_code = $2 WHERE delivery_id = $1", [deliveryId, errCode]);
        }
      }
    }

    await sqlQuery(
      env,
      `INSERT INTO notification_delivery_logs (
         log_id, delivery_id, event_id, user_id, job_id, channel, event_category,
         status, deep_link, provider_message_id, error_code
       ) VALUES ($1,$2,$3,$4,$5,'FCM_PUSH',$6,$7,$8,$9,$10)`,
      [genId('NDL'), deliveryId, item.dedupe_key, item.user_id, item.job_id || '', item.category, logStatus, item.path, msgId, errCode]
    ).catch(() => {});
  }

  void fetcher;
  return { queued, sent };
}

/**
 * Primary end-to-end 5-minute autonomous scheduler runner.
 */
export async function runAutonomousPipelineTick(env, {
  phase = 'all',
  requestUrl = '',
  waitUntil = null,
  fetcher = fetch,
  bypassEnabledCheck = false,
} = {}) {
  const cfg = await getAutomationConfig(env);
  if (!cfg.automation_enabled && !bypassEnabledCheck) {
    return { enabled: false, skipped: true };
  }

  const tickStartedAt = Date.now();
  const robotsCache = fetcher === fetch ? null : new Map();

  await seedDefaultSources(env).catch(() => {});
  const summary = {
    recovered: null,
    sources_scanned: 0,
    new_documents: 0,
    extractions_processed: 0,
    published_jobs: 0,
    updates_published: 0,
    notifications_queued: 0,
  };

  if (phase === 'all' || phase === 'retry' || phase === 'discover') {
    summary.recovered = await recoverStuckJobs(env);
  }

  if (phase === 'all' || phase === 'discover') {
    // Keep per-invocation work within Cloudflare Workers Free Plan's 50-subrequest and CPU/wall-clock limits.
    const discoverCap = phase === 'discover'
      ? Math.min(cfg.max_sources_per_tick, 3)
      : Math.min(cfg.max_sources_per_tick, 2);
    const dueSources = await claimDueSources(env, { maxSources: discoverCap });
    for (const source of dueSources) {
      if (Date.now() - tickStartedAt > 14000) break;
      const outcome = await crawlSingleSource(env, source, {
        fetcher,
        triggerType: 'CRON',
        limit: phase === 'discover' ? 8 : 3,
        pageLimit: 1,
        requestTimeoutMs: 7000,
        deferDocumentFetch: true,
      });
      await recordSourceRunAndRelease(env, source, outcome);
      summary.sources_scanned++;
      summary.new_documents += Number(outcome.new_documents || 0);
    }
  }

  if (phase === 'all' || phase === 'extract') {
    const extractElapsedOk = phase === 'extract' || Date.now() - tickStartedAt < 14000;
    const extractCap = phase === 'extract'
      ? Math.min(cfg.max_concurrent_jobs, 2)
      : summary.sources_scanned > 0 ? 1 : Math.min(cfg.max_concurrent_jobs, 2);
    const pendingJobs = extractElapsedOk
      ? await claimPendingExtractionJobs(env, { limit: extractCap })
      : [];
    for (const jobRow of pendingJobs) {
      if (Date.now() - tickStartedAt > 20000) break;
      const res = await processSingleExtractionJob(env, jobRow, { fetcher, cfg, robotsCache });
      summary.extractions_processed++;
      if (res.status === 'VALIDATED' && res.publish_recommendation === 'AUTO_PUBLISH' && cfg.publishing_mode === 'AUTO_VALIDATED') {
        const resRow = await sqlOne(env, 'SELECT * FROM extraction_results WHERE extraction_result_id = $1', [res.extraction_result_id]);
        const doc = await sqlOne(env, 'SELECT * FROM discovered_documents WHERE document_id = $1', [jobRow.document_id]);
        const src = await sqlOne(env, 'SELECT * FROM recruitment_sources WHERE source_id = $1', [doc.source_id]) || {};
        const pub = await publishExtractedRecord(env, {
          extractionResultId: res.extraction_result_id,
          document: doc,
          source: src,
          extracted: typeof resRow.extracted_json === 'string' ? JSON.parse(resRow.extracted_json) : resRow.extracted_json,
          publishPublicly: true,
          seoModel: resRow.model_id || '',
        });
        await sqlQuery(env, "UPDATE extraction_jobs SET status = 'PUBLISHED', updated_at = now() WHERE extraction_job_id = $1", [jobRow.extraction_job_id]);
        await sqlQuery(env, "UPDATE discovered_documents SET status = 'PUBLISHED', updated_at = now() WHERE document_id = $1", [doc.document_id]);
        if (pub.job_ids?.length) summary.published_jobs += pub.job_ids.length;
        if (pub.entry_kind === 'UPDATE' && pub.published) summary.updates_published++;
        const pushOut = await dispatchTargetedAutomationPush(env, {
          jobIds: pub.job_ids || [],
          updateEvent: pub.entry_kind === 'UPDATE' ? pub : null,
          fetcher,
        }).catch(() => ({ queued: 0 }));
        summary.notifications_queued += pushOut.queued || 0;
      }
    }
  }

  if ((summary.published_jobs > 0 || summary.updates_published > 0) && requestUrl) {
    await invalidatePublicJobsEdgeCache(requestUrl).catch(() => {});
    await refreshPublished(env, waitUntil).catch(() => {});
    triggerAutoIndexing(env, requestUrl, waitUntil);
  }

  // Periodic automated SEO audit (max once per 60 minutes, or dedicated ?phase=audit; skipped when discovery/extraction already used subrequest budget)
  if (phase === 'audit' || (phase === 'all' && summary.sources_scanned === 0 && summary.extractions_processed === 0 && Date.now() - tickStartedAt < 10000)) {
    try {
      const lastAudit = await sqlOne(env, 'SELECT created_at FROM seo_audit_runs ORDER BY created_at DESC LIMIT 1');
      const ageMs = lastAudit?.created_at ? Date.now() - Date.parse(lastAudit.created_at) : Infinity;
      if (phase === 'audit' || ageMs > 60 * 60 * 1000) {
        summary.seo_audit = await runAutomatedSeoAudit(env, { triggerType: 'CRON', autoFixSafe: true, maxAutoFixes: 2 });
      }
    } catch {}
  }

  await sqlQuery(
    env,
    `UPDATE automation_settings
     SET last_scheduler_run_at = now(),
         last_scheduler_status = 'SUCCESS',
         last_scheduler_summary_json = $1::jsonb,
         updated_at = now()
     WHERE id = 'main'`,
    [JSON.stringify(summary)]
  ).catch(() => {});

  return { enabled: true, summary };
}
