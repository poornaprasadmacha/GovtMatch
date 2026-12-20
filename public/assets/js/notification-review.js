import { apiRequest } from './api.js?v=20261230b';
import { esc } from './utils.js?v=20261230b';

function label(key) {
  return key.replace(/_json$/, '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
}
function valueHtml(key, value) {
  if (value === null || value === undefined || value === '') return 'Not specified';
  if (key.endsWith('_json')) {
    try {
      const parsed = typeof value === 'string' ? JSON.parse(value) : value;
      return '<pre style="white-space:pre-wrap;overflow-wrap:anywhere">' + esc(JSON.stringify(parsed, null, 2)) + '</pre>';
    } catch { return esc(value); }
  }
  if (key.endsWith('_url')) {
    try {
      const url = new URL(value);
      if (['http:', 'https:'].includes(url.protocol)) {
        return '<a href="' + esc(url.href) + '" target="_blank" rel="noopener noreferrer">' + esc(value) + '</a>';
      }
    } catch {}
  }
  return esc(value);
}
function details(record, keys) {
  return '<dl>' + keys.map(key => '<dt><strong>' + esc(label(key)) + '</strong></dt>' +
    '<dd style="overflow-wrap:anywhere;white-space:pre-wrap">' + valueHtml(key, record[key]) + '</dd>').join('') + '</dl>';
}
export async function renderNotificationReview(root) {
  const id = new URLSearchParams(window.location.search).get('id');
  if (!id) {
    root.innerHTML = '<p class="alert alert--error">Choose a notification from the notifications list.</p><a href="/admin/notifications">Back to notifications</a>';
    return;
  }
  const { data } = await apiRequest('/api/admin/notifications/' + encodeURIComponent(id));
  const n = data.notification;
  const notificationKeys = ['organisation_name', 'advertisement_number', 'recruitment_year', 'publication_status',
    'official_source_url', 'notification_pdf_url', 'application_url', 'notification_date', 'application_start_date',
    'application_end_date', 'application_end_time'];
  const jobKeys = ['publication_status', 'department', 'recruitment_category', 'recruitment_scope', 'employment_type',
    'locations_json', 'total_vacancies', 'category_vacancies_json', 'minimum_age', 'maximum_age', 'age_cutoff_date',
    'qualification_summary', 'experience_summary', 'salary_min', 'salary_max', 'salary_type', 'pay_level',
    'selection_process_json', 'application_fee_json', 'additional_conditions', 'job_description'];
  root.innerHTML = '<p><a class="btn btn--secondary" href="/admin/notifications">Back to notifications</a></p>' +
    '<section class="card"><h2 class="card__title">' + esc(n.notification_title) + '</h2>' + details(n, notificationKeys) + '</section>' +
    '<h3 style="margin-top:16px">Posts (' + data.jobs.length + ')</h3>' +
    data.jobs.map(job => {
      const rules = data.rules.filter(r => r.job_id === job.job_id);
      const relaxations = data.relaxations.filter(r => r.job_id === job.job_id);
      return '<details class="accordion"><summary>' + esc(job.job_title) + ' · ' + esc(job.total_vacancies) +
        ' vacancies</summary><div class="accordion__body">' + details(job, jobKeys) +
        (rules.length ? '<h4>Latest eligibility rule</h4>' + details(rules[0], ['rule_group_json', 'source_page_reference', 'verification_status']) : '') +
        (relaxations.length ? '<h4>Age relaxations</h4>' + relaxations.map(r => details(r,
          ['applicable_category', 'applicable_conditions_json', 'relaxation_years', 'maximum_relaxed_age', 'combination_rules_json', 'source_reference'])).join('') : '') +
        '</div></details>';
    }).join('');
}
