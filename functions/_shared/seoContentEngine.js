/**
 * GovtMatch — Hybrid Programmatic SEO & AI Content Generation Engine
 * Combines single-call Gemini SEO metadata & natural-language explanations with
 * deterministic structured templates, factual cross-validation, pixel-width title selection,
 * and SHA-256 content-hash caching. Never fabricates facts or leaks AI clichés.
 */

import { slugify } from './seoCatalog.js';
import { jobDisplayTitle, jobDate, jobPay, jobAge, noticeFact, updateLabel } from '../../public/assets/js/job-display.js';
import { computeApplicationStatus, safeJson, todayIstDateStr } from './jobMatcher.js';
import { streamsOf } from '../../public/assets/js/streams.js';

export const BANNED_AI_PHRASES = [
  /in today['’]s competitive world/i,
  /golden opportunity/i,
  /seize this opportunity/i,
  /in this comprehensive article/i,
  /read this article (?:until|till) the end/i,
  /don['’]t miss out/i,
  /hurry up/i,
  /limited time offer/i,
  /guaranteed (?:selection|job)/i,
  /100%\s*(?:selection|job|placement)/i,
  /welcome to our (?:post|article|blog)/i,
];

const CHAR_WIDTH_PX = {
  narrow: new Set('iIljtf1|!.,:;\'"` '),
  wide: new Set('mwMWQG@%&O'),
};

export function estimateTitlePixelWidth(title) {
  let width = 0;
  for (const ch of String(title || '')) {
    if (CHAR_WIDTH_PX.narrow.has(ch)) width += 4.5;
    else if (CHAR_WIDTH_PX.wide.has(ch)) width += 12.2;
    else if (/[A-Z]/.test(ch)) width += 9.8;
    else if (/\d/.test(ch)) width += 8.6;
    else if (ch === '–' || ch === '—') width += 9.0;
    else width += 7.8;
  }
  return Math.round(width);
}

export function cleanPlainText(input) {
  return String(input || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasBannedAiFluff(text) {
  const clean = cleanPlainText(text);
  if (!clean) return false;
  return BANNED_AI_PHRASES.some((re) => re.test(clean));
}

export function stripBannedSentences(text) {
  const clean = cleanPlainText(text);
  if (!clean) return '';
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const kept = sentences.filter((s) => !BANNED_AI_PHRASES.some((re) => re.test(s)));
  return kept.join(' ').trim();
}

function smartTruncateAtWord(text, maxChars = 70, maxPx = 580) {
  const clean = cleanPlainText(text);
  if (clean.length <= maxChars && estimateTitlePixelWidth(clean) <= maxPx) return clean;
  const words = clean.split(/\s+/);
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > maxChars || estimateTitlePixelWidth(next) > maxPx) break;
    out = next;
  }
  if (!out) return clean.slice(0, maxChars).trim();
  return out.replace(/\s*[–—|,:;-]+\s*$/, '').trim();
}

function verifiedYearsForJob(job) {
  const found = new Set();
  const sources = [
    job?.recruitment_year,
    job?.job_title,
    job?.notification_date,
    job?.application_start_date,
    job?.application_end_date,
    job?.published_at,
  ];
  for (const s of sources) {
    const matches = String(s || '').match(/\b20\d{2}\b/g) || [];
    for (const m of matches) found.add(m);
  }
  return found;
}

function preferredOrgShortName(job) {
  const abbr = cleanPlainText(job?.organisation_abbr);
  const full = cleanPlainText(job?.organisation_name);
  if (abbr && abbr.length <= 16) return abbr;
  const source = `${abbr} ${full} ${job?.job_title || ''}`;
  if (/\b(?:coal india|cil)\b/i.test(source)) return 'Coal India';
  if (/\beastern railway\b/i.test(source) && !/\b(?:north|south) eastern/i.test(source)) return 'Eastern Railway';
  return smartTruncateAtWord(full || abbr || 'Government', 28, 220);
}

function primaryPostRoleLabel(job, orgShort) {
  const display = cleanPlainText(job?.display_title || jobDisplayTitle(job));
  const yearMatch = display.match(/\b20\d{2}\b/);
  let role = cleanPlainText(display)
    .replace(new RegExp(`^${escapeRegExp(orgShort)}\\s+`, 'i'), '')
    .replace(/\bRecruitment\b.*$/i, '')
    .replace(/\b20\d{2}\b/g, '')
    .trim();
  if (!role || role.length < 2) {
    role = cleanPlainText(job?.job_title)
      .replace(/^(?:recruitment|engagement|notification)\s+(?:of|for)\s+/i, '')
      .replace(/\b20\d{2}\b/g, '')
      .trim();
    role = smartTruncateAtWord(role, 36, 290);
  }
  const year = yearMatch?.[0] || cleanPlainText(job?.recruitment_year).match(/\b20\d{2}\b/)?.[0] || '';
  return { role: role || 'Recruitment', year, display };
}

function escapeRegExp(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasExcessiveRepetition(text) {
  const words = cleanPlainText(text).toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
  const counts = new Map();
  for (const w of words) {
    if (['recruitment', 'government', 'eligibility', 'notification', 'vacancies'].includes(w)) {
      counts.set(w, (counts.get(w) || 0) + 1);
      if (counts.get(w) > 2) return true;
    } else {
      counts.set(w, (counts.get(w) || 0) + 1);
      if (counts.get(w) > 3) return true;
    }
  }
  return false;
}

function containsUnverifiedExternalUrl(text, allowedUrls = []) {
  const urls = String(text || '').match(/https?:\/\/[^\s"'<>)]+/gi) || [];
  if (!urls.length) return false;
  const allowedHosts = new Set(
    allowedUrls
      .map((u) => {
        try { return new URL(u).hostname.toLowerCase(); } catch { return ''; }
      })
      .filter(Boolean)
  );
  return urls.some((u) => {
    try {
      const host = new URL(u).hostname.toLowerCase();
      return !host.endsWith('.gov.in') && !host.endsWith('.nic.in') && !allowedHosts.has(host) && host !== 'govtmatch.ceeras.in';
    } catch {
      return true;
    }
  });
}

/**
 * Validates AI-generated SEO fields strictly against verified DB job attributes (Section 24).
 */
export function validateAiSeoAgainstJob(aiSeo, job, { todayStr = todayIstDateStr() } = {}) {
  const warnings = [];
  const rejected = new Set();
  if (!aiSeo || typeof aiSeo !== 'object') {
    return { accepted: false, warnings: ['AI SEO payload unavailable; using deterministic fallback.'], rejected };
  }

  const status = updateLabel(job) ? 'UPDATE' : computeApplicationStatus(job, todayStr);
  const canApplyOnline = ['OPEN', 'CLOSING_SOON'].includes(status) && Boolean(job.application_url || job.official_source_url);
  const validYears = verifiedYearsForJob(job);
  const verifiedTotal = Number(job.total_vacancies) > 0 ? Number(job.total_vacancies) : null;
  const orgAbbr = cleanPlainText(job.organisation_abbr).toLowerCase();
  const orgName = cleanPlainText(job.organisation_name).toLowerCase();
  const allowedUrls = [job.official_source_url, job.notification_pdf_url, job.application_url, job.organisation_website];

  const checkTitle = (t, label) => {
    const clean = cleanPlainText(t);
    if (!clean) return false;
    if (hasBannedAiFluff(clean)) { warnings.push(`${label}: contained banned promotional phrasing.`); return false; }
    if (hasExcessiveRepetition(clean)) { warnings.push(`${label}: contained repetitive keywords.`); return false; }
    if (!canApplyOnline && /\bapply online\b/i.test(clean)) {
      warnings.push(`${label}: included "Apply Online" when applications are closed/unavailable.`);
      return false;
    }
    const yearsInTitle = clean.match(/\b20\d{2}\b/g) || [];
    if (validYears.size > 0 && yearsInTitle.some((y) => !validYears.has(y))) {
      warnings.push(`${label}: cited unverified year (${yearsInTitle.join(', ')}).`);
      return false;
    }
    const vacMatch = clean.match(/\b(\d{1,6})\s+(?:posts?|vacancies|seats?)\b/i);
    if (vacMatch && verifiedTotal !== null && Number(vacMatch[1]) !== verifiedTotal) {
      warnings.push(`${label}: cited ${vacMatch[1]} vacancies instead of verified ${verifiedTotal}.`);
      return false;
    }
    if (orgName && orgName.length >= 3) {
      const lower = clean.toLowerCase();
      const hasOrg = (orgAbbr && lower.includes(orgAbbr)) || lower.includes(orgName.split(/\s+/)[0]);
      if (!hasOrg && lower.length > 40) {
        warnings.push(`${label}: omitted verified organisation identity.`);
      }
    }
    return true;
  };

  if (aiSeo.selected_seo_title && !checkTitle(aiSeo.selected_seo_title, 'selected_seo_title')) {
    rejected.add('selected_seo_title');
  }
  if (aiSeo.h1_title && (hasBannedAiFluff(aiSeo.h1_title) || /[|–—]\s*(?:Apply|Eligibility|GovtMatch)/i.test(aiSeo.h1_title))) {
    warnings.push('h1_title: contained SEO suffix or fluff; using clean visible H1.');
    rejected.add('h1_title');
  }
  if (aiSeo.meta_description) {
    const md = cleanPlainText(aiSeo.meta_description);
    if (hasBannedAiFluff(md) || (!canApplyOnline && /\bapply online now\b/i.test(md)) || containsUnverifiedExternalUrl(md, allowedUrls)) {
      warnings.push('meta_description: failed factual/quality check.');
      rejected.add('meta_description');
    } else {
      const mdYears = md.match(/\b20\d{2}\b/g) || [];
      if (validYears.size > 0 && mdYears.some((y) => !validYears.has(y))) {
        warnings.push('meta_description: cited unverified recruitment year.');
        rejected.add('meta_description');
      }
    }
  }

  // Cross-check experience claims vs mandatory experience facts
  const expText = `${job.experience_summary || ''}`;
  const expMandatory = /\bminimum\s+[1-9]\d*\s+(?:year|month)|experience\s+(?:is\s+)?mandatory|freshers?\s+(?:are\s+)?not\b/i.test(expText) ||
    Boolean(job.eligibility_rules?.some?.((r) => {
      const rg = safeJson(r.rule_group_json, {});
      return rg?.experience?.mandatory === true || Number(rg?.experience?.min_experience_months) > 0;
    }));

  const checkNarrative = (text, key) => {
    const val = cleanPlainText(text);
    if (!val) return;
    if (hasBannedAiFluff(val)) {
      warnings.push(`${key}: contained banned AI phrasing; filtered or fell back.`);
    }
    if (containsUnverifiedExternalUrl(val, allowedUrls)) {
      warnings.push(`${key}: referenced unverified external URL; rejected.`);
      rejected.add(key);
    }
    if (expMandatory && /\b(?:no experience (?:is )?required|freshers? (?:are )?eligible|0 years? experience)\b/i.test(val)) {
      warnings.push(`${key}: contradicted mandatory experience requirement; rejected.`);
      rejected.add(key);
    }
    if (verifiedTotal !== null) {
      const m = val.match(/\btotal\s+(?:of\s+)?(\d[\d,]*)\s+(?:posts?|vacancies)\b/i);
      if (m && Number(m[1].replace(/,/g, '')) !== verifiedTotal) {
        warnings.push(`${key}: contradicted verified total vacancies (${verifiedTotal}); rejected.`);
        rejected.add(key);
      }
    }
  };

  checkNarrative(aiSeo.content_summary, 'content_summary');
  checkNarrative(aiSeo.eligibility_explanation, 'eligibility_explanation');
  checkNarrative(aiSeo.experience_explanation, 'experience_explanation');

  if (Array.isArray(aiSeo.faqs)) {
    for (const faq of aiSeo.faqs) {
      const combined = `${faq?.question || ''} ${faq?.answer || ''}`;
      if (hasBannedAiFluff(combined) || containsUnverifiedExternalUrl(combined, allowedUrls)) {
        warnings.push('faqs: contained promotional wording or external link; filtered.');
        rejected.add('faqs');
        break;
      }
      if (expMandatory && /\bfreshers?\s+(?:can apply|are eligible)\b/i.test(combined)) {
        warnings.push('faqs: contradicted mandatory experience rule; filtered.');
        rejected.add('faqs');
        break;
      }
    }
  }

  return {
    accepted: rejected.size === 0,
    warnings,
    rejected,
  };
}

/**
 * Generates 3 candidate SEO titles and selects the cleanest pixel-width-compliant title (Section 4 & 5).
 */
export function buildSeoTitleBundle(job, aiSeo = {}, { todayStr = todayIstDateStr() } = {}) {
  const status = updateLabel(job) ? 'UPDATE' : computeApplicationStatus(job, todayStr);
  const canApplyOnline = ['OPEN', 'CLOSING_SOON'].includes(status) && Boolean(job.application_url);
  const orgShort = preferredOrgShortName(job);
  const { role, year, display } = primaryPostRoleLabel(job, orgShort);
  const yrStr = year ? ` ${year}` : '';
  const hasVacancies = Number(job.total_vacancies) > 0;
  const vacShort = hasVacancies ? `${Number(job.total_vacancies).toLocaleString('en-IN')} Posts` : '';

  const baseName = `${orgShort} ${role} Recruitment${yrStr}`.replace(/\s+/g, ' ').trim();
  const baseNameShort = `${orgShort} ${smartTruncateAtWord(role, 22, 180)}${yrStr}`.replace(/\s+/g, ' ').trim();

  let fallbackCandidates = [];
  if (status === 'UPDATE') {
    const utype = updateLabel(job) || 'Recruitment Update';
    fallbackCandidates = [
      `${orgShort} ${utype}${yrStr} – Check Official Notice`,
      `${orgShort} ${role} Update${yrStr} – Details`,
      `${display} – Official Update Details`,
    ];
  } else if (canApplyOnline) {
    fallbackCandidates = [
      hasVacancies && `${baseName} – ${vacShort}, Eligibility & Apply`,
      `${baseName} – Eligibility, Dates & Apply Online`,
      `${baseNameShort} – Eligibility, Salary & Apply`,
      `${baseName} – Apply Online & Eligibility`,
    ].filter(Boolean);
  } else if (status === 'OPENING_SOON') {
    fallbackCandidates = [
      `${baseName} – Eligibility, Dates & Notice`,
      `${baseNameShort} – Schedule & Qualification Details`,
      `${baseName} – Notification Overview`,
    ];
  } else {
    fallbackCandidates = [
      `${baseName} – Eligibility, Syllabus & Pattern`,
      `${baseNameShort} – Previous Notice, Age & Salary`,
      `${baseName} – Complete Archive & Timeline`,
    ];
  }

  const aiCandidates = Array.isArray(aiSeo?.seo_title_candidates)
    ? aiSeo.seo_title_candidates.map(cleanPlainText).filter(Boolean)
    : [];
  const allCandidates = [...new Set([...aiCandidates, ...fallbackCandidates])]
    .filter((c) => {
      if (hasBannedAiFluff(c) || hasExcessiveRepetition(c)) return false;
      if (!canApplyOnline && /\bapply online\b/i.test(c)) return false;
      return true;
    })
    .slice(0, 5);

  const check = validateAiSeoAgainstJob(aiSeo, job, { todayStr });
  const preferredAi = !check.rejected.has('selected_seo_title') ? cleanPlainText(aiSeo?.selected_seo_title) : '';

  const scored = (preferredAi ? [preferredAi, ...allCandidates] : allCandidates).map((cand) => {
    const trimmed = smartTruncateAtWord(cand, 70, 580);
    const len = trimmed.length;
    const px = estimateTitlePixelWidth(trimmed);
    let score = 100;
    if (len >= 48 && len <= 68) score += 25;
    else if (len < 36) score -= 20;
    if (px <= 580) score += 20;
    else score -= 35;
    if (trimmed.toLowerCase().includes('govtmatch')) score -= 10; // avoid unnecessary brand repetition inside seo_title
    if (trimmed === preferredAi && len <= 72 && px <= 590) score += 15;
    return { candidate: trimmed, chars: len, px, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const selectedSeoTitle = scored[0]?.candidate || smartTruncateAtWord(baseName, 70, 580);
  const displayTitle = cleanPlainText((!check.rejected.has('display_title') && aiSeo?.display_title) || display || jobDisplayTitle(job));
  const h1Title = cleanPlainText((!check.rejected.has('h1_title') && aiSeo?.h1_title) || displayTitle || jobDisplayTitle(job));

  return {
    seo_title_candidates: (allCandidates.length ? allCandidates : fallbackCandidates).slice(0, 3),
    seo_title: selectedSeoTitle,
    seo_title_length: selectedSeoTitle.length,
    seo_title_pixels: estimateTitlePixelWidth(selectedSeoTitle),
    display_title: displayTitle,
    h1_title: h1Title,
    og_title: selectedSeoTitle,
    warnings: check.warnings,
    rejected: check.rejected,
  };
}

/**
 * Generates an accurate ~140-160 character meta description with deterministic fallback (Section 13).
 */
export function buildMetaDescription(job, aiSeo = {}, { todayStr = todayIstDateStr(), validation = null } = {}) {
  const val = validation || validateAiSeoAgainstJob(aiSeo, job, { todayStr });
  const orgShort = preferredOrgShortName(job);
  const { role, year } = primaryPostRoleLabel(job, orgShort);
  const status = updateLabel(job) ? 'UPDATE' : computeApplicationStatus(job, todayStr);
  const canApply = ['OPEN', 'CLOSING_SOON'].includes(status);

  if (!val.rejected.has('meta_description') && cleanPlainText(aiSeo?.meta_description)) {
    const clean = cleanPlainText(stripBannedSentences(aiSeo.meta_description));
    if (clean.length >= 90) {
      return smartTruncateAtWord(clean, 160, 1400);
    }
  }

  const parts = [];
  if (Number(job.total_vacancies) > 0) parts.push(`${Number(job.total_vacancies).toLocaleString('en-IN')} vacancies`);
  const qual = noticeFact(job.qualification_summary);
  if (qual) parts.push(smartTruncateAtWord(qual, 42, 360));
  else parts.push('eligibility');
  const age = jobAge(job);
  if (age) parts.push(`age ${age.toLowerCase()}`);
  if (canApply && job.application_end_date) {
    parts.push(`last date ${jobDate(job.application_end_date)}`);
  } else if (status === 'CLOSED') {
    parts.push('closed notice & selection pattern');
  } else if (job.selection_process_json) {
    const sel = safeJson(job.selection_process_json, []);
    if (Array.isArray(sel) && sel.length) parts.push('selection process');
  }
  const suffix = canApply ? 'and official apply details' : 'and official notice archive';
  const draft = `Check ${orgShort} ${role}${year ? ' ' + year : ''} ${parts.join(', ')}, ${suffix} on GovtMatch.`
    .replace(/\s+/g, ' ')
    .trim();
  return smartTruncateAtWord(draft, 160, 1400);
}

function summarizeRuleTree(node) {
  if (!node || typeof node !== 'object') return '';
  if (node.operator && Array.isArray(node.rules)) {
    const joiner = String(node.operator).toUpperCase() === 'OR' ? ' OR ' : ' AND ';
    return node.rules.map(summarizeRuleTree).filter(Boolean).map((s) => (node.rules.length > 1 ? `(${s})` : s)).join(joiner);
  }
  if (node.type === 'MANUAL_VERIFICATION') return node.description || 'Manual verification against official notice';
  const degrees = [...(node.degrees || []), ...(node.qualification_types || [])].filter(Boolean);
  const branches = [...(node.specialisations || []), ...(node.branches || [])].filter(Boolean);
  const bits = [];
  if (degrees.length) bits.push(degrees.join(' / '));
  if (branches.length) bits.push(`in ${branches.join(', ')}`);
  if (node.min_percentage != null) bits.push(`with minimum ${node.min_percentage}% marks`);
  if (node.min_cgpa != null) bits.push(`(min ${node.min_cgpa} CGPA)`);
  if (node.higher_qualification_allowed === false) bits.push('[higher qualification excluded unless specified]');
  if (node.allow_branch_aliases === false) bits.push('[exact branch match only]');
  if (node.completion_cutoff_date) bits.push(`completed on/before ${jobDate(node.completion_cutoff_date)}`);
  return bits.join(' ');
}

function formatRuleSummaryFromJob(job) {
  const rules = Array.isArray(job.eligibility_rules) ? job.eligibility_rules : [];
  const eduLines = [];
  const expItems = [];
  const extraItems = [];

  for (const r of rules) {
    const rg = safeJson(r.rule_group_json, {}) || {};
    if (rg.education) {
      const s = summarizeRuleTree(rg.education);
      if (s) eduLines.push(s);
    }
    if (rg.experience) {
      const e = rg.experience;
      if (e.mandatory && Number(e.min_experience_months) > 0) {
        const yrs = e.min_experience_months >= 12 && e.min_experience_months % 12 === 0
          ? `${e.min_experience_months / 12} year(s)`
          : `${e.min_experience_months} month(s)`;
        const dms = Array.isArray(e.allowed_domains) && e.allowed_domains.length ? ` in ${e.allowed_domains.join(', ')}` : '';
        const pq = e.post_qualification_only ? ' (post-qualification only)' : '';
        const co = e.cutoff_date ? ` up to ${jobDate(e.cutoff_date)}` : '';
        expItems.push(`Mandatory minimum ${yrs}${dms}${pq}${co}.`);
        if (Array.isArray(e.components) && e.components.length) {
          for (const comp of e.components) {
            if (comp.min_months) {
              expItems.push(`Component: at least ${comp.min_months} months in ${(comp.domains || [comp.role_type || 'required field']).join(', ')}.`);
            }
          }
        }
        const excluded = [];
        if (e.internship_accepted === false) excluded.push('internships');
        if (e.apprenticeship_accepted === false) excluded.push('apprenticeships');
        if (e.freelance_accepted === false) excluded.push('freelance work');
        if (excluded.length) expItems.push(`Excluded unless specified in official notice: ${excluded.join(', ')}.`);
      } else if (e.freshers_eligible === true) {
        expItems.push('Prior work experience is not mandatory; eligible freshers may apply if educational criteria are satisfied.');
      }
    }
    if (rg.meta) {
      const m = rg.meta;
      if (m.required_citizenship) extraItems.push(['Nationality', m.required_citizenship]);
      if (Array.isArray(m.required_domicile_states) && m.required_domicile_states.length) extraItems.push(['Domicile', m.required_domicile_states.join(', ')]);
      if (Array.isArray(m.languages_required) && m.languages_required.length) extraItems.push(['Languages Required', m.languages_required.join(', ')]);
      if (m.gender_restriction) extraItems.push(['Gender Eligibility', m.gender_restriction]);
      if (Array.isArray(m.disability_suitability) && m.disability_suitability.length) extraItems.push(['PwBD Identified Categories', m.disability_suitability.join(', ')]);
      if (m.gate_required) extraItems.push(['GATE Requirement', `Mandatory${m.gate_paper_codes?.length ? ` (Papers: ${m.gate_paper_codes.join(', ')})` : ''}`]);
      if (m.net_set_required) extraItems.push(['NET / SET', 'Required']);
    }
  }

  return { eduLines: [...new Set(eduLines)], expItems: [...new Set(expItems)], extraItems };
}

function buildDeterministicFaqs(job, status, { relatedUpdates = [] } = {}) {
  const org = cleanPlainText(job.organisation_name || job.organisation_abbr);
  const title = cleanPlainText(job.display_title || jobDisplayTitle(job));
  if (!org || !title) return [];
  const faqs = [];
  const canApply = ['OPEN', 'CLOSING_SOON'].includes(status);

  if (job.application_end_date) {
    const vacNote = Number(job.total_vacancies) > 0 ? ` Total advertised vacancies: ${Number(job.total_vacancies).toLocaleString('en-IN')}.` : '';
    faqs.push({
      question: `What is the last date to apply for ${title}?`,
      answer: status === 'CLOSED'
        ? `Applications for ${title} closed on ${jobDate(job.application_end_date)}. Check the official ${org} notice for archival details.${vacNote}`
        : `The last date to apply for ${title} (${org}) is ${jobDate(job.application_end_date)}${job.application_end_time ? ` until ${job.application_end_time} IST` : ''}.${job.application_start_date ? ` Applications open from ${jobDate(job.application_start_date)}.` : ''}${vacNote}`,
    });
  }

  const fees = safeJson(job.application_fee_json, {});
  const feePairs = Object.entries(fees || {}).filter(([, amt]) => amt !== null && amt !== '' && typeof amt !== 'object' && !/conditions|charges/i.test(_feeKeyLabel(amt)));
  const cleanFeePairs = Object.entries(fees || {}).filter(([k, amt]) => amt !== null && amt !== '' && typeof amt !== 'object' && !['processing_charges', 'exemption_conditions', 'refund_conditions'].includes(k));
  void feePairs;
  if (cleanFeePairs.length || fees?.exemption_conditions) {
    const feeText = cleanFeePairs
      .map(([cat, amt]) => `${cat.replaceAll('_', '-').toUpperCase()}: ${Number.isFinite(Number(amt)) ? `Rs. ${amt}` : amt}`)
      .join(', ');
    const exempt = fees?.exemption_conditions ? ` Exemption/concession: ${cleanPlainText(fees.exemption_conditions)}.` : '';
    faqs.push({
      question: `What is the application fee for ${title}?`,
      answer: `${feeText ? `Official ${org} application fee by category — ${feeText}.` : `Refer to official ${org} fee rules.`}${exempt}`,
    });
  }

  const applyUrl = job.application_url || job.official_source_url || job.notification_pdf_url;
  if (applyUrl) {
    let applyHost = '';
    try { applyHost = new URL(applyUrl).hostname; } catch {}
    const modeNote = noticeFact(job.application_mode);
    const advtNote = noticeFact(job.advertisement_number) ? ` under Advertisement No. ${noticeFact(job.advertisement_number)}` : '';
    faqs.push({
      question: `Where can I find the official apply link and notification for ${title}?`,
      answer: canApply && job.application_url
        ? `Eligible candidates can apply through the verified official ${org} portal${applyHost ? ` (${applyHost})` : ''}${advtNote} linked at the top of this page${modeNote ? ` (${modeNote})` : ''}. The official notification PDF is also linked above.`
        : `The verified official ${org} notification${applyHost ? ` (${applyHost})` : ''}${advtNote} and source links are provided at the top of this page.`,
    });
  }

  const selection = safeJson(job.selection_process_json, []);
  const payStr = jobPay(job);
  if (Array.isArray(selection) && selection.length) {
    faqs.push({
      question: `What is the selection process${payStr ? ' and pay scale' : ''} for ${title}?`,
      answer: `${org} selects candidates for ${title} through ${selection.map((s) => cleanPlainText(s)).filter(Boolean).join(' -> ')}.${payStr ? ` Verified remuneration / pay level: ${payStr}.` : ''}`,
    });
  }

  const corrUpdate = (Array.isArray(relatedUpdates) ? relatedUpdates : []).find((u) => /correction/i.test(`${u.update_type || ''} ${u.update_title || ''}`));
  const corrStart = job.correction_start_date ? jobDate(job.correction_start_date) : '';
  const corrEnd = job.correction_end_date ? jobDate(job.correction_end_date) : '';
  const addCond = String(job.additional_conditions || '');
  const hasCorrMention = Boolean(corrStart || corrEnd || corrUpdate || /correction/i.test(addCond));
  if (hasCorrMention) {
    const corrRange = corrStart && corrEnd ? `${corrStart} to ${corrEnd}` : (corrEnd || corrStart);
    faqs.push({
      question: `Is there an application correction window for ${title}?`,
      answer: corrRange
        ? `${org} provides a form correction window from ${corrRange} for ${title}. Check the official portal for permitted editable fields.`
        : corrUpdate
          ? `${corrUpdate.update_title}${corrUpdate.effective_date ? ` (${jobDate(corrUpdate.effective_date)})` : ''}.`
          : `Check the correction-window clause in the official ${org} notice for editable fields and dates.`,
    });
  }

  const qual = noticeFact(job.qualification_summary);
  const exp = noticeFact(job.experience_summary);
  if (qual || exp) {
    faqs.push({
      question: `What educational qualification and experience are required for ${title}?`,
      answer: `${qual ? `Required qualification: ${qual}.` : ''}${qual && exp ? ' ' : ''}${exp ? `Experience rule: ${exp}.` : ''}`.trim(),
    });
  }

  if (job.minimum_age != null || job.maximum_age != null) {
    faqs.push({
      question: `What is the age limit and cut-off date for ${title}?`,
      answer: `The advertised age limit is ${jobAge(job)}${job.age_cutoff_date ? ` calculated as on ${jobDate(job.age_cutoff_date)}` : ''}, with category-wise upper age relaxation strictly as per official ${org} rules.`,
    });
  }

  return faqs.slice(0, 7);
}

function _feeKeyLabel(v) {
  return String(v || '');
}

/**
 * Computes deterministic SHA-256 hex digest of canonical content state so cached SEO sections
 * only regenerate on genuine factual changes (Section 7, 15, 25).
 */
export async function computeSeoContentHash(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Synchronous deterministic section & FAQ builder shared between cached DB persistence and SSR fallback.
 */
export function buildHybridJobSectionsSync(
  job,
  { aiSeo = {}, relatedUpdates = [], todayStr = todayIstDateStr(), validation = null } = {}
) {
  const status = updateLabel(job) ? 'UPDATE' : computeApplicationStatus(job, todayStr);
  const isSparseNotice = status === 'UPDATE' || (
    !job.job_description &&
    !noticeFact(job.qualification_summary) &&
    !(Number(job.total_vacancies) > 0) &&
    !job.application_end_date &&
    !streamsOf(job).length
  );

  const val = validation || validateAiSeoAgainstJob(aiSeo, job, { todayStr });
  const orgName = cleanPlainText(job.organisation_name || job.organisation_abbr || 'Government Organisation');
  const orgAbbr = cleanPlainText(job.organisation_abbr || '');
  const { role, year } = primaryPostRoleLabel(job, preferredOrgShortName(job));
  const rawSummary = !val.rejected.has('content_summary') ? stripBannedSentences(aiSeo?.content_summary || '') : '';
  const summary = rawSummary || (() => {
    const bits = [];
    if (orgName) bits.push(`${orgName}${orgAbbr && orgAbbr !== orgName ? ` (${orgAbbr})` : ''} issued a notification for ${role}${year ? ` (${year})` : ''}.`);
    if (job.advertisement_number) bits.push(`Advertisement No.: ${job.advertisement_number}.`);
    if (Number(job.total_vacancies) > 0) bits.push(`Total advertised vacancies: ${Number(job.total_vacancies).toLocaleString('en-IN')}.`);
    if (job.application_end_date) {
      bits.push(status === 'CLOSED'
        ? `Applications closed on ${jobDate(job.application_end_date)}.`
        : `Eligible candidates can apply up to ${jobDate(job.application_end_date)}${job.application_end_time ? ` (${job.application_end_time} IST)` : ''}.`);
    }
    return bits.join(' ');
  })();

  const sections = [];

  if (!isSparseNotice && summary) {
    const overviewParagraphs = [summary];
    if (aiSeo?.unusual_conditions_note && !hasBannedAiFluff(aiSeo.unusual_conditions_note)) {
      overviewParagraphs.push(cleanPlainText(aiSeo.unusual_conditions_note));
    }
    sections.push({
      id: 'overview',
      title: 'Recruitment overview',
      paragraphs: overviewParagraphs,
      collapsible: false,
      defaultOpen: true,
    });
  }

  const dateRows = [
    ['Notification released', jobDate(job.notification_date)],
    ['Application opens', jobDate(job.application_start_date)],
    ['Last date to apply', job.application_end_date ? `${jobDate(job.application_end_date)}${job.application_end_time ? ` (${job.application_end_time} IST)` : ''}` : ''],
    ['Age cut-off date', jobDate(job.age_cutoff_date)],
  ].filter(([, v]) => Boolean(v));
  if (dateRows.length > 0 && status !== 'UPDATE' && !isSparseNotice) {
    sections.push({
      id: 'important-dates',
      title: 'Important dates and cut-offs',
      table: { headers: ['Milestone', 'Verified Date'], rows: dateRows },
      collapsible: true,
      defaultOpen: false,
    });
  }

  const { eduLines, expItems, extraItems } = formatRuleSummaryFromJob(job);
  const qualText = noticeFact(job.qualification_summary);
  const aiEduExpl = !val.rejected.has('eligibility_explanation') ? stripBannedSentences(aiSeo?.eligibility_explanation || '') : '';
  const aiExpExpl = !val.rejected.has('experience_explanation') ? stripBannedSentences(aiSeo?.experience_explanation || '') : '';

  if (!isSparseNotice && status !== 'UPDATE' && (qualText || eduLines.length || aiEduExpl || expItems.length || aiExpExpl || extraItems.length)) {
    const paragraphs = [];
    const bullets = [];
    if (aiEduExpl) paragraphs.push(aiEduExpl);
    else if (qualText) paragraphs.push(`Essential educational requirement: ${qualText}.`);
    for (const line of eduLines) bullets.push(`Qualification rule: ${line}`);
    if (aiExpExpl) paragraphs.push(aiExpExpl);
    for (const item of expItems) bullets.push(`Experience condition: ${item}`);
    for (const [k, v] of extraItems) bullets.push(`${k}: ${v}`);
    if (paragraphs.length || bullets.length) {
      sections.push({
        id: 'eligibility-guide',
        title: 'Qualification and experience rules explained',
        paragraphs,
        bullets,
        collapsible: true,
        defaultOpen: false,
      });
    }
  }

  const selection = safeJson(job.selection_process_json, []);
  const fees = safeJson(job.application_fee_json, {});
  const feePairs = Object.entries(fees || {}).filter(([, amt]) => amt !== null && amt !== '' && typeof amt !== 'object');
  const payStr = jobPay(job);
  if (!isSparseNotice && status !== 'UPDATE' && ((Array.isArray(selection) && selection.length) || feePairs.length || payStr)) {
    const bullets = [];
    if (payStr) bullets.push(`Remuneration / Pay level: ${payStr}. Final allowances follow official organisation rules.`);
    if (Array.isArray(selection) && selection.length) {
      bullets.push(`Selection stages: ${selection.map((s, idx) => `Stage ${idx + 1}: ${cleanPlainText(s)}`).join(' -> ')}.`);
    }
    if (feePairs.length) {
      bullets.push(
        `Application fee by category: ${feePairs.map(([cat, amt]) => `${cat.replaceAll('_', '-').toUpperCase()}: ${Number.isFinite(Number(amt)) ? `Rs. ${amt}` : amt}`).join(', ')}.`
      );
    }
    sections.push({
      id: 'selection-fee',
      title: 'Selection stages, pay scale and fee breakdown',
      bullets,
      collapsible: true,
      defaultOpen: false,
    });
  }

  if (!isSparseNotice && status !== 'UPDATE' && (job.application_url || job.official_source_url)) {
    const steps = [];
    if (['OPEN', 'CLOSING_SOON'].includes(status) && job.application_url) {
      steps.push(`Read the official ${orgName} notification carefully and verify your qualification, branch, age on the cut-off date, and category eligibility using GovtMatch.`);
      steps.push('Keep scanned copies ready: matriculation certificate (date of birth proof), degree/diploma mark sheets and certificates, valid category/EWS/OBC-NCL/PwBD certificate if applicable, experience certificates where mandatory, and photo ID.');
      steps.push(`Submit the online form through the Official Apply Online link provided above before ${job.application_end_date ? jobDate(job.application_end_date) : 'the closing deadline'} and retain the application acknowledgement receipt.`);
    } else if (job.official_source_url || job.notification_pdf_url) {
      steps.push(`Refer to the Official Notification link provided above from ${orgName} for exact submission instructions and prescribed formats.`);
    }
    if (steps.length) {
      sections.push({
        id: 'how-to-apply',
        title: 'How to apply and required documents',
        bullets: steps,
        collapsible: true,
        defaultOpen: false,
      });
    }
  }

  if (Array.isArray(relatedUpdates) && relatedUpdates.length > 0) {
    sections.push({
      id: 'lifecycle-timeline',
      title: 'Official updates and exam timeline',
      bullets: relatedUpdates.map((u) => `${u.update_type || 'Update'}: ${u.update_title}${u.effective_date ? ` (${jobDate(u.effective_date)})` : ''}`),
      collapsible: true,
      defaultOpen: false,
    });
  }

  const validAiFaqs = !val.rejected.has('faqs') && Array.isArray(aiSeo?.faqs)
    ? aiSeo.faqs
      .filter((f) => cleanPlainText(f?.question) && cleanPlainText(f?.answer) && !hasBannedAiFluff(`${f.question} ${f.answer}`))
      .map((f) => ({ question: cleanPlainText(f.question), answer: stripBannedSentences(f.answer) }))
      .slice(0, 7)
    : [];
  const faqs = !isSparseNotice
    ? (validAiFaqs.length >= 2 ? validAiFaqs : buildDeterministicFaqs(job, status, { relatedUpdates }))
    : [];

  return { status, isSparseNotice, summary, sections, faqs, validation: val };
}

/**
 * Generates contextual internal links for relevant orgs, qualifications, branches, and experience hubs (Section 18).
 */
export function buildRelatedTaxonomyLinks(job) {
  const links = [];
  const add = (href, label) => {
    if (href && label && !links.some((l) => l.href === href)) links.push({ href, label });
  };
  const scope = String(job.recruitment_scope || '').toUpperCase();
  const cat = String(job.recruitment_category || '').toLowerCase();
  if (job.organisation_slug && (job.organisation_abbr || job.organisation_name)) {
    add(`/organisations/${encodeURIComponent(job.organisation_slug)}`, `${job.organisation_abbr || job.organisation_name} Recruitments`);
  }
  if (scope === 'PSU') add('/jobs/psu', 'PSU Recruitment');
  else if (scope === 'CENTRAL') add('/jobs/central-government', 'Central Government Jobs');
  else if (scope === 'STATE') add('/jobs/state-government', 'State Government Jobs');
  if (cat.includes('bank')) add('/jobs/banking', 'Government Banking Jobs');
  else if (cat.includes('rail')) add('/jobs/railway', 'Railway Jobs');

  const qualHay = `${job.qualification_summary || ''} ${safeJson(job.accepted_qualifications_json, []).join(' ')}`.toLowerCase();
  if (/\bb\.?\s*tech|\bb\.?\s*e\b/.test(qualHay)) add('/jobs/qualification/btech', 'B.Tech Government Jobs');
  if (/\bdiploma|\bpolytechnic\b/.test(qualHay)) add('/jobs/qualification/diploma', 'Diploma Government Jobs');
  if (/\biti\b/.test(qualHay)) add('/jobs/qualification/iti', 'ITI Government Jobs');
  if (/\b10th|\bmatric/.test(qualHay)) add('/jobs/qualification/10th-pass', '10th Pass Jobs');
  if (/\b12th|\bintermediate|\bhsc/.test(qualHay)) add('/jobs/qualification/12th-pass', '12th Pass Jobs');
  if (/\bmca\b/.test(qualHay)) add('/jobs/qualification/mca', 'MCA Government Jobs');
  if (/\bmba\b/.test(qualHay)) add('/jobs/qualification/mba', 'MBA Government Jobs');

  const branchHay = `${job.job_title || ''} ${job.department || ''} ${safeJson(job.accepted_branches_json, []).join(' ')} ${qualHay}`.toLowerCase();
  if (/\b(?:computer science|cse|computer engineering)\b/.test(branchHay)) add('/jobs/branch/computer-science', 'CSE Government Jobs');
  else if (/\b(?:information technology|software)\b/.test(branchHay)) add('/jobs/branch/information-technology', 'Government IT Jobs');
  if (/\belectronics|ece\b/.test(branchHay)) add('/jobs/branch/electronics-communication', 'ECE Government Jobs');
  if (/\belectrical|eee\b/.test(branchHay)) add('/jobs/branch/electrical-engineering', 'Electrical Govt Jobs');
  if (/\bmechanical\b/.test(branchHay)) add('/jobs/branch/mechanical-engineering', 'Mechanical Govt Jobs');
  if (/\bcivil\b/.test(branchHay)) add('/jobs/branch/civil-engineering', 'Civil Engineering Govt Jobs');

  const expHay = `${job.experience_summary || ''}`.toLowerCase();
  const isMandatoryExp = /\bminimum\s+[1-9]\d*\s+(?:year|month)|experience\s+(?:is\s+)?mandatory|freshers?\s+(?:are\s+)?not\b/i.test(expHay) ||
    Boolean(job.eligibility_rules?.some?.((r) => {
      const rg = safeJson(r.rule_group_json, {});
      return rg?.experience?.mandatory === true || Number(rg?.experience?.min_experience_months) > 0;
    }));
  if (isMandatoryExp) add('/jobs/experience/experienced', 'Experienced Govt Jobs');
  else if (/\bfresher|no (?:prior )?experience\b/i.test(expHay)) add('/jobs/experience/freshers', 'Fresher Govt Jobs');
  if (/\bcyber\s?security|information security|incident response\b/i.test(branchHay + ' ' + expHay)) {
    add('/jobs/experience/cybersecurity', 'Cybersecurity Govt Jobs');
  }
  return links.slice(0, 6);
}

/**
 * Hybrid Content Generator (Sections 5, 6, 7, 8, 9, 23, 24).
 * Never emits filler, respects sparse notices, preserves manual overrides, and falls back deterministically.
 */
export async function buildHybridJobSeoPackage(
  job,
  { aiSeo = {}, relatedUpdates = [], todayStr = todayIstDateStr(), seoModel = '' } = {}
) {
  const { status, summary, sections, faqs, validation } = buildHybridJobSectionsSync(job, {
    aiSeo,
    relatedUpdates,
    todayStr,
  });
  const titles = buildSeoTitleBundle(job, aiSeo, { todayStr });
  const metaDescription = buildMetaDescription(job, aiSeo, { todayStr, validation });

  const textForCount = [
    ...sections.flatMap((s) => [...(s.paragraphs || []), ...(s.bullets || []), ...(s.table?.rows?.flat() || [])]),
    ...faqs.flatMap((f) => [f.question, f.answer]),
  ].join(' ');
  const wordCount = cleanPlainText(textForCount).split(/\s+/).filter(Boolean).length;

  const contentHash = await computeSeoContentHash({
    job_id: job.job_id,
    title: titles.seo_title,
    h1: titles.h1_title,
    desc: metaDescription,
    status,
    sections,
    faqs,
    end: job.application_end_date || '',
    vac: job.total_vacancies || 0,
  });

  const indexable = job.indexable !== false && !['UPDATE', 'CLOSED', 'CANCELLED', 'ARCHIVED'].includes(status);
  const indexabilityStatus = job.indexable === false
    ? 'NOINDEX_MANUAL'
    : status === 'CLOSED' || status === 'CANCELLED' || status === 'ARCHIVED'
      ? 'NOINDEX_EXPIRED'
      : status === 'UPDATE'
        ? 'NOINDEX_UPDATE'
        : 'INDEX';

  const nowIso = new Date().toISOString();
  const contentChanged = Boolean(job.content_hash && job.content_hash !== contentHash);

  return {
    display_title: titles.display_title,
    h1_title: titles.h1_title,
    seo_title: titles.seo_title,
    seo_title_candidates: titles.seo_title_candidates,
    seo_title_length: titles.seo_title_length,
    seo_title_pixels: titles.seo_title_pixels,
    meta_description: metaDescription,
    og_title: titles.og_title,
    og_description: metaDescription,
    canonical_slug: job.slug || slugify(aiSeo?.suggested_slug || titles.display_title, 96),
    content_summary: summary,
    content_sections: sections,
    generated_faqs: faqs,
    content_word_count: wordCount,
    content_hash: contentHash,
    content_updated_at: !job.content_updated_at || contentChanged ? nowIso : job.content_updated_at,
    seo_generated_at: nowIso,
    seo_generation_status: seoModel && validation.accepted ? 'AI_GENERATED' : 'DETERMINISTIC',
    seo_model: seoModel || 'deterministic-v1',
    indexability_status: indexabilityStatus,
    indexable,
    structured_data_version: '2.0',
    warnings: [...titles.warnings, ...(Array.isArray(aiSeo?.content_quality_warnings) ? aiSeo.content_quality_warnings : [])],
    missing_warnings: Array.isArray(aiSeo?.missing_information_warnings) ? aiSeo.missing_information_warnings : [],
  };
}

/**
 * Generates clean SEO metadata and concise factual summary for lifecycle Update pages (/updates/[slug]).
 */
export async function buildUpdateSeoPackage(update, { relatedJob = null, aiSeo = {} } = {}) {
  const title = cleanPlainText(update?.update_title || 'Recruitment Update');
  const utype = cleanPlainText(update?.update_type || 'Recruitment Update');
  const yearMatch = title.match(/\b20\d{2}\b/)?.[0] || relatedJob?.recruitment_year || '';
  const seoTitleRaw = cleanPlainText(aiSeo?.selected_seo_title) ||
    `${title}${yearMatch && !title.includes(yearMatch) ? ` ${yearMatch}` : ''} – Official ${utype} Notice`;
  const seoTitle = smartTruncateAtWord(seoTitleRaw, 70, 580);
  const h1Title = cleanPlainText(aiSeo?.h1_title) || title;
  const metaDesc = smartTruncateAtWord(
    cleanPlainText(aiSeo?.meta_description) ||
    `${title}: check official ${utype.toLowerCase()} details${update.effective_date ? ` (${jobDate(update.effective_date)})` : ''}, official notification link and timeline on GovtMatch.`,
    160,
    1400
  );
  const summary = cleanPlainText(update?.description) || `${title} released. Check the official announcement link below.`;
  const sections = [];
  if (summary) {
    sections.push({
      id: 'update-overview',
      title: `${utype} summary`,
      paragraphs: [summary],
      collapsible: false,
      defaultOpen: true,
    });
  }
  const contentHash = await computeSeoContentHash({
    update_id: update.update_id,
    seoTitle,
    metaDesc,
    summary,
    effective: update.effective_date || '',
  });
  return {
    display_title: h1Title,
    h1_title: h1Title,
    seo_title: seoTitle,
    meta_description: metaDesc,
    og_title: seoTitle,
    og_description: metaDesc,
    content_summary: summary,
    content_sections: sections,
    content_hash: contentHash,
    content_updated_at: !update.content_updated_at || (update.content_hash && update.content_hash !== contentHash)
      ? new Date().toISOString()
      : update.content_updated_at,
  };
}
