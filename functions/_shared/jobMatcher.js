import { streamsOf, filterStreams, knownBranch } from '../../public/assets/js/streams.js';
import { jobDisplayTitle, updateLabel } from '../../public/assets/js/job-display.js';
import { BRANCH_ALIASES } from './masters.js';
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
  ['cil', 'coal india'],
  ['mt', 'management trainee', 'management trainees'],
  ['rrcer', 'rrc er', 'eastern railway'],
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
  if (updateLabel(job)) return 'UPDATE';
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
  const selText = (Array.isArray(selectionProcess) ? selectionProcess.join(' ') : String(selectionProcess)).toLowerCase();
  const hasInterview = job.interview_required === true || /\binterviews?\b/.test(selText.replace(/\b(?:no|without) interviews?\b/g, ''));
  const cbt = /\b(?:cbt|computer[ -]based test)\b/.test(selText);
  const cbtStages = Array.isArray(selectionProcess) && selectionProcess.every(stage => /^(?:cbt|computer[ -]based test)(?:[ -]?(?:i{1,3}|\d+))?$/i.test(String(stage).trim()));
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
    is_cbt_only: !hasInterview && (job.cbt_only === true || (cbt && cbtStages)),
    is_without_interview: !hasInterview && (job.interview_required === false || /\b(?:without|no) interview\b/.test(selText)),
    is_gate_required: job.gate_required === true || /\bgate\b/.test(selText) || /\bgate score\b/.test(addCond.replace(/\b(?:no|without) gate score|gate score (?:is )?not required/g, '')),
    is_fresher_eligible: /\b(?:freshers?|no (?:prior )?experience|0 years?)\b/i.test(job.experience_summary || '') && !/freshers? (?:are )?not|no experience (?:will|shall) be counted/i.test(job.experience_summary),
  };
}

// Match whole words so IT, ME, BE and AP never match inside unrelated words.
function words(value) {
  return String(value ?? '').toLowerCase().replace(/\./g, '').replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{M}\p{N}+]+/gu, ' ').trim();
}
const contains = (hay, term) => !!words(term) && ` ${hay} `.includes(` ${words(term)} `);
const branchGroups = Object.entries(BRANCH_ALIASES).map(([name, aliases]) => [name, ...aliases]);
const degrees = [
  ['8th Standard', '8th', 'class viii'],
  ['10th / SSC', '10th', 'matric', 'matriculation', 'sslc', 'class x', 'ssc'],
  ['12th / Intermediate', '12th', 'intermediate', '10+2', 'hsc', 'class xii', 'higher secondary'],
  ['ITI', 'ncvt', 'scvt', 'trade certificate'],
  ['Polytechnic Diploma', 'polytechnic', 'diploma'],
  ['Engineering Degree', 'btech', 'be', 'bachelor of technology', 'bachelor of engineering'],
  ["Bachelor's Degree", 'bachelor', 'graduate', 'graduation', 'any degree', 'btech', 'be', 'bsc', 'bcom', 'ba', 'bba', 'bca'],
  ["Master's Degree", 'master', 'postgraduate', 'post graduate', 'mtech', 'me', 'msc', 'mcom', 'ma', 'mba', 'mca'],
];
function ruleFields(job, keys) {
  return (Array.isArray(job.eligibility_rules) ? job.eligibility_rules : []).flatMap(rule => {
    const group = safeJson(rule.rule_group_json, {}) || {};
    const education = group.education || group;
    return keys.flatMap(key => education[key] || []);
  });
}

function educationText(job, branch) {
  const fields = branch
    ? [job.department, job.accepted_branches_list, ...ruleFields(job, ['specialisations', 'branches'])]
    : [job.accepted_qualifications_list, ...ruleFields(job, ['degrees', 'qualification_types'])];
  return words([job.qualification_summary, ...fields].join(' '));
}

export function matchEducation(job, value, branch = false) {
  const pools = streamsOf(job);
  if (pools.length) return filterStreams(pools,branch?'':value,branch?value:'');
  const term = words(value);
  const group = (branch ? branchGroups : degrees).find(g =>
    words(g[0]) === term || (branch && g.some(x => words(x) === term)));
  const hay = educationText(job, branch);
  if ((group || [term]).some(alias => contains(hay, alias))) return true;
  // An explicit discipline in the post name also identifies the branch.
  return branch && (group || [term]).some(alias => contains(words(job.job_title), alias));
}

export function matchesSearchTerms(job, rawQuery) {
  const query = words(rawQuery);
  if (!query) return true;
  const pools = streamsOf(job);
  const courseQuery = String(rawQuery).trim().match(/^(b\.?\s*tech|b\.?\s*e\.?|m\.?\s*tech|diploma)\s+(?:in\s+)?(.+)$/i);
  if (pools.length && courseQuery) return filterStreams(pools,courseQuery[1],courseQuery[2]);
  if (pools.length && knownBranch(rawQuery)) return filterStreams(pools,'',rawQuery);
  if (pools.length && filterStreams(pools,'',rawQuery)) return true;
  const hay = words([
    ...pools.map(p=>p.name), ...pools.flatMap(p=>p.routes.flatMap(r=>[r.name,...r.degrees,...r.branches])),
    job.job_title, jobDisplayTitle(job), job.organisation_name, job.organisation_abbr,
    job.advertisement_number, job.recruitment_year, job.notification_title, job.department,
    job.recruitment_category, job.recruitment_scope, job.employment_type, job.experience_summary,
    job.locations_list || job.locations_json, job.selection_process_list || job.selection_process_json,
    job.accepted_qualifications_json, job.accepted_branches_json, educationText(job, false), educationText(job, true),
  ].filter(Boolean).join(' '));
  if (contains(hay, query)) return true;
  const groups = [...SEARCH_ALIASES, ...branchGroups];
  // Expand multiword names as a unit before matching individual search terms.
  let rest = ` ${query} `;
  for (const group of groups) {
    const phrase = group.map(words).find(term => term.includes(' ') && contains(rest, term));
    if (phrase && group.some(alias => contains(hay, alias))) rest = rest.replace(` ${phrase} `, ' ');
  }
  return rest.trim().split(' ').filter(Boolean).every(token => {
    const group = groups.find(g => g.some(alias => words(alias) === token));
    if (group) return group.some(alias => contains(hay, alias));
    return token.length < 3 ? contains(hay, token) : hay.includes(token);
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
      const hay = educationText(ej, false);
      return qCfg.matchTerms.some(term => contains(hay, term));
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
      return bCfg.matchTerms.some(term => matchEducation(ej, term, true));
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
