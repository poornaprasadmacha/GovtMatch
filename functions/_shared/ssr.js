/**
 * GovtMatch — Edge Server-Side Rendering (SSR) HTML & Structured Data Templates
 * Renders complete, crawlable HTML before JS executes while preserving existing UI/UX.
 */

import { safeJson } from './jobMatcher.js';
import {
  ASSET_VERSION,
  BRANCH_LANDINGS,
  CATEGORY_LANDINGS,
  GUIDES_CATALOG,
  PRIORITY_ORGANISATIONS,
  QUALIFICATION_LANDINGS,
  SITE_NAME,
  STATE_LANDINGS,
  TOOLS_CATALOG,
  getCanonicalBase,
  getOrganisationLogoPath,
  slugify,
} from './seoCatalog.js';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildJobPostingSchema,
  buildOrganizationSchema,
  buildWebSiteSchema,
} from './structuredData.js';

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDisplayDate(iso) {
  if (!iso) return 'Not specified in notification';
  const clean = String(iso).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return String(iso);
  const [y, m, d] = clean.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[m - 1] || ''} ${y}`;
}

export function getOrgMonogram(name, abbr) {
  const src = String(abbr || name || 'GM').trim();
  if (abbr && src.length <= 5) return src.toUpperCase();
  const words = src.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0] + (words[2]?.[0] || '')).toUpperCase();
  return src.slice(0, 3).toUpperCase();
}

export function renderOrgLogoHtml(name, abbr, slug, size = 'md', explicitLogo = null) {
  const logoPath = explicitLogo || getOrganisationLogoPath(slug || abbr);
  const label = abbr || name || 'Organisation';
  if (logoPath) {
    const sizeCls = size === 'sm' ? ' org-logo-box--sm' : size === 'lg' ? ' org-logo-box--lg' : '';
    return `<div class="org-logo-box${sizeCls}"><img src="${escapeHtml(logoPath)}" alt="${escapeHtml(label)} logo" loading="lazy" decoding="async"></div>`;
  }
  const monogram = getOrgMonogram(name, abbr);
  const monoCls = size === 'lg' ? ' org-monogram--lg' : '';
  return `<div class="org-monogram${monoCls}" aria-hidden="true">${escapeHtml(monogram)}</div>`;
}

export function securityHeadersForHtml(extraHeaders = {}) {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com")',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self' https://*.clerk.accounts.dev https://clerk.govtmatch.ceeras.in https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://accounts.google.com https://checkout.razorpay.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://cdn.digialm.com https://ssc.digialm.com https://rrb.digialm.com https://img.clerk.com https://images.clerk.dev https://*.googleusercontent.com https://*.gstatic.com; connect-src 'self' https://*.clerk.accounts.dev https://clerk.govtmatch.ceeras.in https://api.clerk.com https://accounts.google.com https://*.googleapis.com https://api.razorpay.com https://lumberjack.razorpay.com; frame-src https://*.clerk.accounts.dev https://clerk.govtmatch.ceeras.in https://accounts.google.com https://api.razorpay.com https://checkout.razorpay.com; worker-src 'self' blob:; base-uri 'self'; form-action 'self';",
    ...extraHeaders,
  };
}

export function htmlResponse(html, status = 200, extraHeaders = {}) {
  return new Response(html, {
    status,
    headers: securityHeadersForHtml(extraHeaders),
  });
}

export function renderBreadcrumbs(items = []) {
  if (!items || items.length === 0) return '';
  return `<nav class="seo-breadcrumbs" aria-label="Breadcrumb">
    <ol>
      ${items
        .map((it, idx) =>
          idx === items.length - 1
            ? `<li aria-current="page">${escapeHtml(it.name)}</li>`
            : `<li><a href="${escapeHtml(it.url)}">${escapeHtml(it.name)}</a><span aria-hidden="true">/</span></li>`
        )
        .join('')}
    </ol>
  </nav>`;
}

export function renderStatusBadgeHtml(job) {
  const status = job.computed_application_status;
  if (status === 'CANCELLED') return '<span class="badge badge--error">Cancelled</span>';
  if (status === 'ARCHIVED') return '<span class="badge">Archived</span>';
  if (status === 'CLOSED') return '<span class="badge">Closed</span>';
  if (status === 'OPENING_SOON') return '<span class="badge badge--info">Opening Soon</span>';
  if (status === 'CLOSING_SOON') return '<span class="badge badge--warning">Closing Soon</span>';
  return '<span class="badge badge--teal">Open</span>';
}

export function renderJobCardHtml(job) {
  const salaryText = job.salary_min ? `&#8377;${Number(job.salary_min).toLocaleString('en-IN')}+` : escapeHtml(job.pay_level || '');
  const expText = job.experience_summary || 'Fresher eligible';
  const deadline = formatDisplayDate(job.application_end_date);
  const vacText = job.total_vacancies ? `${job.total_vacancies} posts` : '';
  const href = `/jobs/${encodeURIComponent(job.slug)}`;

  return `<article class="job-card" data-job-id="${escapeHtml(job.job_id)}" data-href="${escapeHtml(href)}">
    <div class="job-card__top">
      <div class="job-card__identity">
        ${renderOrgLogoHtml(job.organisation_name, job.organisation_abbr, job.organisation_slug, 'sm')}
        <span class="job-card__org">${escapeHtml(job.organisation_name || job.organisation_abbr || 'Government Organisation')}</span>
      </div>
      <div class="job-card__actions">
        ${renderStatusBadgeHtml(job)}
      </div>
    </div>
    <div class="job-card__title-row">
      <h3 class="job-card__title">
        <a href="${escapeHtml(href)}" class="job-card-link">${escapeHtml(job.job_title)}</a>
      </h3>
      <span style="color:var(--text-secondary);flex-shrink:0;" aria-hidden="true"><svg class="icon icon--sm"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg></span>
    </div>
    <div class="job-card__summary-line">
      <span class="job-card__summary-item"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-file"></use></svg> ${escapeHtml(job.qualification_summary || 'Check official notification')}</span>
      <span class="job-card__summary-item">&middot; ${escapeHtml(expText)}</span>
      ${vacText ? `<span class="job-card__summary-item">&middot; ${escapeHtml(vacText)}</span>` : ''}
      ${salaryText ? `<span class="job-card__summary-item">&middot; ${salaryText}</span>` : ''}
      <span class="job-card__summary-item" style="color:var(--navy);font-weight:500;"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-clock"></use></svg> ${escapeHtml(deadline)}</span>
    </div>
  </article>`;
}

export function renderEmptyStateHtml(title, description, ctaHref = '/jobs', ctaLabel = 'Browse All Jobs') {
  return `<div class="empty-state">
    <svg class="empty-state__icon" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-briefcase"></use></svg>
    <h3 class="empty-state__title">${escapeHtml(title)}</h3>
    ${description ? `<p class="empty-state__desc">${escapeHtml(description)}</p>` : ''}
    ${ctaHref ? `<a href="${escapeHtml(ctaHref)}" class="btn btn--secondary btn--sm" style="margin-top:10px;">${escapeHtml(ctaLabel)}</a>` : ''}
  </div>`;
}

function publicShellLogo() {
  return `<a class="brand-logo" href="/" aria-label="GovtMatch Home">
    <span class="brand-logo__shield" aria-hidden="true"><img src="/assets/images/shield.webp" alt="" width="37" height="42" class="brand-logo__shield-img" decoding="async"></span>
    <span class="brand-logo__text"><span class="brand-logo__name"><span class="brand-logo__govt">Govt</span><span class="brand-logo__match">Match</span></span>
    <span class="brand-logo__sub">by <span class="brand-logo__ceeras">CEERAS</span></span></span></a>`;
}

function publicShellHeader(path) {
  const icon = (id) => `<svg class="icon" aria-hidden="true"><use href="/assets/svg/icons.svg#${id}"></use></svg>`;
  const links = [['/', 'Home'], ['/jobs', 'Jobs'], ['/answer-key-calculator', 'Answer Key Calculator'], ['/updates', 'Updates'], ['/pricing', 'Premium']];
  return `<div class="container site-header__inner">${publicShellLogo()}
    <nav class="site-nav" aria-label="Primary Navigation">${links.map(([href, label]) =>
      `<a class="site-nav__link" href="${href}" ${path === href ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <div class="site-header__actions"><a href="/jobs" class="icon-btn" aria-label="Search jobs">${icon('icon-search')}</a>
    <a href="/answer-key-calculator" class="icon-btn" aria-label="Answer key calculator">${icon('icon-file')}</a>
    <a href="/updates" class="icon-btn" aria-label="Recruitment updates">${icon('icon-bell')}</a>
    <a href="/login" class="icon-btn mobile-only-flex" aria-label="Sign in">${icon('icon-user')}</a>
    <a href="/login" class="btn btn--primary btn--sm mobile-hidden-btn" style="margin-left:4px;">Sign In</a></div></div>`;
}

function publicShellFooter() {
  const groups = [
    ['Platform', [['/jobs', 'Government Jobs'], ['/updates', 'Updates'], ['/pricing', 'Premium (&#8377;49/yr)'], ['/help', 'Help']]],
    ['GovtMatch', [['/about', 'About'], ['/contact', 'Contact'], ['/disclaimer', 'Disclaimer'], ['/admin/login', 'Admin']]],
    ['Legal', [['/privacy', 'Privacy Policy'], ['/terms', 'Terms'], ['/refund', 'Refund Policy']]],
  ];
  return `<div class="site-footer__art" aria-hidden="true"><picture>
    <source media="(max-width: 767.98px)" srcset="/assets/images/footer-mobile-v2.webp" type="image/webp">
    <source media="(min-width: 768px)" srcset="/assets/images/footer-desktop-v2.webp" type="image/webp">
    <img src="/assets/images/footer-desktop-v2.webp" alt="" width="1920" height="597" loading="lazy" decoding="async" class="site-footer__img"></picture></div>
    <div class="site-footer__body"><div class="container"><div class="site-footer__grid">
    <div class="site-footer__brand">${publicShellLogo()}<p class="site-footer__tagline">Right Jobs. Right Eligibility.</p></div>
    ${groups.map(([title, links]) => `<div><div class="site-footer__heading">${title}</div><ul class="site-footer__list">${links.map(([href, label]) =>
      `<li><a href="${href}">${label}</a></li>`).join('')}</ul></div>`).join('')}</div>
    <div class="site-footer__bottom"><span>&copy; ${new Date().getFullYear()} GovtMatch. All rights reserved.</span><span>govtmatch.ceeras.in</span></div></div></div>`;
}

export function renderDocument({
  env,
  title,
  description,
  canonicalPath,
  ogTitle = '',
  ogDescription = '',
  ogImage = '',
  imageAlt = SITE_NAME,
  robots = 'index, follow',
  schemas = [],
  bodyHtml = '',
  bootPage = 'ssr',
  mainClass = '',
  extraPreloads = '',
  extraScript = '',
  hreflangs = [],
  assetVersion = ASSET_VERSION,
  scriptSrc = '',
  staticShell = false,
  deferFonts = false,
}) {
  const base = getCanonicalBase(env);
  const canonicalUrl = canonicalPath.startsWith('http') ? canonicalPath : `${base}${canonicalPath === '/' ? '/' : canonicalPath}`;
  const resolvedOgTitle = ogTitle || title;
  const resolvedOgDesc = ogDescription || description;
  const resolvedOgImg = ogImage || `${base}/assets/icons/icon-512.png`;
  const schemaTags = schemas
    .filter(Boolean)
    .map((s) => `<script type="application/ld+json">${JSON.stringify(s).replace(/</g, '\\u003c')}</script>`)
    .join('\n  ');
  const hreflangTags = hreflangs
    .map((h) => `<link rel="alternate" hreflang="${escapeHtml(h.lang)}" href="${escapeHtml(h.href)}">`)
    .join('\n  ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="${escapeHtml(robots)}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  ${hreflangTags}
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${escapeHtml(resolvedOgTitle)}">
  <meta property="og:description" content="${escapeHtml(resolvedOgDesc)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(resolvedOgImg)}">
  <meta property="og:image:alt" content="${escapeHtml(imageAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(resolvedOgTitle)}">
  <meta name="twitter:description" content="${escapeHtml(resolvedOgDesc)}">
  <meta name="twitter:image" content="${escapeHtml(resolvedOgImg)}">
  <meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}">
  <meta name="theme-color" content="#027F81">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="${SITE_NAME}">
  <link rel="manifest" href="/manifest.webmanifest?v=${ASSET_VERSION}">
  <link rel="icon" href="/favicon.ico?v=${ASSET_VERSION}" sizes="any">
  <link rel="icon" type="image/png" sizes="32x32" href="/assets/icons/favicon-32x32.png?v=${ASSET_VERSION}">
  <link rel="icon" type="image/png" sizes="16x16" href="/assets/icons/favicon-16x16.png?v=${ASSET_VERSION}">
  <link rel="apple-touch-icon" sizes="180x180" href="/assets/icons/apple-touch-icon.png?v=${ASSET_VERSION}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  ${deferFonts ? '<noscript><link href="https://fonts.googleapis.com/css2?family=Aboreto&amp;family=Inter:wght@400;500;600;700&amp;display=swap" rel="stylesheet"></noscript>' : '<link href="https://fonts.googleapis.com/css2?family=Aboreto&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">'}
  <link rel="stylesheet" href="/assets/css/app.min.css?v=${escapeHtml(assetVersion)}">
  ${extraPreloads}
  <link rel="modulepreload" href="${escapeHtml(scriptSrc || '/assets/js/boot.js?v=' + ASSET_VERSION)}">
  <link rel="modulepreload" href="/assets/js/components.js?v=${ASSET_VERSION}">
  ${schemaTags}
</head>
<body>
  <a href="#main-content" class="skip-link">Skip to main content</a>
  <header id="site-header"${staticShell ? ' class="site-header"' : ''}>${staticShell ? publicShellHeader(canonicalPath) : ''}</header>
  ${bodyHtml}
  <footer id="site-footer"${staticShell ? ' class="site-footer"' : ''}>${staticShell ? publicShellFooter() : ''}</footer>
  <script type="module" src="${escapeHtml(scriptSrc || '/assets/js/boot.js?v=' + assetVersion)}" data-page="${escapeHtml(bootPage)}"></script>
  ${extraScript}
</body>
</html>`;
}

export function renderHomeSsrPage({ jobs = [], stats = null, env = {} }) {
  const s = stats || {
    published_jobs: jobs.length,
    closing_soon: jobs.filter((j) => j.computed_application_status === 'CLOSING_SOON').length,
    central_jobs: jobs.filter((j) => j.recruitment_scope === 'CENTRAL').length,
    psu_jobs: jobs.filter((j) => j.recruitment_scope === 'PSU').length,
    state_jobs: jobs.filter((j) => j.recruitment_scope === 'STATE').length,
    updates_count: 0,
  };
  const latestJobs = jobs.slice(0, 4);
  const closingJobs = jobs.filter((j) => j.computed_application_status === 'CLOSING_SOON').slice(0, 4);
  const latestHtml =
    latestJobs.length > 0
      ? latestJobs.map(renderJobCardHtml).join('')
      : renderEmptyStateHtml(
          'No recruitment notifications published yet',
          'Published government recruitment notifications will appear here once added by administrators.',
          '/jobs',
          'Explore Jobs Directory'
        );

  const bodyHtml = `<main id="main-content" class="home-main">
    <section class="hero">
      <div class="container hero__grid">
        <div class="hero__left">
          <div class="hero__intro">
            <h1 class="hero__title">
              <span class="hero__copy-desktop">Government jobs matching your exact eligibility.</span>
              <span class="hero__copy-mobile">Find government jobs <span class="hero__highlight">you qualify for.</span></span>
            </h1>
            <p class="hero__subtitle" style="font-size:0.875rem;margin-bottom:12px;">
              <span class="hero__copy-desktop">Verified Central, State, and PSU notifications matched by age, education, category, and experience.</span>
              <span class="hero__copy-mobile">Matched to your age, education and experience.</span>
            </p>
          </div>
          <div class="hero__actions">
            <div class="hero__cta" style="margin-bottom:12px;">
              <a href="/login?intent=start" class="btn btn--primary">Find Eligible Jobs</a>
              <a href="/jobs" class="btn btn--secondary">Browse Jobs</a>
              <a href="/answer-key-calculator" class="btn btn--secondary">Check CBT Score</a>
            </div>
            <form id="hero-search-form" class="hero__search-bar" action="/jobs" method="get" role="search">
              <label for="hero-search-input" class="sr-only">Search jobs</label>
              <input id="hero-search-input" name="q" type="search" placeholder="Search jobs, qualifications...">
              <button type="submit" class="btn btn--navy btn--sm hero__search-submit" aria-label="Search jobs">
                <span class="hero__search-label">Search</span>
                <svg class="hero__search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>
              </button>
            </form>
            <div class="chip-bar" style="margin-top:10px;" aria-label="Quick Filters">
              <a href="/jobs/central-government" class="filter-chip">Central</a>
              <a href="/jobs/state-government" class="filter-chip">State</a>
              <a href="/jobs/psu" class="filter-chip">PSU</a>
              <a href="/jobs/freshers" class="filter-chip">Freshers</a>
              <a href="/jobs/cbt-only" class="filter-chip">CBT Only</a>
            </div>
          </div>
        </div>

        <div class="hero__media">
          <picture>
            <source media="(max-width: 767.98px)" srcset="/assets/images/hero-mobile.webp" type="image/webp">
            <source media="(max-width: 767.98px)" srcset="/assets/images/hero-mobile.png" type="image/png">
            <source media="(min-width: 768px)" srcset="/assets/images/eligibility-illustration.webp" type="image/webp">
            <img
              src="/assets/images/eligibility-illustration.png?v=20261216c"
              alt="Government job aspirant with verified eligibility checklist"
              width="390"
              height="460"
              fetchpriority="high"
              decoding="async"
              class="hero__illustration"
            >
          </picture>
        </div>
      </div>
    </section>

    <section class="section section--stats">
      <div class="container">
        <div id="home-stats-grid" class="stats-strip">
          <div class="stats-strip__cell"><div class="stats-strip__label"><span class="stats-label--desktop">Published Jobs</span><span class="stats-label--mobile">Active Jobs</span></div><div class="stats-strip__value">${escapeHtml(s.published_jobs || 0)}</div><div class="stats-strip__sub">Active official notifications</div></div>
          <div class="stats-strip__cell"><div class="stats-strip__label"><span class="stats-label--desktop">Closing Within 7 Days</span><span class="stats-label--mobile">Closing Soon</span></div><div class="stats-strip__value">${escapeHtml(s.closing_soon || 0)}</div><div class="stats-strip__sub">Verify deadlines in official PDFs</div></div>
          <div class="stats-strip__cell"><div class="stats-strip__label"><span class="stats-label--desktop">Central &amp; PSU Posts</span><span class="stats-label--mobile">Central &amp; PSU</span></div><div class="stats-strip__value">${escapeHtml((s.central_jobs || 0) + (s.psu_jobs || 0))}</div><div class="stats-strip__sub">All-India opportunities</div></div>
          <div class="stats-strip__cell"><div class="stats-strip__label"><span class="stats-label--desktop">State &amp; Updates</span><span class="stats-label--mobile">State Jobs</span></div><div class="stats-strip__value">${escapeHtml(s.state_jobs || 0)}</div><div class="stats-strip__sub">${escapeHtml(s.updates_count || 0)} recruitment updates</div></div>
        </div>
      </div>
    </section>

    <section class="section section--alt">
      <div class="container">
        <div class="section__head">
          <h2 class="section__title">Latest Jobs</h2>
          <a href="/jobs/latest" class="btn btn--ghost btn--sm">View All</a>
        </div>
        <div id="home-latest-jobs" class="grid-2">${latestHtml}</div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section__head">
          <h2 class="section__title">Categories</h2>
        </div>
        <div class="grid-3">
          <a href="/jobs/central-government" class="sector-row">
            <div class="sector-row__left">
              <span class="sector-row__icon"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-building"></use></svg></span>
              <div><div class="sector-row__title">Central Govt</div><div class="sector-row__desc">UPSC, SSC, Ministries</div></div>
            </div>
            <svg class="icon icon--sm" style="color:var(--text-secondary);" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
          </a>
          <a href="/jobs/state-government" class="sector-row">
            <div class="sector-row__left">
              <span class="sector-row__icon"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-shield"></use></svg></span>
              <div><div class="sector-row__title">State Govt</div><div class="sector-row__desc">State PSCs &amp; Depts</div></div>
            </div>
            <svg class="icon icon--sm" style="color:var(--text-secondary);" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
          </a>
          <a href="/jobs/psu" class="sector-row">
            <div class="sector-row__left">
              <span class="sector-row__icon"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-briefcase"></use></svg></span>
              <div><div class="sector-row__title">PSU</div><div class="sector-row__desc">Maharatna &amp; Navratna</div></div>
            </div>
            <svg class="icon icon--sm" style="color:var(--text-secondary);" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
          </a>
          <a href="/jobs/freshers" class="sector-row">
            <div class="sector-row__left">
              <span class="sector-row__icon"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-check-circle"></use></svg></span>
              <div><div class="sector-row__title">Freshers</div><div class="sector-row__desc">Zero experience required</div></div>
            </div>
            <svg class="icon icon--sm" style="color:var(--text-secondary);" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
          </a>
          <a href="/jobs/qualification/diploma" class="sector-row">
            <div class="sector-row__left">
              <span class="sector-row__icon"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-sliders"></use></svg></span>
              <div><div class="sector-row__title">Diploma &amp; ITI</div><div class="sector-row__desc">JE &amp; Technician</div></div>
            </div>
            <svg class="icon icon--sm" style="color:var(--text-secondary);" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
          </a>
          <a href="/jobs/qualification/btech" class="sector-row">
            <div class="sector-row__left">
              <span class="sector-row__icon"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-briefcase"></use></svg></span>
              <div><div class="sector-row__title">Engineering</div><div class="sector-row__desc">B.E., B.Tech, M.Sc.</div></div>
            </div>
            <svg class="icon icon--sm" style="color:var(--text-secondary);" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
          </a>
        </div>
      </div>
    </section>

    <section class="section section--alt">
      <div class="container">
        <div class="section__head">
          <h2 class="section__title">Explore</h2>
          <a href="/tools" class="btn btn--ghost btn--sm">All Tools</a>
        </div>
        <div class="chip-bar" style="flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <a href="/jobs/qualification/10th-pass" class="filter-chip">10th Pass</a>
          <a href="/jobs/qualification/12th-pass" class="filter-chip">12th Pass</a>
          <a href="/jobs/qualification/iti" class="filter-chip">ITI</a>
          <a href="/jobs/qualification/diploma" class="filter-chip">Diploma</a>
          <a href="/jobs/qualification/btech" class="filter-chip">B.Tech</a>
          <a href="/jobs/qualification/any-degree" class="filter-chip">Any Degree</a>
          <a href="/jobs/branch/computer-science" class="filter-chip">CSE &amp; IT</a>
          <a href="/jobs/without-interview" class="filter-chip">No Interview</a>
          <a href="/jobs/without-gate" class="filter-chip">No GATE</a>
          <a href="/organisations" class="filter-chip">Organisations</a>
        </div>
        <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
          <a href="/tools/eligibility-checker" class="filter-chip">Eligibility Checker</a>
          <a href="/tools/age-calculator" class="filter-chip">Age Calculator</a>
          <a href="/tools/cutoff-age-calculator" class="filter-chip">Cut-off Age</a>
          <a href="/tools/salary-calculator" class="filter-chip">Salary Calculator</a>
          <a href="/tools/negative-marking-calculator" class="filter-chip">Negative Marking</a>
          <a href="/answer-key-calculator" class="filter-chip">Answer Key Calculator</a>
          <a href="/guides" class="filter-chip">Guides</a>
        </div>
      </div>
    </section>

    <section id="home-closing-section" class="section section--alt"${closingJobs.length === 0 ? ' hidden' : ''}>
      <div class="container">
        <div class="section__head">
          <h2 class="section__title">Closing Soon</h2>
          <a href="/jobs/closing-soon" class="btn btn--ghost btn--sm">View All</a>
        </div>
        <div id="home-closing-jobs" class="grid-2">${closingJobs.map(renderJobCardHtml).join('')}</div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="home-premium-banner">
          <div>
            <strong class="home-premium-banner__title">GovtMatch Premium &middot; &#8377;49/year</strong>
            <div class="home-premium-banner__desc">Detailed eligibility breakdowns, email job alerts, and deadline reminders.</div>
          </div>
          <a href="/pricing" class="btn btn--white btn--sm home-premium-banner__cta">Upgrade for &#8377;49</a>
        </div>
      </div>
    </section>

    <section class="section section--alt">
      <div class="container">
        <div class="section__head">
          <h2 class="section__title">FAQ</h2>
        </div>
        <details class="accordion">
          <summary>How is eligibility calculated? <svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg></summary>
          <div class="accordion__body">GovtMatch evaluates your exact age on each notification's cut-off date, education rules, specialisations, and category relaxations without guessing.</div>
        </details>
        <details class="accordion">
          <summary>What does &#8377;49/year cover? <svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg></summary>
          <div class="accordion__body">Platform access to rule-by-rule eligibility checks, email alerts, deadline reminders, and application tracking for one year (manual renewal).</div>
        </details>
        <details class="accordion">
          <summary>Is GovtMatch affiliated with any government agency? <svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg></summary>
          <div class="accordion__body">No. GovtMatch is an independent discovery service linking directly to official recruitment notifications.</div>
        </details>
      </div>
    </section>
  </main>`;

  const extraPreloads = `<link rel="preload" as="image" type="image/webp" href="/assets/images/eligibility-illustration.webp?v=20261216c" media="(min-width: 768px)">
  <link rel="preload" as="image" type="image/webp" href="/assets/images/hero-mobile.webp?v=20261216c" media="(max-width: 767.98px)">`;

  return renderDocument({
    env,
    title: 'GovtMatch | Government Jobs Matching Your Eligibility',
    description: 'GovtMatch matches Indian government jobs across Central, State, and PSU notifications to your exact age, education, category, and experience.',
    canonicalPath: '/',
    schemas: [buildOrganizationSchema(env), buildWebSiteSchema(env)],
    bodyHtml,
    bootPage: 'home',
    extraPreloads,
  });
}

export function renderJobsDirectorySsrPage({
  env = {},
  jobs = [],
  title,
  h1,
  description,
  canonicalPath,
  breadcrumbs = [],
  introHtml = '',
  emptyTitle = 'No matching recruitment notifications found',
  emptyDesc = 'Active verified notifications will appear here once published.',
  relatedLinksHtml = '',
  indexable = true,
  hasSearchQuery = false,
}) {
  const robots = indexable && !hasSearchQuery ? 'index, follow' : 'noindex, follow';
  const cardsHtml =
    jobs.length > 0
      ? `<div class="jobs-cards-stack">${jobs.map(renderJobCardHtml).join('')}</div>`
      : renderEmptyStateHtml(emptyTitle, emptyDesc, '/jobs', 'View All Jobs');

  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:28px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <h1 style="font-size:1.25rem;font-weight:700;color:var(--navy);margin-bottom:10px;">${escapeHtml(h1)}</h1>
    ${introHtml}

    <div class="chip-bar" style="margin-bottom:14px;">
      <a href="/jobs" class="filter-chip${canonicalPath === '/jobs' ? ' is-active' : ''}">All</a>
      <a href="/jobs/latest" class="filter-chip${canonicalPath === '/jobs/latest' ? ' is-active' : ''}">Latest</a>
      <a href="/jobs/central-government" class="filter-chip${canonicalPath === '/jobs/central-government' ? ' is-active' : ''}">Central</a>
      <a href="/jobs/state-government" class="filter-chip${canonicalPath === '/jobs/state-government' ? ' is-active' : ''}">State</a>
      <a href="/jobs/psu" class="filter-chip${canonicalPath === '/jobs/psu' ? ' is-active' : ''}">PSU</a>
      <a href="/jobs/freshers" class="filter-chip${canonicalPath === '/jobs/freshers' ? ' is-active' : ''}">Freshers</a>
      <a href="/jobs/without-interview" class="filter-chip${canonicalPath === '/jobs/without-interview' ? ' is-active' : ''}">No Interview</a>
      <a href="/jobs/cbt-only" class="filter-chip${canonicalPath === '/jobs/cbt-only' ? ' is-active' : ''}">CBT Only</a>
      <a href="/jobs/closing-soon" class="filter-chip${canonicalPath === '/jobs/closing-soon' ? ' is-active' : ''}">Closing Soon</a>
    </div>

    <div style="font-size:0.8125rem;color:var(--text-secondary);margin-bottom:10px;">
      Showing <strong>${jobs.length}</strong> verified ${jobs.length === 1 ? 'notification' : 'notifications'}
    </div>

    ${cardsHtml}

    ${relatedLinksHtml ? `<section class="card" style="margin-top:20px;padding:16px;">${relatedLinksHtml}</section>` : ''}
  </main>`;

  return renderDocument({
    env,
    title,
    description,
    canonicalPath,
    robots,
    schemas: breadcrumbs.length ? [buildBreadcrumbSchema(breadcrumbs, env)] : [],
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderJobsInteractiveSsrPage({
  env = {},
  jobs = [],
  title,
  h1,
  description,
  breadcrumbs = [],
  relatedLinksHtml = '',
  indexable = true,
  hasSearchQuery = false,
}) {
  const robots = indexable && !hasSearchQuery ? 'index, follow' : 'noindex, follow';
  const cardsHtml =
    jobs.length > 0
      ? jobs.slice(0, 12).map(renderJobCardHtml).join('')
      : renderEmptyStateHtml(
          'No recruitment notifications published yet',
          'Published Central, State, and PSU notifications will appear here.',
          '/',
          'Back to Home'
        );

  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:28px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <h1 style="font-size:1.25rem;font-weight:700;color:var(--navy);margin-bottom:8px;">${escapeHtml(h1)}</h1>

    <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
      <form id="mobile-search-bar" style="flex:1;display:flex;gap:6px;" action="/jobs" method="get" role="search">
        <label for="mobile-search-input" class="sr-only">Search jobs</label>
        <input id="mobile-search-input" name="q" type="search" class="form-control" placeholder="Search jobs, qualifications...">
      </form>
      <button type="button" id="toggle-filters-btn" class="btn btn--secondary btn--sm desktop-hidden-btn" aria-haspopup="dialog" aria-controls="filter-sheet-backdrop" aria-expanded="false">
        <svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-sliders"></use></svg>
        <span id="filter-btn-label">Filters</span>
      </button>
    </div>

    <div id="quick-chips-bar" class="chip-bar" style="margin-bottom:8px;" role="group" aria-label="Quick Job Filters">
      <button type="button" class="filter-chip is-active" data-quick="all">All</button>
      <button type="button" class="filter-chip" data-quick="eligible">Eligible</button>
      <button type="button" class="filter-chip" data-quick="central">Central</button>
      <button type="button" class="filter-chip" data-quick="state">State</button>
      <button type="button" class="filter-chip" data-quick="psu">PSU</button>
      <button type="button" class="filter-chip" data-quick="fresher">Freshers</button>
      <button type="button" class="filter-chip" data-quick="cbt_only">CBT Only</button>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
      <p id="jobs-count" style="font-size:0.75rem;color:var(--text-secondary);">${jobs.length} verified ${jobs.length === 1 ? 'notification' : 'notifications'}</p>
      <div id="active-filters-bar" class="chip-bar" hidden></div>
    </div>

    <div class="jobs-layout${jobs.length === 0 ? ' jobs-layout--empty' : ''}">
      <aside id="filter-panel" class="filter-panel">
        <form id="jobs-filter-form">
          <div class="form-group">
            <label class="form-label" for="f-q">Keyword</label>
            <input id="f-q" name="q" type="search" class="form-control" placeholder="Title, org, branch">
          </div>
          <div class="form-group">
            <label class="form-label" for="filter-qualification">Qualification</label>
            <select id="filter-qualification" name="qualification" class="form-control"><option value="">All</option></select>
          </div>
          <div class="form-group">
            <label class="form-label" for="filter-specialisation">Specialisation</label>
            <select id="filter-specialisation" name="specialisation" class="form-control"><option value="">All</option></select>
          </div>
          <div class="form-group">
            <label class="form-label" for="f-scope">Recruitment Type</label>
            <select id="f-scope" name="scope" class="form-control">
              <option value="">All</option>
              <option value="CENTRAL">Central</option>
              <option value="STATE">State</option>
              <option value="PSU">PSU</option>
              <option value="AUTONOMOUS">Autonomous</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="filter-category">Sector</label>
            <select id="filter-category" name="category" class="form-control"><option value="">All</option></select>
          </div>
          <div class="form-group">
            <label class="form-label" for="filter-state">State / Location</label>
            <select id="filter-state" name="state" class="form-control"><option value="">All India</option></select>
          </div>
          <div class="form-group">
            <label class="form-label" for="f-age">Your Age</label>
            <input id="f-age" name="age" type="number" min="14" max="70" class="form-control" placeholder="e.g. 25">
          </div>
          <div class="form-group">
            <label class="form-label" for="f-emp">Employment Type</label>
            <select id="f-emp" name="employment_type" class="form-control">
              <option value="">All</option>
              <option>Permanent</option>
              <option>Contractual</option>
              <option>Apprenticeship</option>
              <option>Trainee</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="f-status">Application Status</label>
            <select id="f-status" name="status" class="form-control">
              <option value="">All</option>
              <option value="OPEN">Open</option>
              <option value="CLOSING_SOON">Closing Soon</option>
              <option value="OPENING_SOON">Opening Soon</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="f-salary">Minimum Pay (&#8377;)</label>
            <input id="f-salary" name="min_salary" type="number" min="0" step="5000" class="form-control" placeholder="e.g. 35000">
          </div>
          <div class="form-group">
            <label class="form-label" for="f-sort">Sort</label>
            <select id="f-sort" name="sort" class="form-control">
              <option value="latest">Latest</option>
              <option value="closing_soon">Closing Soon</option>
              <option value="highest_salary">Highest Pay</option>
              <option value="org">Organisation</option>
            </select>
          </div>
          <div class="form-group">
            <label class="checkbox-label"><input type="checkbox" name="eligible_only" value="true"> Eligible only</label>
            <label class="checkbox-label"><input type="checkbox" name="fresher" value="true"> Fresher only</label>
            <label class="checkbox-label"><input type="checkbox" name="cbt_only" value="true"> CBT only</label>
            <label class="checkbox-label"><input type="checkbox" name="no_interview" value="true"> No interview</label>
            <label class="checkbox-label"><input type="checkbox" name="gate_required" value="true"> GATE required</label>
          </div>
          <button type="button" id="reset-filters-btn" class="btn btn--secondary btn--sm btn--block">Reset</button>
        </form>
      </aside>

      <section>
        <div id="jobs-list" style="display:flex;flex-direction:column;gap:10px;">${cardsHtml}</div>
        <div id="jobs-pagination" class="pagination"></div>
      </section>

      <aside id="job-preview-pane" class="job-preview-pane" aria-label="Selected Job Quick Preview"${jobs.length === 0 ? ' hidden' : ''}>
        <p style="color:var(--text-secondary);font-size:0.875rem;">Select a job post to preview details.</p>
      </aside>
    </div>

    ${relatedLinksHtml ? `<section class="card" style="margin-top:20px;padding:16px;">${relatedLinksHtml}</section>` : ''}
  </main>
  <div id="filter-sheet-backdrop" class="filter-sheet-backdrop" hidden>
    <div class="filter-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="filter-sheet__head">
        <strong id="sheet-title" style="font-size:0.9375rem;color:var(--navy);">Filter Jobs</strong>
        <button type="button" id="close-sheet-btn" class="icon-btn" aria-label="Close filters">&times;</button>
      </div>
      <div id="filter-sheet-body" class="filter-sheet__body"></div>
      <div class="filter-sheet__foot">
        <button type="button" id="sheet-reset-btn" class="btn btn--secondary">Reset</button>
        <button type="button" id="sheet-apply-btn" class="btn btn--primary">Show matching jobs</button>
      </div>
    </div>
  </div>`;

  return renderDocument({
    env,
    title,
    description,
    canonicalPath: '/jobs',
    robots,
    schemas: breadcrumbs.length ? [buildBreadcrumbSchema(breadcrumbs, env)] : [],
    bodyHtml,
    bootPage: 'jobs',
  });
}

export function renderJobDetailSsrPage({ job, relatedJobs = [], relatedUpdates = [], env = {} }) {
  const base = getCanonicalBase(env);
  const orgName = job.organisation_name || job.organisation_abbr || 'Government Organisation';
  const isClosedOrCancelled = ['CLOSED', 'CANCELLED', 'ARCHIVED'].includes(job.computed_application_status);
  const yearMatch = /\b(202[4-9]|203[0-5])\b/.exec(`${job.job_title} ${job.application_start_date || ''}`);
  const yr = yearMatch ? ` ${yearMatch[1]}` : '';

  const pageTitle = job.seo_title || `${orgName} ${job.job_title}${yr ? '' : ' Recruitment'} | Eligibility & Apply Online | GovtMatch`;
  const pageDesc =
    job.meta_description ||
    `Check ${orgName} ${job.job_title} eligibility, qualification (${job.qualification_summary || 'check official PDF'}), age limit, vacancies, selection process, and last date to apply.`;

  const canonicalPath = `/jobs/${job.slug}`;
  const breadcrumbs = [
    { name: 'Home', url: '/' },
    { name: 'Jobs', url: '/jobs' },
    ...(job.organisation_slug ? [{ name: job.organisation_abbr || orgName, url: `/organisations/${job.organisation_slug}` }] : []),
    { name: job.job_title, url: canonicalPath },
  ];

  const selProc = safeJson(job.selection_process_json, []);
  const fees = safeJson(job.application_fee_json, {});
  const locations = Array.isArray(job.locations_list) ? job.locations_list : ['All India'];
  const relaxations = Array.isArray(job.age_relaxations) ? job.age_relaxations : [];
  const salaryText = job.salary_min
    ? `₹${Number(job.salary_min).toLocaleString('en-IN')}${job.salary_max ? ' – ₹' + Number(job.salary_max).toLocaleString('en-IN') : '+'} (${job.salary_type || 'Pay Scale'})`
    : job.pay_level || 'As per official notification';

  const jobPostingSchema = buildJobPostingSchema(job, env);
  const schemas = [buildBreadcrumbSchema(breadcrumbs, env), ...(jobPostingSchema ? [jobPostingSchema] : [])];

  // Build helpful internal links to org, related qualifications, branches, categories, tools
  const internalQualLinks = Object.values(QUALIFICATION_LANDINGS)
    .filter((q) => q.matchTerms.some((t) => String(job.qualification_summary || '').toLowerCase().includes(t)))
    .slice(0, 4);
  const internalBranchLinks = Object.values(BRANCH_LANDINGS)
    .filter((b) => b.matchTerms.some((t) => `${job.qualification_summary || ''} ${job.department || ''}`.toLowerCase().includes(t)))
    .slice(0, 3);
  const internalStateLinks = Object.values(STATE_LANDINGS)
    .filter((s) => locations.some((l) => String(l).toLowerCase().includes(s.name.toLowerCase())))
    .slice(0, 3);

  const bodyHtml = `<main id="main-content" class="container" style="padding-top:16px;padding-bottom:84px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <article class="card" style="padding:16px;margin-bottom:16px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
        <div class="org-header-identity">
          ${renderOrgLogoHtml(orgName, job.organisation_abbr, job.organisation_slug, 'md')}
          <div>
            <div style="font-size:0.8125rem;color:var(--primary-dark);font-weight:600;">
              <a href="/organisations/${escapeHtml(job.organisation_slug)}" style="color:inherit;">${escapeHtml(orgName)}</a>
              ${job.advertisement_number ? ` &middot; Advt: ${escapeHtml(job.advertisement_number)}` : ''}
            </div>
            <h1 style="font-size:1.3rem;font-weight:700;color:var(--navy);margin:4px 0;">${escapeHtml(job.job_title)}</h1>
            <div style="font-size:0.8125rem;color:var(--text-secondary);">
              ${escapeHtml(job.recruitment_category || job.recruitment_scope)} &middot; ${escapeHtml(job.employment_type)} &middot; ${escapeHtml(locations.join(', '))}
            </div>
          </div>
        </div>
        <div>${renderStatusBadgeHtml(job)}</div>
      </div>

      ${isClosedOrCancelled ? `<div class="alert alert--warning" style="margin-bottom:14px;">Applications for this recruitment are currently <strong>${escapeHtml(job.computed_application_status.toLowerCase())}</strong>. Historical eligibility reference is preserved below.</div>` : ''}

      <div class="compact-2col-grid" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:8px;padding:12px;margin-bottom:14px;">
        <div><div style="font-size:0.75rem;color:var(--text-secondary);">Vacancies</div><div style="font-weight:600;color:var(--navy);">${escapeHtml(job.total_vacancies || 'See notification')}</div></div>
        <div><div style="font-size:0.75rem;color:var(--text-secondary);">Essential Qualification</div><div style="font-weight:600;color:var(--navy);">${escapeHtml(job.qualification_summary || 'Check official PDF')}</div></div>
        <div><div style="font-size:0.75rem;color:var(--text-secondary);">Age Limit</div><div style="font-weight:600;color:var(--navy);">${escapeHtml(job.minimum_age || 18)} – ${escapeHtml(job.maximum_age || 'Check PDF')} yrs</div></div>
        <div><div style="font-size:0.75rem;color:var(--text-secondary);">Experience</div><div style="font-weight:600;color:var(--navy);">${escapeHtml(job.experience_summary || 'Fresher eligible')}</div></div>
        <div><div style="font-size:0.75rem;color:var(--text-secondary);">Salary / Pay Level</div><div style="font-weight:600;color:var(--navy);">${escapeHtml(salaryText)}</div></div>
        <div><div style="font-size:0.75rem;color:var(--text-secondary);">Last Date</div><div style="font-weight:600;color:var(--navy);">${escapeHtml(formatDisplayDate(job.application_end_date))}</div></div>
      </div>

      <div id="ssr-job-eligibility-box" data-job-id="${escapeHtml(job.job_id)}" style="margin-bottom:14px;">
        <div class="card" style="padding:12px;background:var(--gradient-soft);border-color:var(--border-teal);">
          <strong style="color:var(--navy);font-size:0.875rem;">Check Eligibility</strong>
          <p style="font-size:0.8125rem;color:var(--text-secondary);margin:4px 0 8px;">Compare your age, category, qualification, and branch against this notice.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a href="/login?redirect=${encodeURIComponent(canonicalPath)}" class="btn btn--primary btn--sm">Check My Eligibility</a>
            <a href="/tools/cutoff-age-calculator${job.age_cutoff_date ? '?cutoff=' + encodeURIComponent(job.age_cutoff_date) : ''}" class="btn btn--secondary btn--sm">Cut-off Age</a>
          </div>
        </div>
      </div>

      <div style="display:grid;gap:12px;">
        <details class="accordion" open>
          <summary>Educational Qualification &amp; Experience</summary>
          <div class="accordion__body">
            <p><strong>Qualification Summary:</strong> ${escapeHtml(job.qualification_summary || 'Refer to official notification PDF.')}</p>
            <p><strong>Experience Requirement:</strong> ${escapeHtml(job.experience_summary || 'Fresher eligible')}</p>
            ${job.additional_conditions ? `<p><strong>Additional Conditions:</strong> ${escapeHtml(job.additional_conditions)}</p>` : ''}
          </div>
        </details>

        <details class="accordion" open>
          <summary>Age Limit &amp; Category Relaxations</summary>
          <div class="accordion__body">
            <p><strong>Baseline Age Limit:</strong> ${escapeHtml(job.minimum_age || 18)} to ${escapeHtml(job.maximum_age || '-')} years${job.age_cutoff_date ? ` (Cut-off date: ${escapeHtml(formatDisplayDate(job.age_cutoff_date))})` : ''}.</p>
            ${
              relaxations.length > 0
                ? `<ul style="margin:6px 0 0 18px;">${relaxations
                    .map((r) => `<li><strong>${escapeHtml(r.applicable_category)}:</strong> +${escapeHtml(r.relaxation_years)} years${r.maximum_relaxed_age ? ` (max ${escapeHtml(r.maximum_relaxed_age)} yrs)` : ''}</li>`)
                    .join('')}</ul>`
                : '<p>Refer to the official notification PDF for applicable category-specific age relaxations.</p>'
            }
          </div>
        </details>

        <details class="accordion">
          <summary>Important Dates, Fees &amp; Selection Process</summary>
          <div class="accordion__body">
            <p><strong>Application Start:</strong> ${escapeHtml(formatDisplayDate(job.application_start_date))}</p>
            <p><strong>Application Closing:</strong> ${escapeHtml(formatDisplayDate(job.application_end_date))}${job.application_end_time ? ` (${escapeHtml(job.application_end_time)} IST)` : ''}</p>
            <p><strong>Selection Stages:</strong> ${escapeHtml(Array.isArray(selProc) && selProc.length ? selProc.join(', ') : 'Refer to official notification')}</p>
            ${Object.keys(fees).length ? `<p><strong>Application Fee:</strong> ${escapeHtml(Object.entries(fees).map(([k, v]) => `${k}: ₹${v}`).join(' · '))}</p>` : ''}
          </div>
        </details>

        <details class="accordion" open>
          <summary>Official Source &amp; Verification Record</summary>
          <div class="accordion__body">
            <p><strong>Recruiting Organisation:</strong> ${escapeHtml(orgName)}</p>
            <p><strong>Last Source Verification:</strong> ${escapeHtml(formatDisplayDate(job.source_verified_at || job.updated_at))}</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
              ${job.notification_pdf_url ? `<a href="${escapeHtml(job.notification_pdf_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Official Notification PDF</a>` : ''}
              ${job.official_source_url ? `<a href="${escapeHtml(job.official_source_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Official Recruitment Notice</a>` : ''}
              ${!isClosedOrCancelled && job.application_url ? `<a href="${escapeHtml(job.application_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm" data-track="apply-click" data-job-id="${escapeHtml(job.job_id)}">Apply on Official Portal</a>` : ''}
              <a href="/contact?job_id=${encodeURIComponent(job.job_id)}" class="btn btn--ghost btn--sm">Report Incorrect Information</a>
            </div>
          </div>
        </details>
      </div>
    </article>

    ${
      relatedUpdates.length > 0
        ? `<section class="card" style="padding:16px;margin-bottom:16px;"><h2 style="font-size:1rem;margin-bottom:10px;">Official Updates &amp; Corrigendums</h2><ul style="list-style:none;padding:0;display:grid;gap:8px;">${relatedUpdates
            .map((u) => `<li><strong>${escapeHtml(u.update_type)}:</strong> <a href="/updates/${escapeHtml(u.slug || u.update_id)}">${escapeHtml(u.update_title)}</a> <span style="font-size:0.75rem;color:var(--text-secondary);">(${escapeHtml(formatDisplayDate(u.effective_date || u.published_at))})</span></li>`)
            .join('')}</ul></section>`
        : ''
    }

    ${
      relatedJobs.length > 0
        ? `<section style="margin-bottom:16px;"><h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:10px;">Similar Active Opportunities</h2><div class="grid-2">${relatedJobs.map(renderJobCardHtml).join('')}</div></section>`
        : ''
    }

    <section class="card" style="padding:14px;">
      <h2 style="font-size:0.95rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Explore Related Recruitments</h2>
      <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
        <a href="/organisations/${escapeHtml(job.organisation_slug)}" class="filter-chip">More from ${escapeHtml(job.organisation_abbr || orgName)}</a>
        ${job.recruitment_scope === 'PSU' ? '<a href="/jobs/psu" class="filter-chip">PSU Jobs</a>' : job.recruitment_scope === 'STATE' ? '<a href="/jobs/state-government" class="filter-chip">State Govt Jobs</a>' : '<a href="/jobs/central-government" class="filter-chip">Central Govt Jobs</a>'}
        ${internalQualLinks.map((q) => `<a href="/jobs/qualification/${escapeHtml(q.slug)}" class="filter-chip">${escapeHtml(q.label)} Jobs</a>`).join('')}
        ${internalBranchLinks.map((b) => `<a href="/jobs/branch/${escapeHtml(b.slug)}" class="filter-chip">${escapeHtml(b.label)}</a>`).join('')}
        ${internalStateLinks.map((s) => `<a href="/jobs/state/${escapeHtml(s.slug)}" class="filter-chip">${escapeHtml(s.name)} Jobs</a>`).join('')}
        <a href="/tools/eligibility-checker" class="filter-chip">Eligibility Checker</a>
        ${/CBT|computer-based|written examination/i.test(String(job.selection_process_json || '') + ' ' + String(job.recruitment_category || '')) ? '<a href="/answer-key-calculator" class="filter-chip">CBT Answer Key Calculator</a>' : ''}
      </div>
    </section>

    <div class="sticky-bottom-actions">
      ${job.notification_pdf_url ? `<a href="${escapeHtml(job.notification_pdf_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary">Official PDF</a>` : '<a href="/jobs" class="btn btn--secondary">Browse Jobs</a>'}
      ${
        !isClosedOrCancelled && job.application_url
          ? `<a href="${escapeHtml(job.application_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--primary" data-track="apply-click" data-job-id="${escapeHtml(job.job_id)}">Apply Online</a>`
          : `<span class="btn btn--secondary" aria-disabled="true">${isClosedOrCancelled ? 'Applications Closed' : 'See Official Site'}</span>`
      }
    </div>
  </main>`;

  return renderDocument({
    env,
    title: pageTitle,
    description: pageDesc,
    canonicalPath,
    ogTitle: job.og_title || pageTitle,
    ogDescription: job.og_description || pageDesc,
    ogImage: job.og_image_url || `${base}/assets/icons/icon-512.png`,
    robots: job.indexable === false ? 'noindex, follow' : 'index, follow',
    schemas,
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderOrganisationSsrPage({ org, activeJobs = [], closedJobs = [], updates = [], env = {} }) {
  const name = org.organisation_name || org.name || org.abbr;
  const abbr = org.abbreviation || org.abbr || '';
  const slug = org.slug || slugify(abbr || name);
  const title = org.seo_title || `${abbr ? abbr + ' Recruitment 2027' : name + ' Recruitment'} | GovtMatch`;
  const description =
    org.meta_description ||
    `View verified ${name}${abbr ? ` (${abbr})` : ''} recruitment notifications, eligibility criteria, application deadlines, and official careers portal.`;
  const canonicalPath = `/organisations/${slug}`;
  const breadcrumbs = [
    { name: 'Home', url: '/' },
    { name: 'Organisations', url: '/organisations' },
    { name: abbr || name, url: canonicalPath },
  ];

  const hasContent = activeJobs.length > 0 || closedJobs.length > 0 || PRIORITY_ORGANISATIONS.some((p) => p.slug === slug);

  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:32px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <section class="card" style="padding:14px;margin-bottom:16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div class="org-header-identity">
          ${renderOrgLogoHtml(name, abbr, slug, 'lg', org.logo)}
          <div>
            <h1 style="font-size:1.25rem;font-weight:700;color:var(--navy);line-height:1.25;">${escapeHtml(abbr || name)}</h1>
            ${abbr && abbr !== name ? `<div style="font-size:0.8125rem;color:var(--text-secondary);margin-top:2px;">${escapeHtml(name)}</div>` : ''}
            <div style="font-size:0.75rem;font-weight:600;color:var(--primary-dark);margin-top:2px;">${escapeHtml(org.recruitment_category || org.category || 'Government Recruitment')}</div>
          </div>
        </div>
        ${org.official_website || org.website ? `<a href="${escapeHtml(org.official_website || org.website)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Official Website</a>` : ''}
      </div>
      ${org.overview ? `<p style="font-size:0.8125rem;color:var(--text-secondary);margin-top:10px;">${escapeHtml(org.overview)}</p>` : ''}
    </section>

    <section style="margin-bottom:18px;">
      <h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:10px;">Active Notifications${activeJobs.length > 0 ? ` (${activeJobs.length})` : ''}</h2>
      ${
        activeJobs.length > 0
          ? `<div class="grid-2">${activeJobs.map(renderJobCardHtml).join('')}</div>`
          : renderEmptyStateHtml(
              `No active ${abbr || name} notifications right now`,
              '',
              '/jobs',
              'Explore Active Jobs'
            )
      }
    </section>

    ${
      closedJobs.length > 0
        ? `<section style="margin-bottom:18px;"><h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:10px;">Recent &amp; Past Notifications</h2><div class="grid-2">${closedJobs.slice(0, 6).map(renderJobCardHtml).join('')}</div></section>`
        : ''
    }

    ${
      updates.length > 0
        ? `<section class="card" style="padding:14px;"><h2 style="font-size:1rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Recent Updates &amp; Exam Notices</h2><ul style="list-style:none;padding:0;display:grid;gap:6px;">${updates
            .slice(0, 6)
            .map((u) => `<li><a href="/updates/${escapeHtml(u.slug || u.update_id)}">${escapeHtml(u.update_title)}</a> &middot; <span style="font-size:0.75rem;color:var(--text-secondary);">${escapeHtml(formatDisplayDate(u.effective_date || u.published_at))}</span></li>`)
            .join('')}</ul></section>`
        : ''
    }
  </main>`;

  return renderDocument({
    env,
    title,
    description,
    canonicalPath,
    robots: hasContent && org.indexable !== false ? 'index, follow' : 'noindex, follow',
    schemas: [buildBreadcrumbSchema(breadcrumbs, env)],
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderOrganisationsDirectorySsrPage({ orgs = [], env = {} }) {
  const breadcrumbs = [
    { name: 'Home', url: '/' },
    { name: 'Recruiting Organisations', url: '/organisations' },
  ];
  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:32px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <h1 style="font-size:1.25rem;font-weight:700;color:var(--navy);margin-bottom:12px;">Recruiting Organisations</h1>

    <form id="org-search-form" class="org-search-bar" role="search">
      <label for="org-search-input" class="sr-only">Search recruiting organisations</label>
      <input id="org-search-input" type="search" class="form-control" placeholder="Search organisations (BEL, ISRO, UPSC...)" autocomplete="off">
    </form>

    <div id="org-sector-chips" class="chip-bar" style="margin-bottom:10px;" role="group" aria-label="Filter by sector">
      <button type="button" class="filter-chip is-active" data-sector="all">All</button>
      <button type="button" class="filter-chip" data-sector="central">Central</button>
      <button type="button" class="filter-chip" data-sector="state">State</button>
      <button type="button" class="filter-chip" data-sector="psu">PSU</button>
      <button type="button" class="filter-chip" data-sector="banking">Banking</button>
      <button type="button" class="filter-chip" data-sector="railways">Railways</button>
      <button type="button" class="filter-chip" data-sector="research">Research</button>
      <button type="button" class="filter-chip" data-sector="defence">Defence</button>
    </div>

    <div id="org-count" style="font-size:0.75rem;color:var(--text-secondary);margin-bottom:10px;">${orgs.length} ${orgs.length === 1 ? 'organisation' : 'organisations'}</div>

    <div id="org-cards-grid" class="org-grid">
      ${orgs
        .map((o) => {
          const shortTitle = o.abbr || o.name;
          const fullName = o.abbr && o.abbr !== o.name ? o.name : '';
          const sectorsList = Array.isArray(o.sectors) && o.sectors.length
            ? o.sectors.map((s) => String(s).toLowerCase())
            : [String(o.category || 'central').toLowerCase()];
          const sectorLabel = o.category || 'Government';
          const countLabel = o.activeCount > 0
            ? ` &middot; ${o.activeCount} active ${o.activeCount === 1 ? 'job' : 'jobs'}`
            : '';
          const searchHaystack = `${shortTitle} ${o.name || ''} ${sectorLabel} ${sectorsList.join(' ')}`.toLowerCase();

          return `<a href="/organisations/${escapeHtml(o.slug)}" class="org-card" data-sectors="${escapeHtml(sectorsList.join(','))}" data-search="${escapeHtml(searchHaystack)}">
            ${renderOrgLogoHtml(o.name, o.abbr, o.slug, 'md', o.logo)}
            <div class="org-card__body">
              <div class="org-card__abbr">${escapeHtml(shortTitle)}</div>
              ${fullName ? `<div class="org-card__name">${escapeHtml(fullName)}</div>` : ''}
              <div class="org-card__meta">${escapeHtml(sectorLabel)}${countLabel}</div>
            </div>
            <svg class="icon icon--sm org-card__chev" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
          </a>`;
        })
        .join('')}
    </div>

    <div id="org-empty-filter" hidden>
      ${renderEmptyStateHtml('No matching organisations', 'Try another organisation name or sector filter.', '', '')}
    </div>
  </main>`;

  return renderDocument({
    env,
    title: 'Recruiting Organisations | GovtMatch',
    description: 'Explore Central, State, PSU, Banking, Railways, Research, and Defence recruiting organisations on GovtMatch.',
    canonicalPath: '/organisations',
    schemas: [buildBreadcrumbSchema(breadcrumbs, env)],
    bodyHtml,
    bootPage: 'organisations',
  });
}

export function renderStateSsrPage({ stateCfg, stateJobs = [], centralPostedHere = [], env = {} }) {
  const canonicalPath = `/jobs/state/${stateCfg.slug}`;
  const breadcrumbs = [
    { name: 'Home', url: '/' },
    { name: 'Jobs', url: '/jobs' },
    { name: 'States', url: '/jobs/state-government' },
    { name: stateCfg.name, url: canonicalPath },
  ];
  const totalCount = stateJobs.length + centralPostedHere.length;
  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:32px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <h1 style="font-size:1.25rem;font-weight:700;color:var(--navy);margin-bottom:14px;">${escapeHtml(stateCfg.h1)}</h1>

    <section style="margin-bottom:20px;">
      <h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:10px;">${escapeHtml(stateCfg.name)} State Government Recruitment (${stateJobs.length})</h2>
      ${stateJobs.length ? `<div class="grid-2">${stateJobs.map(renderJobCardHtml).join('')}</div>` : renderEmptyStateHtml(`No active ${stateCfg.name} State Govt notifications published yet`, '', '/jobs/state-government', 'All State Jobs')}
    </section>

    <section style="margin-bottom:20px;">
      <h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:10px;">Central &amp; PSU Jobs with Postings in ${escapeHtml(stateCfg.name)} (${centralPostedHere.length})</h2>
      ${centralPostedHere.length ? `<div class="grid-2">${centralPostedHere.map(renderJobCardHtml).join('')}</div>` : renderEmptyStateHtml(`No Central or PSU location-specific postings in ${stateCfg.name} right now`, '', '/jobs/central-government', 'Central Govt Jobs')}
    </section>
  </main>`;

  return renderDocument({
    env,
    title: stateCfg.title,
    description: stateCfg.description,
    canonicalPath,
    robots: totalCount > 0 || stateCfg.priority ? 'index, follow' : 'noindex, follow',
    schemas: [buildBreadcrumbSchema(breadcrumbs, env)],
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderToolSsrPage({ tool, upcomingJobs = [], env = {} }) {
  const canonicalPath = `/tools/${tool.slug}`;
  const breadcrumbs = [
    { name: 'Home', url: '/' },
    { name: 'Tools', url: '/tools' },
    { name: tool.h1, url: canonicalPath },
  ];

  const todayIso = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  let toolInteractiveHtml = '';

  if (tool.slug === 'age-calculator' || tool.slug === 'cutoff-age-calculator') {
    toolInteractiveHtml = `<div class="card" style="padding:16px;" data-tool-widget="${escapeHtml(tool.slug)}">
      <div class="grid-2" style="gap:12px;">
        <div class="form-group"><label class="form-label" for="t-dob">Date of Birth</label><input id="t-dob" type="date" class="form-control" value="2000-01-15"></div>
        <div class="form-group"><label class="form-label" for="t-cutoff">Official Cut-off Date</label><input id="t-cutoff" type="date" class="form-control" value="${escapeHtml(todayIso)}"></div>
        <div class="form-group"><label class="form-label" for="t-min-age">Notification Minimum Age (optional)</label><input id="t-min-age" type="number" class="form-control" value="18"></div>
        <div class="form-group"><label class="form-label" for="t-max-age">Notification Maximum Age (optional)</label><input id="t-max-age" type="number" class="form-control" value="30"></div>
        <div class="form-group"><label class="form-label" for="t-relax">Applicable Relaxation Years (per notice)</label><input id="t-relax" type="number" min="0" max="20" class="form-control" value="0"></div>
      </div>
      <button type="button" id="t-calc-btn" class="btn btn--primary" style="margin-top:8px;">Calculate Exact Age</button>
      <div id="t-calc-result" class="card" style="margin-top:12px;padding:12px;background:var(--bg-subtle);" aria-live="polite">Enter dates above and click Calculate Exact Age.</div>
    </div>`;
  } else if (tool.slug === 'exam-marks-calculator' || tool.slug === 'negative-marking-calculator') {
    toolInteractiveHtml = `<div class="card" style="padding:16px;" data-tool-widget="${escapeHtml(tool.slug)}">
      <div class="grid-2" style="gap:12px;">
        <div class="form-group"><label class="form-label" for="t-total-q">Total Questions Attempted</label><input id="t-total-q" type="number" min="0" class="form-control" value="100"></div>
        <div class="form-group"><label class="form-label" for="t-correct">Correct Answers</label><input id="t-correct" type="number" min="0" class="form-control" value="72"></div>
        <div class="form-group"><label class="form-label" for="t-wrong">Wrong Answers</label><input id="t-wrong" type="number" min="0" class="form-control" value="28"></div>
        <div class="form-group"><label class="form-label" for="t-marks-pos">Marks per Correct Answer</label><input id="t-marks-pos" type="number" step="0.25" min="0" class="form-control" value="2"></div>
        <div class="form-group"><label class="form-label" for="t-neg-ratio">Negative Marking Fraction</label>
          <select id="t-neg-ratio" class="form-control">
            <option value="0.25">1/4 (0.25 of question marks)</option>
            <option value="0.333333">1/3 (0.33 of question marks)</option>
            <option value="0.5">1/2 (0.50 of question marks)</option>
            <option value="0">No negative marking (0)</option>
          </select>
        </div>
      </div>
      <button type="button" id="t-marks-btn" class="btn btn--primary" style="margin-top:8px;">Calculate Net Score</button>
      <div id="t-calc-result" class="card" style="margin-top:12px;padding:12px;background:var(--bg-subtle);" aria-live="polite">Click Calculate Net Score to compute accuracy and final marks.</div>
    </div>`;
  } else if (tool.slug === 'experience-calculator' || tool.slug === 'post-qualification-experience-calculator') {
    toolInteractiveHtml = `<div class="card" style="padding:16px;" data-tool-widget="${escapeHtml(tool.slug)}">
      ${tool.slug === 'post-qualification-experience-calculator' ? '<div class="form-group"><label class="form-label" for="t-qual-date">Qualification Completion / Result Date</label><input id="t-qual-date" type="date" class="form-control" value="2022-06-15"></div>' : ''}
      <div id="t-exp-rows" style="display:grid;gap:10px;">
        <div class="grid-2 exp-row" style="gap:10px;">
          <div class="form-group"><label class="form-label">Start Date</label><input type="date" class="form-control t-exp-start" value="2022-07-01"></div>
          <div class="form-group"><label class="form-label">End Date</label><input type="date" class="form-control t-exp-end" value="${escapeHtml(todayIso)}"></div>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
        <button type="button" id="t-add-exp-btn" class="btn btn--secondary btn--sm">Add Role</button>
        <button type="button" id="t-exp-btn" class="btn btn--primary btn--sm">Calculate Non-Overlapping Experience</button>
      </div>
      <div id="t-calc-result" class="card" style="margin-top:12px;padding:12px;background:var(--bg-subtle);" aria-live="polite">Overlapping intervals are automatically merged so duration is never double-counted.</div>
    </div>`;
  } else if (tool.slug === 'salary-calculator') {
    toolInteractiveHtml = `<div class="card" style="padding:16px;" data-tool-widget="salary-calculator">
      <div class="grid-2" style="gap:12px;">
        <div class="form-group"><label class="form-label" for="t-pay-level">7th CPC Pay Level</label>
          <select id="t-pay-level" class="form-control">
            <option value="1">Level 1 (Basic &#8377;18,000)</option>
            <option value="2">Level 2 (Basic &#8377;19,900)</option>
            <option value="3">Level 3 (Basic &#8377;21,700)</option>
            <option value="4">Level 4 (Basic &#8377;25,500)</option>
            <option value="5">Level 5 (Basic &#8377;29,200)</option>
            <option value="6">Level 6 (Basic &#8377;35,400)</option>
            <option value="7" selected>Level 7 (Basic &#8377;44,900)</option>
            <option value="8">Level 8 (Basic &#8377;47,600)</option>
            <option value="9">Level 9 (Basic &#8377;53,100)</option>
            <option value="10">Level 10 (Basic &#8377;56,100)</option>
            <option value="11">Level 11 (Basic &#8377;67,700)</option>
            <option value="12">Level 12 (Basic &#8377;78,800)</option>
            <option value="13">Level 13 (Basic &#8377;1,23,100)</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label" for="t-basic-pay">Basic Pay (&#8377;)</label><input id="t-basic-pay" type="number" min="0" step="100" class="form-control" value="44900"></div>
        <div class="form-group"><label class="form-label" for="t-da-pct">Dearness Allowance (%)</label><input id="t-da-pct" type="number" min="0" max="200" step="1" class="form-control" value="53"></div>
        <div class="form-group"><label class="form-label" for="t-hra-pct">HRA City Class</label>
          <select id="t-hra-pct" class="form-control">
            <option value="30" selected>Class X City (30%)</option>
            <option value="20">Class Y City (20%)</option>
            <option value="10">Class Z City (10%)</option>
            <option value="0">Quarters Provided (0%)</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label" for="t-ta-amt">Transport Allowance (&#8377;)</label><input id="t-ta-amt" type="number" min="0" step="100" class="form-control" value="3600"></div>
      </div>
      <button type="button" id="t-salary-btn" class="btn btn--primary" style="margin-top:8px;">Calculate Salary</button>
      <div id="t-calc-result" class="card" style="margin-top:12px;padding:12px;background:var(--bg-subtle);" aria-live="polite">Calculating pay estimate...</div>
    </div>`;
  } else if (tool.slug === 'exam-calendar') {
    toolInteractiveHtml = `<section>
      <h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:10px;">Upcoming Deadlines (${upcomingJobs.length})</h2>
      ${upcomingJobs.length ? `<div class="grid-2">${upcomingJobs.slice(0, 12).map(renderJobCardHtml).join('')}</div>` : renderEmptyStateHtml('No upcoming deadlines published yet', '', '/jobs', 'Browse Jobs')}
    </section>`;
  } else {
    toolInteractiveHtml = `<div class="card" style="padding:16px;" data-tool-widget="${escapeHtml(tool.slug)}">
      <div class="grid-2" style="gap:12px;">
        <div class="form-group"><label class="form-label" for="t-qual-pick">Qualification</label>
          <select id="t-qual-pick" class="form-control">
            ${Object.values(QUALIFICATION_LANDINGS).map((q) => `<option value="${escapeHtml(q.slug)}">${escapeHtml(q.label)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label" for="t-scope-pick">Sector</label>
          <select id="t-scope-pick" class="form-control">
            <option value="">All Sectors</option>
            <option value="central-government">Central Government</option>
            <option value="state-government">State Government</option>
            <option value="psu">PSU Recruitment</option>
            <option value="freshers">Freshers Only</option>
          </select>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        <button type="button" id="t-finder-btn" class="btn btn--primary">Open Matching Jobs</button>
        <a href="/login?intent=start" class="btn btn--secondary">Create Eligibility Profile</a>
      </div>
    </div>`;
  }

  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:32px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <h1 style="font-size:1.25rem;font-weight:700;color:var(--navy);margin-bottom:12px;">${escapeHtml(tool.h1)}</h1>
    ${toolInteractiveHtml}
    ${
      tool.formula
        ? `<details class="accordion" style="margin-top:14px;">
            <summary>How it works <svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg></summary>
            <div class="accordion__body">${escapeHtml(tool.formula)}</div>
          </details>`
        : ''
    }
    <section class="card" style="padding:14px;margin-top:14px;">
      <h2 style="font-size:0.9rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Tools</h2>
      <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
        ${Object.values(TOOLS_CATALOG).map((t) => `<a href="/tools/${escapeHtml(t.slug)}" class="filter-chip${t.slug === tool.slug ? ' is-active' : ''}">${escapeHtml(t.h1)}</a>`).join('')}
      </div>
    </section>
  </main>`;

  return renderDocument({
    env,
    title: `${tool.title} | GovtMatch`,
    description: tool.description,
    canonicalPath,
    schemas: [buildBreadcrumbSchema(breadcrumbs, env)],
    bodyHtml,
    bootPage: 'tool',
  });
}

export function renderToolsDirectorySsrPage({ env = {} }) {
  const breadcrumbs = [{ name: 'Home', url: '/' }, { name: 'Tools', url: '/tools' }];
  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:32px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <h1 style="font-size:1.25rem;font-weight:700;color:var(--navy);margin-bottom:14px;">Tools</h1>
    <div class="tools-grid">
      <a href="/answer-key-calculator" class="tool-card">
        <span class="sector-row__icon"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-file"></use></svg></span>
        <div class="tool-card__body"><div class="tool-card__title">Answer Key Calculator</div><div class="tool-card__desc">Calculate CBT marks from an official response sheet.</div></div>
        <svg class="icon icon--sm" style="color:var(--text-secondary);flex-shrink:0;" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
      </a>
      ${Object.values(TOOLS_CATALOG)
        .map(
          (t) => `<a href="/tools/${escapeHtml(t.slug)}" class="tool-card">
            <span class="sector-row__icon"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#${escapeHtml(t.icon || 'icon-sliders')}"></use></svg></span>
            <div class="tool-card__body"><div class="tool-card__title">${escapeHtml(t.h1)}</div>${t.short ? `<div class="tool-card__desc">${escapeHtml(t.short)}</div>` : ''}</div>
            <svg class="icon icon--sm" style="color:var(--text-secondary);flex-shrink:0;" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
          </a>`
        )
        .join('')}
    </div>
  </main>`;

  return renderDocument({
    env,
    title: 'Tools | GovtMatch',
    description: 'Government recruitment calculators: age cut-off, eligibility checker, 7th CPC salary, exam score, and experience calculators.',
    canonicalPath: '/tools',
    schemas: [buildBreadcrumbSchema(breadcrumbs, env)],
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderGuideSsrPage({ guide, env = {} }) {
  const canonicalPath = `/guides/${guide.slug}`;
  const breadcrumbs = [
    { name: 'Home', url: '/' },
    { name: 'Guides', url: '/guides' },
    { name: guide.title, url: canonicalPath },
  ];
  const sectionsHtml = Array.isArray(guide.sections)
    ? guide.sections.map((s) => `<h2 style="font-size:1.05rem;color:var(--navy);margin-top:16px;margin-bottom:6px;">${escapeHtml(s.heading)}</h2><p style="font-size:0.9rem;color:var(--text-primary);line-height:1.6;">${escapeHtml(s.body)}</p>`).join('')
    : guide.body_html || '';
  const sources = Array.isArray(guide.sources) ? guide.sources : safeJson(guide.sources_json, []);
  const relatedPaths = Array.isArray(guide.relatedPaths) ? guide.relatedPaths : safeJson(guide.related_paths_json, []);

  const bodyHtml = `<main id="main-content" class="prose-page card" style="padding:20px;margin:20px auto;">
    ${renderBreadcrumbs(breadcrumbs)}
    <span class="badge badge--teal" style="margin-bottom:8px;">${escapeHtml(guide.category || 'Recruitment Guide')}</span>
    <h1 style="font-size:1.4rem;color:var(--navy);margin-bottom:6px;">${escapeHtml(guide.title)}</h1>
    <div style="font-size:0.75rem;color:var(--text-secondary);margin-bottom:14px;">Published ${escapeHtml(formatDisplayDate(guide.published_at))} &middot; Updated ${escapeHtml(formatDisplayDate(guide.updated_at))}</div>
    <p style="font-size:0.9375rem;color:var(--navy);font-weight:500;margin-bottom:12px;">${escapeHtml(guide.summary)}</p>
    ${sectionsHtml}
    ${
      sources.length
        ? `<div style="margin-top:18px;padding-top:12px;border-top:1px solid var(--border);"><strong style="font-size:0.85rem;color:var(--navy);">Official References:</strong><ul style="margin:6px 0 0 18px;font-size:0.85rem;">${sources
            .map((src) => `<li><a href="${escapeHtml(src.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.label || src.url)}</a></li>`)
            .join('')}</ul></div>`
        : ''
    }
    ${
      relatedPaths.length
        ? `<div class="chip-bar" style="flex-wrap:wrap;gap:8px;margin-top:16px;">${relatedPaths
            .map((p) => `<a href="${escapeHtml(p)}" class="filter-chip">${escapeHtml(p.replace(/^\/(jobs|tools|organisations|guides)\/(qualification|branch|state)\//, '').replace(/^\/(jobs|tools|organisations|guides)\/?/, '').replace(/-/g, ' '))}</a>`)
            .join('')}</div>`
        : ''
    }
  </main>`;

  return renderDocument({
    env,
    title: `${guide.seo_title || guide.title} | GovtMatch`,
    description: guide.meta_description || guide.description || guide.summary,
    canonicalPath,
    schemas: [buildBreadcrumbSchema(breadcrumbs, env), buildArticleSchema(guide, env)],
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderGuidesDirectorySsrPage({ guides = [], env = {} }) {
  const breadcrumbs = [{ name: 'Home', url: '/' }, { name: 'Guides', url: '/guides' }];
  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:32px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <h1 style="font-size:1.25rem;font-weight:700;color:var(--navy);margin-bottom:14px;">Guides</h1>
    <div class="grid-2">
      ${guides
        .map(
          (g) => `<article class="card" style="padding:14px;">
            <span class="badge badge--teal" style="margin-bottom:6px;">${escapeHtml(g.category || 'Guide')}</span>
            <h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:4px;"><a href="/guides/${escapeHtml(g.slug)}">${escapeHtml(g.title)}</a></h2>
            <p style="font-size:0.8125rem;color:var(--text-secondary);margin-bottom:8px;">${escapeHtml(g.summary || g.description)}</p>
            <a href="/guides/${escapeHtml(g.slug)}" class="btn btn--secondary btn--sm">Read Guide</a>
          </article>`
        )
        .join('')}
    </div>
  </main>`;

  return renderDocument({
    env,
    title: 'Government Job & Eligibility Guides | GovtMatch',
    description: 'Guides on government jobs after B.Tech, diploma, freshers, age limits, reservation rules, and PSU exams without GATE.',
    canonicalPath: '/guides',
    schemas: [buildBreadcrumbSchema(breadcrumbs, env)],
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderUpdatesDirectorySsrPage({ updates = [], env = {} }) {
  const breadcrumbs = [{ name: 'Home', url: '/' }, { name: 'Updates', url: '/updates' }];
  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:32px;">
    ${renderBreadcrumbs(breadcrumbs)}
    <h1 style="font-size:1.25rem;font-weight:700;color:var(--navy);margin-bottom:14px;">Updates</h1>
    ${
      updates.length > 0
        ? `<div class="grid-2">${updates
            .map(
              (u) => `<article class="card" style="padding:14px;">
                <span class="badge badge--info" style="margin-bottom:6px;">${escapeHtml(u.update_type || 'Update')}</span>
                <h2 style="font-size:1rem;font-weight:700;color:var(--navy);margin-bottom:4px;"><a href="/updates/${escapeHtml(u.slug || u.update_id)}">${escapeHtml(u.update_title)}</a></h2>
                <p style="font-size:0.8125rem;color:var(--text-secondary);margin-bottom:8px;">${escapeHtml(u.description || 'Check official recruitment link for complete notice.')}</p>
                <div style="font-size:0.75rem;color:var(--text-secondary);">Effective: ${escapeHtml(formatDisplayDate(u.effective_date || u.published_at))}</div>
              </article>`
            )
            .join('')}</div>`
        : renderEmptyStateHtml('No recruitment updates published yet', 'Corrigendums, admit card notices, and exam updates will appear here once published.', '/jobs', 'Browse Government Jobs')
    }
  </main>`;

  return renderDocument({
    env,
    title: 'Latest Government Exam Updates, Admit Cards & Results | GovtMatch',
    description: 'Track official government recruitment corrigendums, exam dates, admit cards, answer keys, and results.',
    canonicalPath: '/updates',
    schemas: [buildBreadcrumbSchema(breadcrumbs, env)],
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderUpdateDetailSsrPage({ update, relatedJob = null, env = {} }) {
  const canonicalPath = `/updates/${update.slug || update.update_id}`;
  const breadcrumbs = [
    { name: 'Home', url: '/' },
    { name: 'Updates', url: '/updates' },
    { name: update.update_title, url: canonicalPath },
  ];
  const bodyHtml = `<main id="main-content" class="prose-page card" style="padding:20px;margin:20px auto;">
    ${renderBreadcrumbs(breadcrumbs)}
    <span class="badge badge--info" style="margin-bottom:8px;">${escapeHtml(update.update_type || 'Recruitment Update')}</span>
    <h1 style="font-size:1.35rem;color:var(--navy);margin-bottom:6px;">${escapeHtml(update.update_title)}</h1>
    <div style="font-size:0.75rem;color:var(--text-secondary);margin-bottom:14px;">Published ${escapeHtml(formatDisplayDate(update.published_at))} &middot; Effective ${escapeHtml(formatDisplayDate(update.effective_date))}</div>
    <p style="font-size:0.9375rem;line-height:1.6;">${escapeHtml(update.description || 'Refer to the official notification notice below for complete details.')}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;">
      ${update.official_url ? `<a href="${escapeHtml(update.official_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">Official Notice Link</a>` : ''}
      ${relatedJob ? `<a href="/jobs/${escapeHtml(relatedJob.slug)}" class="btn btn--secondary btn--sm">View Linked Job: ${escapeHtml(relatedJob.job_title)}</a>` : ''}
      ${/answer\s*key|response\s*sheet/i.test(`${update.update_type||''} ${update.update_title||''}`) ? '<a href="/answer-key-calculator" class="btn btn--secondary btn--sm">Calculate CBT Score</a>' : ''}
    </div>
  </main>`;

  return renderDocument({
    env,
    title: `${update.seo_title || update.update_title} | GovtMatch`,
    description: update.meta_description || update.description || `${update.update_title} | Official update on GovtMatch.`,
    canonicalPath,
    schemas: [buildBreadcrumbSchema(breadcrumbs, env)],
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderStatusPage({ status = 404, title, heading, message, env = {} }) {
  const bodyHtml = `<main id="main-content" class="container" style="padding:48px 16px;">
    <div class="card" style="max-width:560px;margin:0 auto;padding:24px;text-align:center;">
      <span class="badge ${status >= 500 ? 'badge--warning' : 'badge--error'}" style="margin-bottom:10px;">HTTP ${status}</span>
      <h1 style="font-size:1.35rem;color:var(--navy);margin-bottom:8px;">${escapeHtml(heading)}</h1>
      <p style="font-size:0.875rem;color:var(--text-secondary);margin-bottom:16px;">${escapeHtml(message)}</p>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
        <a href="/jobs" class="btn btn--primary btn--sm">Browse Government Jobs</a>
        <a href="/" class="btn btn--secondary btn--sm">Return Home</a>
      </div>
    </div>
  </main>`;

  return htmlResponse(
    renderDocument({
      env,
      title: `${title} | GovtMatch`,
      description: message,
      canonicalPath: '/',
      robots: 'noindex, nofollow',
      bodyHtml,
      bootPage: 'ssr',
    }),
    status,
    { 'Cache-Control': 'no-store' }
  );
}
