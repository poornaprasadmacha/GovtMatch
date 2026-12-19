/**
 * GovtMatch — Job SEO Enrichment, Filtering, Search Aliases & Category Matching
 */

function safeJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

export { safeJson };
import {
  CATEGORY_LANDINGS,
  QUALIFICATION_LANDINGS,
  BRANCH_LANDINGS,
  STATE_LANDINGS,
  buildJobSlug,
  buildOrgSlug,
  getCanonicalBase,
  slugify,
} from './seoCatalog.js';

export const SEARCH_ALIASES = [
  ['btech', 'b.tech', 'b.e', 'be', 'engineering degree'],
  ['mtech', 'm.tech', 'm.e', 'me'],
  ['cse', 'computer science', 'computer engineering', 'comp sci'],
  ['it', 'information technology', 'info tech'],
  ['ece', 'electronics and communication', 'electronics engineering'],
  ['eee', 'ee', 'electrical engineering', 'electrical and electronics'],
  ['mech', 'me', 'mechanical engineering'],
  ['civil', 'civil engineering'],
  ['ap', 'andhra pradesh'],
  ['ts', 'tg', 'telangana'],
  ['up', 'uttar pradesh'],
  ['mp', 'madhya pradesh'],
  ['tn', 'tamil nadu'],
  ['ka', 'karnataka'],
  ['mh', 'maharashtra'],
  ['dl', 'delhi'],
  ['psu', 'public sector undertaking'],
  ['ssc', 'staff selection commission'],
  ['upsc', 'union public service commission'],
  ['rrb', 'railway recruitment board', 'railways'],
];

export function expandSearchTerms(rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  const expanded = new Set([q, ...tokens]);
  for (const group of SEARCH_ALIASES) {
    if (group.some((term) => q.includes(term) || tokens.includes(term))) {
      for (const term of group) expanded.add(term);
    }
  }
  return Array.from(expanded);
}

export function todayIstDateStr() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function daysUntilIst(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T23:59:59+05:30`);
  if (Number.isNaN(target.getTime())) return null;
  return Math.ceil((target.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

export function computeApplicationStatus(job, todayStr = todayIstDateStr()) {
  if (job.publication_status === 'CANCELLED') return 'CANCELLED';
  if (job.publication_status === 'ARCHIVED') return 'ARCHIVED';
  if (job.application_end_date && job.application_end_date < todayStr) return 'CLOSED';
  if (job.application_end_date === todayStr && todayStr === todayIstDateStr() &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(job.application_end_time || '') &&
      Date.now() > new Date(todayStr + 'T' + job.application_end_time + ':00+05:30').getTime()) return 'CLOSED';
  if (job.application_start_date && job.application_start_date > todayStr) return 'OPENING_SOON';
  if (job.application_end_date) {
    const diff = daysUntilIst(job.application_end_date);
    if (diff !== null && diff >= 0 && diff <= 7) return 'CLOSING_SOON';
  }
  return 'OPEN';
}

export function enrichJobForSeo(job, env = {}, todayStr = todayIstDateStr()) {
  const baseUrl = getCanonicalBase(env);
  const slug = buildJobSlug(job);
  const locations = safeJson(job.locations_json, []);
  const selectionProcess = safeJson(job.selection_process_json, []);
  const acceptedQuals = safeJson(job.accepted_qualifications_json, []);
  const acceptedBranches = safeJson(job.accepted_branches_json, []);
  const status = computeApplicationStatus(job, todayStr);
  const selText = selectionProcess.join(' ').toLowerCase();
  const addCond = String(job.additional_conditions || '').toLowerCase();

  return {
    ...job,
    slug,
    canonical_path: `/jobs/${slug}`,
    canonical_url: `${baseUrl}/jobs/${slug}`,
    organisation_slug: buildOrgSlug({
      slug: job.organisation_slug,
      abbreviation: job.organisation_abbr,
      organisation_name: job.organisation_name,
      organisation_id: job.organisation_id,
    }),
    computed_application_status: status,
    locations_list: Array.isArray(locations) ? locations : [],
    selection_process_list: Array.isArray(selectionProcess) ? selectionProcess : [],
    accepted_qualifications_list: Array.isArray(acceptedQuals) ? acceptedQuals : [],
    accepted_branches_list: Array.isArray(acceptedBranches) ? acceptedBranches : [],
    is_cbt_only: Boolean(job.cbt_only) || (selText.includes('cbt') && !selText.includes('interview')),
    is_without_interview: job.interview_required === false && !selText.includes('interview'),
    is_gate_required: Boolean(job.gate_required) || selText.includes('gate') || addCond.includes('gate score'),
    is_fresher_eligible: Boolean(job.experience_summary && /fresher|no prior experience|0 year/i.test(job.experience_summary)),
  };
}

export function matchesSearchTerms(job, rawQuery) {
  const terms = expandSearchTerms(rawQuery);
  if (terms.length === 0) return true;
  const hay = [
    job.job_title,
    job.organisation_name,
    job.organisation_abbr,
    job.advertisement_number,
    job.qualification_summary,
    job.department,
    job.recruitment_category,
    job.recruitment_scope,
    job.experience_summary,
    job.locations_json,
    job.selection_process_json,
    job.accepted_qualifications_json,
    job.accepted_branches_json,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // First try all whitespace-separated user tokens (expanded via aliases)
  const rawTokens = String(rawQuery || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rawTokens.every((token) => {
    const group = SEARCH_ALIASES.find((g) => g.includes(token));
    if (group) return group.some((alias) => hay.includes(alias));
    return hay.includes(token);
  });
}

export function filterJobsByCategory(jobs, categorySlug, todayStr = todayIstDateStr()) {
  const cat = CATEGORY_LANDINGS[categorySlug];
  if (!cat) return [];
  const f = cat.filter || {};
  return jobs
    .filter((j) => j.publication_status === 'PUBLISHED' && j.indexable !== false)
    .filter((j) => {
      const ej = enrichJobForSeo(j, {}, todayStr);
      if (!['OPEN', 'CLOSING_SOON'].includes(ej.computed_application_status)) return false;
      if (f.scope && String(ej.recruitment_scope || '').toUpperCase() !== f.scope) return false;
      if (f.category) {
        const catHay = `${ej.recruitment_category || ''} ${ej.organisation_name || ''} ${ej.job_title || ''}`.toLowerCase();
        if (f.category === 'Banking' && !catHay.includes('bank') && !catHay.includes('rbi') && !catHay.includes('nabard')) return false;
        if (f.category === 'Railways' && !catHay.includes('rail') && !catHay.includes('rrb') && !catHay.includes('rrc')) return false;
      }
      if (f.fresher && !ej.is_fresher_eligible) return false;
      if (f.no_interview && !ej.is_without_interview) return false;
      if (f.no_gate && (ej.is_gate_required || ej.gate_required !== false)) return false;
      if (f.cbt_only && !ej.is_cbt_only) return false;
      if (f.closing_soon && ej.computed_application_status !== 'CLOSING_SOON') return false;
      return true;
    });
}

export function filterJobsByQualification(jobs, qualSlug, todayStr = todayIstDateStr()) {
  const qCfg = QUALIFICATION_LANDINGS[qualSlug];
  if (!qCfg) return [];
  return jobs
    .filter((j) => j.publication_status === 'PUBLISHED' && j.indexable !== false)
    .filter((j) => {
      const ej = enrichJobForSeo(j, {}, todayStr);
      if (!['OPEN', 'CLOSING_SOON'].includes(ej.computed_application_status)) return false;
      const explicitList = ej.accepted_qualifications_list.map((x) => String(x).toLowerCase());
      const rulesHay = JSON.stringify(ej.eligibility_rules || []).toLowerCase();
      const hay = `${ej.qualification_summary || ''} ${rulesHay} ${explicitList.join(' ')}`.toLowerCase();
      return qCfg.matchTerms.some((term) => hay.includes(term));
    });
}

export function filterJobsByBranch(jobs, branchSlug, todayStr = todayIstDateStr()) {
  const bCfg = BRANCH_LANDINGS[branchSlug];
  if (!bCfg) return [];
  return jobs
    .filter((j) => j.publication_status === 'PUBLISHED' && j.indexable !== false)
    .filter((j) => {
      const ej = enrichJobForSeo(j, {}, todayStr);
      if (!['OPEN', 'CLOSING_SOON'].includes(ej.computed_application_status)) return false;
      const explicitList = ej.accepted_branches_list.map((x) => String(x).toLowerCase());
      const rulesHay = JSON.stringify(ej.eligibility_rules || []).toLowerCase();
      const hay = `${ej.qualification_summary || ''} ${ej.department || ''} ${rulesHay} ${explicitList.join(' ')}`.toLowerCase();
      return bCfg.matchTerms.some((term) => hay.includes(term));
    });
}

export function filterJobsByState(jobs, stateSlug, todayStr = todayIstDateStr()) {
  const sCfg = STATE_LANDINGS[stateSlug];
  if (!sCfg) return { stateJobs: [], centralPostedHere: [] };
  const active = jobs
    .filter((j) => j.publication_status === 'PUBLISHED' && j.indexable !== false)
    .map((j) => enrichJobForSeo(j, {}, todayStr))
    .filter((ej) => ['OPEN', 'CLOSING_SOON'].includes(ej.computed_application_status));

  const stateNameLower = sCfg.name.toLowerCase();
  const stateJobs = [];
  const centralPostedHere = [];
  for (const ej of active) {
    const locs = ej.locations_list.map((l) => String(l).toLowerCase());
    const matchesLoc = locs.some((l) => l.includes(stateNameLower) || (sCfg.code === 'DL' && l.includes('new delhi')));
    const scope = String(ej.recruitment_scope || '').toUpperCase();
    // Crucial SEO & factual rule: Central Government jobs located in AP must NOT be classified as AP State Government jobs
    if (scope === 'STATE' && (matchesLoc || String(ej.recruitment_category || '').toLowerCase().includes(stateNameLower))) {
      stateJobs.push(ej);
    } else if (matchesLoc && scope !== 'STATE') {
      centralPostedHere.push(ej);
    }
  }
  return { stateJobs, centralPostedHere };
}

export function filterJobsByOrganisation(jobs, orgSlug, orgRecord = null, todayStr = todayIstDateStr()) {
  const target = slugify(orgSlug, 72);
  return jobs
    .filter((j) => j.publication_status === 'PUBLISHED')
    .map((j) => enrichJobForSeo(j, {}, todayStr))
    .filter((ej) => {
      if (orgRecord && ej.organisation_id && ej.organisation_id === orgRecord.organisation_id) return true;
      return ej.organisation_slug === target || slugify(ej.organisation_abbr, 30) === target || slugify(ej.organisation_name, 72) === target;
    });
}
