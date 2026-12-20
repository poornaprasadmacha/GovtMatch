// Shared by the template, file reader and server-side validator.
const field = (name, group, description, example = '') => ({ name, group, description, example });
export const VERTICAL_CATEGORIES = ['UR', 'EWS', 'OBC_NCL', 'SC', 'ST'];
export const IMPORT_FIELDS = [
  field('organisation_id', 'Notification', 'Existing GovtMatch organisation ID. Use this or the exact organisation name.', 'ORG_123'),
  field('organisation_name', 'Notification', 'Exact name of an existing organisation. Optional when ID is provided.', 'Staff Selection Commission'),
  field('advertisement_number', 'Notification', 'Official advertisement or notification number. Required.', 'SSC/CGL/2026'),
  field('notification_title', 'Notification', 'Official recruitment title. Required.', 'Combined Graduate Level Examination'),
  field('recruitment_year', 'Notification', 'Four-digit recruitment year. Required.', '2026'),
  field('official_source_url', 'Notification', 'HTTPS official notice or recruitment page. Required.', 'https://ssc.gov.in/'),
  field('notification_pdf_url', 'Notification', 'HTTPS link to the official notification PDF.'),
  field('application_url', 'Notification', 'HTTPS official application portal link.'),
  field('notification_date', 'Notification', 'Notice date, YYYY-MM-DD.'),
  field('application_start_date', 'Notification', 'Application opening date, YYYY-MM-DD.'),
  field('application_end_date', 'Notification', 'Application closing date, YYYY-MM-DD.'),
  field('application_end_time', 'Notification', 'Closing time in IST, HH:MM. Defaults to 23:59 when blank.'),
  field('job_title', 'Post', 'Official post or discipline name. One row per post. Required.', 'Assistant Section Officer'),
  field('post_reference', 'Post', 'Official post code or reference, if provided. Saved with the eligibility rule metadata.'),
  field('department', 'Post', 'Department, division or service name.'),
  field('recruitment_category', 'Post', 'GovtMatch recruitment category, e.g. Railways, PSU, Central Government. Required.', 'Central Government'),
  field('recruitment_scope', 'Post', 'CENTRAL, STATE, PSU or AUTONOMOUS. Required.', 'CENTRAL'),
  field('employment_type', 'Post', 'Permanent, Contractual, Fixed-Term, Apprenticeship or Trainee. Required.', 'Permanent'),
  field('locations', 'Post', 'States or locations separated by |. Use All India only if the notice says so.', 'All India'),
  field('total_vacancies', 'Vacancies', 'Non-negative whole number. Required unless fresh category counts are supplied.'),
  ...['fresh', 'backlog'].flatMap(group => VERTICAL_CATEGORIES.map(category =>
    field(group + '_' + category, 'Vacancies', 'Official ' + group + ' ' + category + ' count. Enter all five categories together. Use 0 only when confirmed.'))),
  ...['locomotor', 'visual', 'hearing', 'intellectual', 'multiple'].map(name =>
    field('pwbd_' + name, 'Vacancies', 'Horizontal PwBD ' + name + ' count, if explicitly stated. Do not add it to the total.')),
  field('pwbd_suitability_json', 'Vacancies', 'Horizontal PwBD counts as JSON, separate from vertical totals. Example [{"category":"LV","count":2}].'),
  field('minimum_age', 'Eligibility', 'Minimum age in whole years on the cut-off date.'),
  field('maximum_age', 'Eligibility', 'General upper age in whole years. Leave blank when unavailable or no general limit.'),
  field('no_upper_age_limit', 'Eligibility', 'Enter YES only when the notice explicitly has no general upper age limit. Otherwise leave blank or enter NO.'),
  field('age_cutoff_date', 'Eligibility', 'Age reckoning date, YYYY-MM-DD.'),
  field('qualification_summary', 'Eligibility', 'Official educational eligibility in plain text.'),
  field('degrees', 'Eligibility', 'Accepted degree names separated by |. Use GovtMatch degree names where possible.', 'B.Tech|B.E.'),
  field('specialisations', 'Eligibility', 'Accepted branches or specialisations separated by |.', 'Civil Engineering'),
  field('minimum_percentage', 'Eligibility', 'Minimum percentage for UR, EWS and OBC-NCL, from 0 to 100.'),
  field('reserved_minimum_percentage', 'Eligibility', 'Minimum percentage for SC, ST and PwBD, from 0 to 100.'),
  field('experience_months', 'Eligibility', 'Minimum experience in whole months. Use 0 only if freshers are eligible.'),
  field('experience_summary', 'Eligibility', 'Official experience requirements and exceptions.'),
  field('rule_group_json', 'Eligibility', 'Optional advanced GovtMatch rule group JSON with education and experience. Overrides the simple degree and percentage fields. Review complex conditions before publishing.'),
  ...['obc', 'sc', 'st', 'pwbd', 'ex_serviceman'].map(name =>
    field('age_relaxation_' + name, 'Eligibility', 'Additional age years for ' + name + ', only when stated.')),
  field('age_relaxation_maximum_age', 'Eligibility', 'Optional maximum relaxed age in whole years for the simple relaxation columns.'),
  field('age_relaxations_json', 'Eligibility', 'JSON array of relaxation objects with applicable_category, applicable_conditions, relaxation_years, maximum_relaxed_age, combination_rules and source_reference.'),
  field('source_page_reference', 'Eligibility', 'Official PDF page or clause for eligibility and relaxation.'),
  field('salary_min', 'Pay and selection', 'Minimum monthly pay in INR, if stated.'),
  field('salary_max', 'Pay and selection', 'Maximum monthly pay in INR, if stated.'),
  field('salary_type', 'Pay and selection', 'Pay Level, Salary or Stipend, as applicable.'),
  field('pay_level', 'Pay and selection', 'Official pay level or scale.'),
  field('selection_process', 'Pay and selection', 'Official selection stages separated by |.', 'CBT|Interview'),
  ...VERTICAL_CATEGORIES.concat('PWBD').map(name =>
    field('fee_' + name, 'Pay and selection', 'Application fee in INR for ' + name + '. Enter 0 only for an official exemption.')),
  field('application_fee_json', 'Pay and selection', 'JSON object of category fees in INR and any exemptions stated in the notice.'),
  field('additional_conditions', 'Post', 'Other official eligibility, nationality, domicile or medical conditions.'),
  field('job_description', 'Post', 'Official duties or job description, up to 12000 characters.'),
];
export const IMPORT_FIELD_NAMES = IMPORT_FIELDS.map(item => item.name);
export const MAX_IMPORT_ROWS = 250;

export function parseCsv(text) {
  text = String(text).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', quoted = false, afterQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') { quoted = false; afterQuote = true; }
      else cell += ch;
    } else if (ch === '"' && cell === '' && !afterQuote) quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; afterQuote = false; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = ''; afterQuote = false;
      if (rows.length > MAX_IMPORT_ROWS + 1) throw new Error('The file exceeds 250 data rows.');
    } else if (afterQuote && ch.trim() === '') continue;
    else if (afterQuote || ch === '"') throw new Error('Invalid CSV quoting.');
    else cell += ch;
  }
  if (quoted) throw new Error('An enclosed CSV value is missing its closing quote.');
  if (cell || row.length || afterQuote) { row.push(cell); rows.push(row); }
  return rows;
}

export function tableToRecords(table) {
  if (!Array.isArray(table) || !table.length) throw new Error('The file is empty.');
  if (!Array.isArray(table[0])) throw new Error('The first row must contain the template headings.');
  const headers = Array.from(table[0], value => String(value ?? '').trim().replace(/^\uFEFF/, ''));
  while (headers.length && !headers.at(-1)) headers.pop();
  if (!headers.length || headers.length > IMPORT_FIELDS.length) throw new Error('Check the template column headings.');
  if (new Set(headers).size !== headers.length) throw new Error('Column headings must be unique.');
  const unknown = headers.filter(name => !IMPORT_FIELD_NAMES.includes(name));
  if (unknown.length) throw new Error('Unknown columns: ' + unknown.join(', '));
  const records = [];
  for (let i = 1; i < table.length; i++) {
    const row = table[i] || [];
    if (!row.some(value => String(value ?? '').trim())) continue;
    if (row.slice(headers.length).some(value => String(value ?? '').trim())) throw new Error('Row ' + (i + 1) + ' has values without headings.');
    records.push({ row_number: i + 1, ...Object.fromEntries(headers.map((name, index) => [name, String(row[index] ?? '').trim()])) });
    if (records.length > MAX_IMPORT_ROWS) throw new Error('The file exceeds 250 data rows.');
  }
  if (!records.length) throw new Error('Add at least one post below the headings.');
  return records;
}

export function csvTemplate() {
  return '\uFEFF' + IMPORT_FIELD_NAMES.join(',') + '\r\n';
}
