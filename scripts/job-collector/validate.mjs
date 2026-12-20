import { isOfficialHost } from './sources.mjs';
import { cleanUrl } from './network.mjs';
import { UPDATE_TYPES } from '../../functions/_shared/masters.js';

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// A clean result means the basic checks passed. Human source review is still required.
export function validateDraft(draft) {
  const errors = [], warnings = [];
  if (!draft || typeof draft !== 'object' || draft.schema_version !== 1) {
    return { errors: ['Unsupported draft schema.'], warnings };
  }
  if (draft.entry_type === 'update' && draft.update) {
    const upd = draft.update;
    if (!String(upd.update_title || '').trim()) errors.push('Update title is missing.');
    if (!UPDATE_TYPES.includes(upd.update_type)) errors.push('Invalid update_type: ' + String(upd.update_type || ''));
    if (upd.effective_date && !validDate(upd.effective_date)) errors.push('effective_date must be a valid YYYY-MM-DD date.');
    if (!upd.official_url) warnings.push('official_url is missing.');
    else {
      const url = cleanUrl(upd.official_url);
      if (!url || !isOfficialHost(new URL(url).hostname)) errors.push('official_url is outside approved official hosts.');
    }
    return { errors, warnings };
  }
  const notice = draft.notification || {};
  if (notice.publication_status !== 'DRAFT') errors.push('Publication status must remain DRAFT.');
  if (!String(notice.notification_title || '').trim()) errors.push('Notification title is missing.');
  for (const key of ['official_source_url', 'notification_pdf_url', 'application_url']) {
    if (!notice[key]) { warnings.push(key + ' is missing.'); continue; }
    const url = cleanUrl(notice[key]);
    if (!url || !isOfficialHost(new URL(url).hostname)) errors.push(key + ' is outside approved official hosts.');
  }
  for (const key of ['advertisement_number', 'organisation_id']) {
    if (!String(notice[key] || '').trim()) warnings.push(key + ' needs review.');
  }
  for (const key of ['application_start_date', 'application_end_date', 'notification_date']) {
    if (notice[key] && !validDate(notice[key])) errors.push(key + ' must be a valid YYYY-MM-DD date.');
  }
  if (!notice.application_end_date) warnings.push('Application end date is missing.');
  if (validDate(notice.application_start_date) && validDate(notice.application_end_date) &&
    notice.application_start_date > notice.application_end_date) errors.push('Application dates are reversed.');
  if (!Array.isArray(draft.jobs) || !draft.jobs.length) warnings.push('No post breakdown has been entered.');
  for (const [index, job] of (Array.isArray(draft.jobs) ? draft.jobs : []).entries()) {
    const label = 'Post ' + (index + 1) + ' · ';
    if (!String(job.job_title || '').trim()) errors.push(label + 'title is missing.');
    if (job.total_vacancies === null || job.total_vacancies === undefined) warnings.push(label + 'total is unknown.');
    else if (!Number.isInteger(job.total_vacancies) || job.total_vacancies < 0) errors.push(label + 'invalid total.');
    const raw = job.category_vacancies?.total || job.category_vacancies || {};
    const counts = {};
    for (const [key, value] of Object.entries(raw)) {
      if (!/^(?:UR|EWS|OBC|OBC[-_]NCL|SC|ST)$/i.test(key)) continue;
      if (!Number.isInteger(value) || value < 0) errors.push(label + 'invalid ' + key + ' count.');
      else counts[key.toUpperCase()] = value;
    }
    const sum = Object.values(counts).reduce((a, b) => a + b, 0);
    if (Object.keys(counts).length && Number.isInteger(job.total_vacancies) && sum !== job.total_vacancies) {
      warnings.push(label + 'listed vertical counts sum to ' + sum + ' while total is ' + job.total_vacancies + '. Check missing categories and backlog.');
    }
    if (Object.keys(counts).length < 5) warnings.push(label + 'vertical breakdown is incomplete or uses a different category scheme.');
    for (const key of ['minimum_age', 'maximum_age']) {
      if (job[key] != null && (!Number.isInteger(job[key]) || job[key] < 0)) errors.push(label + 'invalid ' + key + '.');
    }
    if (Number.isInteger(job.minimum_age) && Number.isInteger(job.maximum_age) &&
      job.minimum_age > job.maximum_age) errors.push(label + 'age range is reversed.');
    if (!job.qualification_summary) warnings.push(label + 'qualification needs review.');
    if (!job.source_page_reference) warnings.push(label + 'PDF page reference is missing.');
  }
  return { errors, warnings };
}
