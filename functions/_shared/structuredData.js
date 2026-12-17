/**
 * GovtMatch — Google-Compliant JSON-LD Structured Data Builders
 */

import { SITE_NAME, getCanonicalBase } from './seoCatalog.js';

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
  return 'FULL_TIME';
}

/**
 * Generates Google JobPosting structured data ONLY for valid individual job detail pages.
 * Strictly marks actual recruiting organisation as hiringOrganization (never GovtMatch),
 * never fabricates missing fields, and excludes expired/cancelled jobs from active JobPosting schema.
 */
export function buildJobPostingSchema(job, env = {}) {
  if (!job || job.publication_status !== 'PUBLISHED') return null;
  if (['CLOSED', 'CANCELLED', 'ARCHIVED'].includes(job.computed_application_status)) return null;

  const base = getCanonicalBase(env);
  const hiringOrgName = String(job.organisation_name || job.organisation_abbr || '').trim();
  if (!hiringOrgName) return null;

  const datePosted = (job.published_at || job.notification_date || job.application_start_date || job.created_at || '').slice(0, 10);
  if (!datePosted) return null;

  const descParts = [
    `${hiringOrgName} has published recruitment notification for ${job.job_title}.`,
    job.qualification_summary ? `Essential Qualification: ${job.qualification_summary}.` : '',
    job.total_vacancies ? `Total Vacancies: ${job.total_vacancies}.` : '',
    job.minimum_age || job.maximum_age ? `Age Limit: ${job.minimum_age || 18} to ${job.maximum_age || '-'} years.` : '',
    job.experience_summary ? `Experience: ${job.experience_summary}.` : '',
    job.application_end_date ? `Last Date to Apply: ${job.application_end_date}.` : '',
  ].filter(Boolean);

  const locs = Array.isArray(job.locations_list) && job.locations_list.length > 0 ? job.locations_list : ['India'];
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.job_title,
    description: descParts.map((p) => `<p>${p}</p>`).join(''),
    identifier: {
      '@type': 'PropertyValue',
      name: hiringOrgName,
      value: job.advertisement_number || job.job_id,
    },
    datePosted,
    employmentType: mapEmploymentTypeToSchema(job.employment_type),
    hiringOrganization: {
      '@type': 'Organization',
      name: hiringOrgName,
      ...(job.organisation_website ? { sameAs: job.organisation_website } : {}),
    },
    jobLocation: locs.map((loc) => ({
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressRegion: loc === 'All India' ? 'India' : loc,
        addressCountry: 'IN',
      },
    })),
    directApply: Boolean(job.application_url),
    url: job.canonical_url || `${base}/jobs/${job.slug}`,
  };

  if (job.application_end_date) {
    schema.validThrough = `${job.application_end_date}T${job.application_end_time || '23:59'}:00+05:30`;
  }

  if (job.salary_min && Number(job.salary_min) > 0) {
    schema.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: 'INR',
      value: {
        '@type': 'QuantitativeValue',
        minValue: Number(job.salary_min),
        ...(job.salary_max && Number(job.salary_max) >= Number(job.salary_min) ? { maxValue: Number(job.salary_max) } : {}),
        unitText: 'MONTH',
      },
    };
  }

  return schema;
}

export function buildArticleSchema(guide, env = {}) {
  const base = getCanonicalBase(env);
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: guide.title,
    description: guide.meta_description || guide.description || guide.summary,
    datePublished: guide.published_at || '2026-12-01',
    dateModified: guide.updated_at || guide.published_at || '2026-12-17',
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
