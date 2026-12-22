import { streamsOf, filterStreams } from '../../public/assets/js/streams.js';
import { matchEducation, matchesSearchTerms } from './jobMatcher.js';

// Both the initial HTML and the interactive listing use these rules.
export function filterJobListings(items, params) {
  const q = (params.get('q') || '').trim().toLowerCase();
  const category = (params.get('category') || '').trim();
  const scope = (params.get('scope') || '').trim();
  const org = (params.get('org') || '').trim();
  const qualification = (params.get('qualification') || '').trim().toLowerCase();
  const specialisation = (params.get('specialisation') || '').trim().toLowerCase();
  const employmentType = (params.get('employment_type') || '').trim();
  const state = (params.get('state') || '').trim().toLowerCase();
  const minSalaryRaw = params.get('min_salary');
  const minSalary = minSalaryRaw !== null && minSalaryRaw !== '' && Number.isFinite(Number(minSalaryRaw))
    ? Math.max(0, Number(minSalaryRaw))
    : null;
  const ageRaw = params.get('age');
  const candidateAge = ageRaw !== null && /^\d+$/.test(ageRaw) && Number(ageRaw) >= 14 && Number(ageRaw) <= 70
    ? Number(ageRaw)
    : null;
  const selectionProcess = (params.get('selection_process') || '').trim().toLowerCase();
  const cbtOnly = params.get('cbt_only') === 'true';
  const noInterview = params.get('no_interview') === 'true';
  const gateRequired = params.get('gate_required') === 'true';
  const fresherOnly = params.get('fresher') === 'true';
  const eligibilityFilter = (params.get('eligibility') || '').trim().toUpperCase();
  const eligibleOnly = params.get('eligible_only') === 'true';
  const appStatus = (params.get('status') || '').trim().toUpperCase();
  const sort = (params.get('sort') || 'latest').trim();

  const equal = (left, right) => String(left || '').trim().toLowerCase() === right.toLowerCase();
  const jobs = items.filter(j => {
    if (j.computed_application_status === 'UPDATE') return false;
    if (appStatus ? j.computed_application_status !== appStatus : ['CLOSED', 'CANCELLED', 'ARCHIVED'].includes(j.computed_application_status)) return false;
    if (scope && !equal(j.recruitment_scope, scope)) return false;
    if (category && !equal(j.recruitment_category, category)) return false;
    if (org && ![j.organisation_id, j.organisation_name, j.organisation_abbr, j.organisation_slug].some(v => equal(v, org))) return false;
    if (employmentType && !equal(j.employment_type, employmentType)) return false;
    if (cbtOnly && !j.is_cbt_only) return false;
    if (noInterview && !j.is_without_interview) return false;
    if (gateRequired && !j.is_gate_required) return false;
    if (fresherOnly && !j.is_fresher_eligible) return false;
    if (eligibilityFilter && j.eligibility_status !== eligibilityFilter) return false;
    if (eligibleOnly && !['ELIGIBLE', 'POTENTIALLY_ELIGIBLE'].includes(j.eligibility_status)) return false;
    if (state && !j.locations_list.some(location => {
      const parts = String(location).toLowerCase().split(/[,/]/).map(v => v.trim());
      return parts.includes('all india') || parts.includes(state) || (state === 'delhi' && parts.includes('new delhi'));
    })) return false;
    if (minSalary !== null && !(Number(j.salary_max || j.salary_min) >= minSalary)) return false;
    if (candidateAge !== null) {
      const min = Number(j.minimum_age), max = Number(j.maximum_age);
      if (!(min > 0 || max > 0) || (min > 0 && candidateAge < min) || (max > 0 && candidateAge > max)) return false;
    }
    if (selectionProcess && !j.selection_process_list.join(' ').toLowerCase().includes(selectionProcess)) return false;
    const pools = streamsOf(j);
    if (pools.length && (qualification || specialisation)) {
      if (!filterStreams(pools,qualification,specialisation)) return false;
    } else {
      if (qualification && !matchEducation(j, qualification)) return false;
      if (specialisation && !matchEducation(j, specialisation, true)) return false;
    }
    return !q || matchesSearchTerms(j, q);
  });

  // Sorting
  if (sort === 'closing_soon') {
    jobs.sort((a, b) => String(a.application_end_date || '9999-12-31').localeCompare(String(b.application_end_date || '9999-12-31')));
  } else if (sort === 'highest_salary') {
    jobs.sort((a, b) => Number(b.salary_max || b.salary_min || 0) - Number(a.salary_max || a.salary_min || 0));
  } else if (sort === 'org') {
    jobs.sort((a, b) => String(a.organisation_name || '').localeCompare(String(b.organisation_name || '')));
  } else {
    jobs.sort((a, b) => String(b.created_at || b.application_start_date || '').localeCompare(String(a.created_at || a.application_start_date || '')));
  }

  return jobs;
}
