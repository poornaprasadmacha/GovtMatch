import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { SOURCES } from './job-collector/sources.mjs';
import { collectJobs, markReviewed } from './job-collector/collector.mjs';
import { loadCollectorEnv, redactDbError } from './job-collector/neon-upload.mjs';

const root = fileURLToPath(new URL('../.local/job-collector/', import.meta.url));
const args = process.argv.slice(2);
const options = { root, sourceIds: [], limit: 25, enrich: 20 };
let list = false, help = false, noUpload = false;
let addUrl = '', title = '', reference = '', reviewedId = '';
try {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--list-sources') list = true;
    else if (arg === '--refresh') options.refresh = true;
    else if (arg === '--ocr') options.ocr = true;
    else if (arg === '--drain-queue') options.drainQueue = true;
    else if (arg === '--no-upload') noUpload = true;
    else if (arg === '--upload-only') options.uploadOnly = true;
    else if (arg === '--mark-reviewed') {
      reviewedId = args[++i];
      if (!reviewedId || args.length !== 2) throw new Error('--mark-reviewed requires one draft ID and no other options');
    }
    else if (arg === '--add-url' || arg === '--title' || arg === '--from') {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(arg + ' needs a value');
      if (arg === '--add-url') addUrl = value;
      else if (arg === '--title') title = value;
      else reference = value;
    }
    else if (arg === '--source') {
      const id = args[++i];
      if (!SOURCES.some(s => s.id === id)) throw new Error('Unknown or missing source ID. Use --list-sources.');
      options.sourceIds.push(id);
    } else if (arg === '--limit' || arg === '--enrich') {
      const raw = args[++i], value = Number(raw);
      const min = arg === '--limit' ? 1 : 0, max = arg === '--limit' ? 100 : 200;
      if (!raw || !/^\d+$/.test(raw) || value < min || value > max) throw new Error(arg + ' must be ' + min + ' to ' + max);
      options[arg.slice(2)] = value;
    } else throw new Error('Unknown option: ' + arg);
  }
  if (noUpload && options.uploadOnly) throw new Error('Cannot combine --no-upload and --upload-only');
  if ((title || reference) && !addUrl) throw new Error('--title and --from require --add-url');
  if (addUrl && !title) throw new Error('--add-url requires --title');
  if (addUrl) options.manualEntries = [{ url: addUrl, title, reference }];
  if (help) {
    console.log('GovtMatch job collector & Neon publisher\n\nnpm run collectjobs -- [options]\n' +
      '  --list-sources       List source IDs and URLs without network access\n' +
      '  --source ID          Scan one source; repeat to select several\n' +
      '  --limit N            Maximum listing entries per source, 1-100 (default 25)\n' +
      '  --enrich N           Maximum queued documents to process, 0-200 (default 20)\n' +
      '  --refresh            Recheck due and previously checked documents\n' +
      '  --drain-queue        Process all queued/due documents in this run\n' +
      '  --ocr                Try local OCR for scanned PDFs (requires pdftoppm and tesseract)\n' +
      '  --no-upload          Collect locally without uploading to Neon\n' +
      '  --upload-only        Upload already-collected local items to Neon without scanning\n' +
      '  --add-url URL        Queue a discovered public notice instead of scanning all sources\n' +
      '  --title TEXT         Title for --add-url\n' +
      '  --from URL           Optional approved discovery source for --add-url\n' +
      '  --mark-reviewed ID   Mark a locally checked document as reviewed\n' +
      '  --help               Show this help\n\nOutput: .local/job-collector/');
  } else if (list) {
    for (const source of SOURCES) console.log(source.id + '\t' + source.group + '\t' + source.url);
  } else if (reviewedId) {
    const result = await markReviewed(root, reviewedId);
    console.log('Marked reviewed locally. No database changes were made.');
    for (const warning of result.warnings) console.log('  Review note: ' + warning);
  } else {
    options.upload = !noUpload;
    if (!noUpload) options.env = loadCollectorEnv();
    const report = await collectJobs(options);
    const counts = {};
    for (const source of report.sources) counts[source.status] = (counts[source.status] || 0) + 1;
    const sourceSummary = Object.entries(counts).map(([k, v]) => k + ': ' + v).join(' | ');
    console.log('GovtMatch collection · ' + report.date + ' (India time)');
    console.log('Sources: ' + report.sources.length + (sourceSummary ? ' | ' + sourceSummary : ''));
    console.log('New listings: ' + report.new_items + ' | Previously seen: ' + report.previously_seen +
      ' | Updated documents: ' + report.updated_documents + ' | Duplicate documents: ' + report.duplicate_documents);
    console.log('Processed: ' + report.enriched.length + ' | Queued or due: ' + report.queued_remaining);
    const issues = report.sources.filter(s => s.status !== 'ok');
    for (const source of issues.slice(0, 15)) {
      console.log('  ' + source.id + ' · ' + source.status + (source.errors.length ? ' · ' + source.errors[0].error : ''));
    }
    if (issues.length > 15) console.log('  More source details are in the run report.');
    const failed = report.enriched.filter(e => e.status === 'FETCH_FAILED' || e.status === 'PDF_READ_FAILED');
    const manual = report.enriched.filter(e => ['OFFICIAL_LINK_NEEDED', 'OFFICIAL_PAGE_ONLY',
      'SCANNED_PDF_NEEDS_REVIEW', 'PORTAL_REVIEW_NEEDED', 'OCR_NEEDS_REVIEW'].includes(e.status));
    console.log('Document failures: ' + failed.length + ' | Manual document checks this run: ' + manual.length +
      ' | Review queue: ' + report.review_queue_total);
    const up = report.neon_upload;
    if (up) {
      console.log('Neon publish (' + up.status + '): orgs created ' + up.organisations_created +
        ' | notifications ' + up.notifications_published + ' | jobs ' + up.jobs_published +
        ' | updates ' + up.updates_published + ' (standalone ' + up.standalone_updates + ')' +
        ' | already synced ' + up.already_synced + ' | skipped ' + up.skipped_unready +
        ' | failed ' + up.failed + (up.reason ? ' · ' + up.reason : ''));
      for (const err of (up.errors || []).slice(0, 10)) {
        console.log('  Upload error' + (err.id ? ' (' + err.id + ')' : '') + ': ' + err.error);
      }
    }
    console.log('Local files: ' + join('.local', 'job-collector') + ' (runs, drafts, state.json)');
    if (issues.length || failed.length || manual.length || ['failed', 'partial'].includes(up?.status)) process.exitCode = 2;
  }
} catch (error) {
  console.error('collectjobs: ' + redactDbError(error));
  process.exitCode = 1;
}
