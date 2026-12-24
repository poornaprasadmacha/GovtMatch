/**
 * GovtMatch Autonomous Engine — Deterministic Rule-Based Pre-Extractor (Sections 4, 12)
 * Handles straightforward admit card, exam date, answer key, result, corrigendum,
 * and basic date/vacancy extraction before calling Gemini API, conserving free-tier quota.
 */

import { stripHtmlNoise, detectPromptInjectionSignals } from './security.js';
import { extractAdvertisementHint } from './lifecycleMonitor.js';
import { inferExperienceSpec, inferAgeSpec } from '../../../public/assets/js/streams.js';
import { extractDepartmentalRestriction } from '../departmental.js';

const MONTHS = {
  jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
  apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
  aug: '08', august: '08', sep: '09', sept: '09', september: '09',
  oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
};

export function parseIndianDateString(raw) {
  const s = String(raw || '').trim();
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/.exec(s);
  if (dmy) {
    const d = dmy[1].padStart(2, '0');
    const m = dmy[2].padStart(2, '0');
    const y = dmy[3];
    const dt = new Date(`${y}-${m}-${d}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === `${y}-${m}-${d}`) return `${y}-${m}-${d}`;
  }
  const named = /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[,\s]+(20\d{2})\b/i.exec(s);
  if (named) {
    const m = MONTHS[named[2].toLowerCase()];
    const d = named[1].padStart(2, '0');
    const y = named[3];
    if (m) return `${y}-${m}-${d}`;
  }
  return null;
}

function labeledDate(text, re) {
  const m = re.exec(text);
  return m ? parseIndianDateString(m[1]) : null;
}

/**
 * Attempt deterministic extraction on HTML or plain text.
 * Returns `{ sufficient, extracted }` — when `sufficient` is true (e.g. clean lifecycle updates
 * like Admit Card / Result / Exam Schedule without complex multi-post PDF rules), Gemini can be skipped.
 */
export function runRuleBasedExtraction({ document, source, htmlOrText, isPdf = false }) {
  const cleanText = isPdf ? '' : stripHtmlNoise(htmlOrText || '');
  const title = String(document?.title || '').trim();
  const injectionSignals = detectPromptInjectionSignals(cleanText + ' ' + title);

  const advt = document?.advertisement_number || extractAdvertisementHint(cleanText) || extractAdvertisementHint(title) || null;
  const yearMatch = /\b(202[4-9]|203[0-5])\b/.exec(`${advt || ''} ${title}`);

  const appStart = labeledDate(cleanText, /(?:commencement|opening|starting)\s+date(?:\s+of\s+application)?\s*[:-]?\s*([^\n.;]{6,40})/i);
  const appEnd = labeledDate(cleanText, /(?:last|closing|extended)\s+date(?:\s+(?:of|for)\s+(?:submission|application|registration))?\s*[:-]?\s*([^\n.;]{6,40})/i);
  const examDate = labeledDate(cleanText, /(?:date\s+of\s+exam(?:ination)?|exam(?:ination)?\s+(?:date|scheduled\s+on))\s*[:-]?\s*([^\n.;]{6,40})/i);
  const vacMatch = /\btotal\s+vacanc(?:y|ies)\s*[:-]?\s*(\d{1,6})\b/i.exec(cleanText);
  const ageMatch = /\bage\s*(?:limit)?\s*[:-]?\s*(\d{2})\s*(?:to|-|–)\s*(\d{2})\s*years\b/i.exec(cleanText);
  const ageSpec = inferAgeSpec(cleanText);
  const expSpec = inferExperienceSpec(cleanText);
  const deptRestriction = extractDepartmentalRestriction({
    job_title: title,
    qualification_summary: cleanText.slice(0, 500),
    organisation_name: source?.organisation_name || '',
    organisation_abbr: source?.abbreviation || '',
    department: source?.ministry_department || '',
  });

  const isSimpleUpdate = document?.document_type === 'UPDATE' && [
    'Admit card', 'Hall ticket', 'Examination schedule', 'Examination postponement',
    'Examination cancellation', 'Exam city intimation', 'Provisional answer key',
    'Final answer key', 'Objection window', 'Examination result', 'Cut-off marks',
    'Merit list', 'Interview shortlist', 'Interview schedule', 'Skill test schedule',
    'Physical test schedule', 'Document verification', 'Medical examination',
    'Final selection list', 'Waiting list',
  ].includes(document?.event_type);

  const extracted = {
    entry_kind: document?.document_type === 'UPDATE' ? 'UPDATE' : 'RECRUITMENT',
    event_type: document?.event_type || (document?.document_type === 'UPDATE' ? 'Corrigendum' : 'New recruitment'),
    update_summary: document?.document_type === 'UPDATE'
      ? `${source?.organisation_name || 'Official authority'} published ${document?.event_type || 'update'}: ${title}`.slice(0, 500)
      : null,
    changed_fields: {
      new_application_end_date: document?.event_type === 'Application deadline extension' ? appEnd : null,
      new_exam_dates: examDate ? [examDate] : [],
      revised_total_vacancies: vacMatch ? Number(vacMatch[1]) : null,
      eligibility_changes_summary: null,
      cancelled: /cancellation/i.test(document?.event_type || '') ? true : null,
    },
    general: {
      organisation_name: source?.organisation_name || 'Official Authority',
      organisation_abbreviation: source?.abbreviation || null,
      ministry_department: source?.ministry_department || null,
      advertisement_number: advt,
      recruitment_title: title,
      recruitment_year: yearMatch ? yearMatch[1] : null,
      recruitment_type: 'Direct Recruitment',
      employment_type: /\bapprentice/i.test(title) ? 'Apprenticeship' : /\bcontract/i.test(title) ? 'Contractual' : 'Permanent',
      recruitment_scope: source?.recruitment_scope || 'CENTRAL',
      organisation_category: source?.recruitment_category || 'Central Government',
      application_mode: 'Online',
      official_notification_url: document?.official_page_url || document?.canonical_url || null,
      official_application_url: document?.application_url || null,
      official_website: source?.official_website || null,
      recruitment_status: document?.document_type === 'UPDATE' ? 'UPDATE' : 'OPEN',
      total_advertised_vacancies: vacMatch ? Number(vacMatch[1]) : null,
    },
    dates: {
      notification_release_date: parseIndianDateString(document?.notification_date) || null,
      application_start_date: appStart,
      application_end_date: appEnd,
      application_end_time: '23:59',
      fee_payment_deadline: null,
      qualification_cutoff_date: null,
      age_cutoff_date: ageSpec.age_cutoff_date || null,
      experience_cutoff_date: null,
      correction_start_date: null,
      correction_end_date: null,
      examination_dates: examDate ? [examDate] : [],
      interview_dates: [],
      admit_card_dates: [],
      result_dates: [],
      timezone: 'Asia/Kolkata',
    },
    posts: document?.document_type === 'UPDATE'
      ? []
      : [{
          post_name: title.slice(0, 180),
          post_code: null,
          discipline: null,
          department: source?.ministry_department || null,
          grade: null,
          group_classification: null,
          pay_level: null,
          employment_type: null,
          total_vacancies: vacMatch ? Number(vacMatch[1]) : null,
          job_location: source?.state || 'All India',
          vacancies: { notes: 'Extracted by rule parser pending detailed verification.' },
          education: { original_wording: 'Verify exact educational qualification in official notice.' },
          experience: {
            mandatory: expSpec.min_experience_months > 0,
            freshers_eligible: Boolean(expSpec.freshers_eligible),
            min_experience_months: expSpec.min_experience_months,
            post_qualification_only: expSpec.post_qualification_only,
            required_domains: expSpec.allowed_domains,
            original_wording: null,
          },
          age: {
            minimum_age: ageMatch ? Number(ageMatch[1]) : ageSpec.minimum_age,
            maximum_age: ageMatch ? Number(ageMatch[2]) : ageSpec.maximum_age,
            age_cutoff_date: ageSpec.age_cutoff_date || null,
          },
          additional_eligibility: {
            departmental_only: deptRestriction.departmental_only,
            eligible_departments: deptRestriction.eligible_departments,
          },
          salary_benefits: {},
          application_fee: {},
          selection_process: { stages: [], exam_pattern: {} },
        }],
    evidence: [
      {
        field_path: 'general.recruitment_title',
        page_number: null,
        section_heading: 'Official Portal Listing',
        excerpt: title.slice(0, 200),
        confidence: 0.9,
      },
    ],
    quality: {
      contradictions: [],
      ambiguities: document?.document_type === 'UPDATE' ? [] : ['Complex post/eligibility structure requires AI or administrator verification.'],
      missing_critical_fields: [],
      prompt_injection_detected: injectionSignals.length > 0,
    },
    injection_signals: injectionSignals,
    cleaned_text: cleanText,
  };

  const hasSpecificIdentity = Boolean(advt || (yearMatch && title.length >= 24 && !/\.{2,}$/.test(title)));
  return {
    sufficient: Boolean(isSimpleUpdate && !isPdf && injectionSignals.length === 0 && hasSpecificIdentity),
    extracted,
  };
}
