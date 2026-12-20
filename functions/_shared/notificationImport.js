import { IMPORT_FIELD_NAMES, MAX_IMPORT_ROWS, VERTICAL_CATEGORIES } from '../../public/assets/js/notification-import-fields.js';
import { RECRUITMENT_CATEGORIES, EMPLOYMENT_TYPES } from './masters.js';

const notificationFields = ['advertisement_number', 'notification_title', 'recruitment_year', 'official_source_url',
  'notification_pdf_url', 'application_url', 'notification_date', 'application_start_date', 'application_end_date', 'application_end_time'];
const dateFields = ['notification_date', 'application_start_date', 'application_end_date', 'age_cutoff_date'];
const norm = value => String(value || '').trim().toLowerCase();
const list = value => value ? value.split('|').map(s => s.trim()).filter(Boolean) : [];
const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function publicHttps(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return url.protocol === 'https:' && !url.username && !url.password && host.includes('.') &&
      !/^(localhost|.*\.(localhost|local|internal))$/.test(host) &&
      !/^\d+(\.\d+){3}$/.test(host) && !host.includes(':');
  } catch { return false; }
}
function checkRule(node, depth = 0) {
  if (!plainObject(node) || depth > 8) return false;
  if (node.operator) {
    return ['AND', 'OR', 'NOT'].includes(String(node.operator).toUpperCase()) &&
      Array.isArray(node.rules) && node.rules.length > 0 && node.rules.length <= 30 &&
      (String(node.operator).toUpperCase() !== 'NOT' || node.rules.length === 1) &&
      node.rules.every(rule => checkRule(rule, depth + 1));
  }
  const type = String(node.type || 'QUALIFICATION').toUpperCase();
  if (type === 'QUALIFICATION') return Array.isArray(node.degrees) && node.degrees.length > 0 &&
    node.degrees.every(v => typeof v === 'string' && v.trim().length > 0);
  if (type === 'MANUAL_VERIFICATION') return typeof node.description === 'string' && !!node.description.trim();
  if (type === 'CERTIFICATION') return !!(node.certification_type || node.certification_name);
  if (type === 'FIELD_CONDITION') return !!node.field;
  return false;
}
export function validateNotificationImport(rows, organisations) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_IMPORT_ROWS) {
    return { errors: ['Provide between 1 and 250 data rows.'], warnings: [], groups: [] };
  }
  const errors = [], warnings = [], groups = new Map();
  const orgs = (organisations || []).filter(o => !o.organisation_status || norm(o.organisation_status) === 'active');
  for (let index = 0; index < rows.length; index++) {
    const raw = rows[index], rowNumber = Number.isInteger(raw?.row_number) && raw.row_number > 1 && raw.row_number <= 1000 ? raw.row_number : index + 2;
    const fail = message => errors.push('Row ' + rowNumber + ' · ' + message);
    const warn = message => warnings.push('Row ' + rowNumber + ' · ' + message);
    if (!plainObject(raw)) { fail('Invalid row.'); continue; }
    const unknown = Object.keys(raw).filter(key => key !== 'row_number' && !IMPORT_FIELD_NAMES.includes(key));
    if (unknown.length) { fail('Unknown columns: ' + unknown.join(', ')); continue; }
    const row = {};
    let bad = false;
    for (const key of IMPORT_FIELD_NAMES) {
      const value = raw[key] ?? '';
      if (typeof value !== 'string' && typeof value !== 'number') { fail(key + ' must be text or a number.'); bad = true; break; }
      row[key] = String(value).trim();
      const max = key === 'job_description' ? 12000 : key.endsWith('_json') ? 16000 : 4000;
      // Reject non-printing controls while allowing tabs and line breaks.
      // eslint-disable-next-line no-control-regex
      if (row[key].length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(row[key])) {
        fail(key + ' is too long or contains invalid characters.'); bad = true; break;
      }
      if (/^[=+@]/.test(row[key]) || /^-\s*[a-z=(]/i.test(row[key])) {
        fail(key + ' contains a formula-like value. Paste plain values.'); bad = true; break;
      }
    }
    if (bad) continue;
    const initialErrors = errors.length;
    for (const key of ['advertisement_number', 'notification_title', 'recruitment_year', 'official_source_url',
      'job_title', 'recruitment_category', 'recruitment_scope', 'employment_type', 'locations']) {
      if (!row[key]) fail(key + ' is required.');
    }
    if (row.locations && !list(row.locations).length) fail('Enter at least one location.');
    const matches = row.organisation_id
      ? orgs.filter(o => o.organisation_id === row.organisation_id)
      : orgs.filter(o => norm(o.organisation_name) === norm(row.organisation_name));
    if (matches.length !== 1 || (row.organisation_name && norm(matches[0]?.organisation_name) !== norm(row.organisation_name))) {
      fail('Organisation must match one active organisation in GovtMatch. Add it in Organisations first if needed.');
    }
    if (!/^\d{4}$/.test(row.recruitment_year) || +row.recruitment_year < 1900 || +row.recruitment_year > 2100) fail('Invalid recruitment_year.');
    for (const key of dateFields) if (row[key] && !validDate(row[key])) fail(key + ' must be a real YYYY-MM-DD date.');
    for (const key of ['official_source_url', 'notification_pdf_url', 'application_url']) {
      if (row[key] && !publicHttps(row[key])) fail(key + ' must be a public HTTPS URL.');
    }
    if (row.application_start_date && row.application_end_date && row.application_start_date > row.application_end_date) fail('Closing date is before opening date.');
    if (row.application_end_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.application_end_time)) fail('application_end_time must be HH:MM.');
    const canonical = (key, values) => {
      const found = values.find(v => norm(v) === norm(row[key]));
      if (!found) fail(key + ' must be one of ' + values.join(', ') + '.');
      else row[key] = found;
    };
    canonical('recruitment_category', RECRUITMENT_CATEGORIES);
    canonical('recruitment_scope', ['CENTRAL', 'STATE', 'PSU', 'AUTONOMOUS']);
    canonical('employment_type', EMPLOYMENT_TYPES);
    const number = (key, max = 1000000000, integer = true) => {
      if (!row[key]) return null;
      const n = Number(row[key]);
      if (!/^\d+(\.\d+)?$/.test(row[key]) || !Number.isFinite(n) || n > max || (integer && !Number.isInteger(n))) {
        fail(key + ' must be a non-negative ' + (integer ? 'whole number' : 'number') + ' up to ' + max + '.'); return null;
      }
      return n;
    };
    const json = (key, fallback) => {
      if (!row[key]) return fallback;
      try { return JSON.parse(row[key]); } catch { fail(key + ' must be valid JSON.'); return fallback; }
    };
    const fresh = {}, backlog = {};
    for (const group of ['fresh', 'backlog']) {
      const present = VERTICAL_CATEGORIES.filter(cat => row[group + '_' + cat] !== '');
      if (present.length && present.length !== VERTICAL_CATEGORIES.length) fail('Enter all five ' + group + ' category counts.');
      if (present.length) for (const cat of VERTICAL_CATEGORIES) (group === 'fresh' ? fresh : backlog)[cat] = number(group + '_' + cat) ?? 0;
    }
    const hasFresh = Object.keys(fresh).length > 0, hasBacklog = Object.keys(backlog).length > 0;
    if (hasBacklog && !hasFresh) fail('Enter fresh counts before backlog counts.');
    const totals = Object.fromEntries(VERTICAL_CATEGORIES.map(cat => [cat, (fresh[cat] || 0) + (backlog[cat] || 0)]));
    const verticalTotal = Object.values(totals).reduce((a, b) => a + b, 0);
    const suppliedTotal = number('total_vacancies');
    if (!hasFresh && suppliedTotal === null) fail('Enter total vacancies or the full fresh category breakdown.');
    if (hasFresh && suppliedTotal !== null && suppliedTotal !== verticalTotal) fail('Total vacancies do not match the category counts.');
    const total = hasFresh ? verticalTotal : suppliedTotal;
    let pwbd = json('pwbd_suitability_json', []);
    const simplePwbd = ['locomotor', 'visual', 'hearing', 'intellectual', 'multiple']
      .filter(name => row['pwbd_' + name] !== '')
      .map(name => ({ category: name, count: number('pwbd_' + name) }));
    if (simplePwbd.length && row.pwbd_suitability_json) fail('Use either the PwBD columns or pwbd_suitability_json.');
    if (simplePwbd.length) pwbd = simplePwbd;
    const seenPwbd = new Set();
    if (!Array.isArray(pwbd) || pwbd.length > 30 || pwbd.some(p => {
      if (!plainObject(p) || typeof p.category !== 'string' || !p.category.trim() || p.category.length > 100 ||
        !Number.isInteger(p.count) || p.count < 0 || (total !== null && p.count > total) || seenPwbd.has(norm(p.category))) return true;
      seenPwbd.add(norm(p.category)); return false;
    })) fail('PwBD suitability must be unique category/count rows within the vacancy total.');
    const minAge = number('minimum_age', 100), maxAge = number('maximum_age', 150);
    if (minAge !== null && maxAge !== null && minAge > maxAge) fail('Maximum age is below minimum age.');
    const noUpper = norm(row.no_upper_age_limit);
    if (noUpper && !['yes', 'no'].includes(noUpper)) fail('no_upper_age_limit must be YES or NO.');
    if (noUpper === 'yes' && maxAge !== null) fail('Do not enter a maximum age when there is no upper age limit.');
    const minPct = number('minimum_percentage', 100, false), reservedPct = number('reserved_minimum_percentage', 100, false);
    const experience = number('experience_months', 1200);
    const salaryMin = number('salary_min', 1000000000, false), salaryMax = number('salary_max', 1000000000, false);
    if (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) fail('Maximum salary is below minimum salary.');
    const degrees = list(row.degrees), specialisations = list(row.specialisations);
    let ruleGroup = null;
    if (row.rule_group_json) {
      ruleGroup = json('rule_group_json', null);
      if (!plainObject(ruleGroup) || !checkRule(ruleGroup.education) ||
        (ruleGroup.meta && !plainObject(ruleGroup.meta)) ||
        (ruleGroup.certifications && !checkRule(ruleGroup.certifications)) ||
        (ruleGroup.experience && (!plainObject(ruleGroup.experience) ||
          !Number.isInteger(ruleGroup.experience.min_experience_months) || ruleGroup.experience.min_experience_months < 0))) {
        fail('rule_group_json must contain valid education and, if supplied, experience rules.');
      }
    } else if (degrees.length && experience !== null) {
      const byCategory = {};
      if (minPct !== null) for (const cat of ['UR', 'EWS', 'OBC_NCL']) byCategory[cat] = minPct;
      if (reservedPct !== null) for (const cat of ['SC', 'ST', 'PWBD']) byCategory[cat] = reservedPct;
      ruleGroup = { education: { type: 'QUALIFICATION', degrees, specialisations,
        ...(minPct !== null ? { min_percentage: minPct } : {}), min_percentage_by_category: byCategory },
        experience: { min_experience_months: experience } };
    } else {
      warn('Structured education or experience is incomplete. Eligibility needs manual verification.');
      ruleGroup = { education: { type: 'MANUAL_VERIFICATION', description: 'Check official qualification and experience requirements.' } };
    }
    let relaxations = json('age_relaxations_json', []);
    const simpleRelaxations = [];
    const relaxationCap = number('age_relaxation_maximum_age', 150);
    for (const name of ['obc', 'sc', 'st', 'pwbd', 'ex_serviceman']) {
      const years = number('age_relaxation_' + name, 50);
      if (years !== null) simpleRelaxations.push({
        applicable_category: ['obc', 'sc', 'st'].includes(name) ? name.toUpperCase() : '',
        applicable_conditions: ['pwbd', 'ex_serviceman'].includes(name) ? { [name]: true } : {},
        relaxation_years: years, maximum_relaxed_age: relaxationCap,
      });
    }
    if (simpleRelaxations.length && row.age_relaxations_json) fail('Use either the simple age relaxation columns or age_relaxations_json.');
    if (relaxationCap !== null && !simpleRelaxations.length) fail('Enter a simple age relaxation before its maximum age.');
    if (simpleRelaxations.length) relaxations = simpleRelaxations;
    if (!Array.isArray(relaxations) || relaxations.length > 30 || relaxations.some(r => !plainObject(r) ||
      !['', 'UR', 'EWS', 'OBC', 'OBC_NCL', 'SC', 'ST'].includes(String(r.applicable_category || '')) ||
      !Number.isInteger(r.relaxation_years) || r.relaxation_years < 0 || r.relaxation_years > 50 ||
      (r.maximum_relaxed_age != null && (!Number.isInteger(r.maximum_relaxed_age) || r.maximum_relaxed_age < 0 || r.maximum_relaxed_age > 150)) ||
      (r.applicable_conditions != null && !plainObject(r.applicable_conditions)) ||
      (r.combination_rules != null && !plainObject(r.combination_rules)))) fail('Invalid age_relaxations_json.');
    if (Array.isArray(relaxations)) relaxations = relaxations.map(r => plainObject(r)
      ? { ...r, applicable_category: r.applicable_category === 'OBC_NCL' ? 'OBC' : (r.applicable_category || ''),
        applicable_conditions: r.applicable_conditions || {}, combination_rules: r.combination_rules || {} } : r);
    let fees = json('application_fee_json', {});
    const simpleFees = {};
    for (const cat of VERTICAL_CATEGORIES.concat('PWBD')) {
      const fee = number('fee_' + cat, 1000000, false);
      if (fee !== null) simpleFees[cat] = fee;
    }
    if (Object.keys(simpleFees).length && row.application_fee_json) fail('Use either the fee columns or application_fee_json.');
    if (Object.keys(simpleFees).length) fees = simpleFees;
    if (!plainObject(fees) || Object.values(fees).some(v => !['string', 'number'].includes(typeof v) ||
      !/^\d+(\.\d+)?$/.test(String(v)) || Number(v) > 1000000)) fail('application_fee_json must map categories to non-negative INR amounts.');
    if (!row.application_end_date) warn('No closing date supplied. Check the official notice before publishing.');
    if (minAge === null || !row.age_cutoff_date) warn('Age or cut-off date is missing. Check eligibility before publishing.');
    if (maxAge === null && noUpper !== 'yes') warn('Upper age limit is unconfirmed. Check the official notice.');
    if (row.rule_group_json && !ruleGroup?.experience) warn('Experience is unconfirmed in the advanced rule group.');
    if (row.rule_group_json) warn('Review the advanced eligibility rules against the official notice.');
    if (errors.length !== initialErrors) continue;
    if (row.post_reference) ruleGroup.meta = { ...(ruleGroup.meta || {}), import_post_reference: row.post_reference };
    const org = matches[0];
    const notification = { organisation_id: org.organisation_id, ...Object.fromEntries(notificationFields.map(k => [k, row[k]])) };
    const key = JSON.stringify([org.organisation_id, norm(row.advertisement_number), row.recruitment_year]);
    let group = groups.get(key);
    if (!group) {
      group = { key, organisation: org.organisation_name, notification, posts: [] };
      groups.set(key, group);
    } else {
      for (const f of notificationFields) {
        if (group.notification[f] && notification[f] && group.notification[f] !== notification[f]) fail('Conflicting ' + f + ' for the same advertisement.');
        else if (!group.notification[f]) group.notification[f] = notification[f];
      }
    }
    const postKey = JSON.stringify([norm(row.job_title), norm(row.post_reference), norm(row.department)]);
    if (group.posts.some(p => p.key === postKey)) { fail('Duplicate post in this advertisement.'); continue; }
    const extra = [row.additional_conditions,
      minAge === null || !row.age_cutoff_date || (maxAge === null && noUpper !== 'yes')
        ? 'Age requirements need verification against the official notice.' : '',
      row.rule_group_json && !ruleGroup?.experience ? 'Experience requirements need verification against the official notice.' : ''].filter(Boolean).join('\n');
    group.posts.push({ key: postKey, row_number: rowNumber, source_page_reference: row.source_page_reference,
      rule_group: ruleGroup, age_relaxations: relaxations,
      job: { job_title: row.job_title, department: row.department, recruitment_category: row.recruitment_category,
        recruitment_scope: row.recruitment_scope, employment_type: row.employment_type, locations: list(row.locations),
        total_vacancies: total, category_vacancies: { ...(hasFresh ? { fresh, ...(hasBacklog ? { backlog } : {}), total: totals } : {}),
          ...(pwbd.length ? { pwbd_suitability: pwbd } : {}) },
        minimum_age: minAge, maximum_age: maxAge, age_cutoff_date: row.age_cutoff_date,
        qualification_summary: row.qualification_summary || degrees.join(' / ') + (specialisations.length ? ' in ' + specialisations.join(' / ') : ''),
        experience_summary: row.experience_summary || (experience === null ? '' : experience ? 'Minimum ' + experience + ' months experience' : 'Fresher eligible'),
        accepted_qualifications: degrees, accepted_branches: specialisations, salary_min: salaryMin, salary_max: salaryMax,
        salary_type: row.salary_type, pay_level: row.pay_level, selection_process: list(row.selection_process),
        application_fee: fees, additional_conditions: extra, job_description: row.job_description } });
  }
  return { errors: errors.slice(0, 500), warnings: warnings.slice(0, 500), groups: [...groups.values()] };
}
