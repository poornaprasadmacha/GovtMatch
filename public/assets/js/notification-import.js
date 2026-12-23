import { apiRequest } from './api.js?v=20261231a';
import { esc, confirmAction } from './utils.js?v=20261231a';
import { IMPORT_FIELDS, parseCsv, tableToRecords } from './notification-import-fields.js?v=20261231a';
import { readExcel, MAX_FILE_BYTES } from './notification-import-files.js?v=20261231a';
function listMessages(title, messages, kind) {
  if (!messages?.length) return '';
  return `<section class="alert alert--` + kind + `" role="status"><strong>` + esc(title) +
    `</strong><ul>` + messages.map(m => '<li>' + esc(m) + '</li>').join('') + '</ul></section>';
}
function previewHtml(data, rows) {
  const groups = data.groups || [];
  const byNumber = new Map(rows.map(row => [row.row_number, row]));
  const ready = groups.filter(g => !g.existing);
  return `<h3>Preview</h3>
    <p>` + ready.length + ' new notification(s), ' + ready.reduce((n, g) => n + g.posts.length, 0) +
    ' post(s). ' + (groups.length - ready.length) + ` existing notification(s) will be skipped.</p>` +
    listMessages('Check before publishing', data.warnings, 'warning') +
    groups.map(g => `<details class="accordion"><summary>` + esc(g.notification.notification_title) +
      ' · ' + esc(g.notification.advertisement_number) + ' · ' + g.posts.length + ' post(s)' +
      (g.existing ? ' · Already exists, will be skipped' : '') + `</summary><div class="accordion__body">
      <p><strong>Organisation</strong> ` + esc(g.organisation) + '</p>' +
      g.posts.map(post => {
        const row = byNumber.get(post.row_number) || {};
        const values = IMPORT_FIELDS.filter(f => row[f.name] !== undefined && row[f.name] !== '');
        return `<details class="accordion"><summary>Row ` + esc(post.row_number) + ' · ' + esc(post.job.job_title) +
          `</summary><div class="accordion__body"><dl>` +
          values.map(f => '<dt><strong>' + esc(f.name) + '</strong></dt><dd style="overflow-wrap:anywhere;white-space:pre-wrap">' +
            esc(row[f.name]) + '</dd>').join('') + '</dl></div></details>';
      }).join('') + '</div></details>').join('');
}

export function renderNotificationImport(root) {
  root.innerHTML = `
    <div class="card">
      <h2 class="card__title">Import recruitment notifications</h2>
      <p class="card__subtitle">Download the template, enter one row per post, then preview and save drafts.</p>
      <div class="form-row">
        <a class="btn btn--primary" href="/templates/GovtMatch-notifications-template.xlsx" download>Download Excel template</a>
        <a class="btn btn--secondary" href="/templates/GovtMatch-notifications-template.csv" download>Download CSV template</a>
      </div>
      <details class="accordion" style="margin-top:16px">
        <summary>Column guide</summary>
        <div class="accordion__body">
          <p>Use an existing active organisation. Repeat the same advertisement details for each post. Enter dates as YYYY-MM-DD and separate lists with |. Leave unknown values blank.</p>
          <p>Enter all five vertical counts together. PwBD counts are horizontal and are not added to the total. The Excel template also contains this guide.</p>
          <dl>` + IMPORT_FIELDS.map(f => '<dt><strong>' + esc(f.name) + '</strong> · ' + esc(f.group) +
            '</dt><dd>' + esc(f.description) + (f.example ? ' Example ' + esc(f.example) : '') + '</dd>').join('') + `</dl>
        </div>
      </details>
    </div>
    <div class="card" style="margin-top:16px">
      <h3>Upload and preview</h3>
      <p>Use an .xlsx or UTF-8 .csv file with the template headings. Up to 250 posts, 6 MB per file and 2 MB of import data. Paste values instead of formulas.</p>
      <div class="form-group">
        <label class="form-label" for="notification-file">Choose CSV or Excel file</label>
        <input class="form-control" id="notification-file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
      </div>
      <div class="form-row">
        <button type="button" class="btn btn--secondary" id="preview-import" disabled>Preview import</button>
        <button type="button" class="btn btn--primary" id="save-import" disabled>Save drafts to database</button>
      </div>
      <div id="import-result" aria-live="polite" style="margin-top:16px"></div>
    </div>
    <p style="margin-top:16px"><a class="btn btn--secondary" href="/admin/notifications">Back to notifications</a></p>`;
  const fileInput = root.querySelector('#notification-file');
  const preview = root.querySelector('#preview-import'), save = root.querySelector('#save-import');
  const result = root.querySelector('#import-result');
  let records = null, ready = false, revision = 0, busy = false;
  const update = () => {
    fileInput.disabled = busy;
    preview.disabled = busy || !fileInput.files?.length;
    save.disabled = busy || !ready;
  };
  fileInput.onchange = () => { revision++; records = null; ready = false; result.textContent = ''; update(); };
  preview.onclick = async () => {
    const file = fileInput.files?.[0], current = revision;
    if (!file) return;
    records = null; ready = false; busy = true; update();
    result.textContent = 'Reading and validating the file…';
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('The file exceeds 6 MB.');
      const bytes = await file.arrayBuffer();
      let rows;
      if (/\.xlsx$/i.test(file.name)) rows = await readExcel(bytes);
      else if (/\.csv$/i.test(file.name)) rows = tableToRecords(parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
      else throw new Error('Choose an .xlsx or .csv file.');
      if (new TextEncoder().encode(JSON.stringify({ mode: 'preview', rows })).length > 2 * 1024 * 1024) {
        throw new Error('Import data exceeds 2 MB. Split the file into smaller batches.');
      }
      const response = await apiRequest('/api/admin/notification-import', { method: 'POST', body: JSON.stringify({ mode: 'preview', rows }) });
      if (revision !== current) return;
      const data = response.data;
      if (data.errors?.length) {
        result.innerHTML = listMessages('Correct these errors in the file', data.errors, 'error') +
          listMessages('Other checks', data.warnings, 'warning');
      } else {
        records = rows;
        ready = data.groups.some(g => !g.existing);
        result.innerHTML = previewHtml(data, rows);
      }
    } catch (err) { result.innerHTML = '<div class="alert alert--error" role="alert">' + esc(err.message) + '</div>'; }
    finally { busy = false; update(); }
  };
  save.onclick = async () => {
    if (!ready || !records || busy) return;
    const confirmed = await confirmAction({ title: 'Save notification drafts',
      message: 'Save the previewed new notifications and posts as drafts? Existing notifications will be skipped. No alerts will be sent.',
      confirmLabel: 'Save drafts' });
    if (!confirmed) return;
    busy = true; update(); result.textContent = 'Saving drafts…';
    try {
      const response = await apiRequest('/api/admin/notification-import', { method: 'POST',
        body: JSON.stringify({ mode: 'commit', rows: records }) });
      const data = response.data;
      ready = false;
      result.innerHTML = `<div class="alert alert--success" role="status">Saved ` + esc(data.notifications_created) +
        ' notification draft(s) and ' + esc(data.posts_created) + ' post(s). ' + esc(data.skipped.length) +
        ` duplicate or unavailable notification(s) skipped.</div><p><a class="btn btn--primary" href="/admin/notifications">View notifications</a></p>`;
    } catch (err) {
      ready = false;
      result.innerHTML = '<div class="alert alert--error" role="alert">' + esc(err.message) +
        ' Check the notifications list before previewing again.</div>';
    } finally { busy = false; update(); }
  };
}
