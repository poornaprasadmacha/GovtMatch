/**
 * GovtMatch Autonomous Engine — Crawling, Change Detection, Lifecycle Event Classifier,
 * Deduplication & Parent Record Linking (Sections 4, 7, 13).
 * Runs natively in Cloudflare Workers (zero DOM dependency, uses parse5 / streaming regex).
 */

import { parse } from 'parse5';
import { sqlOne, sqlQuery } from '../databaseClient.js';
import { sanitizePublicUrl, isOfficialIndianHost, safeFetchPublicResource, sha256HexBytes } from './security.js';

export const LIFECYCLE_EVENT_TYPES = [
  'New recruitment',
  'Short notification',
  'Detailed notification',
  'Application commencement',
  'Application deadline extension',
  'Corrigendum',
  'Addendum',
  'Vacancy revision',
  'Eligibility revision',
  'Application correction window',
  'Examination schedule',
  'Examination postponement',
  'Examination cancellation',
  'Exam city intimation',
  'Admit card',
  'Hall ticket',
  'Provisional answer key',
  'Final answer key',
  'Objection window',
  'Examination result',
  'Cut-off marks',
  'Merit list',
  'Interview shortlist',
  'Interview schedule',
  'Skill test schedule',
  'Physical test schedule',
  'Document verification',
  'Medical examination',
  'Final selection list',
  'Waiting list',
  'Recruitment cancellation',
];

const LIFECYCLE_PATTERNS = [
  ['Recruitment cancellation', /\b(?:recruitment|exam(?:ination)?|notification|advertisement|post)\b.*\b(?:cancel(?:led|lation)?|withdrawn|annulled)\b|\b(?:cancel(?:led|lation)?|withdrawn|annulled)\b.*\b(?:recruitment|exam|notification|advt|post)\b/i],
  ['Examination cancellation', /\b(?:exam(?:ination)?|cbt|test)\b.*\b(?:cancel(?:led|lation)?)\b/i],
  ['Examination postponement', /\b(?:postpone(?:d|ment)?|reschedul(?:e|ed|ing)?|defer(?:red|ment)?)\b.*\b(?:exam(?:ination)?|cbt|test|interview)\b|\b(?:exam(?:ination)?|cbt|test|interview)\b.*\b(?:postpone(?:d|ment)?|reschedul(?:e|ed|ing)?)\b/i],
  ['Application deadline extension', /\b(?:last\s+date\s+extended|closing\s+date\s+extended|exten(?:d|ded|sion)\s+(?:of|for)\s+(?:last\s+date|closing\s+date|application|registration|submission)|re-?open(?:ed|ing)?\s+(?:of\s+)?(?:application|registration))\b/i],
  ['Application correction window', /\b(?:correction\s+window|edit\s+window|modify\s+application|application\s+correction)\b/i],
  ['Vacancy revision', /\b(?:revised\s+vacanc|tentative\s+vacanc|increase\s+(?:in|of)\s+vacanc|reduction\s+in\s+vacanc|vacancy\s+revision)\b/i],
  ['Eligibility revision', /\b(?:eligibility\s+revision|revised\s+eligibility|relaxation\s+in\s+eligibility|qualification\s+amendment)\b/i],
  ['Addendum', /\baddendum\b/i],
  ['Corrigendum', /\b(?:corrigendum|errata|amendment)\b/i],
  ['Exam city intimation', /\b(?:exam(?:ination)?\s+city|city\s+intimation)\b/i],
  ['Hall ticket', /\bhall[ -]?ticket\b/i],
  ['Admit card', /\b(?:e-?admit[ -]?card|admit[ -]?card|call[ -]?letter)\b/i],
  ['Final answer key', /\bfinal\s+answer[ -]?key\b/i],
  ['Provisional answer key', /\b(?:provisional\s+answer[ -]?key|tentative\s+answer[ -]?key|answer[ -]?key|response[ -]?sheet)\b/i],
  ['Objection window', /\bobjection\s+(?:window|tracker|link|notice|representation)\b/i],
  ['Waiting list', /\bwaiting\s+list|reserve\s+panel\b/i],
  ['Final selection list', /\bfinal\s+(?:selection|result|merit\s+list|panel|allotment)\b/i],
  ['Cut-off marks', /\bcut[- ]?off\s+marks?\b/i],
  ['Merit list', /\bmerit\s+list\b/i],
  ['Interview shortlist', /\b(?:interview\s+shortlist|shortlisted\s+for\s+interview)\b/i],
  ['Interview schedule', /\b(?:interview\s+(?:schedule|date|dates|list|call)|viva[- ]?voce)\b/i],
  ['Skill test schedule', /\b(?:skill\s+test|typing\s+test|trade\s+test|stenography)\s*(?:schedule|date|dates|notice)?\b/i],
  ['Physical test schedule', /\b(?:pet|pst|physical\s+(?:efficiency|standard)\s+test)\s*(?:schedule|date|dates|notice)?\b/i],
  ['Document verification', /\b(?:document\s+verification|dv\s+schedule|scrutiny\s+of\s+documents)\b/i],
  ['Medical examination', /\b(?:medical\s+exam(?:ination)?|re-?medical|dme|rme)\b/i],
  ['Examination result', /\b(?:exam(?:ination)?\s+results?|results?|score[ -]?cards?|mark[ -]?sheets?|shortlist)\b/i],
  ['Examination schedule', /\b(?:exam(?:ination)?\s+(?:date|dates|schedule|calendar|time\s*table)|cbt\s+(?:date|dates|schedule)|written\s+test\s+schedule|tier[- ]?[12i]+\s+schedule)\b/i],
  ['Application commencement', /\b(?:application\s+(?:commencement|starts?|begins?|open(?:s|ing)?)|online\s+registration\s+begins?)\b/i],
  ['Short notification', /\bshort\s+(?:notice|notification|advertisement)\b/i],
  ['Detailed notification', /\bdetailed\s+(?:notice|notification|advertisement|information\s+bulletin)\b/i],
];

const NOISE_RE = /\b(?:e-?tender|tender\s+notice|tenders?|procurement|quotation|auction|empane?lment\s+of\s+(?:vendor|agency|consultant|firm)|rozgar\s+mela|voting\s+results?|regulation\s*\d+(?:\(\d+\))?|(?:quarterly|half[- ]?yearly|annual|financial|un-?audited|audited)\s+results?|board\s+meeting|shareholding\s+pattern|investor(?:s|\s+relations|\s+presentation)|dividend|balance\s+sheet|annual\s+report|assignment\s+results?|browse\s+and\s+view|archives?\s+of\s+results?|latest\s+results?|various\s+results?)\b/i;
const NOISE_URL_RE = /(?:voting-results|quarterly-results|annual-results|financial-results|regulation-44|\/investors?\/|\/financials?\/|annual-report|assignment-result|browse-and-view)/i;
const JOB_SIGNAL_RE = /\b(?:recruit(?:ment)?|vacanc(?:y|ies)|advertis(?:ement|ed)|employment|appointment|engagement|notification|advt\.?|apprentice)\b/i;
const GENERIC_LINK_RE = /^(?:home|about|contact|login|sign\s*in|register|careers?|recruitment|vacancies|results?|admit\s*cards?|hall\s*tickets?|answer\s*keys?|notices?|notifications?|more|view\s+all|read\s+more|download\s+(?:admit\s*card|hall\s*ticket|result)|status\s+of\s+candidates(?:\/download\s+admit\s*card)?|limited\s+dept\.?\s+exam\s+marksheet)$/i;
const SPECIFIC_UPDATE_IDENTITY_RE = /(?:\b(?:advt\.?|advertisement|cen|no\.?)\s*[:#-]?\s*[a-z0-9/_-]{2,}|[a-z0-9]+\/[a-z0-9/_-]{2,}|\b20[23]\d\b|\b(?:crp|cgl|chsl|mts|je|cds|nda|capf|ies|ese|gate|net|ctet|upsc|ssc|rrb|rrc|ibps|sbi)\b|\bpost(?:s|\s+code)?\s*[a-z0-9/-]*\d|\b(?:assistant|officer|engineer|scientist|fellow|professor|director|inspector|constable|clerk|manager|technician|apprentice|calendar|registrar|medical|teaching|programme)\b)/i;

function stripScrapedDateAndNonLatin(value) {
  return String(value || '')
    .replace(/^(?:\d{1,2}[-/.\s]+(?:[A-Za-z]{3,9}|\d{1,2})[-/.\s]+20\d{2})\s*[:|-]?\s*/i, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyLifecycleEvent(title, url = '') {
  const clean = stripScrapedDateAndNonLatin(title);
  if (!clean || clean.length < 10 || /\.{2,}$/.test(clean)) return null;
  if (NOISE_RE.test(clean) || NOISE_URL_RE.test(String(url || '')) || GENERIC_LINK_RE.test(clean)) return null;
  for (const [eventType, re] of LIFECYCLE_PATTERNS) {
    if (re.test(clean)) {
      if (!SPECIFIC_UPDATE_IDENTITY_RE.test(clean)) return null;
      return { document_type: 'UPDATE', event_type: eventType };
    }
  }
  if (JOB_SIGNAL_RE.test(clean) || /\.pdf(?:$|\?)/i.test(url)) {
    if (JOB_SIGNAL_RE.test(clean) || /\b(?:advt|notification|recruit|vacanc)\b/i.test(url)) {
      return { document_type: 'RECRUITMENT', event_type: 'New recruitment' };
    }
  }
  return null;
}

export function normalizeTitle(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\b(?:latest|apply\s+online|download|official|20\d{2}|notification|recruitment)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function extractAdvertisementHint(text) {
  const m = /\b(?:advt\.?|advertisement|cen|notice)\s*(?:no\.?|number)?\s*[:#-]?\s*([A-Za-z0-9/_-]{3,40})/i.exec(String(text || ''));
  return m ? m[1].trim() : '';
}

function getAttr(node, name) {
  return node.attrs?.find((a) => a.name === name)?.value || '';
}

function textOf(node, maxLen = 220) {
  let out = '';
  function walk(n) {
    if (out.length > maxLen * 2 || ['script', 'style', 'noscript', 'svg'].includes(n.tagName)) return;
    if (n.nodeName === '#text') {
      out += ' ' + n.value;
      return;
    }
    for (const child of n.childNodes || []) walk(child);
  }
  walk(node);
  return out.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function extractListingEntries(html, baseUrl, source = {}, limit = 25) {
  const root = parse(String(html || ''));
  const entries = new Map();
  const isDiscovery = source.source_kind === 'discovery';
  const rules = typeof source.extraction_rules_json === 'string'
    ? (() => { try { return JSON.parse(source.extraction_rules_json); } catch { return {}; } })()
    : (source.extraction_rules_json || {});
  const excludeRe = rules.exclude_pattern ? new RegExp(rules.exclude_pattern, 'i') : null;

  function visit(node) {
    if (['script', 'style', 'noscript', 'svg', 'footer', 'nav'].includes(node.tagName)) return;
    if (node.tagName === 'a') {
      const href = getAttr(node, 'href');
      const url = sanitizePublicUrl(href, baseUrl, { includeDiscoveryBoards: isDiscovery });
      if (url && url !== baseUrl) {
        const label = stripScrapedDateAndNonLatin(textOf(node, 200));
        if (!excludeRe || !excludeRe.test(label + ' ' + url)) {
          const classified = classifyLifecycleEvent(label, url);
          if (classified) {
            entries.set(url, {
              url,
              title: label,
              normalised_title: normalizeTitle(label),
              advertisement_hint: extractAdvertisementHint(label),
              is_pdf: /\.pdf(?:$|\?)/i.test(url),
              ...classified,
            });
          }
        }
      }
    }
    for (const child of node.childNodes || []) visit(child);
  }
  visit(root);

  // Extract official UPSC Next.js JSON PDF entries cleanly (without script execution)
  if (!isDiscovery && /(^|\.)upsc\.gov\.in$/i.test(new URL(baseUrl).hostname)) {
    const matches = String(html || '').matchAll(/"advertisementNumber":"([^"]+)"[^{}]{0,400}?"pdfEnglishUrl":"([^"]+\.pdf)"/gi);
    for (const m of matches) {
      const url = sanitizePublicUrl(m[2], baseUrl, { includeDiscoveryBoards: false });
      if (url && !entries.has(url)) {
        entries.set(url, {
          url,
          title: `UPSC Advertisement No. ${m[1]}`,
          normalised_title: normalizeTitle(`UPSC ${m[1]}`),
          advertisement_hint: m[1].trim(),
          is_pdf: true,
          document_type: 'RECRUITMENT',
          event_type: 'New recruitment',
        });
      }
    }
  }

  return Array.from(entries.values()).slice(0, limit);
}

/**
 * Resolve parent recruitment record for lifecycle updates using advertisement number,
 * official URL trail, or conservative same-org title match.
 */
export async function resolveParentRecruitment(env, { organisationId, advertisementNumber, year, url, title }) {
  const advt = String(advertisementNumber || '').trim();
  if (advt.length >= 3) {
    const byAdvt = await sqlOne(
      env,
      `SELECT r.record_id, r.notification_id,
              COALESCE((SELECT p.job_id FROM recruitment_posts p WHERE p.record_id = r.record_id LIMIT 1),
                       (SELECT j.job_id FROM job_posts j WHERE j.notification_id = r.notification_id LIMIT 1), '') AS job_id
       FROM recruitment_records r
       WHERE ($1 = '' OR r.organisation_id = $1)
         AND lower(btrim(r.advertisement_number)) = lower(btrim($2))
         AND ($3 = '' OR r.recruitment_year = $3)
       ORDER BY r.created_at DESC
       LIMIT 1`,
      [organisationId || '', advt, year || '']
    );
    if (byAdvt) return { resolution_status: 'LINKED', ...byAdvt };

    const byNotif = await sqlOne(
      env,
      `SELECT n.notification_id, '' AS record_id,
              COALESCE((SELECT j.job_id FROM job_posts j WHERE j.notification_id = n.notification_id LIMIT 1), '') AS job_id
       FROM notifications n
       WHERE ($1 = '' OR n.organisation_id = $1)
         AND lower(btrim(n.advertisement_number)) = lower(btrim($2))
       ORDER BY n.created_at DESC
       LIMIT 1`,
      [organisationId || '', advt]
    );
    if (byNotif) return { resolution_status: 'LINKED', ...byNotif };
  }

  if (url) {
    const byUrl = await sqlOne(
      env,
      `SELECT record_id, notification_id, '' AS job_id
       FROM recruitment_records
       WHERE official_notification_url = $1 OR notification_pdf_url = $1
       LIMIT 1`,
      [url]
    );
    if (byUrl) return { resolution_status: 'LINKED', ...byUrl };
  }

  const cleanNorm = normalizeTitle(title);
  if (organisationId && cleanNorm.length >= 10) {
    const byOrg = await sqlOne(
      env,
      `SELECT r.record_id, r.notification_id,
              COALESCE((SELECT j.job_id FROM job_posts j WHERE j.notification_id = r.notification_id LIMIT 1), '') AS job_id
       FROM recruitment_records r
       WHERE r.organisation_id = $1
         AND ($2 = '' OR r.recruitment_year = $2)
         AND lower(r.recruitment_title) ILIKE '%' || $3 || '%'
       ORDER BY r.created_at DESC
       LIMIT 1`,
      [organisationId, year || '', cleanNorm.slice(0, 40)]
    );
    if (byOrg) return { resolution_status: 'LINKED', ...byOrg };
  }

  return { resolution_status: 'UNRESOLVED', record_id: '', notification_id: '', job_id: '' };
}

/**
 * Deduplicate and register a discovered URL + hash in Neon, creating an idempotent
 * extraction_job whenever new or modified content is seen.
 */
export async function registerDiscoveredDocument(
  env,
  source,
  entry,
  { fetcher = fetch, deferFetch = false, existingDocsByUrl = null, robotsCache = null } = {}
) {
  const canonicalUrl = sanitizePublicUrl(entry.url, source.recruitment_page_url, {
    includeDiscoveryBoards: source.source_kind === 'discovery',
  });
  if (!canonicalUrl) return { action: 'skipped_unapproved' };

  const existingByUrl = existingDocsByUrl instanceof Map
    ? (existingDocsByUrl.get(canonicalUrl) || null)
    : await sqlOne(
        env,
        'SELECT * FROM discovered_documents WHERE canonical_url = $1 LIMIT 1',
        [canonicalUrl]
      );

  // Fast skip during batch discovery when document URL and title/event already recorded
  if (
    deferFetch &&
    existingByUrl &&
    !entry.force_recheck &&
    String(existingByUrl.normalised_title || '') === String(entry.normalised_title || '') &&
    String(existingByUrl.event_type || '') === String(entry.event_type || existingByUrl.event_type || '')
  ) {
    return { action: 'unchanged', document_id: existingByUrl.document_id };
  }

  // If official host PDF URL, check lightweight headers or fingerprint safely when new or flagged
  let contentHash = existingByUrl?.content_hash || '';
  let etag = existingByUrl?.etag || '';
  let modified = existingByUrl?.last_modified || '';
  let pdfUrl = entry.is_pdf && isOfficialIndianHost(new URL(canonicalUrl).hostname) ? canonicalUrl : (existingByUrl?.official_pdf_url || '');

  // Transiently compute content hash if this is an official link and has no hash yet (or if existing needs change check)
  // Batch crawls defer per-link HTTP fetching to extraction so Worker subrequests stay well below Cloudflare Free tier's 50 limit.
  let bytesForFingerprint = null;
  if (!deferFetch && isOfficialIndianHost(new URL(canonicalUrl).hostname) && (!existingByUrl || entry.force_recheck)) {
    try {
      const res = await safeFetchPublicResource(canonicalUrl, {
        fetcher,
        robotsCache,
        etag,
        modified,
        maxBytes: 4 * 1024 * 1024,
        timeoutMs: 12000,
      });
      if (res.status === 304) {
        await sqlQuery(env, 'UPDATE discovered_documents SET last_verified_at = now(), updated_at = now() WHERE document_id = $1', [existingByUrl.document_id]);
        return { action: 'unchanged', document_id: existingByUrl.document_id };
      }
      contentHash = await sha256HexBytes(res.bytes);
      etag = res.etag;
      modified = res.modified;
      if (res.bytes.byteLength >= 5 && new TextDecoder().decode(res.bytes.subarray(0, 5)) === '%PDF-') {
        pdfUrl = res.url;
      }
      // Explicitly drop bytes reference immediately after hashing (Section 3: no permanent PDF storage)
      bytesForFingerprint = null;
    } catch {
      // Leave hash empty so extraction worker handles retry with backoff
    }
  }
  void bytesForFingerprint;

  const fingerprintSeed = JSON.stringify([
    source.organisation_id || '',
    (entry.advertisement_hint || '').toLowerCase(),
    contentHash || '',
    entry.normalised_title || '',
  ]);
  const fingerprint = contentHash || (await sha256HexBytes(new TextEncoder().encode(fingerprintSeed)));

  // Case 1: Identical PDF / content published under a DIFFERENT URL (Section 13 duplicate handling)
  if (contentHash) {
    const duplicateByHash = await sqlOne(
      env,
      'SELECT * FROM discovered_documents WHERE (content_hash = $1 OR document_fingerprint = $1) AND canonical_url <> $2 LIMIT 1',
      [contentHash, canonicalUrl]
    );
    if (duplicateByHash) {
      let alts = [];
      try {
        alts = Array.isArray(duplicateByHash.alternate_urls_json)
          ? duplicateByHash.alternate_urls_json
          : JSON.parse(duplicateByHash.alternate_urls_json || '[]');
      } catch {}
      if (!alts.includes(canonicalUrl)) alts.push(canonicalUrl);
      await sqlQuery(
        env,
        `UPDATE discovered_documents
         SET alternate_urls_json = $2::jsonb, last_verified_at = now(), updated_at = now()
         WHERE document_id = $1`,
        [duplicateByHash.document_id, JSON.stringify(alts.slice(0, 20))]
      );
      return { action: 'deduplicated_same_hash', document_id: duplicateByHash.document_id };
    }
  }

  // Case 2: Same URL, unchanged hash
  if (existingByUrl && contentHash && existingByUrl.content_hash === contentHash) {
    await sqlQuery(
      env,
      'UPDATE discovered_documents SET last_verified_at = now(), updated_at = now() WHERE document_id = $1',
      [existingByUrl.document_id]
    );
    return { action: 'unchanged', document_id: existingByUrl.document_id };
  }

  // Case 3: New or modified document
  const docId = existingByUrl?.document_id || ('DOC_' + crypto.randomUUID().replace(/-/g, '').slice(0, 14));
  const isChanged = Boolean(existingByUrl && (!contentHash || existingByUrl.content_hash !== contentHash));

  await sqlQuery(
    env,
    `INSERT INTO discovered_documents (
       document_id, source_id, organisation_id, canonical_url, document_type, event_type,
       title, normalised_title, advertisement_number, official_page_url, official_pdf_url,
       official_website, content_hash, document_fingerprint, etag, last_modified,
       status, last_verified_at, first_seen_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'QUEUED',now(),now(),now())
     ON CONFLICT (canonical_url) DO UPDATE SET
       title = EXCLUDED.title,
       event_type = EXCLUDED.event_type,
       document_type = EXCLUDED.document_type,
       advertisement_number = CASE WHEN EXCLUDED.advertisement_number <> '' THEN EXCLUDED.advertisement_number ELSE discovered_documents.advertisement_number END,
       official_pdf_url = CASE WHEN EXCLUDED.official_pdf_url <> '' THEN EXCLUDED.official_pdf_url ELSE discovered_documents.official_pdf_url END,
       content_hash = CASE WHEN EXCLUDED.content_hash <> '' THEN EXCLUDED.content_hash ELSE discovered_documents.content_hash END,
       document_fingerprint = EXCLUDED.document_fingerprint,
       etag = EXCLUDED.etag,
       last_modified = EXCLUDED.last_modified,
       status = 'QUEUED',
       last_verified_at = now(),
       updated_at = now()`,
    [
      docId,
      source.source_id,
      source.organisation_id || '',
      canonicalUrl,
      entry.document_type || 'RECRUITMENT',
      entry.event_type || 'New recruitment',
      String(entry.title || '').slice(0, 300),
      String(entry.normalised_title || '').slice(0, 300),
      String(entry.advertisement_hint || '').slice(0, 80),
      canonicalUrl,
      pdfUrl,
      source.official_website || '',
      contentHash,
      fingerprint,
      etag,
      modified,
    ]
  );

  // Queue extraction job idempotently per (document_id, fingerprint/revision)
  const idempotencyKey = `extract:${docId}:${contentHash || fingerprint}`;
  const mode = entry.document_type === 'UPDATE' ? 'HYBRID' : 'GEMINI';
  const priorityNum = source.priority === 'CRITICAL' ? 10 : source.priority === 'HIGH' ? 25 : 50;
  const jobId = 'EXJ_' + crypto.randomUUID().replace(/-/g, '').slice(0, 14);

  const insertedJob = await sqlOne(
    env,
    `INSERT INTO extraction_jobs (
       extraction_job_id, document_id, source_id, extraction_mode, priority, status, idempotency_key
     ) VALUES ($1,$2,$3,$4,$5,'PENDING',$6)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING extraction_job_id`,
    [jobId, docId, source.source_id, mode, priorityNum, idempotencyKey]
  );

  return {
    action: isChanged ? 'changed' : 'new',
    document_id: docId,
    extraction_job_id: insertedJob?.extraction_job_id || null,
  };
}

/**
 * Scan a single claimed or manual source and record discovered/changed documents.
 */
export async function crawlSingleSource(
  env,
  source,
  {
    fetcher = fetch,
    triggerType = 'CRON',
    limit = 8,
    pageLimit = null,
    requestTimeoutMs = 8000,
    deferDocumentFetch = true,
  } = {}
) {
  const startedAt = new Date();
  const effectivePageLimit = Math.max(1, Math.min(3, Number(pageLimit) || (triggerType === 'CRON' ? 1 : 2)));
  const urlsToScan = [
    source.feed_url,
    source.recruitment_page_url,
    source.admit_card_page_url,
    source.results_page_url,
    source.careers_page_url,
  ].filter(Boolean);
  const uniqueUrls = [...new Set(urlsToScan)].slice(0, effectivePageLimit);
  const robotsCache = new Map();

  let pagesFetched = 0;
  let linksDiscovered = 0;
  let newDocuments = 0;
  let changedDocuments = 0;
  let lastEtag = '';
  let lastModified = '';
  let lastHash = '';
  const errors = [];

  // Prefetch existing documents for this source in 1 query to avoid N+1 Neon subrequests
  const existingDocsByUrl = new Map();
  if (source.source_id) {
    const existingRes = await sqlQuery(
      env,
      `SELECT document_id, canonical_url, normalised_title, content_hash, event_type, etag, last_modified, official_pdf_url
       FROM discovered_documents
       WHERE source_id = $1
       LIMIT 250`,
      [source.source_id]
    ).catch(() => ({ rows: [] }));
    for (const row of existingRes.rows || []) {
      existingDocsByUrl.set(row.canonical_url, row);
    }
  }

  for (const pageUrl of uniqueUrls) {
    try {
      const res = await safeFetchPublicResource(pageUrl, {
        fetcher,
        robotsCache,
        includeDiscoveryBoards: source.source_kind === 'discovery',
        etag: pageUrl === source.recruitment_page_url ? (source.last_etag || '') : '',
        modified: pageUrl === source.recruitment_page_url ? (source.last_modified || '') : '',
        maxBytes: 4 * 1024 * 1024,
        timeoutMs: requestTimeoutMs,
      });
      pagesFetched++;
      if (res.status === 304) continue;
      lastEtag = res.etag || lastEtag;
      lastModified = res.modified || lastModified;
      lastHash = await sha256HexBytes(res.bytes);

      const html = new TextDecoder().decode(res.bytes);
      const entries = extractListingEntries(html, res.url, source, 25);
      linksDiscovered += entries.length;

      for (const entry of entries) {
        if (newDocuments + changedDocuments >= limit) break;
        const reg = await registerDiscoveredDocument(env, source, entry, {
          fetcher,
          deferFetch: deferDocumentFetch,
          existingDocsByUrl,
          robotsCache,
        });
        if (reg.action === 'new') {
          newDocuments++;
          existingDocsByUrl.set(entry.url, { document_id: reg.document_id, normalised_title: entry.normalised_title, event_type: entry.event_type });
        } else if (reg.action === 'changed') {
          changedDocuments++;
        }
      }
    } catch (err) {
      errors.push({ url: pageUrl, code: err?.code || 'FETCH_ERROR', message: String(err?.message || 'Error').slice(0, 180) });
    }
  }

  const status = errors.length === 0 ? 'SUCCESS' : pagesFetched > 0 ? 'PARTIAL' : 'FAILED';
  return {
    status,
    trigger_type: triggerType,
    pages_fetched: pagesFetched,
    links_discovered: linksDiscovered,
    new_documents: newDocuments,
    changed_documents: changedDocuments,
    etag: lastEtag,
    modified: lastModified,
    content_hash: lastHash,
    error: errors[0]?.message || '',
    errors,
    started_at: startedAt.toISOString(),
    duration_ms: Date.now() - startedAt.getTime(),
  };
}
