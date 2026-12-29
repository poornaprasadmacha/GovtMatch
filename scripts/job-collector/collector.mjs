import { createHash, randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { mkdir, readFile, writeFile, rename, open, unlink } from 'node:fs/promises';
import { SOURCES, isOfficialHost } from './sources.mjs';
import { createClient, cleanUrl } from './network.mjs';
import { parseListing, officialLinks, applicationLinks, classifyNotice } from './parse.mjs';
import { hashBytes, readPdf } from './pdf.mjs';
import { validateDraft } from './validate.mjs';
import { uploadCollectedToNeon } from './neon-upload.mjs';
import { isSqlConfigured } from '../../functions/_shared/databaseClient.js';

const DAY = 86400000;
const EXTRACTOR_VERSION = 1;
const idFor = url => createHash('sha256').update(url).digest('hex').slice(0, 24);
const dayInIndia = date => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata',
    year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const value = type => parts.find(p => p.type === type).value;
  return [value('year'), value('month'), value('day')].join('-');
};
const shortError = error => String(error?.message || error).replace(/[\r\n]/g, ' ').slice(0, 180);
const metadata = response => ({
  etag: String(response.headers.etag || '').slice(0, 500),
  modified: String(response.headers['last-modified'] || '').slice(0, 100)
});

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

async function writeJson(path, value) {
  const temporary = path + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  await rename(temporary, path);
}

async function saveDraft(root, item, draft, replace = false) {
  const path = join(root, 'drafts', item.id + '.json');
  const previous = await readJson(path, null);
  if (previous && !replace) return;
  if (previous) {
    // Preserve administrator edits, including edits to an incomplete draft.
    const snapshot = hashBytes(Buffer.from(JSON.stringify(previous)));
    await mkdir(join(root, 'revisions', item.id), { recursive: true });
    await writeJson(join(root, 'revisions', item.id, 'draft-' + snapshot + '.json'), previous);
  }
  await writeJson(path, draft);
}

async function acquireLock(root) {
  const path = join(root, 'run.lock');
  let file;
  try { file = await open(path, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') {
      const existing = await readJson(path, null);
      let isStale = false;
      if (existing && existing.host === hostname() && Number.isInteger(existing.pid)) {
        try { process.kill(existing.pid, 0); } catch (e) { if (e.code === 'ESRCH') isStale = true; }
      }
      if (!isStale && existing?.started_at && Date.now() - Date.parse(existing.started_at) > 15 * 60 * 1000) {
        isStale = true;
      }
      if (isStale) {
        await unlink(path).catch(() => {});
        file = await open(path, 'wx', 0o600);
      } else {
        throw new Error('Collection is locked. Check run.lock and ensure no collector is running before removing a stale lock.');
      }
    } else {
      throw error;
    }
  }
  try { await file.writeFile(JSON.stringify({ pid: process.pid, host: hostname(), started_at: new Date().toISOString() })); }
  finally { await file.close(); }
  return async () => { await unlink(path).catch(() => {}); };
}

async function pool(items, concurrency, fn) {
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) { const item = items[index++]; await fn(item); }
  }));
}

const single = (facts, key) => {
  const values = [...new Set((facts[key] || []).map(f => JSON.stringify(f.value)))];
  return values.length === 1 ? JSON.parse(values[0]) : null;
};

function makeDraft(item, document, extracted) {
  const facts = extracted?.facts || {};
  const officialUrl = document?.page_url || document?.url || (item.kind === 'official' ? item.url : '');
  const pdfUrl = document?.url || '';
  return {
    schema_version: 1, collector_id: item.id, review_status: 'NEEDS_REVIEW',
    entry_type: item.type || 'recruitment', update_type: item.update_type || '',
    discovered_from: item.source_ids, discovery_url: item.url, reference_url: item.reference_url || '',
    listing_urls: item.source_urls || [item.url],
    related_ids: item.related_ids || [],
    notification: {
      notification_title: item.title, advertisement_number: single(facts, 'advertisement_number') || '',
      organisation_id: '', official_source_url: officialUrl,
      notification_pdf_url: pdfUrl,
      application_url: item.application_links?.length === 1 ? item.application_links[0] : '',
      notification_date: single(facts, 'notification_date') || '',
      application_start_date: single(facts, 'application_start_date') || '',
      application_end_date: single(facts, 'application_end_date') || '',
      publication_status: 'DRAFT', source_verified_at: ''
    },
    update: item.type === 'update' ? {
      update_type: item.update_type || 'Corrigendum',
      update_title: item.title,
      advertisement_number: single(facts, 'advertisement_number') || '',
      official_url: pdfUrl || officialUrl,
      effective_date: single(facts, 'exam_date') || single(facts, 'notification_date') || '',
      notification_id: '',
      job_id: ''
    } : null,
    jobs: (extracted?.vacancy_rows || []).map(row => ({
      job_title: row.job_title, vacancy_number: row.vacancy_number || '', total_vacancies: row.total_vacancies,
      category_vacancies: { total: row.category_vacancies },
      horizontal_vacancies: row.horizontal_vacancies,
      source_page_reference: 'PDF page ' + row.page, review_status: 'NEEDS_REVIEW'
    })),
    document: document || null, extraction: extracted || null,
    review_notes: [
      'Check organisation, advertisement number, dates and the official document against the notice.',
      'Check every post, category count, horizontal reservation and backlog against the PDF.',
      'Add eligibility, fees, pay, application link and other missing fields in Admin after verification.',
      'No eligibility rules or candidate alerts have been created.'
    ]
  };
}

async function scanSource(source, state, client, limit, now) {
  const result = { id: source.id, name: source.name, url: source.url, status: 'ok',
    entries: [], pages: [], errors: [] };
  const scanPage = async url => {
    const cached = state.pages[url];
    const response = await client.get(url, cached?.limit >= limit ? cached : {});
    if (response.status === 304) {
      if (!cached) throw new Error('304 without a cached listing');
      result.pages.push({ url, status: 'unchanged' });
      return cached;
    }
    const type = String(response.headers['content-type'] || '');
    if (response.bytes.subarray(0, 5).toString() === '%PDF-') {
      throw new Error('Source is a PDF; use a listing page');
    }
    if (type && !/html|text\/plain/i.test(type)) throw new Error('Unexpected listing content type');
    const parsed = parseListing(response.bytes.toString('utf8'), response.url, source.kind, limit);
    const page = { ...metadata(response), ...parsed, limit, checked_at: now };
    state.pages[url] = page;
    result.pages.push({ url, status: parsed.entries.length ? 'read' : 'no_matching_entries' });
    return page;
  };
  try {
    const first = await scanPage(source.url);
    result.entries.push(...first.entries);
    if (!first.entries.length || (source.kind === 'discovery' && first.follow.length && result.entries.length < limit)) {
      for (const url of first.follow.slice(0, 2)) {
        try {
          const next = await scanPage(url);
          result.entries.push(...next.entries);
          if (source.kind === 'discovery' && result.entries.length >= limit) break;
        }
        catch (error) { result.errors.push({ url, error: shortError(error) }); }
      }
    }
    result.entries = [...new Map(result.entries.map(e => [e.identity || e.url, e])).values()].slice(0, limit);
    if (!result.entries.length) result.status = 'needs_browser_or_review';
    if (result.errors.length) result.status = 'partial';
  } catch (error) {
    result.status = 'failed'; result.errors.push({ url: source.url, error: shortError(error) });
  }
  return result;
}

async function enrichItem(item, state, client, root, now, ocr) {
  const itemUrl = new URL(item.url);
  if (itemUrl.hostname === 'rrb.indianrailways.gov.in' && itemUrl.pathname === '/getdata') {
    // This public listing uses a portal endpoint that can reject direct requests.
    // Preserve the official listing for ordinary browser review.
    item.status = 'PORTAL_REVIEW_NEEDED'; item.last_attempt_at = now; item.last_checked_at = now;
    const draft = makeDraft(item, null, null);
    draft.review_notes.push('Open the official RRB board page and locate the linked document in the normal browser. The listing alone does not identify the full notice.');
    await saveDraft(root, item, draft);
    return { status: item.status, changed: false };
  }
  let documentUrl = null, pageUrl = null;
  if (item.kind === 'discovery') {
    const response = await client.get(item.url, item.article_meta || {});
    if (response.status !== 304) {
      item.article_meta = metadata(response);
      item.official_links = officialLinks(response.bytes.toString('utf8'), response.url, item.type, item.update_type);
      item.application_links = applicationLinks(response.bytes.toString('utf8'), response.url);
    }
    const link = (item.official_links || []).find(l => l.pdf && l.score >= 5) ||
      (item.official_links || []).find(l => !l.pdf && l.score >= 5) ||
      (item.type === 'update' ? (item.official_links || []).find(l => l.score >= 2) : null);
    if (link) documentUrl = link.url;
    // Track linked corrigenda and additional notices independently.
    item.related_ids ||= [];
    for (const related of (item.official_links || []).filter(l => l.pdf && l.score >= 5 && l.url !== documentUrl)) {
      const id = idFor(related.url);
      if (!state.items[id]) {
        const classified = classifyNotice(related.label, related.url) || {
          type: /corrigendum|addendum|extension|revised|amendment|closing date/i.test(related.label) ? 'update' : 'recruitment',
          update_type: /corrigendum|addendum|extension|revised|amendment|closing date/i.test(related.label) ? 'Corrigendum' : ''
        };
        state.items[id] = { id, url: related.url, title: related.label,
          type: classified.type, update_type: classified.update_type,
          kind: 'official', source_ids: [...item.source_ids], discovered_via: item.id,
          first_seen_at: now, last_seen_at: now, status: 'QUEUED' };
      }
      if (!item.related_ids.includes(id)) item.related_ids.push(id);
    }
  } else documentUrl = item.url;

  let extracted = null, document = null, status = 'OFFICIAL_LINK_NEEDED';
  if (documentUrl && isOfficialHost(new URL(documentUrl).hostname)) {
    const reviewedCurrent = item.reviewed_hash && item.reviewed_hash === item.document_hash;
    const retryRead = !reviewedCurrent && (item.document_status === 'PDF_READ_FAILED' ||
      (ocr && item.document_status === 'SCANNED_PDF_NEEDS_REVIEW') ||
      item.extractor_version !== EXTRACTOR_VERSION);
    const oldMeta = item.document_meta?.url === documentUrl && !retryRead ? item.document_meta : {};
    let response = await client.get(documentUrl, { ...oldMeta, maxBytes: 12 * 1024 * 1024 });
    if (response.status === 304 && item.document_hash) {
      item.last_checked_at = now; item.last_attempt_at = now; item.error = '';
      item.status = item.document_status || item.status;
      return { status: 'unchanged_document', changed: false };
    }
    pageUrl = response.url;
    if (response.bytes.subarray(0, 5).toString() !== '%PDF-') {
      const applications = applicationLinks(response.bytes.toString('utf8'), response.url);
      if (applications.length) item.application_links = applications;
      const links = officialLinks(response.bytes.toString('utf8'), response.url, item.type, item.update_type);
      const pdf = links.find(l => l.pdf && l.score >= 5 && l.url !== documentUrl);
      if (pdf) {
        documentUrl = pdf.url;
        response = await client.get(documentUrl, { maxBytes: 12 * 1024 * 1024 });
      }
    }
    if (response.bytes.subarray(0, 5).toString() === '%PDF-') {
      const hash = hashBytes(response.bytes);
      item.document_meta = { ...metadata(response), url: documentUrl };
      if (hash === item.document_hash && !retryRead) {
        item.last_checked_at = now; item.last_attempt_at = now; item.error = '';
        item.status = item.document_status || item.status;
        return { status: 'unchanged_document', changed: false };
      }
      document = { url: response.url, page_url: pageUrl, sha256: hash, read_at: now };
      try {
        extracted = await readPdf(response.bytes);
        status = extracted.has_text ? 'DOCUMENT_READ_NEEDS_REVIEW' : 'SCANNED_PDF_NEEDS_REVIEW';
        if (!extracted.has_text && ocr) {
          try {
            const { ocrPdf } = await import('./ocr.mjs');
            extracted = await ocrPdf(response.bytes, extracted.page_count);
            if (extracted.has_text) status = 'OCR_NEEDS_REVIEW';
          } catch (error) { extracted.ocr_error = shortError(error); }
        }
      } catch (error) {
        status = 'PDF_READ_FAILED'; item.error = shortError(error);
      }
      item.document_hash = hash;
      item.extractor_version = EXTRACTOR_VERSION;
      item.document_status = status;
      const endDate = single(extracted?.facts || {}, 'application_end_date');
      item.end_date_candidate = endDate || '';
      item.closed_candidate = Boolean(endDate && endDate < dayInIndia(new Date(now)));
      const duplicate = Object.values(state.items).find(other => other.id !== item.id && other.document_hash === hash);
      item.duplicate_of = duplicate?.id || '';
    } else {
      document = { url: '', page_url: pageUrl, read_at: now };
      status = 'OFFICIAL_PAGE_ONLY';
    }
  }
  item.status = status; item.last_checked_at = now; item.last_attempt_at = now;
  if (status !== 'PDF_READ_FAILED') item.error = '';
  const draft = makeDraft(item, document, extracted);
  if (status === 'PDF_READ_FAILED') {
    draft.review_notes.push('PDF reader failed. Read the original document manually.');
  }
  if (item.duplicate_of) draft.duplicate_of = item.duplicate_of;
  await saveDraft(root, item, draft, Boolean(document?.sha256));
  return { status, changed: Boolean(document?.sha256) };
}

export async function collectJobs({ root, sourceIds, manualEntries = [], limit = 25, enrich = 20, drainQueue = false, refresh = false, ocr = false,
  upload = undefined, uploadOnly = false, env = null, client = createClient(), now = new Date(), concurrency = 6 } = {}) {
  if (!root) throw new Error('A local output directory is required');
  const selected = uploadOnly ? [] : (sourceIds?.length ? SOURCES.filter(s => sourceIds.includes(s.id)) : manualEntries.length ? [] : SOURCES);
  if (sourceIds?.some(id => !SOURCES.some(s => s.id === id))) throw new Error('Unknown source ID');
  await mkdir(root, { recursive: true });
  const unlock = await acquireLock(root);
  try {
    await mkdir(join(root, 'drafts'), { recursive: true });
    await mkdir(join(root, 'runs'), { recursive: true });
    const statePath = join(root, 'state.json');
    const state = await readJson(statePath, { version: 1, pages: {}, items: {}, sources: {} });
    if (state.version !== 1 || !state.pages || !state.items || !state.sources) throw new Error('Unsupported or invalid local state');
    const stamp = now.toISOString(), date = dayInIndia(now);
    const results = new Map();
    if (selected.length) {
      await pool(selected, concurrency, async source => {
        results.set(source.id, await scanSource(source, state, client, limit, stamp));
      });
    }
    const report = { date, started_at: stamp, new_items: 0, previously_seen: 0, updated_documents: 0,
      duplicate_documents: 0, enriched: [], sources: [] };
    for (const entry of manualEntries) {
      // eslint-disable-next-line no-control-regex
      const url = cleanUrl(entry.url), title = String(entry.title || '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 180);
      const reference = entry.reference ? cleanUrl(entry.reference) : '';
      if (!url || !title || (entry.reference && !reference)) throw new Error('Manual entry needs an approved HTTPS URL, title and valid optional source link');
      const id = idFor(url), old = state.items[id];
      const classified = classifyNotice(title, url) || {
        type: /corrigendum|addendum|extension|revised|amendment/i.test(title) ? 'update' : 'recruitment',
        update_type: /corrigendum|addendum|extension|revised|amendment/i.test(title) ? 'Corrigendum' : ''
      };
      if (old) {
        if (!old.source_ids.includes('manual')) old.source_ids.push('manual');
        if (!old.update_type && classified.update_type) old.update_type = classified.update_type;
        old.last_seen_at = stamp; report.previously_seen++;
      } else {
        state.items[id] = { id, url, title, type: classified.type, update_type: classified.update_type,
          kind: isOfficialHost(new URL(url).hostname) ? 'official' : 'discovery',
          source_ids: ['manual'], reference_url: reference, first_seen_at: stamp, last_seen_at: stamp, status: 'QUEUED' };
        report.new_items++;
      }
    }
    for (const source of selected) {
      const result = results.get(source.id);
      const previous = state.sources[source.id] || {};
      state.sources[source.id] = { status: result.status, last_attempt_at: stamp,
        last_success_at: result.status === 'ok' ? stamp : previous.last_success_at || '',
        errors: result.errors };
      for (const entry of result.entries) {
        const url = cleanUrl(entry.url);
        if (!url) continue;
        const id = idFor(entry.identity || url), old = state.items[id];
        if (old) {
          old.last_seen_at = stamp;
          if (!old.source_ids.includes(source.id)) old.source_ids.push(source.id);
          if (!old.update_type && entry.update_type) old.update_type = entry.update_type;
          old.source_urls ||= [old.url];
          if (!old.source_urls.includes(url)) old.source_urls.push(url);
          report.previously_seen++;
        } else {
          state.items[id] = { id, url, title: entry.title, type: entry.type, update_type: entry.update_type || '', kind: source.kind,
            source_ids: [source.id], source_urls: [url], first_seen_at: stamp, last_seen_at: stamp, status: 'QUEUED' };
          report.new_items++;
        }
      }
      report.sources.push({ id: source.id, status: result.status, count: result.entries.length,
        pages: result.pages, errors: result.errors });
    }
    // Save discovery before document processing, so interrupted runs retain the queue.
    await writeJson(statePath, state);
    const includeManual = manualEntries.length > 0 || !sourceIds?.length;
    const allowedIds = new Set([...(sourceIds?.length ? sourceIds : selected.map(s => s.id)), ...(includeManual ? ['manual'] : [])]);
    const visited = new Set();
    const due = () => uploadOnly ? [] : Object.values(state.items).filter(item => {
      if (visited.has(item.id)) return false;
      if (!item.source_ids.some(id => allowedIds.has(id))) return false;
      if (refresh || !item.last_attempt_at) return true;
      const interval = item.error || item.status === 'OFFICIAL_LINK_NEEDED' ? DAY :
        item.closed_candidate || item.status === 'PORTAL_REVIEW_NEEDED' ? 30 * DAY : 7 * DAY;
      return now.getTime() - Date.parse(item.last_attempt_at) >= interval;
    });
    // Round-robin sources so a large job board cannot starve official portals.
    const sourceTurns = [...selected.map(s => s.id), ...(includeManual ? ['manual'] : [])];
    let turn = 0;
    const maxEnrich = drainQueue ? Math.max(enrich, 1000) : enrich;
    for (let processed = 0; processed < maxEnrich && !uploadOnly; processed++) {
      const pending = due();
      if (!pending.length) break;
      const newest = pending.filter(item => !item.last_attempt_at && item.first_seen_at === stamp);
      const backlog = pending.filter(item => !item.last_attempt_at && item.first_seen_at !== stamp);
      const recheck = pending.filter(item => item.last_attempt_at);
      const preferred = [newest, newest, backlog, recheck][processed % 4];
      const pool = (preferred.length ? preferred : pending).sort((a, b) =>
        (a.last_attempt_at || a.first_seen_at).localeCompare(b.last_attempt_at || b.first_seen_at));
      let item;
      for (let i = 0; i < sourceTurns.length && !item; i++) {
        const id = sourceTurns[turn++ % sourceTurns.length];
        item = pool.find(candidate => candidate.source_ids[0] === id);
      }
      item ||= pool[0];
      visited.add(item.id);
      try {
        const oldHash = item.document_hash;
        const result = await enrichItem(item, state, client, root, stamp, ocr);
        if (oldHash && item.document_hash && oldHash !== item.document_hash) report.updated_documents++;
        if (item.duplicate_of) report.duplicate_documents++;
        report.enriched.push({ id: item.id, status: result.status });
      } catch (error) {
        item.last_attempt_at = stamp; item.error = shortError(error); item.status = 'FETCH_FAILED';
        report.enriched.push({ id: item.id, status: 'FETCH_FAILED', error: item.error });
      }
      await writeJson(statePath, state);
    }
    const shouldUpload = upload === true || (upload !== false && env && isSqlConfigured(env));
    if (shouldUpload) {
      const scopeIds = (sourceIds?.length || manualEntries.length)
        ? new Set(Object.values(state.items).filter(it => it.source_ids.some(id => allowedIds.has(id))).map(it => it.id))
        : null;
      report.neon_upload = await uploadCollectedToNeon({
        root, state, env, now, refresh, itemIds: scopeIds, readDraft: readJson
      });
      await writeJson(statePath, state);
    } else {
      report.neon_upload = {
        status: 'skipped',
        reason: upload === false ? 'Disabled via --no-upload' : 'DATABASE_URL not configured',
        organisations_created: 0, notifications_published: 0, jobs_published: 0,
        updates_published: 0, standalone_updates: 0, skipped_unready: 0, already_synced: 0, failed: 0, items: [], errors: []
      };
    }
    report.queued_remaining = due().length;
    const hardFailure = new Set(['FETCH_FAILED', 'OFFICIAL_LINK_NEEDED', 'PDF_READ_FAILED']);
    const softNotice = new Set(['OFFICIAL_PAGE_ONLY', 'PORTAL_REVIEW_NEEDED', 'SCANNED_PDF_NEEDS_REVIEW']);
    const review = Object.values(state.items).filter(item =>
      item.status !== 'QUEUED' &&
      (hardFailure.has(item.status) ||
        (softNotice.has(item.status) && !item.neon_synced_hash) ||
        (item.status === 'SCANNED_PDF_NEEDS_REVIEW') ||
        ((!item.reviewed_hash || item.reviewed_hash !== item.document_hash) && !item.neon_synced_hash)) &&
      (item.source_ids.includes('manual') || Date.parse(stamp) - Date.parse(item.last_seen_at) < 14 * DAY));
    review.sort((a, b) =>
      Number(Boolean(b.last_checked_at === stamp)) - Number(Boolean(a.last_checked_at === stamp)) ||
      Number(b.type === 'update') - Number(a.type === 'update') ||
      Number(Boolean(a.closed_candidate)) - Number(Boolean(b.closed_candidate)) ||
      b.first_seen_at.localeCompare(a.first_seen_at));
    report.review_queue_total = review.length;
    report.review_queue = review.slice(0, 50).map(item => ({
      id: item.id, title: item.title, status: item.status, url: item.url,
      draft: item.document_hash || ['OFFICIAL_LINK_NEEDED', 'OFFICIAL_PAGE_ONLY', 'PORTAL_REVIEW_NEEDED'].includes(item.status)
        ? 'drafts/' + item.id + '.json' : null, error: item.error || ''
    }));
    report.finished_at = new Date().toISOString();
    const runName = date + '-' + stamp.replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8) + '.json';
    await writeJson(join(root, 'runs', runName), report);
    await writeJson(join(root, 'runs', 'latest.json'), report);
    return report;
  } finally { await unlock(); }
}

// Only run after the administrator has reviewed the local document.
export async function markReviewed(root, id) {
  if (!/^[a-f0-9]{24}$/.test(id || '')) throw new Error('Invalid draft ID');
  const unlock = await acquireLock(root);
  try {
    const statePath = join(root, 'state.json'), state = await readJson(statePath, null);
    const item = state?.items?.[id];
    if (!item?.document_hash) throw new Error('A read official document is required');
    if (['FETCH_FAILED', 'OFFICIAL_LINK_NEEDED', 'OFFICIAL_PAGE_ONLY', 'PORTAL_REVIEW_NEEDED', 'PDF_READ_FAILED'].includes(item.status)) {
      throw new Error('Resolve the latest source or document failure before marking reviewed');
    }
    const path = join(root, 'drafts', id + '.json'), draft = await readJson(path, null);
    const validation = validateDraft(draft);
    if (validation.errors.length) throw new Error('Fix draft errors before marking reviewed');
    const stamp = new Date().toISOString();
    item.reviewed_hash = item.document_hash; item.reviewed_at = stamp;
    draft.review_status = 'REVIEWED_LOCALLY'; draft.reviewed_at = stamp;
    await writeJson(path, draft);
    await writeJson(statePath, state);
    return { warnings: validation.warnings };
  } finally { await unlock(); }
}
