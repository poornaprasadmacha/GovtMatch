/**
 * GovtMatch — Google-Compliant JSON-LD Structured Data Builders
 */

import { SITE_NAME, getCanonicalBase } from './seoCatalog.js';
import { computeApplicationStatus, todayIstDateStr } from './jobMatcher.js';

export function buildOrganizationSchema(env) {
  const base = getCanonicalBase(env);
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: base,
    logo: `${base}/assets/icons/icon-512.png`,
    sameAs: [base],
  };
}

export function buildWebSiteSchema(env) {
  const base = getCanonicalBase(env);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: base,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${base}/jobs?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  };
}

export function buildBreadcrumbSchema(items = [], env = {}) {
  const base = getCanonicalBase(env);
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: it.name,
      item: it.url.startsWith('http') ? it.url : `${base}${it.url}`,
    })),
  };
}

export function mapEmploymentTypeToSchema(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('contract')) return 'CONTRACTOR';
  if (s.includes('intern') || s.includes('apprentice')) return 'INTERN';
  if (s.includes('part')) return 'PART_TIME';
  if (s.includes('temp') || s.includes('fixed')) return 'TEMPORARY';
  if (s.includes('full') || s.includes('permanent')) return 'FULL_TIME';
  return null;
}

function validDate(value) {
  const date = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : '';
}

function publicApplicationUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function escapeDescription(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Generates Google JobPosting structured data ONLY for valid individual job detail pages.
 * Strictly marks actual recruiting organisation as hiringOrganization (never GovtMatch),
 * never fabricates missing fields, and excludes expired/cancelled jobs from active JobPosting schema.
 */
export function buildJobPostingSchema(job, env = {}) {
  if (!job || job.publication_status !== 'PUBLISHED' || job.indexable === false) return null;
  if (!['OPEN', 'CLOSING_SOON'].includes(computeApplicationStatus(job, todayIstDateStr()))) return null;
  if (job.computed_application_status && !['OPEN', 'CLOSING_SOON'].includes(job.computed_application_status)) return null;
  const applyUrl = publicApplicationUrl(job.application_url);
  const deadline = validDate(job.application_end_date);
  const officialSource = publicApplicationUrl(job.official_source_url) || publicApplicationUrl(job.notification_pdf_url);
  if (!applyUrl || !officialSource || !validDate(job.source_verified_at) || !deadline || !job.slug || !String(job.job_title || '').trim() ||
      !String(job.job_description || '').trim()) return null;

  const base = getCanonicalBase(env);
  const hiringOrgName = String(job.organisation_name || job.organisation_abbr || '').trim();
  if (!hiringOrgName) return null;

  const datePosted = validDate(job.notification_date || job.application_start_date || job.published_at);
  if (!datePosted) return null;

  const descParts = [
    job.job_description,
    `${hiringOrgName} has published recruitment notification for ${job.job_title}.`,
    job.qualification_summary ? `Essential Qualification: ${job.qualification_summary}.` : '',
    job.total_vacancies ? `Total Vacancies: ${job.total_vacancies}.` : '',
    job.minimum_age && job.maximum_age ? `Age Limit: ${job.minimum_age} to ${job.maximum_age} years.` : '',
    job.experience_summary ? `Experience: ${job.experience_summary}.` : '',
    job.application_end_date ? `Last Date to Apply: ${job.application_end_date}.` : '',
  ].filter(Boolean);

  const locs = Array.isArray(job.locations_list) ? job.locations_list.filter((loc) => typeof loc === 'string' && loc.trim()) : [];
  if (!locs.length) return null;
  const employmentType = mapEmploymentTypeToSchema(job.employment_type);
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.job_title,
    description: descParts.map((p) => `<p>${escapeDescription(p)}</p>`).join(''),
    identifier: {
      '@type': 'PropertyValue',
      name: hiringOrgName,
      value: job.advertisement_number || job.job_id,
    },
    datePosted,
    ...(employmentType ? { employmentType } : {}),
    hiringOrganization: {
      '@type': 'Organization',
      name: hiringOrgName,
      ...(job.organisation_website ? { sameAs: job.organisation_website } : {}),
    },
    jobLocation: locs.map((loc) => ({
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        ...(['All India', 'India'].includes(loc) ? {} : { addressRegion: loc }),
        addressCountry: 'IN',
      },
    })),
    ...(job.direct_apply === true ? { directApply: true } : {}),
    url: job.canonical_url || `${base}/jobs/${job.slug}`,
  };

  const endTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(job.application_end_time || '') ? job.application_end_time : '23:59';
  schema.validThrough = `${deadline}T${endTime}:00+05:30`;

  const salaryUnit = { monthly: 'MONTH', month: 'MONTH', yearly: 'YEAR', annual: 'YEAR',
    annually: 'YEAR', year: 'YEAR', hourly: 'HOUR', hour: 'HOUR', daily: 'DAY', day: 'DAY'
  }[String(job.salary_type || '').trim().toLowerCase()];
  if (salaryUnit && job.salary_min && Number(job.salary_min) > 0) {
    schema.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: 'INR',
      value: {
        '@type': 'QuantitativeValue',
        minValue: Number(job.salary_min),
        ...(job.salary_max && Number(job.salary_max) >= Number(job.salary_min) ? { maxValue: Number(job.salary_max) } : {}),
        unitText: salaryUnit,
      },
    };
  }

  const qualSummary = String(job.qualification_summary || '').trim();
  if (qualSummary) {
    schema.qualifications = qualSummary;
    schema.educationRequirements = {
      '@type': 'EducationalOccupationalCredential',
      credentialCategory: qualSummary.slice(0, 220),
    };
  }

  const branches = Array.isArray(job.accepted_branches_list) ? job.accepted_branches_list.filter(Boolean) : [];
  if (branches.length) {
    schema.skills = branches.join(', ');
  }

  const expSummary = String(job.experience_summary || '').trim();
  const minExpMatch = expSummary.match(/\b(\d{1,3})\s*(years?|yrs?|months?)\b/i);
  if (minExpMatch && !/\bno (?:prior )?experience|fresher\b/i.test(expSummary)) {
    const n = Number(minExpMatch[1]);
    const months = /^month/i.test(minExpMatch[2]) ? n : n * 12;
    if (months > 0 && months <= 600) {
      schema.experienceRequirements = {
        '@type': 'OccupationalExperienceRequirements',
        monthsOfExperience: months,
      };
    }
  } else if (/\bfresher\b|\bno (?:prior )?experience\b/i.test(expSummary)) {
    schema.experienceInPlaceOfEducation = false;
  }

  return schema;
}

export function buildFaqSchema(faqs = []) {
  const valid = Array.isArray(faqs)
    ? faqs.filter((f) => String(f?.question || '').trim() && String(f?.answer || '').trim())
    : [];
  if (valid.length < 2) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: valid.slice(0, 8).map((f) => ({
      '@type': 'Question',
      name: String(f.question).trim(),
      acceptedAnswer: {
        '@type': 'Answer',
        text: String(f.answer).trim(),
      },
    })),
  };
}

export function buildUpdateArticleSchema(update, relatedJob = null, env = {}) {
  const base = getCanonicalBase(env);
  const canonicalUrl = `${base}/updates/${update.slug || update.update_id}`;
  const headline = String(update.h1_title || update.update_title || '').trim();
  const description = String(update.meta_description || update.description || headline).replace(/\s+/g, ' ').trim().slice(0, 160);
  const descText = String(update.content_summary || update.description || '').trim();
  const isSubstantial = descText.length >= 80;
  const official = /^https?:\/\/[^\s]+$/i.test(update.official_url || '');
  return {
    '@context': 'https://schema.org',
    '@type': isSubstantial ? 'BlogPosting' : 'WebPage',
    name: headline,
    ...(isSubstantial ? { headline } : {}),
    description,
    url: canonicalUrl,
    mainEntityOfPage: canonicalUrl,
    ...(update.published_at ? { datePublished: update.published_at } : {}),
    ...(update.content_updated_at || update.updated_at ? { dateModified: update.content_updated_at || update.updated_at } : {}),
    ...(isSubstantial ? {
      author: { '@type': 'Organization', name: SITE_NAME, url: base },
      publisher: { '@type': 'Organization', name: SITE_NAME, logo: { '@type': 'ImageObject', url: `${base}/assets/icons/icon-512.png` } },
    } : {}),
    ...(official ? { citation: update.official_url } : {}),
    ...(relatedJob?.slug ? {
      about: {
        '@type': 'Thing',
        name: String(relatedJob.display_title || relatedJob.job_title || ''),
        url: `${base}/jobs/${relatedJob.slug}`,
      },
    } : {}),
  };
}

export function buildArticleSchema(guide, env = {}) {
  const base = getCanonicalBase(env);
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: guide.title,
    description: guide.meta_description || guide.description || guide.summary,
    ...(guide.published_at ? { datePublished: guide.published_at } : {}),
    ...(guide.updated_at ? { dateModified: guide.updated_at } : {}),
    author: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: base,
    },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      logo: {
        '@type': 'ImageObject',
        url: `${base}/assets/icons/icon-512.png`,
      },
    },
    mainEntityOfPage: `${base}/guides/${guide.slug}`,
  };
}
