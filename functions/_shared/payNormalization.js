/**
 * GovtMatch Stage 2 Dual-Vector Cross-System Pay Normalization & Relevance Scorer
 * Normalizes 7th CPC CDA, DPE 3rd PRC IDA, IBA 12th BPS / 9th Joint Note, and State Pay scales
 * into comparable monthly gross / annual CTC vectors, and computes a 0-100 relevance score.
 */

export const PAY_EPOCH = '2026-Q4';

export const CDA_7TH_CPC_LEVELS = Object.freeze({
  'LEVEL-1': { min: 18000, max: 56900 },
  'LEVEL-2': { min: 19900, max: 63200 },
  'LEVEL-3': { min: 21700, max: 69100 },
  'LEVEL-4': { min: 25500, max: 81100 },
  'LEVEL-5': { min: 29200, max: 92300 },
  'LEVEL-6': { min: 35400, max: 112400 },
  'LEVEL-7': { min: 44900, max: 142400 },
  'LEVEL-8': { min: 47600, max: 151100 },
  'LEVEL-9': { min: 53100, max: 167800 },
  'LEVEL-10': { min: 56100, max: 177500 },
  'LEVEL-11': { min: 67700, max: 208700 },
  'LEVEL-12': { min: 78800, max: 209200 },
  'LEVEL-13': { min: 123100, max: 215900 },
  'LEVEL-13A': { min: 131100, max: 216600 },
  'LEVEL-14': { min: 144200, max: 218200 },
  'LEVEL-15': { min: 182200, max: 224100 },
  'LEVEL-16': { min: 205400, max: 224400 },
  'LEVEL-17': { min: 225000, max: 225000 },
  'LEVEL-18': { min: 250000, max: 250000 },
});

export const DPE_IDA_LEVELS = Object.freeze({
  W1: { min: 21000, max: 75000 },
  W2: { min: 23000, max: 85000 },
  W3: { min: 25000, max: 95000 },
  W4: { min: 27000, max: 105000 },
  W5: { min: 30000, max: 120000 },
  E0: { min: 30000, max: 120000 },
  E1: { min: 40000, max: 140000 },
  E2: { min: 50000, max: 160000 },
  E3: { min: 60000, max: 180000 },
  E4: { min: 70000, max: 200000 },
  E5: { min: 80000, max: 220000 },
  E6: { min: 90000, max: 240000 },
  E7: { min: 100000, max: 260000 },
  E8: { min: 120000, max: 280000 },
  E9: { min: 150000, max: 300000 },
});

export const IBA_BPS_LEVELS = Object.freeze({
  CLERICAL: { min: 24050, max: 64480 },
  'SCALE-I': { min: 48480, max: 85920 },
  'SCALE-II': { min: 64820, max: 93960 },
  'SCALE-III': { min: 85920, max: 105280 },
  'SCALE-IV': { min: 102300, max: 120940 },
  'SCALE-V': { min: 120940, max: 135020 },
  'SCALE-VI': { min: 140500, max: 156500 },
  'SCALE-VII': { min: 156500, max: 173860 },
});

function numFromText(raw) {
  const m = /(\d+(?:,\d+)*(?:\.\d+)?)/.exec(String(raw || ''));
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function parsePaySystem(payStr = '', payScaleType = '') {
  const text = String(payStr || '').trim();
  const upper = text.toUpperCase();
  const typeUpper = String(payScaleType || '').toUpperCase();

  const cpcMatch = /\b(?:PAY\s*)?LEVEL[\s:-]*(\d{1,2}A?)\b/i.exec(upper);
  if (cpcMatch) {
    const key = `LEVEL-${cpcMatch[1]}`;
    const band = CDA_7TH_CPC_LEVELS[key];
    if (band) {
      const monthlyGross = Math.round(band.min * 1.82); // Basic + 55% DA + ~27% HRA/TA
      return {
        system: '7TH_CPC_CDA',
        grade: key,
        level_num: parseInt(cpcMatch[1], 10),
        min_basic: band.min,
        max_basic: band.max,
        monthly_gross_inr: monthlyGross,
        annual_ctc_inr: monthlyGross * 12,
        epoch: PAY_EPOCH,
      };
    }
  }

  const idaMatch = /\b([EW]\s*[0-9])\b/i.exec(upper);
  if (idaMatch && (typeUpper.includes('IDA') || /\b(?:IDA|PSU|PRC|E[0-9]|W[1-8])\b/i.test(upper))) {
    const key = idaMatch[1].replace(/\s+/g, '');
    const band = DPE_IDA_LEVELS[key];
    if (band) {
      const monthlyGross = Math.round(band.min * 1.88); // IDA + 45% DA + 35% perks + HRA
      return {
        system: 'DPE_IDA',
        grade: key,
        level_num: parseInt(key.slice(1), 10),
        min_basic: band.min,
        max_basic: band.max,
        monthly_gross_inr: monthlyGross,
        annual_ctc_inr: monthlyGross * 12,
        epoch: PAY_EPOCH,
      };
    }
  }

  const ibaMatch = /\b(?:SCALE[\s:-]*([IVX]+)|JMGS[\s:-]*I|MMGS[\s:-]*(?:II|III)|SMGS[\s:-]*(?:IV|V)|CLERICAL|CLERK)\b/i.exec(upper);
  if (ibaMatch || typeUpper.includes('IBA')) {
    let key = 'SCALE-I';
    if (/CLER/i.test(upper)) key = 'CLERICAL';
    else if (/JMGS[\s:-]*I\b|SCALE[\s:-]*I\b/i.test(upper)) key = 'SCALE-I';
    else if (/MMGS[\s:-]*II\b|SCALE[\s:-]*II\b/i.test(upper)) key = 'SCALE-II';
    else if (/MMGS[\s:-]*III\b|SCALE[\s:-]*III\b/i.test(upper)) key = 'SCALE-III';
    else if (/SMGS[\s:-]*IV\b|SCALE[\s:-]*IV\b/i.test(upper)) key = 'SCALE-IV';
    else if (/SMGS[\s:-]*V\b|SCALE[\s:-]*V\b/i.test(upper)) key = 'SCALE-V';
    else if (/SCALE[\s:-]*VI\b/i.test(upper)) key = 'SCALE-VI';
    else if (/SCALE[\s:-]*VII\b/i.test(upper)) key = 'SCALE-VII';
    const band = IBA_BPS_LEVELS[key];
    if (band) {
      const monthlyGross = Math.round(band.min * 1.48);
      return {
        system: 'IBA_BPS',
        grade: key,
        level_num: null,
        min_basic: band.min,
        max_basic: band.max,
        monthly_gross_inr: monthlyGross,
        annual_ctc_inr: monthlyGross * 12,
        epoch: PAY_EPOCH,
      };
    }
  }

  // Direct numeric pay range e.g. "Rs. 44,900 - 1,42,400" or "18 LPA"
  const lpaMatch = /(\d+(?:\.\d+)?)\s*(?:LPA|LAKHS?\s*PER\s*ANNUM)/i.exec(text);
  if (lpaMatch) {
    const annual = Math.round(Number(lpaMatch[1]) * 100000);
    return {
      system: 'CTC_LPA',
      grade: `${lpaMatch[1]} LPA`,
      level_num: null,
      min_basic: Math.round(annual / 12),
      max_basic: Math.round(annual / 12),
      monthly_gross_inr: Math.round(annual / 12),
      annual_ctc_inr: annual,
      epoch: PAY_EPOCH,
    };
  }

  const rangeMatch = /(?:Rs\.?|INR|₹)?\s*(\d{4,6}(?:,\d{2,3})*)\s*(?:-|to|–)\s*(?:Rs\.?|INR|₹)?\s*(\d{4,6}(?:,\d{2,3})*)/i.exec(text);
  if (rangeMatch) {
    const minB = numFromText(rangeMatch[1]) || 0;
    const maxB = numFromText(rangeMatch[2]) || minB;
    const monthlyGross = Math.round(minB * 1.65);
    return {
      system: typeUpper || 'NUMERIC_RANGE',
      grade: `${minB}-${maxB}`,
      level_num: null,
      min_basic: minB,
      max_basic: maxB,
      monthly_gross_inr: monthlyGross,
      annual_ctc_inr: monthlyGross * 12,
      epoch: PAY_EPOCH,
    };
  }

  return null;
}

/**
 * Compute Stage 2 relevance score (0-100) for ranking eligible/verifiable jobs.
 */
export function scoreStage2Relevance({
  profile = {},
  qualifications = [],
  experience = [],
  govtEmployment = [],
  preferences = {},
  job = {},
  stage1Verdict = 'ELIGIBLE',
  streamMatches = [],
  categoryCheckResult = null,
  experienceResult = null,
  todayDateStr = '',
} = {}) {
  const isExperienced = (experience || []).length > 0 || (govtEmployment || []).length > 0;
  // Persona-adaptive weights
  const weights = isExperienced
    ? { qualification: 25, pay: 25, category: 15, location: 15, experience: 15, urgency: 5 }
    : { qualification: 35, pay: 20, category: 20, location: 15, experience: 5, urgency: 5 };

  // 1. Qualification & stream specificity
  let qualScore = 0;
  if (streamMatches.some((m) => m.specific)) qualScore = weights.qualification;
  else if (streamMatches.length > 0) qualScore = Math.round(weights.qualification * 0.78);
  else if (qualifications.length > 0) qualScore = Math.round(weights.qualification * 0.45);

  // 2. Pay progression fit (dual vector)
  const jobPay = parsePaySystem(job.pay_scale || job.salary_summary || '', job.pay_scale_type || '');
  const activeGovt = (govtEmployment || []).find((g) => g.currently_serving !== false) || govtEmployment?.[0];
  const candPayRaw = activeGovt?.substantive_pay_level || profile.substantive_pay_level || experience?.[0]?.pay_scale || '';
  const candPayType = activeGovt?.substantive_pay_scale_type || profile.substantive_pay_scale_type || '';
  const candPay = parsePaySystem(candPayRaw, candPayType);

  let payScore = Math.round(weights.pay * 0.65);
  let payComparison = { job_pay: jobPay, candidate_pay: candPay, progression: 'UNKNOWN' };
  if (jobPay && candPay) {
    const ratio = jobPay.monthly_gross_inr / Math.max(1, candPay.monthly_gross_inr);
    if (ratio >= 1.15) {
      payScore = weights.pay;
      payComparison.progression = 'UPGRADE';
    } else if (ratio >= 0.95) {
      payScore = Math.round(weights.pay * 0.85);
      payComparison.progression = 'LATERAL';
    } else {
      payScore = Math.round(weights.pay * 0.35);
      payComparison.progression = 'DOWNGRADE';
    }
  } else if (jobPay) {
    payScore = Math.round(weights.pay * 0.8);
  }

  // 3. Category & vacancy fit
  let catScore = Math.round(weights.category * 0.5);
  if (categoryCheckResult?.status === 'PASSED') {
    const matched = categoryCheckResult.matches || [];
    catScore = matched.length > 0 ? weights.category : Math.round(weights.category * 0.7);
  } else if (categoryCheckResult?.status === 'FAILED') {
    catScore = 0;
  }

  // 4. Location & category preference fit
  let prefStates = preferences?.preferred_states || preferences?.preferred_states_json || [];
  if (typeof prefStates === 'string') {
    try { prefStates = JSON.parse(prefStates); } catch { prefStates = []; }
  }
  let jobLocs = job?.locations_json || job?.locations || [];
  if (typeof jobLocs === 'string') {
    try { jobLocs = JSON.parse(jobLocs); } catch { jobLocs = []; }
  }
  let locScore = Math.round(weights.location * 0.7);
  if (!Array.isArray(prefStates) || prefStates.length === 0 || prefStates.some((s) => /all india/i.test(s))) {
    locScore = weights.location;
  } else if (Array.isArray(jobLocs) && jobLocs.some((l) => /all india/i.test(l) || prefStates.some((p) => String(p).toLowerCase() === String(l).toLowerCase()))) {
    locScore = weights.location;
  } else if (job.state && prefStates.some((p) => String(p).toLowerCase() === String(job.state).toLowerCase())) {
    locScore = weights.location;
  } else {
    locScore = Math.round(weights.location * 0.25);
  }

  // 5. Experience fit
  let expScore = weights.experience;
  if (experienceResult?.status === 'FAILED') expScore = 0;
  else if (experienceResult?.status === 'NEEDS_VERIFICATION' || experienceResult?.status === 'MISSING_INFO') {
    expScore = Math.round(weights.experience * 0.4);
  }

  // 6. Closing urgency bonus
  let urgencyScore = Math.round(weights.urgency * 0.5);
  if (job.last_date_to_apply && todayDateStr) {
    const endMs = Date.parse(String(job.last_date_to_apply).slice(0, 10));
    const nowMs = Date.parse(todayDateStr.slice(0, 10));
    if (Number.isFinite(endMs) && Number.isFinite(nowMs)) {
      const daysLeft = Math.floor((endMs - nowMs) / 86400000);
      if (daysLeft >= 0 && daysLeft <= 7) urgencyScore = weights.urgency;
      else if (daysLeft > 7 && daysLeft <= 21) urgencyScore = Math.round(weights.urgency * 0.8);
    }
  }

  let total = Math.min(100, Math.max(0, qualScore + payScore + catScore + locScore + expScore + urgencyScore));
  if (stage1Verdict === 'INELIGIBLE' || stage1Verdict === 'NOT_ELIGIBLE') {
    total = Math.min(total, 25);
  } else if (stage1Verdict === 'ALMOST_ELIGIBLE') {
    total = Math.min(total, 78);
  } else if (stage1Verdict === 'CONDITIONALLY_ELIGIBLE' || stage1Verdict === 'NEEDS_VERIFICATION') {
    total = Math.min(total, 84);
  }

  return {
    score: total,
    breakdown: {
      qualification_stream_fit: qualScore,
      pay_progression_fit: payScore,
      category_vacancy_fit: catScore,
      location_preference_fit: locScore,
      experience_fit: expScore,
      closing_urgency_bonus: urgencyScore,
    },
    pay_comparison: payComparison,
  };
}
