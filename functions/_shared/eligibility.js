import { streamsOf, matchStreams, experienceHint, durationLabel, inferExperienceSpec, inferAgeSpec } from '../../public/assets/js/streams.js';
import { extractDepartmentalRestriction, candidateMatchesDepartment } from './departmental.js';
import {
  evaluateDeputationGate,
  evaluateExServicemanGate,
  evaluateMedicalAndPhysicalGate,
  evaluateZonalAndStateQuotaGate,
  evaluateJudiciaryAndNetGate,
  evaluatePsuLateralGate,
} from './specializedRules.js';
/**
 * GovtMatch by CEERAS - Deterministic Rule-Based Eligibility Engine
 *
 * Evaluates candidate eligibility accurately using official recruitment rules.
 * Never assumes universal CGPA conversion, never assumes universal category relaxations,
 * never assumes higher qualifications substitute for lower qualifications unless explicitly configured,
 * and never marks ELIGIBLE if mandatory verification or data is missing.
 */

import { BRANCH_ALIASES } from './masters.js';

export const OVERALL_STATUS = Object.freeze({
  ELIGIBLE: 'ELIGIBLE',
  POTENTIALLY_ELIGIBLE: 'POTENTIALLY_ELIGIBLE',
  NEEDS_VERIFICATION: 'NEEDS_VERIFICATION',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
});

export const COND_STATUS = Object.freeze({
  PASSED: 'PASSED',
  FAILED: 'FAILED',
  NEEDS_VERIFICATION: 'NEEDS_VERIFICATION',
  MISSING_INFO: 'MISSING_INFO',
});

/**
 * Parse YYYY-MM-DD strictly into { year, month, day } without local timezone drift.
 */
export function parseIsoDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, utcMs: d.getTime() };
}

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Calculate exact age (years, months, days) on an official cut-off date.
 * Handles leap-year Feb 29 birthdates accurately:
 * In non-leap years, a person born on Feb 29 completes their year on March 1
 * (has not yet completed the year on Feb 28).
 */
export function calculateAgeOnDate(dobStr, cutoffDateStr) {
  const dob = parseIsoDate(dobStr);
  const cutoff = parseIsoDate(cutoffDateStr);
  if (!dob || !cutoff) return null;
  if (cutoff.utcMs < dob.utcMs) {
    return { years: -1, months: 0, days: 0, invalid: true };
  }

  let years = cutoff.year - dob.year;
  let months = cutoff.month - dob.month;
  let days = cutoff.day - dob.day;

  if (days < 0) {
    months -= 1;
    const prevMonth = cutoff.month === 1 ? 12 : cutoff.month - 1;
    const prevYear = cutoff.month === 1 ? cutoff.year - 1 : cutoff.year;
    days += daysInMonth(prevYear, prevMonth);
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const totalDays = Math.floor((cutoff.utcMs - dob.utcMs) / 86400000);
  return { years, months, days, totalDays, invalid: false };
}

/**
 * Compare candidate age { years, months, days } against an integer or fractional year limit.
 */
function isAgeAtLeast(age, minYears, inclusive = true) {
  if (inclusive) {
    return age.years >= minYears;
  }
  return age.years > minYears || (age.years === minYears && (age.months > 0 || age.days > 0));
}

function isAgeAtMost(age, maxYears, inclusive = true) {
  if (inclusive) {
    // Standard Indian recruitment rule: "not exceeding X years" means <= X years 0 months 0 days
    // OR on/before age X; in India, "maximum age 30" means candidate must not have crossed 30y0m0d,
    // wait: if someone is 30y 0m 0d on cutoff date, they are exactly 30 (eligible).
    // If they are 30y 0m 1d, they exceed 30 years!
    if (age.years < maxYears) return true;
    if (age.years === maxYears && age.months === 0 && age.days === 0) return true;
    return false;
  }
  return age.years < maxYears;
}

const DISABILITY_GROUPS = [
  ['LD', 'OA', 'OL', 'BL', 'OAL', 'LC', 'DW', 'AAV', 'LOCOMOTOR', 'LOCOMOTOR DISABILITY', 'OH', 'ORTHOPAEDICALLY HANDICAPPED'],
  ['VI', 'B', 'BLIND', 'LV', 'LOW VISION', 'VISUAL IMPAIRMENT'],
  ['HI', 'HH', 'D', 'DEAF', 'HARD OF HEARING', 'HEARING IMPAIRMENT'],
  ['MD', 'MULTIPLE DISABILITIES'],
  ['ASD', 'SLD', 'MI', 'ID'],
];

function matchDisabilitySubcategory(userSub, allowedSubs = []) {
  if (!allowedSubs || allowedSubs.length === 0) return { matched: true };
  const norm = (s) => String(s || '').trim().toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ');
  const u = norm(userSub);
  if (!u) return { matched: false, missing: true };
  for (const allowed of allowedSubs) {
    const a = norm(allowed);
    if (a === u) return { matched: true };
    if (['ANY', 'ALL', 'PWBD'].includes(a)) return { matched: true };
    for (const grp of DISABILITY_GROUPS) {
      if (grp.includes(a) && grp.includes(u)) return { matched: true };
    }
  }
  return { matched: false, missing: false };
}

/**
 * Determine applicable reservation category for a job based on recruitment scope.
 */
export function resolveApplicableCategory(profile, job) {
  const scope = (job.recruitment_scope || 'CENTRAL').toUpperCase();
  if (scope === 'STATE') {
    const stateCat = profile.state_category || profile.central_category || '';
    return {
      category: stateCat,
      scope: 'STATE',
      needsVerification: !profile.state_category && Boolean(profile.central_category),
      reason: !profile.state_category && profile.central_category
        ? 'State reservation category not set; central category cannot be assumed valid for state quota.'
        : null,
    };
  }
  let centralCat = profile.central_category || '';
  if (!centralCat && profile.ews_status === 'YES') centralCat = 'EWS';
  if (centralCat === 'OBC' && profile.obc_ncl_status !== 'YES') {
    return {
      category: 'OBC',
      scope: 'CENTRAL',
      needsVerification: true,
      reason: 'Central OBC age/quota relaxation generally requires valid Non-Creamy Layer (OBC-NCL) status.',
    };
  }
  return {
    category: centralCat,
    scope: 'CENTRAL',
    needsVerification: false,
    reason: null,
  };
}

function resolveRelaxationBounds(profile, job, ageRelaxations, maxAge) {
  const catInfo = resolveApplicableCategory(profile, job);
  const userFlags = {
    category: catInfo.category,
    pwbd: profile.pwbd_status === 'YES' || profile.pwbd_status === true,
    ex_serviceman: profile.ex_serviceman === 'YES' || profile.ex_serviceman === true,
    government_employee: profile.government_employee === 'YES' || profile.government_employee === true,
    departmental_candidate: profile.departmental_candidate === 'YES' || profile.departmental_candidate === true,
  };

  const applicableRelaxations = [];
  for (const rel of ageRelaxations) {
    const relCat = (rel.applicable_category || '').toUpperCase();
    const cond = typeof rel.applicable_conditions_json === 'string'
      ? safeJsonParse(rel.applicable_conditions_json, {})
      : (rel.applicable_conditions_json || {});

    let matches = false;
    if (relCat && !catInfo.needsVerification && (relCat === (userFlags.category || '').toUpperCase() ||
        (relCat.replace('-','_')==='OBC_NCL' && userFlags.category==='OBC' && profile.obc_ncl_status==='YES'))) {
      matches = true;
    }
    if (cond.pwbd && userFlags.pwbd) {
      const allowedDis = Array.isArray(rel.disability_categories) ? rel.disability_categories : cond.disability_categories;
      const disRes = matchDisabilitySubcategory(profile.disability_category, allowedDis);
      if (disRes.matched) matches = true;
    }
    if (cond.gender && profile.gender && String(profile.gender).trim().toLowerCase() === String(cond.gender).trim().toLowerCase()) {
      matches = true;
    }
    if (cond.domicile && profile.domicile_state && Array.isArray(cond.domicile_states) &&
        cond.domicile_states.map((s) => String(s).trim().toLowerCase()).includes(String(profile.domicile_state).trim().toLowerCase())) {
      matches = true;
    }
    if (cond.ex_serviceman && userFlags.ex_serviceman) matches = true;
    if (cond.government_employee && userFlags.government_employee) matches = true;
    if (cond.departmental_candidate && userFlags.departmental_candidate) matches = true;

    if (matches) {
      applicableRelaxations.push({
        years: Number(rel.relaxation_years || 0),
        maxCap: rel.maximum_relaxed_age ? Number(rel.maximum_relaxed_age) : null,
        stackable: Boolean(
          (typeof rel.combination_rules_json === 'string'
            ? safeJsonParse(rel.combination_rules_json, {})
            : rel.combination_rules_json)?.stackable
        ),
        noUpperAgeLimit: Boolean(
          (typeof rel.combination_rules_json === 'string'
            ? safeJsonParse(rel.combination_rules_json, {})
            : rel.combination_rules_json)?.no_upper_age_limit
        ),
        label: rel.applicable_category || 'Special Category',
      });
    }
  }

  let totalRelaxation = 0;
  let effectiveCap = null;
  if (applicableRelaxations.length > 0) {
    const stackableOnes = applicableRelaxations.filter((r) => r.stackable);
    const nonStackableMax = applicableRelaxations.reduce((m, r) => Math.max(m, r.years), 0);
    if (stackableOnes.length > 1) {
      totalRelaxation = Math.max(stackableOnes.reduce((sum, r) => sum + r.years, 0), nonStackableMax);
    } else {
      totalRelaxation = nonStackableMax;
    }
    const maxCumulative = Number(job.max_cumulative_relaxation_years || job.max_cumulative_relaxation || 0);
    if (maxCumulative > 0) totalRelaxation = Math.min(totalRelaxation, maxCumulative);
    const caps = applicableRelaxations.map((r) => r.maxCap).filter((c) => c !== null);
    if (caps.length > 0) effectiveCap = Math.max(...caps);
  }

  let effectiveMaxAge = maxAge === null ? null : maxAge + totalRelaxation;
  if (effectiveMaxAge !== null && effectiveCap !== null) effectiveMaxAge = Math.min(effectiveMaxAge, effectiveCap);

  return {
    catInfo,
    applicableRelaxations,
    totalRelaxation,
    effectiveMaxAge,
    noUpperAgeLimit: applicableRelaxations.some((r) => r.noUpperAgeLimit),
  };
}

/**
 * Evaluate Age & Category Relaxation for a job.
 */
export function evaluateAgeEligibility(profile, job, ageRelaxations = []) {
  if (!profile?.date_of_birth) {
    return {
      criterion: 'Age',
      status: COND_STATUS.MISSING_INFO,
      reason: 'Date of birth is missing from your profile.',
    };
  }
  const minAge = job.minimum_age != null && job.minimum_age !== '' ? Number(job.minimum_age) : null;
  const maxAge = job.maximum_age != null && job.maximum_age !== '' ? Number(job.maximum_age) : null;
  if (minAge === null && maxAge === null && !job.dob_min && !job.dob_max) {
    return {
      criterion: 'Age',
      status: COND_STATUS.PASSED,
      reason: 'No age limit restriction specified for this post.',
    };
  }

  const cutoffDate = job.age_cutoff_date || inferAgeSpec([job.additional_conditions, job.job_description].join(' ')).age_cutoff_date;
  if (!cutoffDate) {
    const approxRef = (job.application_end_date && parseIsoDate(job.application_end_date))
      ? job.application_end_date
      : new Date(Date.now() + 19800000).toISOString().slice(0, 10);
    const age = calculateAgeOnDate(profile.date_of_birth, approxRef);
    if (!age || age.invalid) {
      return { criterion: 'Age', status: COND_STATUS.NEEDS_VERIFICATION, reason: 'Check official age cut-off date in notice.' };
    }
    const bounds = resolveRelaxationBounds(profile, job, ageRelaxations, maxAge);
    if (bounds.noUpperAgeLimit) {
      return {
        criterion: 'Age',
        status: COND_STATUS.PASSED,
        reason: `Age ~${age.years}y; departmental-candidate rule has no upper age limit.`,
        age,
      };
    }
    if (minAge !== null && age.years < minAge - 1) {
      return {
        criterion: 'Age',
        status: COND_STATUS.FAILED,
        reason: `Age (~${age.years}y) is below minimum age ${minAge} years.`,
        age,
      };
    }
    if (bounds.effectiveMaxAge !== null && age.years > bounds.effectiveMaxAge + 1) {
      if (bounds.catInfo.needsVerification || !bounds.catInfo.category || bounds.catInfo.category === 'PREFER_NOT') {
        return {
          criterion: 'Age',
          status: COND_STATUS.NEEDS_VERIFICATION,
          reason: bounds.catInfo.reason || 'Check whether you qualify for an age relaxation.',
          age,
        };
      }
      return {
        criterion: 'Age',
        status: COND_STATUS.FAILED,
        reason: `Age (~${age.years}y) exceeds upper limit of ${bounds.effectiveMaxAge} years${bounds.totalRelaxation > 0 ? ` (base ${maxAge} + relaxation ${bounds.totalRelaxation})` : ''}.`,
        age,
        relaxation_years: bounds.totalRelaxation,
        effective_max_age: bounds.effectiveMaxAge,
      };
    }
    if ((minAge === null || age.years >= minAge + 1) && (bounds.effectiveMaxAge === null || age.years <= bounds.effectiveMaxAge - 1)) {
      if (bounds.catInfo.needsVerification && bounds.totalRelaxation > 0) {
        return {
          criterion: 'Age',
          status: COND_STATUS.NEEDS_VERIFICATION,
          reason: `Age (~${age.years}y) within relaxed limit ${bounds.effectiveMaxAge}, but ${bounds.catInfo.reason}`,
          age,
        };
      }
      return {
        criterion: 'Age',
        status: COND_STATUS.PASSED,
        reason: `Age (~${age.years}y) is within permitted range (${minAge > 0 ? `${minAge} to ${bounds.effectiveMaxAge ?? 'no limit'}` : `up to ${bounds.effectiveMaxAge ?? 'no limit'}`} years${bounds.totalRelaxation > 0 ? `, includes ${bounds.totalRelaxation}y relaxation` : ''}).`,
        age,
        relaxation_years: bounds.totalRelaxation,
        effective_max_age: bounds.effectiveMaxAge,
      };
    }
    return {
      criterion: 'Age',
      status: COND_STATUS.NEEDS_VERIFICATION,
      reason: `Age (~${age.years}y) is near the ${minAge ?? 0}–${bounds.effectiveMaxAge ?? '—'}y limit; confirm official cut-off date in notice.`,
      age,
    };
  }

  const age = calculateAgeOnDate(profile.date_of_birth, cutoffDate);
  if (!age || age.invalid) {
    return {
      criterion: 'Age',
      status: COND_STATUS.FAILED,
      reason: `Date of birth (${profile.date_of_birth}) is after the age cut-off date (${cutoffDate}).`,
    };
  }

  // Exact DOB range check if notification specifies dob_min / dob_max
  const dobParsed = parseIsoDate(profile.date_of_birth);
  if (job.dob_min) {
    const minDob = parseIsoDate(job.dob_min);
    if (minDob && dobParsed.utcMs < minDob.utcMs) {
      return {
        criterion: 'Age',
        status: COND_STATUS.FAILED,
        reason: `Date of birth (${profile.date_of_birth}) is earlier than permitted earliest DOB (${job.dob_min}).`,
      };
    }
  }
  if (job.dob_max) {
    const maxDob = parseIsoDate(job.dob_max);
    if (maxDob && dobParsed.utcMs > maxDob.utcMs) {
      return {
        criterion: 'Age',
        status: COND_STATUS.FAILED,
        reason: `Date of birth (${profile.date_of_birth}) is later than permitted latest DOB (${job.dob_max}).`,
      };
    }
  }

  const minInclusive = job.min_age_inclusive !== false;
  const maxInclusive = job.max_age_inclusive !== false;

  if (minAge !== null && !isAgeAtLeast(age, minAge, minInclusive)) {
    return {
      criterion: 'Age',
      status: COND_STATUS.FAILED,
      reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d, below minimum age ${minAge} years.`,
    };
  }

  if (maxAge === null) {
    return {
      criterion: 'Age',
      status: COND_STATUS.PASSED,
      reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d (no upper age cap specified).`,
    };
  }

  const { catInfo, applicableRelaxations, totalRelaxation, effectiveMaxAge, noUpperAgeLimit } = resolveRelaxationBounds(profile, job, ageRelaxations, maxAge);
  if (noUpperAgeLimit) {
    return {
      criterion: 'Age',
      status: COND_STATUS.PASSED,
      reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d; an applicable departmental-candidate rule has no upper age limit.`,
      age,
      relaxation_years: null,
      effective_max_age: null,
    };
  }

  if (!isAgeAtMost(age, effectiveMaxAge, maxInclusive)) {
    if (catInfo.needsVerification || !catInfo.category || catInfo.category === 'PREFER_NOT') {
      return { criterion: 'Age', status: COND_STATUS.NEEDS_VERIFICATION,
        reason: catInfo.reason || 'Check whether you qualify for an age relaxation.',
        age, relaxation_years: totalRelaxation, effective_max_age: effectiveMaxAge };
    }
    return {
      criterion: 'Age',
      status: COND_STATUS.FAILED,
      reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d, exceeding permitted upper age limit of ${effectiveMaxAge} years (base ${maxAge} + relaxation ${totalRelaxation}).`,
      age,
      relaxation_years: totalRelaxation,
      effective_max_age: effectiveMaxAge,
    };
  }

  if (catInfo.needsVerification && totalRelaxation > 0) {
    return {
      criterion: 'Age',
      status: COND_STATUS.NEEDS_VERIFICATION,
      reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d (within relaxed limit ${effectiveMaxAge}), but ${catInfo.reason}`,
      age,
      relaxation_years: totalRelaxation,
      effective_max_age: effectiveMaxAge,
    };
  }

  if (!catInfo.category || catInfo.category === 'PREFER_NOT') {
    if (!isAgeAtMost(age, maxAge, maxInclusive)) {
      return {
        criterion: 'Age',
        status: COND_STATUS.NEEDS_VERIFICATION,
        reason: `Age (${age.years}y ${age.months}m) exceeds base UR age limit ${maxAge}; category not disclosed.`,
        age,
        relaxation_years: 0,
        effective_max_age: maxAge,
      };
    }
  }

  return {
    criterion: 'Age',
    status: COND_STATUS.PASSED,
    reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d (permitted range: ${minAge > 0 ? `${minAge} to ${effectiveMaxAge}` : `up to ${effectiveMaxAge}`} years${totalRelaxation > 0 ? `, includes ${totalRelaxation}y relaxation` : ''}).`,
    age,
    relaxation_years: totalRelaxation,
    effective_max_age: effectiveMaxAge,
    applied_relaxations: applicableRelaxations.map((r) => r.label),
  };
}

/**
 * Normalize branch/specialisation and check against accepted list + aliases.
 */
export function matchBranch(userBranch, acceptedBranches, allowAliases = true) {
  if (!acceptedBranches || acceptedBranches.length === 0) return { matched: true };
  const norm = (s) => String(s || '').trim().toLowerCase();
  const u = norm(userBranch);
  if (!u) return { matched: false, missing: true };

  for (const accepted of acceptedBranches) {
    const a = norm(accepted);
    if (a === 'any' || a === 'all' || a === 'general / all streams') return { matched: true };
    if (u === a) return { matched: true };
    if (allowAliases) {
      for (const [canonical, aliases] of Object.entries(BRANCH_ALIASES)) {
        const allNames = [canonical, ...aliases].map(norm);
        if (allNames.includes(a) && allNames.includes(u)) {
          return { matched: true, viaAlias: canonical };
        }
      }
    }
  }
  return { matched: false };
}

const DEGREE_SYNONYM_GROUPS = [
  ['8th', '8th pass', '8th standard', 'class 8', 'class viii'],
  ['10th', '10th pass', '10th / matric', '10th / ssc', 'matric', 'matriculation', 'sslc', 'ssc', 'class 10', 'class x'],
  ['12th', '12th pass', '12th / hsc', '12th / intermediate', 'hsc', 'intermediate', '10+2', 'class 12', 'class xii', 'higher secondary'],
  ['iti', 'iti trade certificate', 'ncvt', 'scvt'],
  ['diploma', 'polytechnic', 'polytechnic diploma', 'engineering diploma'],
  ['btech', 'b.tech', 'bachelor of technology'],
  ['be', 'b.e', 'b.e.', 'bachelor of engineering'],
  ['bsc', 'b.sc', 'b.sc.', 'bachelor of science'],
  ['bcom', 'b.com', 'b.com.', 'bachelor of commerce'],
  ['ba', 'b.a', 'b.a.', 'bachelor of arts'],
  ['bca', 'b.c.a', 'bachelor of computer applications', 'bachelor of computer application'],
  ['bba', 'b.b.a', 'bachelor of business administration'],
  ['barch', 'b.arch', 'bachelor of architecture'],
  ['mtech', 'm.tech', 'master of technology'],
  ['me', 'm.e', 'm.e.', 'master of engineering'],
  ['msc', 'm.sc', 'm.sc.', 'master of science'],
  ['mca', 'm.c.a', 'master of computer applications'],
  ['mba', 'm.b.a', 'master of business administration'],
  ['phd', 'ph.d', 'ph.d.', 'doctorate'],
];

const DEGREE_LEVEL_RANK = new Map([
  ['8th', 1], ['10th', 2], ['12th', 3], ['iti', 3], ['diploma', 4],
  ['btech', 5], ['be', 5], ['bsc', 5], ['bcom', 5], ['ba', 5], ['bca', 5], ['bba', 5], ['barch', 5],
  ['bachelor', 5], ['graduate', 5], ["bachelor's degree", 5], ['engineering degree', 5],
  ['mca', 6], ['mba', 6], ['msc', 6], ['mtech', 6], ['me', 6], ["master's degree", 6], ['pg diploma', 6],
  ['m.phil.', 7], ['phd', 8],
]);

function normalizeDegreeKey(raw) {
  const clean = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const grp of DEGREE_SYNONYM_GROUPS) {
    if (grp.includes(clean)) return grp[0];
  }
  return clean.replace(/\./g, '');
}

function qualificationRank(qual) {
  const dn = normalizeDegreeKey(qual?.degree_name);
  if (DEGREE_LEVEL_RANK.has(dn)) return DEGREE_LEVEL_RANK.get(dn);
  const qt = normalizeDegreeKey(qual?.qualification_type);
  return DEGREE_LEVEL_RANK.get(qt) || 0;
}

/**
 * Match a single qualification against a qualification requirement leaf rule.
 */
function matchSingleQualification(qual, req, profile = {}, job = {}) {
  const norm = (s) => String(s || '').trim().toLowerCase();
  const reasons = [];
  let needsVerification = false;

  if (req.qualification_types && req.qualification_types.length > 0) {
    const qt = norm(qual.qualification_type);
    const allowed = req.qualification_types.map(norm);
    if (!allowed.includes(qt)) {
      return { matched: false, reason: `Qualification type "${qual.qualification_type}" not in accepted types.` };
    }
  }

  if (req.degrees && req.degrees.length > 0) {
    const dn = normalizeDegreeKey(qual.degree_name);
    const allowedRaw = req.degrees.map(norm);
    const allowedNorm = req.degrees.map(normalizeDegreeKey);
    if (!allowedRaw.includes('any') && !allowedNorm.includes(dn)) {
      return { matched: false, reason: `Degree "${qual.degree_name}" not in accepted degrees (${req.degrees.join(', ')}).` };
    }
  }

  if (req.specialisations && req.specialisations.length > 0) {
    const allowAliases = req.allow_branch_aliases !== false;
    const branchRes = matchBranch(qual.specialisation, req.specialisations, allowAliases);
    if (!branchRes.matched) {
      return { matched: false, reason: `Specialisation "${qual.specialisation || 'None'}" does not match accepted disciplines.` };
    }
  }

  if (req.mandatory_subjects && req.mandatory_subjects.length > 0) {
    const candSubjects = (Array.isArray(qual.subjects_json) ? qual.subjects_json : safeJsonParse(qual.subjects_json || '[]', []))
      .concat(qual.specialisation ? [qual.specialisation] : [])
      .map(norm);
    if (!candSubjects.length) {
      needsVerification = true;
      reasons.push(`Confirm required subject(s): ${req.mandatory_subjects.join(', ')}.`);
    } else {
      const missingSubj = req.mandatory_subjects.filter((s) => !candSubjects.some((c) => c === norm(s) || c.includes(norm(s))));
      if (missingSubj.length > 0) {
        return { matched: false, reason: `Missing required subject(s): ${missingSubj.join(', ')}.` };
      }
    }
  }

  if (req.study_modes && req.study_modes.length > 0) {
    if (!qual.study_mode) {
      needsVerification = true;
      reasons.push('Study mode not provided; verify regular/full-time requirement.');
    } else if (!req.study_modes.map(norm).includes(norm(qual.study_mode))) {
      return { matched: false, reason: `Study mode "${qual.study_mode}" is not accepted.` };
    }
  }

  // Completion status and cutoff date
  const status = norm(qual.completion_status);
  if (status === 'pursuing' || status === 'final year' || status === 'appearing') {
    if (!req.final_year_allowed) {
      return { matched: false, reason: 'Final-year / pursuing candidates are not eligible for this requirement.' };
    }
    needsVerification = true;
    reasons.push('Appearing/final-year candidate must pass before official document verification deadline.');
  }

  if (req.completion_cutoff_date && qual.completion_date) {
    const comp = parseIsoDate(qual.completion_date);
    const cut = parseIsoDate(req.completion_cutoff_date);
    if (comp && cut && comp.utcMs > cut.utcMs) {
      return { matched: false, reason: `Qualification completion date (${qual.completion_date}) is after required cut-off (${req.completion_cutoff_date}).` };
    }
  } else if (req.completion_cutoff_date && !qual.completion_date && status === 'completed') {
    needsVerification = true;
    reasons.push(`Exact completion date missing; verify it is on or before ${req.completion_cutoff_date}.`);
  }

  // Minimum percentage / marks (TC-06: strict percentage truncation +
  // RBI CGPA fallback). Apply lowest explicitly configured applicable threshold.
  const categoryThresholds = req.min_percentage_by_category && typeof req.min_percentage_by_category === 'object'
    ? req.min_percentage_by_category
    : {};
  const profileCategory = String(
    String(job.recruitment_scope || '').toUpperCase() === 'STATE'
      ? (profile.state_category || profile.central_category || '')
      : (profile.central_category || '')
  ).trim().toUpperCase().replace(/[^A-Z0-9]/g, '_');
  const applicableThresholds = [];
  if (profileCategory && categoryThresholds[profileCategory] !== undefined) {
    applicableThresholds.push(Number(categoryThresholds[profileCategory]));
  }
  if (profileCategory === 'OBC' && profile.obc_ncl_status === 'YES' && categoryThresholds.OBC_NCL !== undefined) {
    applicableThresholds.push(Number(categoryThresholds.OBC_NCL));
  }
  if ((profile.pwbd_status === 'YES' || profile.pwbd_status === true) && categoryThresholds.PWBD !== undefined) {
    applicableThresholds.push(Number(categoryThresholds.PWBD));
  }
  const validThresholds = applicableThresholds.filter((value) => Number.isFinite(value) && value >= 0);
  const minimumPercentage = validThresholds.length
    ? Math.min(...validThresholds)
    : req.min_percentage;
  if (minimumPercentage !== undefined && minimumPercentage !== null && minimumPercentage !== '') {
    const minPct = Number(minimumPercentage);
    if (qual.percentage !== undefined && qual.percentage !== null && qual.percentage !== '') {
      const pct = Number(qual.percentage);
      if (pct < minPct) {
        return { matched: false, reason: `Percentage ${pct}% is below required minimum ${minPct}%.` };
      }
      // Percentage provided and meets minimum - passes without verification
    } else if (qual.cgpa !== undefined && qual.cgpa !== null && qual.cgpa !== '') {
      // CGPA provided without official percentage - require verification per TC-06
      needsVerification = true;
      reasons.push(`CGPA (${qual.cgpa}/${qual.cgpa_scale || '?'}) provided without official percentage; verify equivalent >= ${minPct}% using your university conversion rule.`);
    } else {
      // Marks/percentage missing entirely
      needsVerification = true;
      reasons.push(`Marks/percentage missing; minimum ${minPct}% required.`);
    }
  }

  if (req.require_recognition && qual.recognition_status && norm(qual.recognition_status) === 'unrecognised') {
    return { matched: false, reason: 'Institution/degree marked as unrecognised.' };
  }
  if (req.require_recognition && !qual.recognition_status) {
    needsVerification = true;
    reasons.push('Confirm university/board statutory recognition.');
  }

  return {
    matched: true,
    needsVerification,
    reason: reasons.length > 0
      ? reasons.join(' ')
      : `Matched "${qual.degree_name || qual.qualification_type}" (${qual.specialisation || 'General'}).`,
    matchedQualification: qual,
  };
}

/**
 * Evaluate nested Education / Generic Rule Tree (AND / OR / NOT).
 */
export function evaluateRuleNode(node, context) {
  if (!node) {
    return { status: COND_STATUS.PASSED, reason: 'No additional rules specified.', details: [] };
  }

  // Group node: { operator: 'AND' | 'OR' | 'NOT', rules: [...] }
  if (node.operator && Array.isArray(node.rules)) {
    const op = node.operator.toUpperCase();
    const childResults = node.rules.map((child) => evaluateRuleNode(child, context));

    if (op === 'AND') {
      const firstQualChild = childResults.find((r) => r.matchedQualification);
      const expChild = childResults.find((r) => r.experienceResult);
      const pathway = node.label || childResults.map((r) => r.pathwayLabel).filter(Boolean).join(' + ') || null;
      const failed = childResults.filter((r) => r.status === COND_STATUS.FAILED);
      if (failed.length > 0) {
        return { status: COND_STATUS.FAILED, reason: failed.map((f) => f.reason).join(' | '), details: childResults };
      }
      const missing = childResults.filter((r) => r.status === COND_STATUS.MISSING_INFO);
      if (missing.length > 0) {
        return { status: COND_STATUS.MISSING_INFO, reason: missing.map((m) => m.reason).join(' | '), details: childResults, pathwayLabel: pathway };
      }
      const verify = childResults.filter((r) => r.status === COND_STATUS.NEEDS_VERIFICATION);
      if (verify.length > 0) {
        return { status: COND_STATUS.NEEDS_VERIFICATION, reason: verify.map((v) => v.reason).join(' | '), details: childResults, pathwayLabel: pathway };
      }
      return {
        status: COND_STATUS.PASSED,
        reason: 'All mandatory conditions satisfied.',
        details: childResults,
        matchedQualification: firstQualChild?.matchedQualification,
        experienceResult: expChild?.experienceResult,
        pathwayLabel: pathway,
      };
    }

    if (op === 'OR') {
      const passed = childResults.find((r) => r.status === COND_STATUS.PASSED);
      if (passed) {
        return {
          status: COND_STATUS.PASSED,
          reason: passed.reason,
          details: childResults,
          matchedQualification: passed.matchedQualification,
          pathwayLabel: passed.pathwayLabel || passed.reason,
          experienceResult: passed.experienceResult,
        };
      }
      const verify = childResults.find((r) => r.status === COND_STATUS.NEEDS_VERIFICATION);
      if (verify) {
        return {
          status: COND_STATUS.NEEDS_VERIFICATION,
          reason: verify.reason,
          details: childResults,
          matchedQualification: verify.matchedQualification,
          pathwayLabel: verify.pathwayLabel,
          experienceResult: verify.experienceResult,
        };
      }
      const missing = childResults.find((r) => r.status === COND_STATUS.MISSING_INFO);
      if (missing) {
        return {
          status: COND_STATUS.MISSING_INFO,
          reason: missing.reason,
          details: childResults,
          matchedQualification: missing.matchedQualification,
          pathwayLabel: missing.pathwayLabel,
          experienceResult: missing.experienceResult,
        };
      }
      return {
        status: COND_STATUS.FAILED,
        reason: childResults.map((r) => r.reason).join(' OR '),
        details: childResults,
      };
    }

    if (op === 'NOT') {
      const first = childResults[0];
      if (!first) return { status: COND_STATUS.PASSED, reason: 'NOT condition empty.', details: [] };
      if (first.status === COND_STATUS.PASSED) {
        return { status: COND_STATUS.FAILED, reason: `Exclusion triggered: ${first.reason}`, details: childResults };
      }
      if (first.status === COND_STATUS.FAILED) {
        return { status: COND_STATUS.PASSED, reason: 'Exclusion rule satisfied (condition absent).', details: childResults };
      }
      return { status: COND_STATUS.NEEDS_VERIFICATION, reason: `Verify exclusion: ${first.reason}`, details: childResults };
    }
  }

  // Leaf rule
  const type = (node.type || 'QUALIFICATION').toUpperCase();
  if (type === 'QUALIFICATION') {
    const quals = context.qualifications || [];
    if (quals.length === 0) {
      return { status: COND_STATUS.MISSING_INFO, reason: 'No educational qualifications added to profile.' };
    }
    if (node.higher_qualification_allowed === false) {
      const reqRanks = (node.degrees || node.qualification_types || [])
        .map((d) => DEGREE_LEVEL_RANK.get(normalizeDegreeKey(d)) || 0)
        .filter((r) => r > 0);
      const maxAllowedRank = reqRanks.length ? Math.max(...reqRanks) : 0;
      const prohibitedList = (node.prohibited_qualifications || []).map(normalizeDegreeKey);
      const hasProhibitedHigher = quals.some((q) => {
        const key = normalizeDegreeKey(q.degree_name);
        if (prohibitedList.includes(key)) return true;
        return maxAllowedRank > 0 && qualificationRank(q) > maxAllowedRank;
      });
      if (hasProhibitedHigher) {
        return {
          status: COND_STATUS.FAILED,
          reason: 'Higher qualification is explicitly prohibited for this post.',
        };
      }
    }
    let bestVerify = null;
    const failReasons = [];
    for (const q of quals) {
      const res = matchSingleQualification(q, node, context.profile || {}, context.job || {});
      if (res.matched) {
        // Check pathway-specific experience if embedded directly on this qualification route (e.g. B.Tech+2yr OR MCA+3yr)
        if (node.experience || (node.min_experience_months != null && Number(node.min_experience_months) > 0)) {
          const pathwayExpReq = node.experience || {
            min_experience_months: Number(node.min_experience_months || 0),
            post_qualification_only: node.post_qualification_only !== false,
            allowed_domains: node.allowed_domains || node.required_domains || [],
            allowed_sectors: node.allowed_sectors || [],
            allowed_types: node.allowed_types || [],
            cutoff_date: node.experience_cutoff_date || context.experienceCutoffDate || '',
          };
          const expCheck = evaluateExperience(context.experience || [], [q], pathwayExpReq);
          if (expCheck.status === COND_STATUS.FAILED) {
            failReasons.push(`${res.reason} — ${expCheck.reason}`);
            continue;
          }
          if (expCheck.status === COND_STATUS.MISSING_INFO) {
            return {
              status: COND_STATUS.MISSING_INFO,
              reason: expCheck.reason,
              matchedQualification: res.matchedQualification,
              pathwayLabel: node.label || res.reason,
              experienceResult: expCheck,
            };
          }
          if (expCheck.status === COND_STATUS.NEEDS_VERIFICATION || res.needsVerification) {
            bestVerify ||= {
              ...res,
              reason: [res.reason, expCheck.reason].filter(Boolean).join(' · '),
              experienceResult: expCheck,
            };
            continue;
          }
          return {
            status: COND_STATUS.PASSED,
            reason: `${res.reason} · ${expCheck.reason}`,
            matchedQualification: res.matchedQualification,
            pathwayLabel: node.label || res.reason,
            experienceResult: expCheck,
          };
        }
        if (!res.needsVerification) {
          return {
            status: COND_STATUS.PASSED,
            reason: res.reason,
            matchedQualification: res.matchedQualification,
            pathwayLabel: node.label || res.reason,
          };
        }
        if (!bestVerify) bestVerify = res;
      }
      if (!res.matched && res.reason) failReasons.push(res.reason);
    }
    if (bestVerify) {
      return {
        status: COND_STATUS.NEEDS_VERIFICATION,
        reason: bestVerify.reason,
        matchedQualification: bestVerify.matchedQualification,
        pathwayLabel: node.label || bestVerify.reason,
        experienceResult: bestVerify.experienceResult,
      };
    }
    return {
      status: COND_STATUS.FAILED,
      reason: failReasons[0] || 'Required educational qualification not found in profile.',
    };
  }

  if (type === 'MANUAL_VERIFICATION') {
    return {
      status: COND_STATUS.NEEDS_VERIFICATION,
      reason: node.description || 'Manual verification against official notification PDF required.',
    };
  }

  if (type === 'CERTIFICATION') {
    const certs = context.certifications || [];
    const reqName = String(node.certification_type || node.certification_name || '').toLowerCase();
    const matched = certs.find((c) =>
      String(c.certification_type || '').toLowerCase() === reqName ||
      String(c.certification_name || '').toLowerCase() === reqName
    );
    if (!matched) {
      return {
        status: certs.length === 0 ? COND_STATUS.MISSING_INFO : COND_STATUS.FAILED,
        reason: `Required certification/exam (${node.certification_type || node.certification_name}) not found.`,
      };
    }
    if (node.paper && matched.paper && String(matched.paper).toLowerCase() !== String(node.paper).toLowerCase()) {
      return { status: COND_STATUS.FAILED, reason: `Certification paper ${matched.paper} does not match required ${node.paper}.` };
    }
    if (node.min_score != null && Number(matched.score || 0) < Number(node.min_score)) {
      return { status: COND_STATUS.FAILED, reason: `Score ${matched.score} is below minimum ${node.min_score}.` };
    }
    return { status: COND_STATUS.PASSED, reason: `Certification ${matched.certification_name || matched.certification_type} verified.` };
  }

  if (type === 'FIELD_CONDITION') {
    const val = getNestedValue(context, node.field);
    if (val === undefined || val === null || val === '') {
      return { status: COND_STATUS.MISSING_INFO, reason: `Profile field "${node.field}" is missing.` };
    }
    const op = (node.comparator || 'EQ').toUpperCase();
    let ok = false;
    if (op === 'EQ') ok = String(val).toLowerCase() === String(node.value).toLowerCase();
    else if (op === 'GTE') ok = Number(val) >= Number(node.value);
    else if (op === 'LTE') ok = Number(val) <= Number(node.value);
    else if (op === 'IN' && Array.isArray(node.value)) ok = node.value.map((v) => String(v).toLowerCase()).includes(String(val).toLowerCase());
    else if (op === 'DATE_LTE') ok = (parseIsoDate(String(val))?.utcMs ?? Infinity) <= (parseIsoDate(String(node.value))?.utcMs ?? -Infinity);
    else if (op === 'DATE_GTE') ok = (parseIsoDate(String(val))?.utcMs ?? -Infinity) >= (parseIsoDate(String(node.value))?.utcMs ?? Infinity);
    return {
      status: ok ? COND_STATUS.PASSED : COND_STATUS.FAILED,
      reason: ok ? `Condition ${node.field} satisfied.` : `Condition ${node.field} (${val}) failed ${op} ${node.value}.`,
    };
  }

  return { status: COND_STATUS.NEEDS_VERIFICATION, reason: 'Unknown rule type; verify manually.' };
}

function arrayFromField(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(String).filter(Boolean);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
      } catch {
        return [trimmed];
      }
    }
    return trimmed ? trimmed.split(',').map((s) => s.trim()).filter(Boolean) : [];
  }
  return [];
}

function experienceMatchesFilter(exp, opts = {}) {
  const norm = (s) => String(s || '').trim().toLowerCase();
  const typeNorm = norm(exp.employment_type);

  const isInternship = Boolean(exp.is_internship) || typeNorm === 'internship';
  if (isInternship && opts.internshipAccepted !== true) return { ok: false, excludedReason: 'Internship excluded' };

  const isApprenticeship = Boolean(exp.is_apprenticeship) || typeNorm === 'apprenticeship';
  if (isApprenticeship && opts.apprenticeshipAccepted !== true) return { ok: false, excludedReason: 'Apprenticeship excluded' };

  const isFreelance = Boolean(exp.is_freelance) || typeNorm === 'freelance';
  if (isFreelance && opts.freelanceAccepted !== true) return { ok: false, excludedReason: 'Freelance excluded' };

  const isSelf = Boolean(exp.is_self_employed) || /self[- ]employed/i.test(typeNorm);
  if (isSelf && opts.selfEmploymentAccepted !== true) return { ok: false, excludedReason: 'Self-employment excluded' };

  if (opts.contractualAccepted === false && (/contract/i.test(typeNorm) || exp.is_contractual)) {
    return { ok: false, excludedReason: 'Contractual excluded' };
  }
  if (opts.fullTimeOnly && exp.full_time === false) {
    return { ok: false, excludedReason: 'Part-time excluded' };
  }
  if (opts.allowedSectors && opts.allowedSectors.length > 0 && !opts.allowedSectors.map(norm).includes(norm(exp.employment_sector))) {
    return { ok: false };
  }
  if (opts.allowedTypes && opts.allowedTypes.length > 0 && !opts.allowedTypes.map(norm).includes(typeNorm)) {
    return { ok: false };
  }
  if (opts.allowedDomains && opts.allowedDomains.length > 0) {
    const canonDomain = (v) => norm(v).replace(/cyber[- ]security/g, 'cybersecurity').replace(/\binfosec\b/g, 'information security');
    const allowedSet = new Set(opts.allowedDomains.map(canonDomain));
    const candDomains = [
      exp.experience_domain,
      ...arrayFromField(exp.experience_domains_json),
      ...arrayFromField(exp.skills_json),
    ].map(canonDomain).filter(Boolean);
    if (!candDomains.some((d) => allowedSet.has(d))) return { ok: false };
  }
  if (opts.requiredIndustries && opts.requiredIndustries.length > 0) {
    const allowedInd = opts.requiredIndustries.map(norm);
    if (!exp.industry || !allowedInd.includes(norm(exp.industry))) return { ok: false };
  }
  if (opts.requiredJobRoles && opts.requiredJobRoles.length > 0) {
    const roles = opts.requiredJobRoles.map(norm);
    const d = norm(exp.designation || exp.job_role);
    if (!d || !roles.some((r) => d.includes(r) || r === d)) return { ok: false };
  }
  if (opts.requiredSkills && opts.requiredSkills.length > 0) {
    const candSkills = arrayFromField(exp.skills_json).map(norm);
    if (!opts.requiredSkills.some((s) => candSkills.includes(norm(s)))) return { ok: false };
  }
  if (opts.supervisoryOnly && !exp.supervisory_experience && !/supervis|team lead|manager/i.test(String(exp.designation || ''))) {
    return { ok: false };
  }
  if (opts.managerialOnly && !exp.managerial_experience && !/manager|director|head/i.test(String(exp.designation || ''))) {
    return { ok: false };
  }
  if (opts.teachingOnly && !exp.teaching_experience && !/professor|lecturer|teacher|faculty|instructor/i.test(String(exp.designation || ''))) {
    return { ok: false };
  }
  if (opts.researchOnly && !exp.research_experience && !/research|scientist|jrf|srf/i.test(String(exp.designation || ''))) {
    return { ok: false };
  }
  if (opts.requiredPayScale && norm(exp.pay_scale) !== norm(opts.requiredPayScale)) {
    return { ok: false };
  }
  if (opts.requiredGrade && norm(exp.grade) !== norm(opts.requiredGrade)) {
    return { ok: false };
  }
  return { ok: true };
}

/**
 * Merge overlapping date intervals and compute total non-overlapping months.
 */
export function calculateNonOverlappingExperienceMonths(experiences, options = {}) {
  const {
    allowedSectors = null,
    allowedTypes = null,
    allowedDomains = null,
    postQualificationAfterDate = null,
    referenceDateStr = new Date().toISOString().slice(0, 10),
    allowOverlapping = false,
    internshipAccepted = false,
    apprenticeshipAccepted = false,
    freelanceAccepted = false,
    selfEmploymentAccepted = false,
    contractualAccepted = true,
    fullTimeOnly = false,
    requiredIndustries = null,
    requiredJobRoles = null,
    requiredSkills = null,
    supervisoryOnly = false,
    managerialOnly = false,
    teachingOnly = false,
    researchOnly = false,
    requiredPayScale = null,
    requiredGrade = null,
  } = options;

  const refParsed = parseIsoDate(referenceDateStr);
  const postQualParsed = postQualificationAfterDate ? parseIsoDate(postQualificationAfterDate) : null;

  const intervals = [];
  for (const exp of experiences || []) {
    const chk = experienceMatchesFilter(exp, {
      allowedSectors, allowedTypes, allowedDomains,
      internshipAccepted, apprenticeshipAccepted, freelanceAccepted,
      selfEmploymentAccepted, contractualAccepted, fullTimeOnly,
      requiredIndustries, requiredJobRoles, requiredSkills,
      supervisoryOnly, managerialOnly, teachingOnly, researchOnly,
      requiredPayScale, requiredGrade,
    });
    if (!chk.ok) continue;

    const startParsed = parseIsoDate(exp.start_date);
    const endParsed = exp.currently_working ? refParsed : parseIsoDate(exp.end_date);
    if (!startParsed || !endParsed || endParsed.utcMs < startParsed.utcMs) continue;

    let startMs = startParsed.utcMs;
    if (postQualParsed && startMs < postQualParsed.utcMs) {
      startMs = postQualParsed.utcMs;
    }
    const endMs = Math.min(endParsed.utcMs, refParsed?.utcMs ?? endParsed.utcMs);
    if (endMs <= startMs) continue;
    intervals.push([startMs, endMs]);
  }

  if (intervals.length === 0) return 0;

  if (allowOverlapping) {
    const totalMs = intervals.reduce((sum, [s, e]) => sum + (e - s), 0);
    return Math.floor((totalMs / 86400000) / 30.4375);
  }

  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = intervals[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push(curr);
    }
  }

  // Count complete calendar months first, then combine residual days across jobs.
  let months = 0, days = 0;
  for (const [start, end] of merged) {
    const a = new Date(start), b = new Date(end);
    let n = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
    const anniversary = (m) => Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + m,
      Math.min(a.getUTCDate(), daysInMonth(a.getUTCFullYear(), a.getUTCMonth() + m + 1)));
    if (anniversary(n) > end) n--;
    months += n;
    days += (end - anniversary(n)) / 86400000;
  }
  return months + Math.floor(days / 30.4375);
}

/**
 * Evaluate Experience criteria including composite domain/supervisory components & exclusions.
 */
export function evaluateExperience(experiences, qualifications, expReq = {}, profile = {}, job = {}) {
  let minMonths = Number(expReq.min_experience_months || 0);
  if (expReq.category_relaxation && typeof expReq.category_relaxation === 'object') {
    const cat = resolveApplicableCategory(profile, job).category;
    const relMonths = Number(expReq.category_relaxation[cat] || 0);
    if (relMonths > 0) minMonths = Math.max(0, minMonths - relMonths);
  }
  const components = Array.isArray(expReq.components) ? [...expReq.components] : [];
  if (Number(expReq.supervisory_months || 0) > 0) {
    components.push({ label: 'Supervisory experience', min_months: Number(expReq.supervisory_months), supervisory_only: true });
  }
  if (Number(expReq.managerial_months || 0) > 0) {
    components.push({ label: 'Managerial experience', min_months: Number(expReq.managerial_months), managerial_only: true });
  }
  if (Number(expReq.teaching_months || 0) > 0) {
    components.push({ label: 'Teaching experience', min_months: Number(expReq.teaching_months), teaching_only: true });
  }
  if (Number(expReq.research_months || 0) > 0) {
    components.push({ label: 'Research experience', min_months: Number(expReq.research_months), research_only: true });
  }

  const gateType = String(expReq.eligibility_gate_type || job?.eligibility_gate_type || '').toUpperCase();
  const titleSummary = `${job?.job_title || ''} ${job?.experience_summary || ''}`;
  const isRetiredNotice = gateType === 'RETIRED_ONLY' || (
    gateType !== 'FRESHERS_ELIGIBLE'
    && /\b(retired|superannuated|pensioner)\b/i.test(titleSummary)
  );
  if (isRetiredNotice) {
    const retired = profile?.tier3_details?.retired_service || profile?.other_conditions?.retired_service;
    if (!retired) {
      return {
        criterion: 'Experience',
        status: COND_STATUS.FAILED,
        reason: 'Restricted to retired Govt/PSU personnel (freshers are not eligible).',
        calculation: { total_months: 0, post_qualification_months: 0, excluded_records: [], component_results: [], cutoff_date: expReq.cutoff_date || null },
      };
    }
    return {
      criterion: 'Experience',
      status: COND_STATUS.NEEDS_VERIFICATION,
      reason: 'Verify retired cadre, rank, and pension details against the official notification.',
      calculation: { total_months: 0, post_qualification_months: 0, excluded_records: [], component_results: [], cutoff_date: expReq.cutoff_date || null },
    };
  }
  if (['DEPUTATION_ONLY', 'DEPARTMENTAL_ONLY', 'SERVING_GOVT_ONLY'].includes(gateType) && String(profile?.government_employee || '').toUpperCase() !== 'YES') {
    return {
      criterion: 'Experience',
      status: COND_STATUS.FAILED,
      reason: 'Restricted to eligible serving Govt/PSU personnel (freshers are not eligible).',
      calculation: { total_months: 0, post_qualification_months: 0, excluded_records: [], component_results: [], cutoff_date: expReq.cutoff_date || null },
    };
  }
  if (gateType === 'UNSPECIFIED_NEEDS_REVIEW') {
    return {
      criterion: 'Experience',
      status: COND_STATUS.NEEDS_VERIFICATION,
      reason: 'Experience criteria require verification in the official notification PDF.',
      calculation: { total_months: 0, post_qualification_months: 0, excluded_records: [], component_results: [], cutoff_date: expReq.cutoff_date || null },
    };
  }

  if (minMonths <= 0 && components.length === 0) {
    // If the rules EXPLICITLY configured min_experience_months (even 0), that is
    // authoritative: 0 means freshers pass. Only when the requirement was never
    // configured do we check the notice text for an implicit experience requirement.
    const explicitlyConfigured = expReq.min_experience_months !== undefined && expReq.min_experience_months !== null;
    const expSpec = inferExperienceSpec(job.experience_summary || job.qualification_summary || '');
    if (!explicitlyConfigured && !expSpec.freshers_eligible) {
      // Fall through to normal evaluation below; if no experience is provided
      // the code below returns MISSING_INFO, and if experience is provided it
      // will be evaluated and reported for transparency.
    } else {
      return {
        criterion: 'Experience',
        status: COND_STATUS.PASSED,
        reason: 'Freshers are eligible (no prior work experience required).',
        calculation: { total_months: 0, post_qualification_months: 0, excluded_records: [], component_results: [], cutoff_date: expReq.cutoff_date || null },
      };
    }
  }

  if (!experiences?.length) {
    const requiredLabel = components.length
      ? durationLabel(components[0].min_months)
      : durationLabel(minMonths);
    if (!requiredLabel || requiredLabel === '0 month') {
      return {
        criterion: 'Experience',
        status: COND_STATUS.MISSING_INFO,
        reason: 'This post requires work experience; add your employment history to verify.',
        calculation: { total_months: 0, post_qualification_months: 0, excluded_records: [], component_results: [], cutoff_date: expReq.cutoff_date || null },
      };
    }
    return {
      criterion: 'Experience',
      status: COND_STATUS.MISSING_INFO,
      reason: `${requiredLabel} required. Add your work history.`,
      calculation: { total_months: 0, post_qualification_months: 0, excluded_records: [], component_results: [], cutoff_date: expReq.cutoff_date || null },
    };
  }

  let postQualDate = null;
  if (expReq.post_qualification_only) {
    const completedQuals = (qualifications || []).filter((q) => q.completion_date);
    if (completedQuals.length === 0) {
      return {
        criterion: 'Experience',
        status: COND_STATUS.NEEDS_VERIFICATION,
        reason: `Requires ${minMonths || components[0]?.min_months || ''} months post-qualification experience; qualification completion date missing.`,
        calculation: { total_months: 0, post_qualification_months: 0, excluded_records: [], component_results: [], cutoff_date: expReq.cutoff_date || null },
      };
    }
    completedQuals.sort((a, b) => a.completion_date.localeCompare(b.completion_date));
    postQualDate = completedQuals[0].completion_date;
  }

  const cutoffDate = expReq.cutoff_date || new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const baseOpts = {
    allowedSectors: expReq.allowed_sectors,
    allowedTypes: expReq.allowed_types,
    allowedDomains: expReq.allowed_domains || expReq.required_domains,
    requiredIndustries: expReq.required_industries,
    requiredJobRoles: expReq.required_job_roles,
    requiredSkills: expReq.required_skills,
    requiredPayScale: expReq.required_pay_scale,
    requiredGrade: expReq.required_grade,
    internshipAccepted: Boolean(expReq.internship_accepted),
    apprenticeshipAccepted: Boolean(expReq.apprenticeship_accepted),
    freelanceAccepted: Boolean(expReq.freelance_accepted),
    selfEmploymentAccepted: Boolean(expReq.self_employment_accepted),
    contractualAccepted: expReq.contractual_accepted !== false,
    fullTimeOnly: Boolean(expReq.full_time_only),
    postQualificationAfterDate: postQualDate,
    referenceDateStr: [cutoffDate || '9999-12-31', new Date(Date.now() + 19800000).toISOString().slice(0, 10)].sort()[0],
    allowOverlapping: Boolean(expReq.allow_overlapping),
  };

  const excludedRecords = [];
  for (const exp of experiences) {
    const chk = experienceMatchesFilter(exp, baseOpts);
    if (!chk.ok && chk.excludedReason) {
      excludedRecords.push({ organisation: exp.organisation || '', designation: exp.designation || '', reason: chk.excludedReason });
    }
  }

  const months = calculateNonOverlappingExperienceMonths(experiences, baseOpts);
  const componentResults = [];
  for (const comp of components) {
    const compMonths = calculateNonOverlappingExperienceMonths(experiences, {
      ...baseOpts,
      allowedDomains: comp.domains || comp.allowed_domains || baseOpts.allowedDomains,
      allowedSectors: comp.sectors || baseOpts.allowedSectors,
      requiredSkills: comp.skills || baseOpts.requiredSkills,
      requiredJobRoles: comp.job_roles || baseOpts.requiredJobRoles,
      supervisoryOnly: Boolean(comp.supervisory_only),
      managerialOnly: Boolean(comp.managerial_only),
      teachingOnly: Boolean(comp.teaching_only),
      researchOnly: Boolean(comp.research_only),
    });
    const reqM = Number(comp.min_months || comp.min_experience_months || 0);
    componentResults.push({
      label: comp.label || (comp.domains || ['Component']).join(', '),
      required_months: reqM,
      actual_months: compMonths,
      passed: compMonths >= reqM,
    });
  }

  const calculation = {
    total_months: months,
    post_qualification_months: postQualDate ? months : months,
    post_qualification_only: Boolean(expReq.post_qualification_only),
    cutoff_date: cutoffDate,
    excluded_records: excludedRecords,
    component_results: componentResults,
  };

  if (expReq.max_experience_months != null && Number(expReq.max_experience_months) > 0 && months > Number(expReq.max_experience_months)) {
    return {
      criterion: 'Experience',
      status: COND_STATUS.FAILED,
      reason: `Total qualifying experience (${months} months) exceeds maximum limit (${expReq.max_experience_months} months).`,
      calculation,
    };
  }

  const failedComponent = componentResults.find((c) => !c.passed);
  const needsDomainInput = (baseOpts.allowedDomains?.length || components.some((c) => c.domains?.length)) &&
    experiences.some((e) => !e.experience_domain && !arrayFromField(e.experience_domains_json).length && !arrayFromField(e.skills_json).length);
  const incompleteDates = experiences.some((e) => !parseIsoDate(e.start_date) || (!e.currently_working && !parseIsoDate(e.end_date)));

  if (months < minMonths || failedComponent) {
    if (incompleteDates || needsDomainInput || (expReq.allowed_types?.length && experiences.some((e) => !e.employment_type)) || (expReq.allowed_sectors?.length && experiences.some((e) => !e.employment_sector))) {
      return {
        criterion: 'Experience',
        status: COND_STATUS.MISSING_INFO,
        reason: `${durationLabel(minMonths || failedComponent?.required_months || 0)} required. Complete your dates, role, and experience domain details.`,
        calculation,
      };
    }
    if (failedComponent) {
      return {
        criterion: 'Experience',
        status: COND_STATUS.FAILED,
        reason: `Requires ${durationLabel(failedComponent.required_months)} in ${failedComponent.label}; profile has ${failedComponent.actual_months} qualifying months.`,
        calculation,
      };
    }
    return {
      criterion: 'Experience',
      status: COND_STATUS.FAILED,
      reason: `${durationLabel(minMonths)} required · ${months} qualifying months in your profile${excludedRecords.length ? ` (${excludedRecords.map((r) => r.reason).join('; ')})` : ''}.`,
      calculation,
    };
  }

  return {
    criterion: 'Experience',
    status: COND_STATUS.PASSED,
    reason: `${durationLabel(minMonths)} required · ${months} qualifying months${componentResults.length ? ` (${componentResults.map((c) => `${c.label}: ${c.actual_months}m`).join(', ')})` : ''}.`,
    calculation,
  };
}

/**
 * Evaluate Domicile & Citizenship criteria.
 */
export function evaluateDomicileAndCitizenship(profile, job, ruleMeta = {}) {
  if (ruleMeta.required_citizenship) {
    if (!profile?.nationality) {
      return { criterion: 'Domicile & Citizenship', status: COND_STATUS.MISSING_INFO, reason: 'Nationality/citizenship not specified in profile.' };
    }
    if (String(profile.nationality).toLowerCase() !== String(ruleMeta.required_citizenship).toLowerCase()) {
      return { criterion: 'Domicile & Citizenship', status: COND_STATUS.FAILED, reason: `Requires ${ruleMeta.required_citizenship} citizenship.` };
    }
  }

  const reqStates = ruleMeta.required_domicile_states || [];
  if (reqStates.length > 0) {
    if (!profile?.domicile_state) {
      return { criterion: 'Domicile & Citizenship', status: COND_STATUS.MISSING_INFO, reason: `Requires domicile of ${reqStates.join(', ')}; domicile state missing in profile.` };
    }
    const normStates = reqStates.map((s) => s.trim().toLowerCase());
    if (!normStates.includes(profile.domicile_state.trim().toLowerCase())) {
      return { criterion: 'Domicile & Citizenship', status: COND_STATUS.FAILED, reason: `Domicile state (${profile.domicile_state}) does not match required (${reqStates.join(', ')}).` };
    }
  }

  return {
    criterion: 'Domicile & Citizenship',
    status: COND_STATUS.PASSED,
    reason: reqStates.length > 0
      ? `Domicile (${profile.domicile_state}) matches recruitment requirement.`
      : 'Open to eligible candidates across India (no state domicile restriction).',
  };
}

/**
 * Master Evaluation Entry Point: evaluates a single candidate against a single JobPost.
 * @param {{userId?: string, profile?: any, qualifications?: any[], experience?: any[],
 * certifications?: any[], job?: any, eligibilityRules?: any[], ageRelaxations?: any[]}} options
 */
function evaluateSingle({
  userId = 'anonymous',
  profile = {},
  qualifications = [],
  experience = [],
  certifications = [],
  job = {},
  eligibilityRules = [],
  ageRelaxations = [],
},streams,counts,manual) {
  const results = [];
  const pool=streams[0];
  if(Object.values(counts).some(n=>Number.isInteger(n) && n>0)) results.push(categoryCheck(profile,job,counts));

  // 1. Age Evaluation
  let ageRes = evaluateAgeEligibility(profile, job, ageRelaxations);
  const category=resolveApplicableCategory(profile,job);
  if(ageRes.status==='FAILED' && ageRes.reason.includes('exceeding permitted') &&
      (category.needsVerification || !category.category || (manual && !ageRelaxations.length &&
        (!['UR','GENERAL'].includes(category.category) || profile.pwbd_status==='YES')))) {
    ageRes={criterion:'Age',status:COND_STATUS.NEEDS_VERIFICATION,
      reason:'Above the general age limit. Check the applicable relaxation in the notice.'};
  }
  results.push(ageRes);


  // Gate: TC-07 Deputation
  const deputationRes = evaluateDeputationGate({ profile, govtEmployment: profile.govt_employment || [], job, ageObj: ageRes.age });
  if (deputationRes) {
    results.push({
      criterion: 'Deputation',
      status: deputationRes.status,
      gate: deputationRes.gate,
      reason: deputationRes.reason,
      ...(deputationRes.deemed_graduate && { deemed_graduate: deputationRes.deemed_graduate }),
      ...(deputationRes.unlock_question && { unlock_question: deputationRes.unlock_question }),
    });
  }


  const {matches,unknown} = matchStreams(streams,qualifications);
  const streamMatches = matches.map(({qualified:_qualified,...m})=>m);
  if (streams.length) {
    const complete = streams.every(p=>p.routes.length) && !eligibilityRules.some(r=>String(JSON.stringify(r.rule_group_json)).includes('MANUAL_VERIFICATION')) && streams.reduce((n,s)=>n+s.seats,0) === Number(job.total_vacancies);
    const status = matches.some(m=>!m.check.length) ? COND_STATUS.PASSED
      : matches.length || unknown ? COND_STATUS.MISSING_INFO
      : complete ? COND_STATUS.FAILED : COND_STATUS.NEEDS_VERIFICATION;
    const preference=!matches.length && /\bprefer(?:ably|red|ence)\b/i.test(pool?.note||'');
    results.push({criterion:'Course and branch',status:preference?'NEEDS_VERIFICATION':status,reason:preference?
      'Check the preferred subject in the notice. A degree alone does not confirm a match.':matches.length
      ? matches.map(m=>m.pool+' · '+m.name+(m.check.length?' (check '+m.check.join(', ')+')':'')).join(' / ')
      : unknown ? 'Add your course and exact branch.' : complete ? 'No listed route matches your course, branch, marks and passing date.' : 'Check the remaining routes in the notice.'});
  }

  // 2. Education & Structured Rules
  const primaryRule = eligibilityRules.find((r) => r.mandatory !== false) || eligibilityRules[0];
  let ruleGroup = null;
  /** @type {Record<string, any>} */
  let ruleMeta = {};
  if (primaryRule) {
    ruleGroup = typeof primaryRule.rule_group_json === 'string'
      ? safeJsonParse(primaryRule.rule_group_json, null)
      : primaryRule.rule_group_json;
    if (ruleGroup && ruleGroup.meta) ruleMeta = ruleGroup.meta;
  }

  let eduRes = null;
  let qualifyingRecords = qualifications;
  if (ruleGroup && (ruleGroup.education || ruleGroup.operator || ruleGroup.type)) {
    const eduTree = ruleGroup.education || ruleGroup;
    // The stream editor replaces the flat degree/branch pair, not the other checks.
    const scoped = streams.length && eduTree.type === 'QUALIFICATION';
    eduRes = scoped && !matches.length
      ? { status: COND_STATUS.NEEDS_VERIFICATION, reason: 'Check the course and branch requirements.' }
      : evaluateRuleNode(scoped && eduTree.use_streams ? { ...eduTree, degrees: [], specialisations: [] } : eduTree, {
        profile, qualifications: scoped ? qualifications.filter((_, i) => matches.some((m) => m.qualified.includes(i))) : qualifications,
        experience, certifications, job, experienceCutoffDate: ruleGroup?.experience?.cutoff_date || pool?.experience_cutoff || '',
      });
    if (eduRes.matchedQualification) {
      qualifyingRecords = [eduRes.matchedQualification];
    } else if (eduTree.type === 'QUALIFICATION' && !streams.length) {
      qualifyingRecords = qualifications.filter((q) => {
        const m = matchSingleQualification(q, eduTree, profile, job);
        return m.matched && !m.needsVerification;
      });
    }
    if (streams.length && eduTree.type === 'MANUAL_VERIFICATION') eduRes.reason = 'Education matches alone do not confirm all conditions. ' + (eduTree.description || '');
    results.push({
      criterion: 'Educational Qualification',
      status: eduRes.status,
      reason: eduRes.reason,
      pathwayLabel: eduRes.pathwayLabel || null,
    });
  } else {
    results.push({
      criterion: 'Educational Qualification',
      status: COND_STATUS.NEEDS_VERIFICATION,
      reason: job.qualification_summary
        ? `Check official summary: ${job.qualification_summary}`
        : 'Structured education rules not configured; verify official notification.',
    });
  }

  // 3. Experience Evaluation
  const expReq = ruleGroup?.experience || { min_experience_months: job.min_experience_months || 0 };
  const required = {
    ...expReq,
    min_experience_months: pool?.min_experience_months ?? expReq.min_experience_months ?? job.min_experience_months,
    allowed_domains: pool?.experience_domains?.length ? pool.experience_domains : (expReq.allowed_domains || expReq.required_domains),
    post_qualification_only: pool?.post_qualification_only || expReq.post_qualification_only,
    cutoff_date: pool?.experience_cutoff || expReq.cutoff_date,
  };
  const poolExp = inferExperienceSpec(pool?.note || '');
  const summaryExp = inferExperienceSpec([job.experience_summary, !streams.length ? job.qualification_summary : ''].filter(Boolean).join('. '));
  const inferredExp = poolExp.min_experience_months > 0 ? poolExp : (summaryExp.min_experience_months > 0 ? summaryExp : (poolExp.freshers_eligible ? poolExp : summaryExp));
  const hasExplicitExp = Boolean(Number(required.min_experience_months) > 0 || (Array.isArray(required.components) && required.components.length));
  if (!hasExplicitExp && inferredExp.min_experience_months > 0) {
    required.min_experience_months = inferredExp.min_experience_months;
    required.post_qualification_only = Boolean(required.post_qualification_only || inferredExp.post_qualification_only);
    if (!required.allowed_domains?.length && inferredExp.allowed_domains.length) {
      required.allowed_domains = inferredExp.allowed_domains;
    }
  }
  const hasComponentOrDuration = Boolean(Number(required.min_experience_months) > 0 || (Array.isArray(required.components) && required.components.length));
  let expRes;
  const hint = experienceHint(pool?.note) || experienceHint(job.experience_summary) || (inferredExp.min_experience_months || null);
  if (eduRes?.experienceResult) {
    expRes = eduRes.experienceResult;
    results.push(expRes);
  } else if (hasComponentOrDuration) {
    expRes = evaluateExperience(experience, qualifyingRecords, required, profile, job);
    results.push(expRes);
  } else if (!inferredExp.freshers_eligible && !/^\s*(?:fresher|no\s+(?:prior\s+)?experience|see\s+the\s+role\s+requirements)/i.test(job.experience_summary || '') &&
    (/\b(?:relevant|qualifying|post[- ]qualification|prior|specialist|officer service|supervisory|administrative|research)\s+(?:experience|service)\b|\bexperience\s+(?:is\s+)?required\b/i.test([pool?.note, job.experience_summary].filter(Boolean).join(' ')))) {
    expRes = { criterion: 'Experience', status: COND_STATUS.NEEDS_VERIFICATION, reason: 'Check required experience in the notice.' };
    results.push(expRes);
  } else {
    expRes = evaluateExperience(experience, qualifyingRecords, required, profile, job);
    results.push(expRes);
  }

  // 3b. Departmental Exam / Serving Staff Restriction
  const deptRestriction = extractDepartmentalRestriction(job, ruleMeta);
  if (deptRestriction.departmental_only) {
    const deptCheck = candidateMatchesDepartment(profile, experience, deptRestriction);
    results.push({
      criterion: 'Departmental Eligibility',
      status: deptCheck.matched ? COND_STATUS.PASSED : COND_STATUS.FAILED,
      reason: deptCheck.matched
        ? `Matches ${deptRestriction.label} departmental requirement.`
        : `Restricted to eligible ${deptRestriction.label} departmental/serving staff only.`,
    });
  }

  // Gate: TC-08 Ex-Serviceman OM 1985/1994/2014 & 15-year Deemed Graduation
  const esmRes = evaluateExServicemanGate({ profile, qualifications, job });
  if (esmRes && esmRes.gate === 'ESM') {
    results.push({
      criterion: 'Ex-Serviceman',
      status: esmRes.status,
      reason: esmRes.reason,
      deemed_graduate: esmRes.deemed_graduate,
      ...(esmRes.unlock_question && { unlock_question: esmRes.unlock_question }),
    });
  }

  // 4. Domicile & Citizenship
  results.push(evaluateDomicileAndCitizenship(profile, job, ruleMeta));

  // 5. Additional Eligibility Conditions (PwBD disability subcategory, GATE/NET, languages, gender)
  if (ruleGroup?.certifications) {
    const certRes = evaluateRuleNode(ruleGroup.certifications, { profile, qualifications, experience, certifications });
    results.push({
      criterion: 'Additional Qualifications',
      status: certRes.status,
      reason: certRes.reason,
    });
  }
  if (Array.isArray(ruleMeta.disability_suitability) && ruleMeta.disability_suitability.length > 0 && (profile.pwbd_status === 'YES' || profile.pwbd_status === true)) {
    const disMatch = matchDisabilitySubcategory(profile.disability_category, ruleMeta.disability_suitability);
    results.push({
      criterion: 'PwBD Disability Suitability',
      status: disMatch.matched ? COND_STATUS.PASSED : disMatch.missing ? COND_STATUS.MISSING_INFO : COND_STATUS.FAILED,
      reason: disMatch.matched
        ? `PwBD subcategory (${profile.disability_category}) matches eligible categories (${ruleMeta.disability_suitability.join(', ')}).`
        : disMatch.missing
          ? `Add your PwBD disability subcategory to verify suitability (${ruleMeta.disability_suitability.join(', ')}).`
          : `PwBD subcategory (${profile.disability_category}) is not listed among eligible categories (${ruleMeta.disability_suitability.join(', ')}).`,
    });
  }
  const medicalRes = evaluateMedicalAndPhysicalGate({ profile, job, ruleMeta });
  if (medicalRes) {
    results.push({
      criterion: 'Medical & Physical',
      status: medicalRes.status,
      gate: medicalRes.gate,
      reason: medicalRes.reason,
      ...(medicalRes.unlock_question && { unlock_question: medicalRes.unlock_question }),
    });
  }
  const zonalRes = evaluateZonalAndStateQuotaGate({ profile, job, ruleMeta });
  if (zonalRes) {
    results.push({
      criterion: 'Zonal & State Quota',
      status: zonalRes.status,
      gate: zonalRes.gate,
      non_local_5pct_only: zonalRes.non_local_5pct_only,
      reason: zonalRes.reason,
      ...(zonalRes.unlock_question && { unlock_question: zonalRes.unlock_question }),
    });
  }
  if (ruleMeta.gender_restriction && !/^(all|any)$/i.test(ruleMeta.gender_restriction)) {
    if (!profile.gender) {
      results.push({ criterion: 'Gender Eligibility', status: COND_STATUS.MISSING_INFO, reason: `Post restricted to ${ruleMeta.gender_restriction}; add gender to profile.` });
    } else if (profile.gender.trim().toLowerCase() !== String(ruleMeta.gender_restriction).trim().toLowerCase()) {
      results.push({ criterion: 'Gender Eligibility', status: COND_STATUS.FAILED, reason: `Post is open only to ${ruleMeta.gender_restriction} candidates.` });
    } else {
      results.push({ criterion: 'Gender Eligibility', status: COND_STATUS.PASSED, reason: `Meets ${ruleMeta.gender_restriction} eligibility condition.` });
    }
  }
  if (Array.isArray(ruleMeta.languages_required) && ruleMeta.languages_required.length > 0) {
    const userLangs = arrayFromField(profile.languages_json || profile.other_conditions?.languages).map((l) => l.toLowerCase());
    if (!userLangs.length) {
      results.push({ criterion: 'Language Proficiency', status: COND_STATUS.MISSING_INFO, reason: `Requires language(s): ${ruleMeta.languages_required.join(', ')}.` });
    } else {
      const missingLang = ruleMeta.languages_required.filter((l) => !userLangs.includes(l.trim().toLowerCase()));
      results.push({
        criterion: 'Language Proficiency',
        status: missingLang.length ? COND_STATUS.FAILED : COND_STATUS.PASSED,
        reason: missingLang.length ? `Missing required language(s): ${missingLang.join(', ')}.` : `Language requirement satisfied.`,
      });
    }
  }
  const gateText = [
    ...streams.flatMap((p) => [
      p?.name,
      p?.note,
      ...(p?.routes || []).map((r) => [r.name, ...(r.degrees || []), ...(r.courses || []), ...(r.branches || [])].join(' ')),
    ]),
    job.job_title,
    job.qualification_summary,
    job.additional_conditions,
  ].filter(Boolean).join(' ');
  const allowsGate2027 = /\bgate[\s-]*2027\b|\b2027\s+gate\b/i.test(gateText);
  const netNegated = /\b(?:without\s+(?:ugc[\s-]*|csir[\s-]*)?net|(?:ugc[\s-]*|csir[\s-]*)?net\s+(?:not\s+mandatory|optional|desirable|preferred))\b/i.test(gateText);
  const gateNegated = /\b(?:without\s+gate|gate\s+(?:not\s+mandatory|optional|desirable|preferred)|prefer(?:red|ably).*gate)\b/i.test(gateText);
  const mentionsNetRequired = !netNegated && (
    /\b(?:ugc[\s-]*net|csir[\s-]*(?:ugc[\s-]*)?net|national\s+eligibility\s+test|net\s+qualified|qualified\s+in\s+(?:csir[\s-]*|ugc[\s-]*)?net|gate\s*\/\s*net|net\s*\/\s*gate|gate\s+or\s+net|net\s+or\s+gate)\b/i.test(gateText)
  );
  const mentionsGateRequired = Boolean(ruleMeta.gate_required) || (
    !gateNegated &&
    /\b(?:with\s+(?:valid\s+)?gate|valid\s+gate\s+score|gate\s*(?:20\d{2}\s*)?(?:qualified|mandatory|score\s+required)|qualified\s+in\s+gate|gate\s*\/\s*(?:ugc[\s-]*|csir[\s-]*)?net|(?:ugc[\s-]*|csir[\s-]*)?net\s*\/\s*gate|gate\s+or\s+(?:ugc[\s-]*|csir[\s-]*)?net|gate\s*2027)\b/i.test(gateText)
  );
  const isJrfWithExamAlt = mentionsGateRequired && mentionsNetRequired;

  let otherCond = profile?.other_conditions || {};
  if (typeof profile?.other_conditions_json === 'string' && !Object.keys(otherCond).length) {
    try { otherCond = JSON.parse(profile.other_conditions_json) || {}; } catch { otherCond = {}; }
  } else if (profile?.other_conditions_json && typeof profile.other_conditions_json === 'object' && !Object.keys(otherCond).length) {
    otherCond = profile.other_conditions_json;
  }
  const declaredMissing = (otherCond && typeof otherCond.declared_missing === 'object' && otherCond.declared_missing) || {};
  const isDeclaredMissing = (types = []) => types.length > 0 && types.every((t) => Boolean(declaredMissing[t]));

  if (isJrfWithExamAlt) {
    const matchedCert = (certifications || []).find((c) => /gate|ugc[\s-]*net|csir[\s-]*net|\bnet\b|\bset\b/i.test(String(c.certification_type || c.certification_name || '')));
    if (!matchedCert) {
      const noExam = isDeclaredMissing(['GATE', 'UGC-NET', 'CSIR-NET']);
      results.push({
        criterion: 'GATE / NET Qualification',
        status: noExam ? COND_STATUS.FAILED : COND_STATUS.MISSING_INFO,
        reason: noExam
          ? `You indicated you do not have a valid GATE${allowsGate2027 ? ' (2027 allowed)' : ''} or UGC/CSIR-NET score.`
          : `Requires a valid GATE${allowsGate2027 ? ' (2027 allowed)' : ''} or UGC/CSIR-NET score.`,
        cert_prompt: { types: ['GATE', 'UGC-NET', 'CSIR-NET'], allows_2027: allowsGate2027, label: 'GATE / UGC-NET', declared_no: noExam },
      });
    } else {
      results.push({
        criterion: 'GATE / NET Qualification',
        status: COND_STATUS.PASSED,
        reason: `${matchedCert.certification_type || matchedCert.certification_name} (${matchedCert.paper || matchedCert.score || 'verified'}) meets requirement.`,
      });
    }
  } else if (mentionsGateRequired) {
    const gateCert = (certifications || []).find((c) => /gate/i.test(String(c.certification_type || c.certification_name || '')));
    if (!gateCert) {
      const noGate = isDeclaredMissing(['GATE']);
      const hasProfile = certifications.length > 0 || qualifications.length > 0 || noGate;
      results.push({
        criterion: 'GATE Qualification',
        status: hasProfile ? COND_STATUS.FAILED : COND_STATUS.MISSING_INFO,
        reason: noGate
          ? `You indicated you do not have a valid GATE${allowsGate2027 ? ' (including 2027)' : ''} score.`
          : `Valid GATE${allowsGate2027 ? ' (including 2027)' : ''} score is mandatory.`,
        cert_prompt: { types: ['GATE'], allows_2027: allowsGate2027, label: 'GATE', declared_no: noGate },
      });
    } else if (Array.isArray(ruleMeta.gate_paper_codes) && ruleMeta.gate_paper_codes.length &&
      (!gateCert.paper || !ruleMeta.gate_paper_codes.map((p) => p.toLowerCase()).includes(String(gateCert.paper).trim().toLowerCase()))) {
      results.push({ criterion: 'GATE Qualification', status: COND_STATUS.FAILED, reason: `Requires GATE paper ${ruleMeta.gate_paper_codes.join('/')}; profile has ${gateCert.paper || 'unspecified'}.` });
    } else if (ruleMeta.min_gate_score != null && Number(gateCert.score || 0) < Number(ruleMeta.min_gate_score)) {
      results.push({ criterion: 'GATE Qualification', status: COND_STATUS.FAILED, reason: `GATE score ${gateCert.score || 0} below minimum ${ruleMeta.min_gate_score}.` });
    } else {
      results.push({ criterion: 'GATE Qualification', status: COND_STATUS.PASSED, reason: `GATE score (${gateCert.paper || 'verified'}) meets requirement.` });
    }
  } else if (mentionsNetRequired) {
    const netCert = (certifications || []).find((c) => /ugc[\s-]*net|csir[\s-]*net|\bnet\b|\bset\b/i.test(String(c.certification_type || c.certification_name || '')));
    if (!netCert) {
      const noNet = isDeclaredMissing(['UGC-NET', 'CSIR-NET', 'SET']);
      results.push({
        criterion: 'UGC-NET / SET',
        status: noNet ? COND_STATUS.FAILED : COND_STATUS.MISSING_INFO,
        reason: noNet ? 'You indicated you do not have a valid UGC-NET / CSIR-NET / SET qualification.' : 'UGC-NET / CSIR-NET / SET qualification is required.',
        cert_prompt: { types: ['UGC-NET', 'CSIR-NET', 'SET'], allows_2027: false, label: 'UGC-NET / SET', declared_no: noNet },
      });
    } else {
      results.push({
        criterion: 'UGC-NET / SET',
        status: COND_STATUS.PASSED,
        reason: `${netCert.certification_type || netCert.certification_name} (${netCert.score || 'verified'}) meets requirement.`,
      });
    }
  }

  const tetRequired = /\b(?:ctet|stet|htet|uptet|reet|aptet|ts[\s-]*tet|tet\s+(?:qualified|mandatory|passed|required))\b/i.test(gateText) &&
    !/\b(?:without\s+(?:c?tet)|(?:c?tet)\s+(?:not\s+mandatory|optional|desirable|preferred))\b/i.test(gateText);
  if (tetRequired) {
    const tetCert = (certifications || []).find((c) => /ctet|\btet\b|stet|htet|uptet|reet|aptet/i.test(String(c.certification_type || c.certification_name || '')));
    if (!tetCert) {
      const noTet = isDeclaredMissing(['CTET', 'TET']);
      results.push({
        criterion: 'CTET / TET',
        status: noTet ? COND_STATUS.FAILED : COND_STATUS.MISSING_INFO,
        reason: noTet ? 'You indicated you do not have a valid CTET / State TET qualification.' : 'CTET / State TET qualification is required.',
        cert_prompt: { types: ['CTET', 'TET'], allows_2027: false, label: 'CTET / TET', declared_no: noTet },
      });
    } else {
      results.push({
        criterion: 'CTET / TET',
        status: COND_STATUS.PASSED,
        reason: `${tetCert.certification_type || tetCert.certification_name} (${tetCert.score || 'verified'}) meets requirement.`,
      });
    }
  }

  // Gate: TC-11 Judiciary Bhumika Trust temporal switch & UGC-NET Category 3
  const judRes = evaluateJudiciaryAndNetGate({ certifications, experience, job, todayDateStr: job.age_cutoff_date || job.last_date_to_apply || '', ruleMeta });
  if (judRes) {
    results.push({
      criterion: judRes.gate === 'UGC_NET' ? 'UGC-NET Eligibility' : 'Judiciary Eligibility',
      status: judRes.status,
      gate: judRes.gate,
      reason: judRes.reason,
      ...(judRes.unlock_question && { unlock_question: judRes.unlock_question }),
    });
  }

  // Gate: TC-12 PSU Lateral Dual-Track
  const psuRes = evaluatePsuLateralGate({ experience, ruleMeta });
  if (psuRes) {
    results.push({
      criterion: 'PSU Lateral',
      status: psuRes.status,
      gate: psuRes.gate,
      reason: psuRes.reason,
      ...(psuRes.almost_eligible !== undefined && { almost_eligible: psuRes.almost_eligible }),
      ...(psuRes.unlock_question && { unlock_question: psuRes.unlock_question }),
    });
  }

  // Aggregate Overall Status (strictly deterministic)
  const passedConditions = results.filter((r) => r.status === COND_STATUS.PASSED);
  const failedConditions = results.filter((r) => r.status === COND_STATUS.FAILED);
  const missingInfo = results.filter((r) => r.status === COND_STATUS.MISSING_INFO);
  const manualVerification = results.filter((r) => r.status === COND_STATUS.NEEDS_VERIFICATION);

  /** @type {string} */
  let overallStatus = OVERALL_STATUS.ELIGIBLE;
  if (failedConditions.length > 0) {
    overallStatus = OVERALL_STATUS.NOT_ELIGIBLE;
  } else if (manualVerification.length > 0) {
    overallStatus = OVERALL_STATUS.NEEDS_VERIFICATION;
  } else if (missingInfo.length > 0) {
    overallStatus = OVERALL_STATUS.POTENTIALLY_ELIGIBLE;
  }

  const statusLabel = overallStatus === OVERALL_STATUS.ELIGIBLE
    ? 'Eligible based on provided profile'
    : overallStatus === OVERALL_STATUS.NOT_ELIGIBLE
      ? 'Not eligible'
      : overallStatus === OVERALL_STATUS.NEEDS_VERIFICATION
        ? 'Manual verification required'
        : missingInfo.some((m) => ['Age', 'Educational Qualification', 'Experience'].includes(m.criterion))
          ? 'Profile information required'
          : 'Potentially eligible';

  return {
    job_id: job.job_id,
    user_id: userId,
    overall_status: overallStatus,
    status_label: statusLabel,
    hasExperienceRule: Boolean(required.min_experience_months || required.components?.length || eduRes?.experienceResult || hint),
    stream_matches: streamMatches,
    rule_results: results,
    passed_conditions: passedConditions,
    failed_conditions: failedConditions,
    missing_information: missingInfo,
    manual_verification_conditions: manualVerification,
    satisfied_requirements: passedConditions.map((c) => ({ criterion: c.criterion, reason: c.reason })),
    unsatisfied_requirements: failedConditions.map((c) => ({ criterion: c.criterion, reason: c.reason })),
    missing_profile_information: missingInfo.map((c) => ({ criterion: c.criterion, reason: c.reason })),
    applicable_qualification_pathway: eduRes?.pathwayLabel || (streamMatches.map((m) => `${m.pool} - ${m.name}`).join('; ') || null),
    applicable_category_relaxation: {
      category: category.category || 'UR',
      scope: category.scope,
      relaxation_years: ageRes.relaxation_years ?? 0,
      effective_max_age: ageRes.effective_max_age ?? job.maximum_age ?? null,
    },
    experience_calculation: expRes?.calculation || null,
    official_eligibility_evidence: [
      ...(eligibilityRules || []).filter((r) => r.source_page_reference).map((r) => r.source_page_reference),
      ...(ageRelaxations || []).filter((a) => a.source_reference).map((a) => a.source_reference),
    ],
    explanation: failedConditions[0]?.reason || manualVerification[0]?.reason || missingInfo[0]?.reason || passedConditions.map((p) => p.reason).slice(0, 2).join(' · '),
    rule_version: job.eligibility_rule_version || primaryRule?.rule_version || 1,
    evaluated_at: new Date().toISOString(),
    unlock_questions: results.filter((r) => r.unlock_question).map((r) => r.unlock_question) || [],
    stage1_verdict: results.map((r) => r.status).filter((s) => s !== COND_STATUS.PASSED && s !== COND_STATUS.FAILED) || [],
    stage2_relevance_score: 0,
    stage2_score_breakdown: {}
  };
}

function getNestedValue(obj, path) {
  return String(path || '').split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

function categoryCheck(profile,job,counts={}) {
  const cat=resolveApplicableCategory(profile,job);
  const keys=Object.keys(counts).filter(k=>Number(counts[k])>0);
  const normal=k=>String(k||'').toUpperCase().replace(/[- ]/g,'_');
  const matches=keys.filter(k=>{
    const key=normal(k);
    if(['UR','OPEN','GEN','GENERAL'].includes(key)) return true;
    if(cat.needsVerification || !cat.category || cat.category==='PREFER_NOT') return false;
    if(key==='OBC_NCL') return normal(cat.category)==='OBC_NCL' ||
      (cat.category==='OBC' && profile.obc_ncl_status==='YES');
    return key===normal(cat.category) || (key==='OBC' && normal(cat.category)==='OBC_NCL');
  });
  const known=keys.every(k=>['OBC','OBC_NCL','SC','ST','EWS','UR','OPEN','GEN','GENERAL'].includes(normal(k)));
  const partial=Number(job.total_vacancies)>0 && keys.reduce((sum,k)=>sum+Number(counts[k]),0)!==Number(job.total_vacancies);
  const status=matches.length?'PASSED':!cat.category || cat.category==='PREFER_NOT'?'MISSING_INFO':
    cat.needsVerification || partial || !known || !keys.length?'NEEDS_VERIFICATION':'FAILED';
  return {criterion:'Category',status,matches,reason:matches.length?
    matches.map(k=>k.replaceAll('_','-')+' · '+counts[k]).join(' / '):
    status==='FAILED'?'No open or matching category seat listed.':'Check your category and the reservation rules.'};
}

function checklist(result,course,manual) {
  const rows=[];
  for(const rule of result.rule_results) {
    const {criterion,status,reason}=rule;
    if(criterion==='Course and branch') {
      rows.push({criterion:'Education',status,reason:course && status==='PASSED'?course:reason});
    } else if(criterion==='Educational Qualification' && rows.some(r=>r.criterion==='Education')) {
      if(status!=='PASSED' && !manual && rows.find(r=>r.criterion==='Education').status==='PASSED')
        rows.push({criterion:'Course requirements',status,reason});
    } else if(criterion==='Experience') {
      rows.push({criterion,status,reason});
    } else if(criterion==='Domicile & Citizenship' && status==='PASSED' && reason.startsWith('Open to eligible candidates')) {
      continue;
    } else if(['Additional Conditions','Stream conditions'].includes(criterion)) {
      continue;
    } else rows.push({criterion,status,reason});
  }
  return rows.filter((r,i)=>rows.findIndex(other=>other.criterion===r.criterion)===i);
}

export function evaluateCandidateForJob(input) {
  const {job={},qualifications=[],eligibilityRules=[]}=input;
  const pools=streamsOf(job);
  const manual=eligibilityRules.some(r=>JSON.stringify(r.rule_group_json||{}).includes('MANUAL_VERIFICATION'));
  const vacancy=typeof job.category_vacancies_json==='string'?(safeJsonParse(job.category_vacancies_json,{})||{}):job.category_vacancies_json||job.category_vacancies||{};
  const totals=vacancy.total || (vacancy.fresh || vacancy.backlog
    ? Object.fromEntries([...new Set([...Object.keys(vacancy.fresh||{}),...Object.keys(vacancy.backlog||{})])]
      .map(key=>[key,Number(vacancy.fresh?.[key]||0)+Number(vacancy.backlog?.[key]||0)]))
    : vacancy);
  const rank={ELIGIBLE:0,POTENTIALLY_ELIGIBLE:1,NEEDS_VERIFICATION:2,NOT_ELIGIBLE:3};
  const posts=(pools.length?pools:[null]).map((pool,i)=>{
    const group=pool?[pool]:[];
    const {matches}=matchStreams(group,qualifications);
    // Evaluate each qualifying record separately so marks and experience use the same degree.
    const indices=[...new Set(matches.flatMap(m=>m.qualified))];
    const poolAge = pool ? inferAgeSpec(pool.note || '') : { minimum_age: null, maximum_age: null, age_cutoff_date: '' };
    const localJob=pool?{...job,minimum_age:pool.minimum_age??poolAge.minimum_age??job.minimum_age,maximum_age:pool.maximum_age??poolAge.maximum_age??job.maximum_age,
      age_cutoff_date:pool.age_cutoff_date||poolAge.age_cutoff_date||job.age_cutoff_date,total_vacancies:pool.seats}:job;
    const variants=(indices.length?indices:[null]).map(index=>{
      const selected=index==null?qualifications:[qualifications[index]];
      const result=evaluateSingle({...input,job:localJob,qualifications:selected},group,pool?.categories??totals,manual);
      const course=index==null?'':[selected[0].degree_name,selected[0].specialisation].filter(Boolean).join(' · ');
      const verified=result.rule_results.find(r=>r.criterion==='Educational Qualification')?.status==='PASSED';
      const routes=result.stream_matches.filter(m=>!m.check.length && (m.specific || verified) &&
        !result.rule_results.some(r=>r.criterion==='Educational Qualification' && r.status==='FAILED'))
        .map(m=>({...m,row:i+'-'+m.row.split('-')[1]}));
      return {result,course,routes};
    }).sort((a,b)=>rank[a.result.overall_status]-rank[b.result.overall_status]);
    const {result,course}=variants[0];
    const routes=Array.from(new Map(variants.flatMap(v=>v.routes).map(m=>[m.row,m])).values());
    const checks=checklist(result,course,manual);
    return {result,routes,summary:{name:pool?.name||job.job_title,status:result.overall_status,
      rows:routes.filter(m=>m.specific || result.overall_status==='ELIGIBLE').map(m=>m.row),
      categories:result.rule_results.flatMap(r=>'matches' in r?r.matches:[]),checks}};
  });
  const best=posts.slice().sort((a,b)=>rank[a.result.overall_status]-rank[b.result.overall_status] ||
    Number(b.routes.some(m=>m.specific))-Number(a.routes.some(m=>m.specific)) || b.routes.length-a.routes.length)[0];
  const categoryCond = best.result.rule_results.find((r) => r.criterion === 'Category');
  const prefStates = arrayFromField(input.preferences?.preferred_states_json || input.preferences?.preferred_states);
  const prefCats = arrayFromField(input.preferences?.recruitment_categories_json || input.preferences?.recruitment_categories);
  const jobLocs = arrayFromField(job.locations_json);
  const prefMatched =
    (!prefStates.length || prefStates.some((s) => /all india/i.test(s)) || !jobLocs.length || jobLocs.some((l) => /all india/i.test(l) || prefStates.some((p) => p.toLowerCase() === l.toLowerCase()))) &&
    (!prefCats.length || !job.recruitment_category || prefCats.some((c) => c.toLowerCase() === String(job.recruitment_category).toLowerCase()));

  const output={...best.result,posts:posts.map(p=>p.summary),selected_post:posts.indexOf(best),
    stream_matches:posts.filter(p=>p.result.overall_status!=='NOT_ELIGIBLE').flatMap(p=>p.routes),
    applicable_vacancies: {
      total: job.total_vacancies ?? null,
      vertical_categories: totals || {},
      horizontal: vacancy.horizontal || {},
      pwbd_suitability: vacancy.pwbd_suitability || [],
      matched_categories: categoryCond?.matches || [],
    },
    preference_match: {
      matched: prefMatched,
      preferred_states: prefStates,
      preferred_categories: prefCats,
    }};
  if(output.overall_status==='NOT_ELIGIBLE' && pools.length && pools.reduce((sum,p)=>sum+p.seats,0)<Number(job.total_vacancies))
    output.overall_status='NEEDS_VERIFICATION';
  return output;
}

function safeJsonParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}
