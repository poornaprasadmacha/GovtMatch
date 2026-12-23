function normDeptToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const DEPARTMENT_ALIASES = [
  ['cbi', 'central bureau of investigation'],
  ['ippb', 'india post payments bank', 'india post', 'department of posts', 'postal'],
  ['vpa', 'visakhapatnam port authority', 'visakhapatnam port'],
  ['rbi', 'reserve bank of india'],
  ['sbi', 'state bank of india'],
  ['rrb', 'indian railways', 'railways', 'railway recruitment board'],
  ['drdo', 'defence research and development organisation'],
  ['isro', 'indian space research organisation', 'department of space'],
  ['barc', 'bhabha atomic research centre', 'department of atomic energy'],
  ['csir', 'council of scientific and industrial research'],
  ['aiims', 'all india institute of medical sciences'],
  ['ssc', 'staff selection commission'],
  ['upsc', 'union public service commission'],
  ['epfo', 'employees provident fund organisation'],
  ['esic', 'employees state insurance corporation'],
];

const DEPT_ACRONYM_MAP = new Map();
for (const group of DEPARTMENT_ALIASES) {
  const normGroup = group.map(normDeptToken).filter(Boolean);
  for (const term of normGroup) DEPT_ACRONYM_MAP.set(term, normGroup);
}

function expandDeptTokens(rawList) {
  const out = new Set();
  for (const item of rawList || []) {
    const clean = normDeptToken(item);
    if (!clean || ['other', 'none', 'na', 'nil', 'n a'].includes(clean)) continue;
    out.add(clean);
    for (const word of clean.split(/\s+/)) {
      if (word.length >= 2 && DEPT_ACRONYM_MAP.has(word)) {
        for (const alias of DEPT_ACRONYM_MAP.get(word)) out.add(alias);
      }
    }
    if (DEPT_ACRONYM_MAP.has(clean)) {
      for (const alias of DEPT_ACRONYM_MAP.get(clean)) out.add(alias);
    }
  }
  return out;
}

function firstRuleMeta(job) {
  for (const rule of job?.eligibility_rules || []) {
    let g = rule?.rule_group_json;
    if (typeof g === 'string') {
      try { g = JSON.parse(g); } catch { g = null; }
    }
    if (g?.meta && (g.meta.departmental_only || g.meta.eligible_departments?.length)) return g.meta;
  }
  return null;
}

function parseStreamNotes(job) {
  let cv = job?.category_vacancies_json || job?.category_vacancies || {};
  if (typeof cv === 'string') {
    try { cv = JSON.parse(cv); } catch { cv = {}; }
  }
  return Array.isArray(cv?.streams) ? cv.streams.map((s) => s?.note || '').filter(Boolean) : [];
}

/**
 * Determine whether a recruitment notice is restricted exclusively to serving departmental/cadre staff
 * (such as Limited Departmental Competitive Examinations or serving-staff-only deputation notices).
 * Never treats direct-recruitment age/marks concessions for departmental candidates as exclusive restrictions.
 */
export function extractDepartmentalRestriction(job = {}, ruleMeta = null) {
  const meta = ruleMeta && (ruleMeta.departmental_only != null || ruleMeta.eligible_departments?.length)
    ? ruleMeta
    : firstRuleMeta(job);

  if (meta && meta.departmental_only === false) {
    return { departmental_only: false, eligible_departments: [], allow_govt_deputation: false, label: '' };
  }

  const title = String(job.job_title || job.notification_title || '');
  const qual = String(job.qualification_summary || '');
  const add = String(job.additional_conditions || '');
  const desc = String(job.job_description || '');
  const notes = parseStreamNotes(job).join(' ');
  const combined = [title, qual, add, desc, notes].filter(Boolean).join(' ');

  let isDeptOnly = Boolean(meta?.departmental_only || job.departmental_only);
  let allowGovtDeputation = Boolean(meta?.allow_govt_deputation);

  if (!isDeptOnly) {
    const hasOpenConcessionOnly =
      /\b(?:relaxation|concession|or\s+\d+%\s+for(?:\s+eligible)?)\s+departmental\b/i.test(qual + ' ' + add) &&
      !/\b(?:limited departmental|departmental examination|serving staff only|employees only|serving staff route)\b/i.test(combined);
    if (!hasOpenConcessionOnly) {
      const explicitLdce =
        /\b(?:limited\s+departmental\s+competitive\s+exam(?:ination)?|ldce)\b/i.test(combined) ||
        /\bdepartmental\s+examination\b/i.test(title) ||
        /\bfor\s+(?:eligible\s+)?(?:[a-z]+\s+){0,3}(?:departmental\s+)?employees?\s+only\b/i.test(combined) ||
        /\beligible\s+[a-z][a-z\s]{1,25}(?:employees?|staff|officers?)\s+only\b/i.test(combined) ||
        /\b(?:deputation\s+for\s+(?:eligible\s+)?serving\s+staff\s+only|serving\s+staff\s+(?:on\s+deputation\s+)?only|serving\s+staff\s+route)\b/i.test(combined) ||
        /\bon\s+deputation\b/i.test(title) ||
        /\bserving\s+offic(?:ers|ials)\s+meeting\b/i.test(qual);
      if (explicitLdce) {
        isDeptOnly = true;
        if (/\b(?:deputation\s+for\s+serving\s+officials|serving\s+officers\s+meeting|on\s+deputation)\b/i.test(combined) &&
          !/\b(?:for\s+eligible\s+[a-z]+\s+employees\s+only|serving\s+staff\s+only)\b/i.test(combined)) {
          allowGovtDeputation = true;
        }
      }
    }
  }

  if (!isDeptOnly) {
    return { departmental_only: false, eligible_departments: [], allow_govt_deputation: false, label: '' };
  }

  const depts = new Set(Array.isArray(meta?.eligible_departments) ? meta.eligible_departments.filter(Boolean) : []);
  const explicitTargetMatch = combined.match(/\b(?:for\s+eligible|limited\s+departmental[^\n.]{0,40}?for)\s+([A-Z][A-Za-z0-9 &.-]{1,40}?)\s+(?:employees?|staff|officers?)\b/);
  if (explicitTargetMatch?.[1] && !/^(?:serving|departmental|eligible)$/i.test(explicitTargetMatch[1].trim())) {
    depts.add(explicitTargetMatch[1].trim());
  }
  const titleDeptMatch = title.match(/\b(CBI|CISF|CRPF|BSF|ITBP|SSB|IPPB|RBI|SBI|EPFO|ESIC|Railways?)\b/i);
  if (titleDeptMatch?.[1]) depts.add(titleDeptMatch[1].trim());

  if (job.department && !/^[0-9\s-]+$/.test(job.department)) depts.add(String(job.department).trim());
  if (!depts.size || !allowGovtDeputation) {
    if (job.organisation_abbr && !/^UPSC$/i.test(job.organisation_abbr)) depts.add(String(job.organisation_abbr).trim());
    if (job.organisation_name && !/union public service commission/i.test(job.organisation_name)) depts.add(String(job.organisation_name).trim());
  }

  const list = [...depts].filter(Boolean);
  return {
    departmental_only: true,
    eligible_departments: list,
    allow_govt_deputation: allowGovtDeputation,
    label: list[0] || String(job.organisation_abbr || job.organisation_name || 'Departmental').trim(),
  };
}

export function candidateDepartmentTokens(profile = {}, experience = []) {
  const tokens = [];
  const oc = typeof profile?.other_conditions_json === 'string'
    ? (() => { try { return JSON.parse(profile.other_conditions_json); } catch { return {}; } })()
    : (profile?.other_conditions && typeof profile.other_conditions === 'object' ? profile.other_conditions : {});
  for (const val of [oc?.department, oc?.organisation, profile?.department, profile?.current_department]) {
    if (val && String(val).trim()) tokens.push(String(val).trim());
  }
  for (const exp of experience || []) {
    if (exp?.organisation && String(exp.organisation).trim()) tokens.push(String(exp.organisation).trim());
  }
  return expandDeptTokens(tokens);
}

/**
 * Evaluate whether a signed-in candidate satisfies a departmental-only restriction.
 */
export function candidateMatchesDepartment(profile = {}, experience = [], restriction = null) {
  if (!restriction?.departmental_only) return { required: false, matched: true };
  const isDeptFlag = profile?.departmental_candidate === 'YES' || profile?.departmental_candidate === true;
  const isGovtFlag = profile?.government_employee === 'YES' || profile?.government_employee === true;
  const candTokens = candidateDepartmentTokens(profile, experience);
  const reqTokens = expandDeptTokens(restriction.eligible_departments);

  const hasMatchingOrg = [...candTokens].some((c) => {
    if (reqTokens.has(c)) return true;
    for (const r of reqTokens) {
      if (r.length >= 4 && (c.includes(r) || r.includes(c))) return true;
    }
    return false;
  });

  if (hasMatchingOrg) return { required: true, matched: true };
  if (restriction.allow_govt_deputation && (isGovtFlag || isDeptFlag || (experience || []).some((e) => /government|psu|banking|autonomous/i.test(String(e?.employment_sector || ''))))) {
    return { required: true, matched: true, deputation_general: true };
  }
  return { required: true, matched: false };
}

/**
 * Returns false only when the recruitment is departmental-only and the signed-in candidate
 * does not belong to that department/service.
 */
export function isJobVisibleToCandidate(job, profile = {}, experience = []) {
  const restriction = extractDepartmentalRestriction(job);
  if (!restriction.departmental_only) return true;
  return candidateMatchesDepartment(profile, experience, restriction).matched;
}
