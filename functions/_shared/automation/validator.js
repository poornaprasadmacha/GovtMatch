/**
 * GovtMatch Autonomous Engine — Server-Side Validation & Publishing Gatekeeper (Sections 11 & 17)
 * Never treats valid JSON or an AI score as proof of accuracy.
 * Enforces date consistency, horizontal vs vertical separation, URL safety, and evidence verification.
 */

import { sanitizePublicUrl, isOfficialIndianHost } from './security.js';
import { parseIndianDateString } from './ruleExtractor.js';

const REVIEW_REASONS = Object.freeze({
  CONFLICTING_VACANCIES: 'Vacancy counts conflict across category sums, post totals, or total advertised vacancies.',
  HORIZONTAL_IN_VERTICAL: 'Horizontal reservation counts exceed total seats without explicit additional-vacancy allowance.',
  AMBIGUOUS_QUALIFICATIONS: 'Educational qualification or equivalence wording is ambiguous and requires human review.',
  MISSING_MANDATORY_DATES: 'Mandatory closing date or age cut-off date is missing for a recruitment post.',
  INVALID_DATE_ORDER: 'Extracted dates conflict (e.g. closing date precedes opening date).',
  UNCLEAR_EXPERIENCE: 'Experience duration or required domain needs administrator verification.',
  CONFLICTING_AGE_RULES: 'Minimum or maximum age limits are conflicting or inverted.',
  UNRESOLVED_CATEGORY_RESTRICTIONS: 'Category-wise breakdown is incomplete or contains unrecognised labels.',
  INCOMPLETE_DOCUMENT: 'Official notification lacks core title, organisation, or post details.',
  UNVERIFIED_APPLICATION_URL: 'Official application or source URL is missing or points outside approved official hosts.',
  UNEXPECTED_AI_OUTPUT: 'AI response failed structural validation or omitted required post records.',
  PROMPT_INJECTION_DETECTED: 'Suspicious embedded prompt-injection pattern detected inside external document.',
  AI_CONTRADICTIONS_FOUND: 'Contradictions reported inside source document; administrator verification required.',
  UNSUPPORTED_CLAIM_WITHOUT_EVIDENCE: 'Critical eligibility claims lack supporting official source excerpts.',
});

function validIsoDate(val) {
  if (!val) return null;
  const s = String(val).trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const dt = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === s ? s : null;
  }
  return parseIndianDateString(val);
}

/**
 * Validates and normalizes an extraction result, returning structured flags and
 * recommendation ('AUTO_PUBLISH' | 'MANUAL_REVIEW' | 'REJECT').
 */
export function validateExtractionPayload(
  raw,
  {
    source = {},
    document = {},
    publishingMode = 'MANUAL_APPROVAL',
    injectionSignals = [],
    sourceText = '',
  } = {}
) {
  const flags = [];
  const addFlag = (code, detail = '') => {
    if (!flags.some((f) => f.code === code && f.detail === detail)) {
      flags.push({ code, message: detail || REVIEW_REASONS[code] || code });
    }
  };

  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !raw.general || typeof raw.general !== 'object') {
    addFlag('UNEXPECTED_AI_OUTPUT', 'Extraction response is missing root general metadata object.');
    return { validation_status: 'INVALID', publish_recommendation: 'REJECT', flags, normalized: null };
  }

  const entryKind = raw.entry_kind === 'UPDATE' ? 'UPDATE' : 'RECRUITMENT';
  const gen = raw.general;
  const dates = raw.dates || {};
  const posts = Array.isArray(raw.posts) ? raw.posts : [];
  const evidence = Array.isArray(raw.evidence) ? raw.evidence : [];
  const quality = raw.quality || {};

  // Security & AI quality checks
  if (injectionSignals.length > 0 || quality.prompt_injection_detected) {
    addFlag('PROMPT_INJECTION_DETECTED');
  }
  if (Array.isArray(quality.contradictions) && quality.contradictions.length > 0) {
    addFlag('AI_CONTRADICTIONS_FOUND', quality.contradictions.join('; '));
  }
  if (Array.isArray(quality.ambiguities) && quality.ambiguities.length > 0) {
    addFlag('AMBIGUOUS_QUALIFICATIONS', quality.ambiguities.join('; '));
  }

  // Basic entity completeness & update specificity
  if (!String(gen.recruitment_title || '').trim() || !String(gen.organisation_name || '').trim()) {
    addFlag('INCOMPLETE_DOCUMENT');
  }
  if (entryKind === 'UPDATE') {
    const updTitle = String(gen.recruitment_title || document?.title || '').trim();
    const hasAdvtOrYear = Boolean(String(gen.advertisement_number || document?.advertisement_number || '').trim() || /\b20[23]\d\b/.test(updTitle));
    if (!hasAdvtOrYear || updTitle.length < 18 || /\.{2,}$/.test(updTitle)) {
      addFlag('INCOMPLETE_DOCUMENT', 'Recruitment update lacks verified advertisement number, year, or full descriptive title.');
    }
  }

  // Evidence verification: if sourceText is available (HTML/plain), ensure at least one non-empty excerpt or advertisement number aligns
  const cleanedHay = String(sourceText || '').toLowerCase();
  if (sourceText && gen.advertisement_number && cleanedHay.length > 80) {
    const advtNorm = String(gen.advertisement_number).trim().toLowerCase();
    const advtTokens = advtNorm.split(/[/-]/).filter((t) => t.length >= 2);
    if (advtTokens.length && !advtTokens.every((t) => cleanedHay.includes(t)) && !cleanedHay.includes(advtNorm)) {
      addFlag('UNSUPPORTED_CLAIM_WITHOUT_EVIDENCE', `Advertisement number "${gen.advertisement_number}" could not be verified in fetched official content.`);
    }
  }

  // URL verification (Section 17 & 19)
  const officialNotifUrl = sanitizePublicUrl(gen.official_notification_url || document?.official_page_url || document?.canonical_url || '', undefined, {
    includeDiscoveryBoards: false,
  });
  const officialAppUrl = gen.official_application_url
    ? sanitizePublicUrl(gen.official_application_url, officialNotifUrl || undefined, { includeDiscoveryBoards: false })
    : '';
  if (!officialNotifUrl || !isOfficialIndianHost(new URL(officialNotifUrl).hostname)) {
    addFlag('UNVERIFIED_APPLICATION_URL', 'Official notification URL is missing or outside approved official Indian domains.');
  }
  if (gen.official_application_url && !officialAppUrl) {
    addFlag('UNVERIFIED_APPLICATION_URL', 'Extracted application URL failed approved-domain safety verification.');
  }

  // Date normalization and validation
  const normDates = {
    notification_release_date: validIsoDate(dates.notification_release_date),
    application_start_date: validIsoDate(dates.application_start_date),
    application_end_date: validIsoDate(dates.application_end_date),
    application_end_time: /^\d{2}:\d{2}$/.test(String(dates.application_end_time || '')) ? dates.application_end_time : '23:59',
    fee_payment_deadline: validIsoDate(dates.fee_payment_deadline),
    qualification_cutoff_date: validIsoDate(dates.qualification_cutoff_date),
    age_cutoff_date: validIsoDate(dates.age_cutoff_date),
    experience_cutoff_date: validIsoDate(dates.experience_cutoff_date),
    correction_start_date: validIsoDate(dates.correction_start_date),
    correction_end_date: validIsoDate(dates.correction_end_date),
    examination_dates: Array.isArray(dates.examination_dates) ? dates.examination_dates.map(validIsoDate).filter(Boolean) : [],
    interview_dates: Array.isArray(dates.interview_dates) ? dates.interview_dates.map(validIsoDate).filter(Boolean) : [],
    admit_card_dates: Array.isArray(dates.admit_card_dates) ? dates.admit_card_dates.map(validIsoDate).filter(Boolean) : [],
    result_dates: Array.isArray(dates.result_dates) ? dates.result_dates.map(validIsoDate).filter(Boolean) : [],
    timezone: 'Asia/Kolkata',
  };

  if (normDates.application_start_date && normDates.application_end_date && normDates.application_end_date < normDates.application_start_date) {
    addFlag('INVALID_DATE_ORDER', 'Application closing date is earlier than application start date.');
  }
  if (entryKind === 'RECRUITMENT' && gen.recruitment_status === 'OPEN' && !normDates.application_end_date) {
    addFlag('MISSING_MANDATORY_DATES', 'Open recruitment is missing application closing date.');
  }

  // Post-level checks
  if (entryKind === 'RECRUITMENT' && posts.length === 0) {
    addFlag('INCOMPLETE_DOCUMENT', 'Recruitment notification has zero structured posts.');
  }

  let postSumVacancies = 0;
  let allPostsHaveCounts = posts.length > 0;
  for (const post of posts) {
    if (!post?.post_name) {
      addFlag('UNEXPECTED_AI_OUTPUT', 'Post entry missing post_name.');
      continue;
    }
    const postTotal = post.total_vacancies !== null && post.total_vacancies !== undefined ? Number(post.total_vacancies) : null;
    if (postTotal !== null && Number.isInteger(postTotal) && postTotal >= 0) {
      postSumVacancies += postTotal;
    } else {
      allPostsHaveCounts = false;
    }

    const v = post.vacancies || {};
    if (v.vertical_counts && typeof v.vertical_counts === 'object') {
      const counts = Object.values(v.vertical_counts).filter((n) => n !== null && n !== undefined).map(Number);
      if (counts.some((n) => !Number.isInteger(n) || n < 0)) {
        addFlag('UNRESOLVED_CATEGORY_RESTRICTIONS', `Post "${post.post_name}" has invalid negative category vacancy.`);
      } else if (postTotal !== null && counts.length > 0) {
        const verticalSum = counts.reduce((a, b) => a + b, 0);
        if (verticalSum > postTotal) {
          addFlag('CONFLICTING_VACANCIES', `Vertical category sum (${verticalSum}) exceeds post total (${postTotal}) on "${post.post_name}".`);
        }
      }
    }

    if (v.horizontal_counts && typeof v.horizontal_counts === 'object' && postTotal !== null && !v.horizontal_is_additional) {
      for (const [hKey, hVal] of Object.entries(v.horizontal_counts)) {
        if (hVal !== null && hVal !== undefined && Number(hVal) > postTotal) {
          addFlag('HORIZONTAL_IN_VERTICAL', `Horizontal reservation "${hKey}" (${hVal}) exceeds post total (${postTotal}) on "${post.post_name}".`);
        }
      }
    }

    // Age consistency check
    const age = post.age || {};
    if (age.minimum_age != null && age.maximum_age != null && Number(age.minimum_age) > Number(age.maximum_age)) {
      addFlag('CONFLICTING_AGE_RULES', `Minimum age (${age.minimum_age}) > maximum age (${age.maximum_age}) on "${post.post_name}".`);
    }
    if (entryKind === 'RECRUITMENT' && age.maximum_age != null && !(validIsoDate(age.age_cutoff_date) || normDates.age_cutoff_date)) {
      addFlag('MISSING_MANDATORY_DATES', `Age limit specified without age calculation cut-off date on "${post.post_name}".`);
    }

    // Education check
    const edu = post.education || {};
    if (!edu.original_wording && !edu.rule_tree && !(Array.isArray(edu.accepted_degrees) && edu.accepted_degrees.length)) {
      addFlag('AMBIGUOUS_QUALIFICATIONS', `No educational qualification wording or degrees extracted for "${post.post_name}".`);
    }
    if (edu.original_wording && /equivalent\s+qualification\s+decided|at\s+the\s+discretion|relevant\s+discipline/i.test(edu.original_wording) && !edu.branch_equivalence_explicit) {
      addFlag('AMBIGUOUS_QUALIFICATIONS', `Discretionary equivalence phrase in "${post.post_name}": ${edu.original_wording.slice(0, 120)}`);
    }

    // Experience check
    const exp = post.experience || {};
    if (exp.mandatory === true && (!exp.min_experience_months || Number(exp.min_experience_months) <= 0) && !(Array.isArray(exp.components) && exp.components.length)) {
      addFlag('UNCLEAR_EXPERIENCE', `Experience marked mandatory without minimum duration on "${post.post_name}".`);
    }

    // Critical evidence check for complex jobs
    if (entryKind === 'RECRUITMENT' && evidence.length === 0) {
      addFlag('UNSUPPORTED_CLAIM_WITHOUT_EVIDENCE', 'Zero source evidence citations extracted.');
    }
  }

  const advTotal = gen.total_advertised_vacancies !== null && gen.total_advertised_vacancies !== undefined ? Number(gen.total_advertised_vacancies) : null;
  if (advTotal !== null && allPostsHaveCounts && posts.length > 0 && advTotal !== postSumVacancies) {
    addFlag('CONFLICTING_VACANCIES', `Sum of post vacancies (${postSumVacancies}) differs from total advertised vacancies (${advTotal}).`);
  }

  const blockingCodes = new Set([
    'UNEXPECTED_AI_OUTPUT',
    'PROMPT_INJECTION_DETECTED',
    'INCOMPLETE_DOCUMENT',
    'CONFLICTING_VACANCIES',
    'HORIZONTAL_IN_VERTICAL',
    'INVALID_DATE_ORDER',
    'CONFLICTING_AGE_RULES',
  ]);
  const hasBlocking = flags.some((f) => blockingCodes.has(f.code));
  const validation_status = hasBlocking ? 'INVALID' : flags.length > 0 ? 'WARNINGS' : 'VALID';
  const publish_recommendation = hasBlocking
    ? 'MANUAL_REVIEW'
    : publishingMode === 'AUTO_VALIDATED' && flags.length === 0
      ? 'AUTO_PUBLISH'
      : 'MANUAL_REVIEW';

  return {
    validation_status,
    publish_recommendation,
    flags,
    normalized: {
      ...raw,
      entry_kind: entryKind,
      general: {
        ...gen,
        official_notification_url: officialNotifUrl || document?.canonical_url || '',
        official_application_url: officialAppUrl || '',
        official_website: gen.official_website || source?.official_website || '',
      },
      dates: normDates,
      posts,
      evidence,
      quality,
    },
  };
}
