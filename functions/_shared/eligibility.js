import { streamsOf, matchStreams } from '../../public/assets/js/streams.js';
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
  const centralCat = profile.central_category || '';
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

/**
 * Evaluate Age & Category Relaxation for a job.
 */
export function evaluateAgeEligibility(profile, job, ageRelaxations = []) {
  const cutoffDate = job.age_cutoff_date;
  if (!profile?.date_of_birth) {
    return {
      criterion: 'Age',
      status: COND_STATUS.MISSING_INFO,
      reason: 'Date of birth is missing from your profile.',
    };
  }
  if (!cutoffDate) {
    return {
      criterion: 'Age',
      status: COND_STATUS.NEEDS_VERIFICATION,
      reason: 'Official age cut-off date is not specified in this record; verify against official PDF.',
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

  const minAge = job.minimum_age != null && job.minimum_age !== '' ? Number(job.minimum_age) : null;
  const maxAge = job.maximum_age != null && job.maximum_age !== '' ? Number(job.maximum_age) : null;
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

  const catInfo = resolveApplicableCategory(profile, job);
  const userFlags = {
    category: catInfo.category,
    pwbd: profile.pwbd_status === 'YES' || profile.pwbd_status === true,
    ex_serviceman: profile.ex_serviceman === 'YES' || profile.ex_serviceman === true,
    government_employee: profile.government_employee === 'YES' || profile.government_employee === true,
    departmental_candidate: profile.departmental_candidate === 'YES' || profile.departmental_candidate === true,
  };

  let applicableRelaxations = [];
  for (const rel of ageRelaxations) {
    const relCat = (rel.applicable_category || '').toUpperCase();
    const cond = typeof rel.applicable_conditions_json === 'string'
      ? safeJsonParse(rel.applicable_conditions_json, {})
      : (rel.applicable_conditions_json || {});

    let matches = false;
    if (relCat && relCat === (userFlags.category || '').toUpperCase()) {
      matches = true;
    }
    if (cond.pwbd && userFlags.pwbd) matches = true;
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

  if (applicableRelaxations.some((relaxation) => relaxation.noUpperAgeLimit)) {
    return {
      criterion: 'Age',
      status: COND_STATUS.PASSED,
      reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d; an applicable departmental-candidate rule has no upper age limit.`,
    };
  }

  let totalRelaxation = 0;
  let effectiveCap = null;
  if (applicableRelaxations.length > 0) {
    const stackableOnes = applicableRelaxations.filter((r) => r.stackable);
    const nonStackableMax = applicableRelaxations.reduce((m, r) => Math.max(m, r.years), 0);
    if (stackableOnes.length > 1) {
      totalRelaxation = stackableOnes.reduce((sum, r) => sum + r.years, 0);
      totalRelaxation = Math.max(totalRelaxation, nonStackableMax);
    } else {
      totalRelaxation = nonStackableMax;
    }
    const caps = applicableRelaxations.map((r) => r.maxCap).filter((c) => c !== null);
    if (caps.length > 0) effectiveCap = Math.max(...caps);
  }

  let effectiveMaxAge = maxAge + totalRelaxation;
  if (effectiveCap !== null) {
    effectiveMaxAge = Math.min(effectiveMaxAge, effectiveCap);
  }

  if (!isAgeAtMost(age, effectiveMaxAge, maxInclusive)) {
    return {
      criterion: 'Age',
      status: COND_STATUS.FAILED,
      reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d, exceeding permitted upper age limit of ${effectiveMaxAge} years (base ${maxAge} + relaxation ${totalRelaxation}).`,
    };
  }

  if (catInfo.needsVerification && totalRelaxation > 0) {
    return {
      criterion: 'Age',
      status: COND_STATUS.NEEDS_VERIFICATION,
      reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d (within relaxed limit ${effectiveMaxAge}), but ${catInfo.reason}`,
    };
  }

  if (!catInfo.category || catInfo.category === 'PREFER_NOT') {
    if (!isAgeAtMost(age, maxAge, maxInclusive)) {
      return {
        criterion: 'Age',
        status: COND_STATUS.NEEDS_VERIFICATION,
        reason: `Age (${age.years}y ${age.months}m) exceeds base UR age limit ${maxAge}; category not disclosed.`,
      };
    }
  }

  return {
    criterion: 'Age',
    status: COND_STATUS.PASSED,
    reason: `Age on ${cutoffDate} is ${age.years}y ${age.months}m ${age.days}d (permitted range: ${minAge ?? 0} to ${effectiveMaxAge} years${totalRelaxation > 0 ? `, includes ${totalRelaxation}y relaxation` : ''}).`,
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
    const dn = norm(qual.degree_name);
    const allowed = req.degrees.map(norm);
    if (!allowed.includes('any') && !allowed.includes(dn)) {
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

  // Minimum percentage / marks (no automatic CGPA -> % formula!). A candidate
  // may match more than one concession (for example SC + PwBD), so apply the
  // lowest explicitly configured applicable threshold.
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
    } else if (qual.cgpa !== undefined && qual.cgpa !== null && qual.cgpa !== '') {
      needsVerification = true;
      reasons.push(`CGPA (${qual.cgpa}/${qual.cgpa_scale || '?'}) provided without official percentage; verify equivalent >= ${minPct}% using your university conversion rule.`);
    } else {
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
      const failed = childResults.filter((r) => r.status === COND_STATUS.FAILED);
      if (failed.length > 0) {
        return { status: COND_STATUS.FAILED, reason: failed.map((f) => f.reason).join(' | '), details: childResults };
      }
      const missing = childResults.filter((r) => r.status === COND_STATUS.MISSING_INFO);
      if (missing.length > 0) {
        return { status: COND_STATUS.MISSING_INFO, reason: missing.map((m) => m.reason).join(' | '), details: childResults };
      }
      const verify = childResults.filter((r) => r.status === COND_STATUS.NEEDS_VERIFICATION);
      if (verify.length > 0) {
        return { status: COND_STATUS.NEEDS_VERIFICATION, reason: verify.map((v) => v.reason).join(' | '), details: childResults };
      }
      return { status: COND_STATUS.PASSED, reason: 'All mandatory conditions satisfied.', details: childResults };
    }

    if (op === 'OR') {
      const passed = childResults.find((r) => r.status === COND_STATUS.PASSED);
      if (passed) {
        return { status: COND_STATUS.PASSED, reason: passed.reason, details: childResults };
      }
      const verify = childResults.find((r) => r.status === COND_STATUS.NEEDS_VERIFICATION);
      if (verify) {
        return { status: COND_STATUS.NEEDS_VERIFICATION, reason: verify.reason, details: childResults };
      }
      const missing = childResults.find((r) => r.status === COND_STATUS.MISSING_INFO);
      if (missing) {
        return { status: COND_STATUS.MISSING_INFO, reason: missing.reason, details: childResults };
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
    let bestVerify = null;
    const failReasons = [];
    for (const q of quals) {
      const res = matchSingleQualification(q, node, context.profile || {}, context.job || {});
      if (res.matched && !res.needsVerification) {
        return { status: COND_STATUS.PASSED, reason: res.reason, matchedQualification: res.matchedQualification };
      }
      if (res.matched && res.needsVerification && !bestVerify) {
        bestVerify = res;
      }
      if (!res.matched && res.reason) failReasons.push(res.reason);
    }
    if (bestVerify) {
      return { status: COND_STATUS.NEEDS_VERIFICATION, reason: bestVerify.reason, matchedQualification: bestVerify.matchedQualification };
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
  } = options;

  const refParsed = parseIsoDate(referenceDateStr);
  const postQualParsed = postQualificationAfterDate ? parseIsoDate(postQualificationAfterDate) : null;
  const norm = (s) => String(s || '').trim().toLowerCase();

  const intervals = [];
  for (const exp of experiences || []) {
    if (allowedSectors && allowedSectors.length > 0 && !allowedSectors.map(norm).includes(norm(exp.employment_sector))) {
      continue;
    }
    if (allowedTypes && allowedTypes.length > 0 && !allowedTypes.map(norm).includes(norm(exp.employment_type))) {
      continue;
    }
    if (allowedDomains && allowedDomains.length > 0 && !allowedDomains.map(norm).includes(norm(exp.experience_domain))) {
      continue;
    }

    const startParsed = parseIsoDate(exp.start_date);
    const endParsed = exp.currently_working ? refParsed : parseIsoDate(exp.end_date);
    if (!startParsed || !endParsed || endParsed.utcMs < startParsed.utcMs) continue;

    let startMs = startParsed.utcMs;
    if (postQualParsed && startMs < postQualParsed.utcMs) {
      startMs = postQualParsed.utcMs;
    }
    if (endParsed.utcMs <= startMs) continue;
    intervals.push([startMs, endParsed.utcMs]);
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

  const totalDays = merged.reduce((sum, [s, e]) => sum + Math.floor((e - s) / 86400000), 0);
  return Math.floor(totalDays / 30.4375);
}

/**
 * Evaluate Experience criteria.
 */
export function evaluateExperience(experiences, qualifications, expReq = {}) {
  const minMonths = Number(expReq.min_experience_months || 0);
  if (minMonths <= 0) {
    return {
      criterion: 'Experience',
      status: COND_STATUS.PASSED,
      reason: 'Freshers are eligible (no prior work experience required).',
    };
  }

  let postQualDate = null;
  if (expReq.post_qualification_only) {
    const completedQuals = (qualifications || []).filter((q) => q.completion_date);
    if (completedQuals.length === 0) {
      return {
        criterion: 'Experience',
        status: COND_STATUS.NEEDS_VERIFICATION,
        reason: `Requires ${minMonths} months post-qualification experience; qualification completion date missing.`,
      };
    }
    completedQuals.sort((a, b) => a.completion_date.localeCompare(b.completion_date));
    postQualDate = completedQuals[0].completion_date;
  }

  const months = calculateNonOverlappingExperienceMonths(experiences, {
    allowedSectors: expReq.allowed_sectors,
    allowedTypes: expReq.allowed_types,
    allowedDomains: expReq.allowed_domains,
    postQualificationAfterDate: postQualDate,
    referenceDateStr: expReq.cutoff_date || new Date().toISOString().slice(0, 10),
    allowOverlapping: Boolean(expReq.allow_overlapping),
  });

  if (months < minMonths) {
    return {
      criterion: 'Experience',
      status: COND_STATUS.FAILED,
      reason: `Calculated relevant experience is ${months} months; minimum ${minMonths} months required.`,
    };
  }

  return {
    criterion: 'Experience',
    status: COND_STATUS.PASSED,
    reason: `Calculated relevant non-overlapping experience is ${months} months (meets >= ${minMonths} months).`,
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
export function evaluateCandidateForJob({
  userId = 'anonymous',
  profile = {},
  qualifications = [],
  experience = [],
  certifications = [],
  job = {},
  eligibilityRules = [],
  ageRelaxations = [],
}) {
  const results = [];

  // 1. Age Evaluation
  const ageRes = evaluateAgeEligibility(profile, job, ageRelaxations);
  results.push(ageRes);

  const streams = streamsOf(job);
  const {matches,unknown} = matchStreams(streams,qualifications);
  const streamMatches = matches.map(({qualified:_qualified,...m})=>m);
  if (streams.length) {
    const complete = streams.every(p=>p.routes.length) && !eligibilityRules.some(r=>String(JSON.stringify(r.rule_group_json)).includes('MANUAL_VERIFICATION')) && streams.reduce((n,s)=>n+s.seats,0) === Number(job.total_vacancies);
    const status = matches.some(m=>!m.check.length) ? COND_STATUS.PASSED
      : matches.length || unknown ? COND_STATUS.MISSING_INFO
      : complete ? COND_STATUS.FAILED : COND_STATUS.NEEDS_VERIFICATION;
    results.push({criterion:'Course and branch',status,reason:matches.length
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

  if (ruleGroup && (ruleGroup.education || ruleGroup.operator || ruleGroup.type)) {
    const eduTree = ruleGroup.education || ruleGroup;
    // The stream editor replaces the flat degree/branch pair, not the other checks.
    const scoped = streams.length && eduTree.type === 'QUALIFICATION';
    const eduRes = scoped && !matches.length
      ? {status:COND_STATUS.NEEDS_VERIFICATION,reason:'Check the course and branch requirements.'}
      : evaluateRuleNode(scoped && eduTree.use_streams ? {...eduTree,degrees:[],specialisations:[]} : eduTree, {
        profile, qualifications: scoped ? qualifications.filter((_,i)=>matches.some(m=>m.qualified.includes(i))) : qualifications,
        experience, certifications, job });
    if (streams.length && eduTree.type === 'MANUAL_VERIFICATION') eduRes.reason = 'Education matches alone do not confirm all conditions. '+(eduTree.description||'');
    results.push({
      criterion: 'Educational Qualification',
      status: eduRes.status,
      reason: eduRes.reason,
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
  results.push(evaluateExperience(experience, qualifications, expReq));

  // 4. Domicile & Citizenship
  results.push(evaluateDomicileAndCitizenship(profile, job, ruleMeta));

  // 5. Additional Certifications / Special Conditions
  if (ruleGroup?.certifications) {
    const certRes = evaluateRuleNode(ruleGroup.certifications, { profile, qualifications, experience, certifications });
    results.push({
      criterion: 'Additional Qualifications',
      status: certRes.status,
      reason: certRes.reason,
    });
  }

  if (streams.some(p=>p.note && matches.some(m=>m.pool===p.name))) {
    results.push({criterion:'Stream conditions',status:COND_STATUS.NEEDS_VERIFICATION,
      reason:streams.filter(p=>p.note && matches.some(m=>m.pool===p.name)).map(p=>p.note).join(' ')});
  }
  if (job.additional_conditions) {
    results.push({
      criterion: 'Additional Conditions',
      status: COND_STATUS.NEEDS_VERIFICATION,
      reason: job.additional_conditions,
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

  return {
    job_id: job.job_id,
    user_id: userId,
    overall_status: overallStatus,
    stream_matches: streamMatches,
    rule_results: results,
    passed_conditions: passedConditions,
    failed_conditions: failedConditions,
    missing_information: missingInfo,
    manual_verification_conditions: manualVerification,
    rule_version: job.eligibility_rule_version || primaryRule?.rule_version || 1,
    evaluated_at: new Date().toISOString(),
  };
}

function getNestedValue(obj, path) {
  return String(path || '').split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

function safeJsonParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}
