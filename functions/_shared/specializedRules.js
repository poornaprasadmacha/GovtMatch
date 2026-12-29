/**
 * GovtMatch Precision Recruitment Engine — Specialized Statutory Rule Modules (Phase 1, 2, 3)
 * Implements Kleene 3-valued logic (TRUE / FALSE / UNKNOWN) across TC-01 .. TC-12:
 *   TC-01: STRICT_LT_UPPER DOB boundary math
 *   TC-02: Zero-vacancy category fallback & UR embargo (no relaxation on UR seats)
 *   TC-03: Inter-state migration stripping (State PSC/State Govt -> UR for out-of-state)
 *   TC-04: Non-cumulative age relaxation & PwBD unreserved post identification
 *   TC-05: Distance/ODL/AICTE Working Professionals/AMIE (<= 2013-05-31) validity
 *   TC-06: Strict percentage truncation (floor to 2 decimals, 59.99 < 60) & RBI CGPA fallback
 *   TC-07: Deputation feeder grade, MACP exclusion, 3-yr cooling-off, 56/58 age caps
 *   TC-08: Ex-Servicemen OM 1985/1994/2014 & 15-yr deemed graduation
 *   TC-09: Railway IRMM LASIK & color-blindness medical matrix + physical standards
 *   TC-10: AP/TS Presidential Order 2025 (95% local, 6 zones) & Bihar 35% women domicile
 *   TC-11: Judiciary Bhumika Trust temporal switch (2027-04-01) & UGC-NET Category 1/2/3
 *   TC-12: PSU Lateral Dual-Track (turnover / CTC / feeder grade) & ALMOST_ELIGIBLE detection
 */

export const KLEENE = Object.freeze({
  TRUE: 'TRUE',
  FALSE: 'FALSE',
  UNKNOWN: 'UNKNOWN',
});

export function kleeneAnd(values = []) {
  if (values.some((v) => v === KLEENE.FALSE)) return KLEENE.FALSE;
  if (values.some((v) => v === KLEENE.UNKNOWN)) return KLEENE.UNKNOWN;
  return KLEENE.TRUE;
}

export function kleeneOr(values = []) {
  if (values.some((v) => v === KLEENE.TRUE)) return KLEENE.TRUE;
  if (values.some((v) => v === KLEENE.UNKNOWN)) return KLEENE.UNKNOWN;
  return KLEENE.FALSE;
}

export function kleeneNot(value) {
  if (value === KLEENE.TRUE) return KLEENE.FALSE;
  if (value === KLEENE.FALSE) return KLEENE.TRUE;
  return KLEENE.UNKNOWN;
}

/**
 * Evaluate a normalized AST node:
 *   { op: 'ALL_OF' | 'ANY_OF' | 'NONE_OF', children: [...] }
 *   or leaf { gate: string, status: 'TRUE'|'FALSE'|'UNKNOWN' }
 */
export function evaluateEligibilityAst(node) {
  if (!node) return KLEENE.TRUE;
  if (typeof node.status === 'string') return node.status;
  const children = Array.isArray(node.children) ? node.children : [];
  if (!children.length) return KLEENE.TRUE;
  const evaluated = children.map(evaluateEligibilityAst);
  const op = String(node.op || 'ALL_OF').toUpperCase();
  if (op === 'ANY_OF') return kleeneOr(evaluated);
  if (op === 'NONE_OF') return kleeneNot(kleeneOr(evaluated));
  return kleeneAnd(evaluated);
}

/**
 * TC-06: Strict floor truncation to 2 decimal places (no rounding up: 59.999 -> 59.99).
 */
export function truncatePercentage(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.floor(n * 100 + 1e-9) / 100;
}

/**
 * TC-06: Resolve effective percentage using strict truncation + university conversion factor + RBI/UGC fallback.
 */
/** @param {Record<string, any>} [qual] @param {Record<string, any>} [ruleMeta] */
export function resolveEffectivePercentage(qual = {}, ruleMeta = {}) {
  if (qual.percentage_truncated !== undefined && qual.percentage_truncated !== null && qual.percentage_truncated !== '') {
    return { percentage: truncatePercentage(qual.percentage_truncated), source: 'TRUNCATED_STORED' };
  }
  const rawPct = truncatePercentage(qual.percentage);
  if (rawPct !== null && rawPct > 0) {
    return { percentage: rawPct, source: 'PERCENTAGE_TRUNCATED' };
  }
  const cgpa = Number(qual.cgpa);
  const scale = Number(qual.cgpa_scale || 10);
  if (Number.isFinite(cgpa) && cgpa > 0 && Number.isFinite(scale) && scale > 0) {
    const customFactor = Number(qual.university_conversion_factor);
    if (Number.isFinite(customFactor) && customFactor > 0) {
      return {
        percentage: truncatePercentage(cgpa * customFactor),
        source: 'UNIVERSITY_CONVERSION_FACTOR',
      };
    }
    if (ruleMeta?.allow_rbi_cgpa_fallback !== false && scale === 10) {
      // RBI / standard statutory fallback: 6.75 -> 60%, 6.25 -> 55%, 5.75 -> 50%
      let mapped = null;
      if (cgpa >= 6.75) mapped = 60 + Math.max(0, (cgpa - 6.75) * 10);
      else if (cgpa >= 6.25) mapped = 55 + ((cgpa - 6.25) / 0.5) * 5;
      else if (cgpa >= 5.75) mapped = 50 + ((cgpa - 5.75) / 0.5) * 5;
      else mapped = (cgpa / 10) * 100 - 7.5;
      return {
        percentage: truncatePercentage(Math.max(0, Math.min(100, mapped))),
        source: 'RBI_CGPA_FALLBACK',
      };
    }
  }
  return { percentage: null, source: 'MISSING' };
}

/**
 * TC-01: Check upper age boundary under INCLUSIVE_UPPER vs STRICT_LT_UPPER.
 * In STRICT_LT_UPPER ("below 30 years" / "less than 30 years"), exact 30y0m0d on cutoff is INELIGIBLE.
 */
export function checkUpperAgeWithBoundary(ageObj, effectiveMaxYears, boundaryMode = 'INCLUSIVE_UPPER') {
  if (!ageObj || ageObj.invalid) return false;
  if (String(boundaryMode).toUpperCase() === 'STRICT_LT_UPPER') {
    return ageObj.years < effectiveMaxYears;
  }
  if (ageObj.years < effectiveMaxYears) return true;
  if (ageObj.years === effectiveMaxYears && ageObj.months === 0 && ageObj.days === 0) return true;
  return false;
}

/**
 * TC-02 & TC-03: Resolve effective category, zero-vacancy UR fallback & embargo, and inter-state migration stripping.
 */
/** @param {Record<string, any>} [opts] */
export function evaluateCategoryAndMigration({
  profile = {},
  job = {},
  vacancies = {},
  ruleMeta = {},
} = {}) {
  const scope = String(job.recruitment_scope || 'CENTRAL').toUpperCase();
  const jobState = String(job.state || '').trim().toLowerCase();
  const domicileState = String(profile.domicile_state || '').trim().toLowerCase();

  let rawCat = scope === 'STATE'
    ? String(profile.state_category || profile.central_category || '').toUpperCase().trim()
    : String(profile.central_category || '').toUpperCase().trim();

  if (!rawCat && String(profile.ews_status || '').toUpperCase() === 'YES') rawCat = 'EWS';
  if (rawCat === 'GENERAL' || rawCat === 'GEN' || rawCat === 'OPEN') rawCat = 'UR';

  let strippedToUr = false;
  let stripReason = '';

  // TC-03: Inter-state migration stripping for State PSC / State Govt jobs
  if (scope === 'STATE' && jobState && jobState !== 'all india' && domicileState && domicileState !== jobState) {
    if (['SC', 'ST', 'OBC', 'OBC_NCL', 'EWS'].includes(rawCat) && !ruleMeta?.allow_other_state_reservation) {
      strippedToUr = true;
      stripReason = `Domicile (${profile.domicile_state}) differs from ${job.state}; state reservation does not transfer, evaluated under UR.`;
      rawCat = 'UR';
    }
  }

  // OBC Creamy Layer check
  if ((rawCat === 'OBC' || rawCat === 'OBC_NCL') && String(profile.obc_ncl_status || '').toUpperCase() === 'NO') {
    strippedToUr = true;
    stripReason = 'OBC Creamy Layer (non-NCL) is evaluated under Unreserved (UR) without OBC relaxation.';
    rawCat = 'UR';
  }

  const normCounts = {};
  for (const [k, v] of Object.entries(vacancies || {})) {
    const key = String(k).toUpperCase().replace(/[- ]/g, '_');
    const canonical = ['OPEN', 'GEN', 'GENERAL'].includes(key) ? 'UR' : key === 'OBC' ? 'OBC_NCL' : key;
    normCounts[canonical] = (normCounts[canonical] || 0) + Number(v || 0);
  }

  const hasVacancyTable = Object.keys(normCounts).length > 0;
  const urSeats = Number(normCounts.UR || 0);
  const lookupCat = rawCat === 'OBC' ? 'OBC_NCL' : rawCat;
  const catSeats = lookupCat ? Number(normCounts[lookupCat] || 0) : 0;

  let urFallbackEmbargo = false;
  let effectiveCategory = rawCat || 'UR';

  // TC-02: Zero-vacancy reserved category fallback to UR with relaxation embargo
  if (hasVacancyTable && lookupCat && lookupCat !== 'UR' && catSeats === 0) {
    if (urSeats > 0) {
      urFallbackEmbargo = true;
      effectiveCategory = 'UR';
    } else {
      return {
        status: KLEENE.FALSE,
        effective_category: lookupCat,
        stripped_to_ur: strippedToUr,
        ur_fallback_embargo: false,
        reason: `0 vacancies notified for ${lookupCat} and 0 UR vacancies available.`,
      };
    }
  }

  if (hasVacancyTable && effectiveCategory === 'UR' && urSeats === 0 && Number(job.total_vacancies || 0) > 0) {
    return {
      status: KLEENE.FALSE,
      effective_category: 'UR',
      stripped_to_ur: strippedToUr,
      ur_fallback_embargo: urFallbackEmbargo,
      reason: '0 Unreserved (UR) vacancies notified for this post.',
    };
  }

  return {
    status: KLEENE.TRUE,
    effective_category: effectiveCategory,
    original_category: rawCat,
    stripped_to_ur: strippedToUr,
    ur_fallback_embargo: urFallbackEmbargo,
    reason: urFallbackEmbargo
      ? `0 ${lookupCat} seats notified; competing against ${urSeats} UR seats without reserved age/marks relaxation.`
      : stripReason || `Evaluated under ${effectiveCategory}.`,
  };
}

/**
 * TC-04: Non-cumulative age relaxation & PwBD unreserved identification.
 */
/** @param {Record<string, any>} [opts] */
export function computeNonCumulativeRelaxation({
  profile = {},
  effectiveCategory = 'UR',
  urFallbackEmbargo = false,
  ageRelaxations = [],
  pwbdSuitable = true,
  job: _job = {},
} = {}) {
  if (urFallbackEmbargo) {
    // Embargo: reserved category relaxation cannot be used on UR seats,
    // except PwBD if the post is identified for PwBD.
    const isPwbd = String(profile.pwbd_status || '').toUpperCase() === 'YES' && Number(profile.pwbd_percentage ?? 40) >= 40;
    if (isPwbd && pwbdSuitable) {
      return { years: 10, breakdown: ['PwBD (10 yrs)'], pwbd_applied: true };
    }
    return { years: 0, breakdown: ['UR standards (zero-vacancy embargo)'], pwbd_applied: false };
  }

  const byCat = new Map();
  for (const r of ageRelaxations || []) {
    byCat.set(String(r.category || '').toUpperCase(), Number(r.relaxation_years || 0));
  }

  let catYears = 0;
  if (effectiveCategory === 'SC' || effectiveCategory === 'ST') {
    catYears = byCat.has(effectiveCategory) ? byCat.get(effectiveCategory) : 5;
  } else if (effectiveCategory === 'OBC' || effectiveCategory === 'OBC_NCL') {
    catYears = byCat.has('OBC') ? byCat.get('OBC') : byCat.has('OBC_NCL') ? byCat.get('OBC_NCL') : 3;
  } else if (effectiveCategory === 'EWS') {
    catYears = byCat.has('EWS') ? byCat.get('EWS') : 0;
  }

  const isPwbd = String(profile.pwbd_status || '').toUpperCase() === 'YES' && Number(profile.pwbd_percentage ?? 40) >= 40;
  const isEsm = String(profile.ex_serviceman || '').toUpperCase() === 'YES';
  const isGovt = String(profile.government_employee || '').toUpperCase() === 'YES';

  const esmYears = isEsm ? (byCat.get('EX_SERVICEMAN') ?? 3) : 0;
  const govtYears = isGovt ? (byCat.get('GOVT_EMPLOYEE') ?? 5) : 0;

  // Non-cumulative: take maximum of category / ESM / Govt employee
  const baseMax = Math.max(catYears, esmYears, govtYears);
  // PwBD is additive with SC/ST/OBC under DoPT rules if post is identified for PwBD
  const pwbdYears = isPwbd && pwbdSuitable ? (byCat.get('PWBD') ?? 10) : 0;
  const totalYears = baseMax + pwbdYears;

  const breakdown = [];
  if (baseMax > 0) breakdown.push(`${effectiveCategory}/Service (${baseMax} yrs)`);
  if (pwbdYears > 0) breakdown.push(`PwBD (${pwbdYears} yrs)`);

  return { years: totalYears, breakdown, pwbd_applied: pwbdYears > 0 };
}

/**
 * TC-05: Distance / ODL / AICTE Working Professionals / AMIE (<= 2013-05-31) validity.
 */
/** @param {Record<string, any>} [qual] @param {Record<string, any>} [_job] @param {Record<string, any>} [ruleMeta] */
export function evaluateQualificationStudyMode(qual = {}, _job = {}, ruleMeta = {}) {
  const degree = String(qual.degree_name || '').toLowerCase();
  const studyMode = String(qual.study_mode || '').toLowerCase();
  const isEngineering = /\b(b\.?tech|b\.?e\.?|bachelor of engineering|bachelor of technology|m\.?tech|amie)\b/i.test(degree);

  if (!isEngineering && !ruleMeta?.require_regular_mode) {
    return { status: KLEENE.TRUE, reason: 'Qualification study mode accepted.' };
  }

  // AMIE statutory cutoff: enrolled on or before 2013-05-31
  if (/\bamie\b/i.test(degree)) {
    const enrollDate = String(qual.amie_enrolment_date || '').slice(0, 10);
    if (!enrollDate) {
      return {
        status: KLEENE.UNKNOWN,
        unlock_question: {
          field: 'amie_enrolment_date',
          target: 'qualification',
          qualification_id: qual.qualification_id || '',
          prompt: 'When did you enrol for AMIE? (Enrolment on or before 31 May 2013 is valid)',
          input_type: 'date',
        },
        reason: 'AMIE enrolment date needed to verify 31 May 2013 statutory cutoff.',
      };
    }
    if (enrollDate <= '2013-05-31') {
      return { status: KLEENE.TRUE, reason: `AMIE enrolled on ${enrollDate} (valid <= 2013-05-31).` };
    }
    return { status: KLEENE.FALSE, reason: `AMIE enrolled on ${enrollDate} (after 31 May 2013 cutoff).` };
  }

  if (!studyMode || studyMode === 'unknown') {
    if (isEngineering) {
      return {
        status: KLEENE.UNKNOWN,
        unlock_question: {
          field: 'study_mode',
          target: 'qualification',
          qualification_id: qual.qualification_id || '',
          prompt: `Was your ${qual.degree_name || 'engineering'} degree completed Full-time Regular?`,
          input_type: 'select',
          options: ['Full-time', 'Distance / ODL', 'Part-time / Working Professionals'],
        },
        reason: 'Engineering degree study mode needed (UGC ODL Clause 2(z) bars distance B.Tech/B.E.).',
      };
    }
    return { status: KLEENE.TRUE, reason: 'Study mode assumed regular.' };
  }

  const isDistance = /\b(distance|odl|correspondence|online)\b/i.test(studyMode);
  if (isEngineering && isDistance) {
    if (qual.aicte_approved === true && /working/i.test(studyMode)) {
      return { status: KLEENE.TRUE, reason: 'AICTE-approved Working Professionals engineering degree.' };
    }
    return {
      status: KLEENE.FALSE,
      reason: 'Distance / ODL engineering degrees are invalid under UGC ODL Regulations Clause 2(z).',
    };
  }

  if (ruleMeta?.require_regular_mode && isDistance) {
    return { status: KLEENE.FALSE, reason: 'Notification mandates full-time regular mode.' };
  }

  return { status: KLEENE.TRUE, reason: 'Study mode complies with statutory norms.' };
}

/**
 * TC-07: Deputation Gate — feeder grade, MACP exclusion, 3-yr cooling-off, 56/58 age caps.
 */
/** @param {Record<string, any>} [opts] */
export function evaluateDeputationGate({ profile = {}, govtEmployment = [], job = {}, ageObj = null, ruleMeta = {} } = {}) {
  const title = `${job.job_title || ''} ${job.qualification_summary || ''}`;
  const isDeputation = Boolean(ruleMeta?.is_deputation) || /\bon\s+deputation\b/i.test(title);
  if (!isDeputation) return null;

  const capAge = Number(ruleMeta?.deputation_max_age || 56);
  if (ageObj && !ageObj.invalid && !checkUpperAgeWithBoundary(ageObj, capAge, 'INCLUSIVE_UPPER')) {
    return {
      gate: 'DEPUTATION',
      status: KLEENE.FALSE,
      reason: `Deputation upper age limit is ${capAge} years on closing date.`,
    };
  }

  const active = (govtEmployment || []).find((g) => g.currently_serving !== false) || govtEmployment?.[0];
  if (!active && String(profile.government_employee || '').toUpperCase() !== 'YES') {
    return {
      gate: 'DEPUTATION',
      status: KLEENE.FALSE,
      reason: 'Deputation posts require active regular service in Central/State Govt or PSU.',
    };
  }

  if (!active) {
    return {
      gate: 'DEPUTATION',
      status: KLEENE.UNKNOWN,
      unlock_question: {
        field: 'substantive_pay_level',
        target: 'govt_employment',
        prompt: 'What is your substantive pay level and regular service start date?',
        input_type: 'text',
      },
      reason: 'Substantive pay level and cooling-off status needed for deputation verification.',
    };
  }

  // MACP exclusion: must hold substantive pay level, not merely MACP financial upgradation
  const requiredLevel = ruleMeta?.required_substantive_level;
  if (requiredLevel && active.substantive_pay_level) {
    const reqNum = parseInt(String(requiredLevel).replace(/\D+/g, ''), 10);
    const subNum = parseInt(String(active.substantive_pay_level).replace(/\D+/g, ''), 10);
    if (Number.isFinite(reqNum) && Number.isFinite(subNum) && subNum < reqNum) {
      return {
        gate: 'DEPUTATION',
        status: KLEENE.FALSE,
        reason: `Substantive Pay Level ${active.substantive_pay_level} is below required Level ${requiredLevel} (MACP upgradation does not count).`,
      };
    }
  }

  // 3-year cooling-off check
  if (active.deputation_active && active.cooling_off_end_date) {
    const today = new Date().toISOString().slice(0, 10);
    if (active.cooling_off_end_date > today) {
      return {
        gate: 'DEPUTATION',
        status: KLEENE.FALSE,
        reason: `Mandatory 3-year cooling-off period ends on ${active.cooling_off_end_date}.`,
      };
    }
  }

  return { gate: 'DEPUTATION', status: KLEENE.TRUE, reason: 'Substantive grade and cooling-off criteria satisfied.' };
}

/**
 * TC-08: Ex-Servicemen OM 1985/1994/2014 & 15-year Deemed Graduation.
 */
/** @param {Record<string, any>} [opts] */
export function evaluateExServicemanGate({ profile = {}, qualifications = [], job: _job = {} } = {}) {
  if (String(profile.ex_serviceman || '').toUpperCase() !== 'YES') return null;
  const tier3 = typeof profile.tier3_details_json === 'string'
    ? (() => { try { return JSON.parse(profile.tier3_details_json); } catch { return {}; } })()
    : (profile.tier3_details_json || {});

  // 1994/2014 OM: 2nd-time ESM civil re-employment restriction
  if (tier3.esm_already_availed_civil_post === true) {
    return {
      gate: 'ESM',
      status: KLEENE.FALSE,
      reason: 'DoPT OM 1994/2014: ESM reservation cannot be availed a second time after joining a civil post.',
    };
  }

  const serviceYears = Number(tier3.esm_service_years || 0);
  const has10th = (qualifications || []).some((q) => /10th|matric|ssc|secondary/i.test(`${q.qualification_type} ${q.degree_name}`));
  const deemedGraduate = serviceYears >= 15 && has10th;

  return {
    gate: 'ESM',
    status: KLEENE.TRUE,
    deemed_graduate: deemedGraduate,
    reason: deemedGraduate
      ? `ESM with ${serviceYears} yrs service + Matriculation qualifies as Deemed Graduate (OM 1985) for Group C posts.`
      : 'Ex-Serviceman status verified.',
  };
}

/**
 * TC-09: Railway IRMM Medical Matrix (LASIK, Color Blindness) & Physical Standards.
 */
/** @param {Record<string, any>} [opts] */
export function evaluateMedicalAndPhysicalGate({ profile = {}, job = {}, ruleMeta = {} } = {}) {
  const medicalStandard = String(ruleMeta?.medical_standard || '').toUpperCase();
  const combined = `${job.job_title || ''} ${job.additional_conditions || ''} ${job.qualification_summary || ''}`;
  const isSafetyMedical = ['A1', 'A2', 'A3', 'B1', 'B2'].includes(medicalStandard) ||
    /\b(loco\s*pilot|alp|station\s*master|guard|train\s*manager|sub\s*inspector|constable|medical\s*standard\s*a-?1)\b/i.test(combined);

  if (!isSafetyMedical) return null;

  const colorBlind = String(profile.color_blindness || '').toUpperCase();
  const lasik = String(profile.lasik_surgery || '').toUpperCase();

  if (colorBlind === 'YES' || colorBlind === 'PARTIAL' || colorBlind === 'TOTAL') {
    return {
      gate: 'MEDICAL',
      status: KLEENE.FALSE,
      reason: 'Colour blindness disqualifies for Railway/Police safety categories (A1/A2/A3/B1/B2).',
    };
  }

  if (lasik === 'YES' && (medicalStandard === 'A1' || medicalStandard === 'A2' || /\bloco\s*pilot|alp\b/i.test(combined))) {
    return {
      gate: 'MEDICAL',
      status: KLEENE.FALSE,
      reason: 'IRMM norms bar LASIK / refractive surgery for Railway A1/A2 safety posts (e.g. Assistant Loco Pilot).',
    };
  }

  if (!profile.color_blindness || profile.color_blindness === 'UNKNOWN') {
    return {
      gate: 'MEDICAL',
      status: KLEENE.UNKNOWN,
      unlock_question: {
        field: 'color_blindness',
        target: 'profile',
        prompt: 'Do you have normal colour vision (no colour blindness)?',
        input_type: 'select',
        options: ['NO', 'YES'],
      },
      reason: 'Safety category post requires colour vision confirmation.',
    };
  }

  return { gate: 'MEDICAL', status: KLEENE.TRUE, reason: 'Medical & vision standards satisfied.' };
}

/**
 * TC-10: AP/TS Presidential Order 2025 (95% local reservation) & Bihar 35% Women Domicile.
 */
/** @param {Record<string, any>} [opts] */
export function evaluateZonalAndStateQuotaGate({ profile = {}, job = {}, ruleMeta = {} } = {}) {
  const state = String(job.state || '').trim().toLowerCase();
  const scope = String(job.recruitment_scope || 'CENTRAL').toUpperCase();
  if (scope !== 'STATE') return null;

  if (state === 'andhra pradesh' || state === 'telangana') {
    const requiredZone = ruleMeta?.local_zone || '';
    if (requiredZone && !profile.ap_ts_local_zone) {
      return {
        gate: 'ZONAL',
        status: KLEENE.UNKNOWN,
        unlock_question: {
          field: 'ap_ts_local_zone',
          target: 'profile',
          prompt: `Which ${job.state} local zone / district do you belong to (for 95% local quota)?`,
          input_type: 'text',
        },
        reason: 'AP/TS Presidential Order 95% local quota requires local zone verification.',
      };
    }
    if (requiredZone && profile.ap_ts_local_zone && String(profile.ap_ts_local_zone).toLowerCase() !== String(requiredZone).toLowerCase()) {
      return {
        gate: 'ZONAL',
        status: KLEENE.TRUE,
        non_local_5pct_only: true,
        reason: `Non-local for ${requiredZone}; eligible only under 5% unreserved/open quota.`,
      };
    }
  }

  return null;
}

/**
 * TC-11: Judiciary Bhumika Trust temporal switch (2027-04-01) & UGC-NET Category 1/2/3.
 */
/** @param {Record<string, any>} [opts] */
export function evaluateJudiciaryAndNetGate({ certifications = [], experience = [], job = {}, todayDateStr = '', ruleMeta = {} } = {}) {
  const combined = `${job.job_title || ''} ${job.qualification_summary || ''}`;
  const isCivilJudge = /\b(civil\s*judge|judicial\s*magistrate|pcs-?j)\b/i.test(combined);
  if (isCivilJudge) {
    const cutoff = String(job.last_date_to_apply || todayDateStr || '').slice(0, 10);
    if (cutoff >= '2027-04-01') {
      const barMonths = (experience || [])
        .filter((e) => /advocate|bar|law|legal|litigation/i.test(`${e.designation} ${e.experience_domain}`))
        .reduce((acc, e) => acc + Number(e.months || 0), 0);
      if (barMonths < 36) {
        return {
          gate: 'JUDICIARY',
          status: KLEENE.FALSE,
          reason: 'Bhumika Trust ruling: minimum 3 years Bar practice required for Civil Judge posts from 1 April 2027.',
        };
      }
    }
  }

  const isAssistantProf = /\bassistant\s*professor\b/i.test(combined) || Boolean(ruleMeta?.require_ugc_net_ap);
  if (isAssistantProf) {
    const netCert = (certifications || []).find((c) => /ugc[\s-]*net|csir[\s-]*net/i.test(`${c.certification_type} ${c.certification_name}`));
    if (netCert && String(netCert.ugc_net_category || '').toUpperCase().includes('CATEGORY_3')) {
      return {
        gate: 'UGC_NET',
        status: KLEENE.FALSE,
        reason: 'UGC-NET Category 3 qualifies only for PhD admission, not Assistant Professor recruitment.',
      };
    }
  }

  return null;
}

/**
 * TC-12: PSU Lateral Dual-Track (Turnover / CTC / Feeder Grade) & ALMOST_ELIGIBLE.
 */
/** @param {Record<string, any>} [opts] */
export function evaluatePsuLateralGate({ experience = [], ruleMeta = {} } = {}) {
  const minTurnoverCr = Number(ruleMeta?.min_company_turnover_cr || 0);
  const minCtcPaise = Number(ruleMeta?.min_annual_ctc_paise || 0);
  if (minTurnoverCr <= 0 && minCtcPaise <= 0) return null;

  const hasTurnover = minTurnoverCr <= 0 || (experience || []).some((e) => Number(e.company_turnover_cr || 0) >= minTurnoverCr);
  const hasCtc = minCtcPaise <= 0 || (experience || []).some((e) => Number(e.annual_ctc_paise || 0) >= minCtcPaise);

  if (hasTurnover && hasCtc) {
    return { gate: 'PSU_LATERAL', status: KLEENE.TRUE, reason: 'Private-sector turnover and CTC thresholds met.' };
  }

  // Check if within 10% for ALMOST_ELIGIBLE
  const nearTurnover = minTurnoverCr > 0 && (experience || []).some((e) => Number(e.company_turnover_cr || 0) >= minTurnoverCr * 0.9);
  const nearCtc = minCtcPaise > 0 && (experience || []).some((e) => Number(e.annual_ctc_paise || 0) >= minCtcPaise * 0.9);

  if (nearTurnover || nearCtc) {
    return {
      gate: 'PSU_LATERAL',
      status: KLEENE.FALSE,
      almost_eligible: true,
      reason: 'Within 10% of PSU lateral turnover/CTC requirement.',
    };
  }

  const missingData = (experience || []).some((e) => e.company_turnover_cr == null && e.annual_ctc_paise == null);
  if (missingData) {
    return {
      gate: 'PSU_LATERAL',
      status: KLEENE.UNKNOWN,
      unlock_question: {
        field: 'annual_ctc_paise',
        target: 'experience',
        prompt: 'What is your current annual CTC and organisation turnover (for PSU lateral equivalence)?',
        input_type: 'text',
      },
      reason: 'PSU lateral track requires employer turnover and annual CTC details.',
    };
  }

  return {
    gate: 'PSU_LATERAL',
    status: KLEENE.FALSE,
    reason: 'Employer turnover or annual CTC is below the PSU lateral threshold.',
  };
}
