import { renderStreams, streamsOf, vacancyTables, noticePosts } from '../../public/assets/js/streams.js';
import { jobDisplayTitle, noticeFact, jobHighlights, jobPay, jobDate, updateLabel, renderJobsTableMarkup, renderStatusBadge } from '../../public/assets/js/job-display.js';
/**
 * GovtMatch — Edge Server-Side Rendering (SSR) HTML & Structured Data Templates
 * Renders complete, crawlable HTML before JS executes while preserving existing UI/UX.
 */

import { safeJson } from './jobMatcher.js';
import { calculatorPath, matchCalculator } from '../../public/assets/js/answer-key-catalog.js';
import {
  ASSET_VERSION,
  CATEGORY_LANDINGS,
  PRIORITY_ORGANISATIONS,
  QUALIFICATION_LANDINGS,
  SITE_NAME,
  TOOLS_CATALOG,
  getCanonicalBase,
  getOrganisationLogoPath,
  slugify,
} from './seoCatalog.js';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildJobPostingSchema,
  buildOrganizationSchema,
  buildUpdateArticleSchema,
  buildWebSiteSchema,
} from './structuredData.js';
import {
  buildHybridJobSectionsSync,
  buildRelatedTaxonomyLinks,
} from './seoContentEngine.js';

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
  if (abbr && src.length <= 4) return src.toUpperCase();
  const words = src.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0] + (words[2]?.[0] || '')).toUpperCase();
  return src.slice(0, 3).toUpperCase();
}

export function renderOrgLogoHtml(name, abbr, slug, size = 'md', explicitLogo = null) {
  const logoPath = explicitLogo || getOrganisationLogoPath(slug || abbr, abbr, name);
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
  return renderStatusBadge(job, '', { esc: escapeHtml });
}

export function renderJobsTableHtml(jobs = [], { compact = false, ariaLabel = 'Government recruitment notifications' } = {}) {
  const valid = (Array.isArray(jobs) ? jobs : []).filter((job) => job && !updateLabel(job));
  if (!valid.length) return '';
  return renderJobsTableMarkup(valid, {
    esc: escapeHtml,
    showSave: false,
    compact,
    ariaLabel,
  });
}

export function renderJobCardHtml(job) {
  if (!job || updateLabel(job)) return '';
  return renderJobsTableHtml([job]);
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

export function publicShellHeader(path) {
  const icon = (id) => `<svg class="icon" aria-hidden="true"><use href="/assets/svg/icons.svg#${id}"></use></svg>`;
  const links = [['/', 'Home'], ['/jobs', 'Jobs'], ['/updates', 'Updates'], ['/pricing', 'Premium']];
  return `<div class="container site-header__inner">${publicShellLogo()}
    <nav class="site-nav" aria-label="Primary Navigation">${links.map(([href, label]) =>
      `<a class="site-nav__link" href="${href}" ${path === href ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <div class="site-header__actions"><a href="/jobs" class="icon-btn" aria-label="Search jobs">${icon('icon-search')}</a>
    <a href="/updates" class="icon-btn" aria-label="Recruitment updates">${icon('icon-bell')}</a>
    <a href="/login" class="icon-btn mobile-only-flex" aria-label="Sign in">${icon('icon-user')}</a>
    <a href="/login" class="btn btn--primary btn--sm mobile-hidden-btn" style="margin-left:4px;">Sign In</a></div></div>`;
}

export function publicShellFooter() {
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
  extraPreloads = '',
  extraScript = '',
  hreflangs = [],
  assetVersion = ASSET_VERSION,
  scriptSrc = '',
  staticShell = true,
  deferFonts = false,
}) {
  const base = getCanonicalBase(env);
  const canonicalUrl = canonicalPath.startsWith('http') ? canonicalPath : `${base}${canonicalPath === '/' ? '/' : canonicalPath}`;
  const resolvedOgTitle = ogTitle || title;
  const resolvedOgDesc = ogDescription || description;
  let resolvedOgImg = `${base}/assets/icons/icon-512.png`;
  if (ogImage) {
    try {
      const image = new URL(ogImage, base + '/');
      if (['http:', 'https:'].includes(image.protocol)) resolvedOgImg = image.href;
    } catch {}
  }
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
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-visual">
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
  ${deferFonts ? '<noscript><link href="https://fonts.googleapis.com/css2?family=Aboreto&amp;family=Inter:wght@400;500;600;700&amp;display=swap" rel="stylesheet"></noscript>' : '<link href="https://fonts.googleapis.com/css2?family=Aboreto&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" media="print" data-webfont>'}
  <link rel="preload" as="style" href="/assets/css/app.min.css?v=${escapeHtml(assetVersion)}-p0fixes1">
  <link rel="stylesheet" href="/assets/css/app.min.css?v=${escapeHtml(assetVersion)}-p0fixes1">
  ${extraPreloads}
  <link rel="modulepreload" href="${escapeHtml(scriptSrc || '/assets/js/boot.js?v=' + ASSET_VERSION)}">
  <link rel="modulepreload" href="/assets/js/components.js?v=${ASSET_VERSION}">
  <link rel="modulepreload" href="/assets/js/api.js?v=${ASSET_VERSION}">
  <link rel="modulepreload" href="/assets/js/utils.js?v=${ASSET_VERSION}">
  <link rel="modulepreload" href="/assets/js/account.js?v=${ASSET_VERSION}">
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

export function renderHomeSsrPage({ jobs = [], stats = null, query = '', env = {} }) {
  const s = stats || {
    published_jobs: jobs.length,
    closing_soon: jobs.filter((j) => j.computed_application_status === 'CLOSING_SOON').length,
    central_jobs: jobs.filter((j) => j.recruitment_scope === 'CENTRAL').length,
    psu_jobs: jobs.filter((j) => j.recruitment_scope === 'PSU').length,
    state_jobs: jobs.filter((j) => j.recruitment_scope === 'STATE').length,
    updates_count: 0,
  };
  const latestJobs = jobs.slice(0, 5);
  const closingJobs = jobs.filter((j) => j.computed_application_status === 'CLOSING_SOON').slice(0, 4);
  const latestHtml =
    latestJobs.length > 0
      ? renderJobsTableHtml(latestJobs, { ariaLabel: 'Latest government jobs' })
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
            </div>
            <form id="hero-search-form" class="hero__search-bar" action="/jobs" method="get" role="search">
              <label for="hero-search-input" class="sr-only">Search jobs</label>
              <input id="hero-search-input" name="q" type="search" value="${escapeHtml(query)}" placeholder="Search jobs">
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
        <div id="home-latest-jobs">${latestHtml}</div>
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
        <div id="home-closing-jobs">${renderJobsTableHtml(closingJobs, { ariaLabel: 'Jobs closing soon' })}</div>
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
      ? `<div class="jobs-cards-stack">${renderJobsTableHtml(jobs, { ariaLabel: h1 })}</div>`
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
  page = 1,
  query = '',
}) {
  const robots = indexable && !hasSearchQuery ? 'index, follow' : 'noindex, follow';
  const cardsHtml =
    jobs.length > 0
      ? renderJobsTableHtml(jobs.slice((page - 1) * 12, page * 12), { ariaLabel: h1 })
      : hasSearchQuery ? renderEmptyStateHtml('No matching jobs', 'Try a different search or remove a filter.', '/jobs', 'Reset filters')
      : renderEmptyStateHtml(
          'No recruitment notifications published yet',
          'Published Central, State, and PSU notifications will appear here.',
          '/',
          'Back to Home'
        );

  const bodyHtml = `<main id="main-content" class="container" style="padding-top:14px;padding-bottom:28px;">
    <h1 class="jobs-heading">${escapeHtml(h1)}</h1>
    <div class="jobs-search">
      <form id="mobile-search-bar" style="flex:1;display:flex;gap:6px;" action="/jobs" method="get" role="search">
        <label for="mobile-search-input" class="sr-only">Search jobs</label>
        <input id="mobile-search-input" name="q" type="search" class="form-control" value="${escapeHtml(query)}" placeholder="Search jobs">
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

    <div class="job-results-head">
      <p id="jobs-count" role="status">${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'}</p>
      <div id="active-filters-bar" class="chip-bar" hidden></div>
    </div>

    <div class="jobs-layout${jobs.length === 0 ? ' jobs-layout--empty' : ''}">
      <aside id="filter-panel" class="filter-panel">
        <form id="jobs-filter-form">
          <input id="f-q" name="q" hidden>
          <input name="org" hidden><input name="selection_process" hidden><input name="eligibility" hidden>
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
              <option>Fixed-Term</option>
              <option>Apprenticeship</option>
              <option>Trainee</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="f-status">Application Status</label>
            <select id="f-status" name="status" class="form-control">
              <option value="">Current jobs</option>
              <option value="OPEN">Open</option>
              <option value="CLOSING_SOON">Closing Soon</option>
              <option value="OPENING_SOON">Opening Soon</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="f-salary">Minimum Pay (&#8377;)</label>
            <input id="f-salary" name="min_salary" type="number" min="0" step="1" class="form-control" placeholder="e.g. 35000">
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

      <section class="jobs-board">
        <div id="jobs-list">${cardsHtml}</div>
        <div id="jobs-pagination" class="pagination"></div>
      </section>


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

function jobActions(job, canApply) {
  const destinations = new Set();
  const actions = [
    [canApply && job.application_url, 'Apply online', 'external'],
    [job.notification_pdf_url, 'Official PDF', 'file'],
    [!job.notification_pdf_url && job.official_source_url, 'Official notice', 'external'],
  ];
  const links = actions.map(([address, label, icon]) => {
    if (!address || !/^https?:\/\//i.test(address) || destinations.has(address)) return '';
    const first = !destinations.size;
    destinations.add(address);
    const tracking = label === 'Apply online' ? ` data-track="apply-click" data-job-id="${escapeHtml(job.job_id)}"` : '';
    return `<a class="btn btn--${first ? 'primary' : 'secondary'}" href="${escapeHtml(address)}" target="_blank" rel="noopener noreferrer"${tracking}>
      <svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-${icon}"></use></svg>${label}</a>`;
  }).join('');
  return links ? `<div class="notice-actions">${links}</div>` : '';
}

const STRUCTURED_SECTION_IDS = new Set([
  'overview',
  'dates',
  'important-dates',
  'vacancies',
  'vacancy-breakdown',
  'eligibility',
  'eligibility-guide',
  'educational-qualification',
  'age',
  'age-limit',
  'fees',
  'application-fee',
  'selection',
  'selection-fee',
  'selection-process',
  'pay',
  'salary',
  'how-to-apply',
  'official-links',
]);

function renderSeoSectionsHtml(sections = [], faqs = [], description = '') {
  const cleanSections = (Array.isArray(sections) ? sections : []).filter((s) => {
    if (!s || (!s.paragraphs?.length && !s.bullets?.length && !s.table?.rows?.length)) return false;
    const id = String(s.id || '').toLowerCase();
    if (STRUCTURED_SECTION_IDS.has(id)) return false;
    if (description && s.paragraphs?.length === 1 && s.paragraphs[0] === description) return false;
    return true;
  });
  const hasFaqs = Array.isArray(faqs) && faqs.length >= 1;
  if (!cleanSections.length && !hasFaqs) return '';

  const renderSectionInner = (s) => `
    ${(s.paragraphs || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
    ${(s.bullets || []).length ? `<ul class="notice-seo-list">${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>` : ''}
    ${s.table?.rows?.length ? `<div class="table-wrap"><table class="data-table"><thead><tr>${(s.table.headers || []).map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${s.table.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
  `;

  return `<section class="notice-seo-sections" aria-label="Detailed Recruitment Information">
    ${cleanSections.map((s, idx) => `
      <section class="notice-info-section" aria-labelledby="sec-${escapeHtml(s.id || String(idx))}">
        <h2 id="sec-${escapeHtml(s.id || String(idx))}">${escapeHtml(s.title)}</h2>
        ${renderSectionInner(s)}
      </section>
    `).join('')}
    ${hasFaqs ? `
      <section class="notice-faq-section" aria-labelledby="notice-faq-heading">
        <h2 id="notice-faq-heading">Frequently asked questions</h2>
        <div class="notice-faq-box">
          ${faqs.map((f) => `<details class="notice-faq-item" data-seo-section>
            <summary>${escapeHtml(f.question)}<svg class="icon icon--sm" width="14" height="14" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg></summary>
            <div class="notice-faq-item__ans"><p>${escapeHtml(f.answer)}</p></div>
          </details>`).join('')}
        </div>
      </section>
    ` : ''}
  </section>`;
}

export function renderJobDetailSsrPage({ job, noticeJobs = [], relatedJobs = [], relatedUpdates = [], env = {} }) {
  const base = getCanonicalBase(env);
  const title = jobDisplayTitle(job);
  const visibleH1 = String(job.h1_title || job.display_title || title).trim();
  const orgName = job.organisation_name || job.organisation_abbr || '';
  const orgLogo = getOrganisationLogoPath(job.organisation_slug || job.organisation_abbr, job.organisation_abbr, job.organisation_name);
  const status = updateLabel(job) ? 'UPDATE' : job.computed_application_status;
  const isUpdate = status === 'UPDATE';
  const inactive = isUpdate || ['CLOSED', 'CANCELLED', 'ARCHIVED'].includes(status);
  const canApply = ['OPEN', 'CLOSING_SOON'].includes(status);
  const canonicalPath = `/jobs/${job.slug}`;
  const orgPath = job.organisation_slug ? '/organisations/' + encodeURIComponent(job.organisation_slug) : '';
  const breadcrumbs = [
    { name: 'Home', url: '/' }, { name: 'Jobs', url: '/jobs' },
    ...(orgPath && orgName ? [{ name: orgName, url: orgPath }] : []),
    { name: visibleH1, url: canonicalPath },
  ];
  const pageTitle = job.seo_title
    ? String(job.seo_title).trim()
    : [title, !title.includes(orgName) && orgName, 'GovtMatch'].filter(Boolean).join(' | ');
  const pageDesc = job.meta_description || [title, orgName, noticeFact(job.qualification_summary),
    job.application_end_date && 'Last date ' + jobDate(job.application_end_date),
    'Read the official notice on GovtMatch.'].filter(Boolean).join(' · ');

  const cachedSections = safeJson(job.content_sections, []);
  const cachedFaqs = safeJson(job.generated_faqs, []);
  const hasCachedContent = Array.isArray(cachedSections) && cachedSections.length > 0;
  const syncContent = !hasCachedContent
    ? buildHybridJobSectionsSync(job, { relatedUpdates })
    : { sections: cachedSections, faqs: [] };
  const seoSections = Array.isArray(cachedSections) && cachedSections.length ? cachedSections : syncContent.sections;
  // Option A: Only render custom admin-provided FAQs (never deterministic auto-FAQs)
  const seoFaqs = Array.isArray(cachedFaqs) && cachedFaqs.length ? cachedFaqs : [];

  const posting = !isUpdate && buildJobPostingSchema(job, env);
  const faqSchema = !isUpdate && !inactive && buildFaqSchema(seoFaqs);
  const schemas = [
    buildBreadcrumbSchema(breadcrumbs, env),
    ...(posting ? [posting] : []),
    ...(faqSchema ? [faqSchema] : []),
  ];
  const exam = matchCalculator({ exam_name: [orgName, job.job_title, job.recruitment_year].filter(Boolean).join(' '), subject: job.exam_stage });
  const selection = safeJson(job.selection_process_json, []);
  const fees = safeJson(job.application_fee_json, {}) || {};
  const relaxations = Array.isArray(job.age_relaxations) ? job.age_relaxations : [];

  const feeEntries = Object.entries(fees).filter(([k, amt]) =>
    amt !== null && amt !== '' && typeof amt !== 'object' &&
    !/conditions|charges|note/i.test(k) &&
    Number.isFinite(Number(amt))
  );
  const feeExemption = fees?.exemption_conditions || fees?.refund_conditions || '';
  const showFeeTable = feeEntries.length >= 2;
  const feeTableHtml = showFeeTable ? `
    <section class="stream-list" aria-label="Application fee">
      <h2>Application fee</h2>
      <div class="table-wrap"><table class="stream-counts" aria-label="Application fee by category">
        <thead><tr>${feeEntries.map(([k]) => `<th scope="col">${escapeHtml(k.replaceAll('_', '-').toUpperCase())}</th>`).join('')}</tr></thead>
        <tbody><tr>${feeEntries.map(([, amt]) => `<td>₹${escapeHtml(Number(amt).toLocaleString('en-IN'))}</td>`).join('')}</tr></tbody>
      </table></div>
      ${feeExemption ? `<p class="notice-hint">${escapeHtml(String(feeExemption))}</p>` : ''}
    </section>` : '';

  const showRelaxTable = relaxations.length >= 2;
  const relaxTableHtml = showRelaxTable ? `
    <section class="stream-list" aria-label="Age relaxation">
      <h2>Age relaxation</h2>
      <div class="table-wrap"><table class="data-table" aria-label="Age relaxation by category">
        <thead><tr><th scope="col">Category</th><th scope="col">Extra years</th><th scope="col">Max relaxed age</th></tr></thead>
        <tbody>${relaxations.map((r) => `<tr>
          <td>${escapeHtml(String(r.applicable_category || '').replaceAll('_', '-'))}</td>
          <td>${r.relaxation_years != null ? '+' + escapeHtml(r.relaxation_years) + ' years' : '—'}</td>
          <td>${r.maximum_relaxed_age ? escapeHtml(r.maximum_relaxed_age) + ' years' : '—'}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </section>` : '';

  const qualifications = noticeFact(job.qualification_summary);
  const experience = noticeFact(job.experience_summary);
  const highlights = isUpdate ? [] : jobHighlights(job);
  const actions = jobActions(job, canApply);
  const extra = String(job.additional_conditions || '').split(/\r?\n/).map(noticeFact).filter(Boolean).join(' · ');
  const source = job.official_source_url;
  const showSource = job.notification_pdf_url && /^https?:\/\//i.test(source) &&
    source !== job.notification_pdf_url && (!canApply || source !== job.application_url);
  const description = job.job_description===job.job_title?'':noticeFact(job.job_description);
  const facts = isUpdate ? [] : [
    ['Qualification', qualifications && !description.includes(qualifications) && qualifications],
    ['Experience', experience && !description.includes(experience) && experience],
    ['Department', noticeFact(job.department)],
    ['Notification date', jobDate(job.notification_date)],
    ['Pay', jobPay(job)],
    ['Selection', Array.isArray(selection) && selection.map(noticeFact).filter(Boolean).join(' · ')],
    ['Fee', !showFeeTable && Object.entries(fees).filter(([, amount]) => amount !== null && amount !== '' && typeof amount !== 'object')
      .map(([category, amount]) => category.replaceAll('_','-') + ' ' + (Number.isFinite(Number(amount)) ? '₹' : '') + amount).join(' · ')],
    ['Age cut-off', jobDate(job.age_cutoff_date)],
    ['Age relaxation', !showRelaxTable && relaxations.map(r => [r.applicable_category?.replaceAll('_','-'),
      r.relaxation_years != null && '+' + r.relaxation_years + ' years',
      r.maximum_relaxed_age && '(up to ' + r.maximum_relaxed_age + ')'].filter(Boolean).join(' ')).join(' · ')],
    [status === 'OPENING_SOON' ? 'Last date' : 'Start date', jobDate(status === 'OPENING_SOON' ? job.application_end_date : job.application_start_date)],
    ['Closing time', job.application_end_date && job.application_end_time && job.application_end_time + ' IST'],
    ['Conditions', extra && !description.includes(extra) && extra],
  ].filter(([, value]) => value);
  const rows = items => `<dl class="job-facts">${items.map(([name, value]) =>
    `<div><dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`;
  const metadata = [...new Set([job.recruitment_category || job.recruitment_scope, job.employment_type,
    ...(job.locations_list || [])].map(noticeFact).filter(Boolean))];
  const similar = relatedJobs.filter(j => !updateLabel(j) && ['OPEN','CLOSING_SOON'].includes(j.computed_application_status));
  const verified = jobDate(job.source_verified_at);
  const contentUpdated = jobDate(job.content_updated_at || job.updated_at);
  const canCheck = !inactive && (streamsOf(job).length || qualifications || job.minimum_age || job.maximum_age ||
    job.eligibility_rules?.some(rule => !JSON.stringify(rule).includes('MANUAL_VERIFICATION')));
  const badge = isUpdate ? '<span class="badge">Update</span>' :
    status === 'CLOSED' ? '<span class="badge">Applications Closed</span>' : renderStatusBadgeHtml(job);
  const missingQualification = !qualifications && !streamsOf(job).some(p=>p.routes?.length);
  const missing = !isUpdate && (missingQualification || !job.application_end_date);
  const taxonomyLinks = isUpdate ? [] : buildRelatedTaxonomyLinks(job);
  const seoSectionsHtml = renderSeoSectionsHtml(seoSections, seoFaqs, description);

  const bodyHtml = `<main id="main-content" class="container notice-page">
    <div class="notice-grid${similar.length ? '' : ' notice-grid--single'}">
      <article class="notice-panel">
        <header class="notice-heading">
          <div class="notice-bar">
            <a class="notice-back" href="/jobs"><svg class="icon icon--sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5m6 6l-6-6 6-6"/></svg>All jobs</a>
            <div class="notice-bar-actions">
              ${!isUpdate ? `<button type="button" class="bookmark-btn notice-action-btn" data-bookmark-job="${escapeHtml(job.job_id)}" aria-pressed="false" aria-label="Save job" title="Save job"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12a1 1 0 0 1 1 1v16l-7-4-7 4V5a1 1 0 0 1 1-1z"/></svg></button>` : ''}
              <button type="button" class="icon-btn notice-share notice-action-btn" data-share-job aria-label="Share job" title="Share"><svg class="icon" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-share"></use></svg></button>
            </div>
          </div>
          <div class="notice-byline">
            <span class="notice-byline-org">
              ${orgLogo ? `<img src="${escapeHtml(orgLogo)}" alt="${escapeHtml(orgName)} logo" width="24" height="24" class="notice-byline-logo" loading="eager" decoding="async">` : ''}
              ${orgPath && orgName ? `<a href="${escapeHtml(orgPath)}">${escapeHtml(orgName)}</a>` : `<span>${escapeHtml(orgName)}</span>`}
            </span>
            ${badge}
          </div>
          <h1>${escapeHtml(visibleH1)}</h1>
          <p class="notice-meta"${metadata.length ? '' : ' hidden'}>${escapeHtml(metadata.join(' · '))}<span class="hero-verdict" data-hero-verdict hidden></span></p>
        </header>
        <div class="notice-content">
          ${highlights.length ? `<dl class="notice-key">${highlights.map(([icon, label, value]) => `<div>
            <dt><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-${icon}"></use></svg>${label}</dt>
            <dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>` : ''}
          ${status === 'CLOSED' ? `<div class="notice-closed-note">Applications have closed. Preserved for eligibility, pattern and historical research. <a href="/jobs/latest">Browse active jobs</a></div>` : ''}
          ${actions}
          ${canCheck || exam ? `<div class="notice-tools">
            ${canCheck ? `<div id="ssr-job-eligibility-box" data-job-id="${escapeHtml(job.job_id)}">
              <a href="/login?redirect=${encodeURIComponent(canonicalPath)}">Check my eligibility</a></div>` : ''}
            ${job.age_cutoff_date ? `<a href="/tools/cutoff-age-calculator?cutoff=${encodeURIComponent(job.age_cutoff_date)}" data-age-calc-link>Calculate age</a>` : ''}
            ${exam ? `<a href="${calculatorPath(exam)}">${escapeHtml(exam.name)} marks calculator</a>` : ''}
          </div>` : ''}
          ${missing ? `<p class="notice-hint">${actions ? 'Check the official notice for ' + [missingQualification && 'qualifications', !job.application_end_date && 'the closing date'].filter(Boolean).join(' and ') + '.' : 'Some application details are unavailable.'}</p>` : ''}
          ${description && description !== job.job_title ? `<p class="job-description">${escapeHtml(job.job_description)}</p>` : ''}
          ${noticePosts(job,noticeJobs,escapeHtml,jobDisplayTitle)}
          ${renderStreams(job,escapeHtml)}
          ${vacancyTables(job,escapeHtml)}
          ${feeTableHtml}
          ${relaxTableHtml}
          ${facts.length ? `<section><h2>Job details</h2>${rows(facts)}</section>` : ''}
          ${seoSectionsHtml}
          ${relatedUpdates.length ? `<section><h2>Recruitment updates</h2>${relatedUpdates.map(u =>
            `<p><a href="/updates/${escapeHtml(u.slug || u.update_id)}">${escapeHtml(u.update_title)}</a> ${u.effective_date || u.published_at ? `<time datetime="${escapeHtml(String(u.effective_date || u.published_at).slice(0, 10))}">${escapeHtml(jobDate(u.effective_date || u.published_at))}</time>` : ''}</p>`).join('')}</section>` : ''}
          ${taxonomyLinks.length ? `<nav class="notice-tax-links" aria-label="Related Opportunities">
            <h2>Related opportunities</h2>
            <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
              ${taxonomyLinks.map((l) => `<a href="${escapeHtml(l.href)}" class="filter-chip">${escapeHtml(l.label)}</a>`).join('')}
            </div>
          </nav>` : ''}
          ${['OPEN', 'CLOSING_SOON'].includes(status) && job.application_end_date ? `<div class="reminder-cta">
            <button type="button" class="reminder-cta__btn" data-job-reminder data-title="${escapeHtml(title)}" data-org="${escapeHtml(job.organisation_abbr || job.organisation_name || '')}" data-end-date="${escapeHtml(String(job.application_end_date).slice(0, 10))}" data-end-time="${escapeHtml(job.application_end_time || '')}" data-apply-url="${escapeHtml(job.application_url || job.official_source_url || canonicalPath)}">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v4m-2-2h4"/></svg>
              <span>Set reminder</span>
            </button>
          </div>` : ''}
          <p class="notice-disclaimer">GovtMatch is an independent information platform. Final eligibility and selection terms are governed strictly by the official notification.</p>
          <footer class="notice-foot">
            ${noticeFact(job.advertisement_number) ? `<span>Advt. ${escapeHtml(job.advertisement_number)}</span>` : ''}
            ${showSource ? `<a href="${escapeHtml(source)}" target="_blank" rel="noopener noreferrer">Official website</a>` : ''}
            ${verified ? `<span>Source checked <time datetime="${escapeHtml(String(job.source_verified_at).slice(0, 10))}">${escapeHtml(verified)}</time></span>` : ''}
            ${contentUpdated && contentUpdated !== verified ? `<span>Updated <time datetime="${escapeHtml(String(job.content_updated_at || job.updated_at).slice(0, 10))}">${escapeHtml(contentUpdated)}</time></span>` : ''}
            <a href="/contact?job_id=${encodeURIComponent(job.job_id)}">Report an error</a>
          </footer>
        </div>
        <script type="application/json" id="gm-job-rules">${JSON.stringify({
          job_id: job.job_id,
          slug: job.slug,
          job_title: job.job_title,
          notification_id: job.notification_id,
          recruitment_scope: job.recruitment_scope,
          recruitment_category: job.recruitment_category,
          employment_type: job.employment_type,
          minimum_age: job.minimum_age,
          maximum_age: job.maximum_age,
          no_upper_age_limit: job.no_upper_age_limit,
          age_cutoff_date: job.age_cutoff_date,
          application_start_date: job.application_start_date,
          application_end_date: job.application_end_date,
          application_end_time: job.application_end_time,
          total_vacancies: job.total_vacancies,
          category_vacancies_json: job.category_vacancies_json,
          qualification_summary: job.qualification_summary,
          experience_summary: job.experience_summary,
          domicile_states: job.domicile_states,
          locations_json: job.locations_json,
          eligibility_rules: job.eligibility_rules || [],
          age_relaxations: job.age_relaxations || [],
        }).replace(/</g, '\\u003c')}</script>
      </article>
      ${similar.length ? `<aside class="notice-related"><h2>${status === 'CLOSED' ? 'Current active jobs' : 'Similar jobs'}</h2>${renderJobsTableHtml(similar, { compact: true, ariaLabel: status === 'CLOSED' ? 'Current active jobs' : 'Similar jobs' })}</aside>` : ''}
    </div>
  </main>`;

  return renderDocument({
    env,
    title: pageTitle,
    description: pageDesc,
    canonicalPath,
    assetVersion:ASSET_VERSION+'-notice12',
    ogTitle: job.og_title || pageTitle,
    ogDescription: job.og_description || pageDesc,
    ogImage: job.og_image_url || `${base}/assets/icons/icon-512.png`,
    robots: job.indexable === false || inactive ? 'noindex, follow' : 'index, follow',
    schemas,
    bodyHtml,
    bootPage: 'ssr',
  });
}

export function renderOrganisationSsrPage({ org, activeJobs = [], closedJobs = [], updates = [], env = {} }) {
  const name = org.organisation_name || org.name || org.abbr;
  const abbr = org.abbreviation || org.abbr || '';
  const slug = org.slug || slugify(abbr || name);
  const title = `${name}${abbr && abbr !== name ? ' (' + abbr + ')' : ''} Recruitment | GovtMatch`;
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
        ${org.official_recruitment_url || org.recruitment_portal || org.official_website || org.website ? `<a href="${escapeHtml(org.official_recruitment_url || org.recruitment_portal || org.official_website || org.website)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">${org.official_recruitment_url || org.recruitment_portal ? 'Official recruitment portal' : 'Official website'}</a>` : ''}
      </div>
      ${org.overview ? `<p style="font-size:0.8125rem;color:var(--text-secondary);margin-top:10px;">${escapeHtml(org.overview)}</p>` : ''}
    </section>

    <section style="margin-bottom:18px;">
      <h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:10px;">Active Notifications${activeJobs.length > 0 ? ` (${activeJobs.length})` : ''}</h2>
      ${
        activeJobs.length > 0
          ? renderJobsTableHtml(activeJobs, { ariaLabel: `${name} active notifications` })
          : renderEmptyStateHtml(
              'No open vacancies right now.',
              '',
              '/jobs',
              'Explore Active Jobs'
            )
      }
    </section>

    ${
      closedJobs.length > 0
        ? `<section style="margin-bottom:18px;"><h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:10px;">Recent &amp; Past Notifications</h2>${renderJobsTableHtml(closedJobs.slice(0, 6), { ariaLabel: `${name} past notifications` })}</section>`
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
      ${stateJobs.length ? renderJobsTableHtml(stateJobs, { ariaLabel: `${stateCfg.name} State Government jobs` }) : renderEmptyStateHtml(`No active ${stateCfg.name} State Govt notifications published yet`, '', '/jobs/state-government', 'All State Jobs')}
    </section>

    <section style="margin-bottom:20px;">
      <h2 style="font-size:1.05rem;font-weight:700;color:var(--navy);margin-bottom:10px;">Central &amp; PSU Jobs with Postings in ${escapeHtml(stateCfg.name)} (${centralPostedHere.length})</h2>
      ${centralPostedHere.length ? renderJobsTableHtml(centralPostedHere, { ariaLabel: `Central and PSU jobs in ${stateCfg.name}` }) : renderEmptyStateHtml(`No Central or PSU location-specific postings in ${stateCfg.name} right now`, '', '/jobs/central-government', 'Central Govt Jobs')}
    </section>
  </main>`;

  return renderDocument({
    env,
    title: stateCfg.title,
    description: stateCfg.description,
    canonicalPath,
    robots: totalCount > 0 ? 'index, follow' : 'noindex, follow',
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
      ${upcomingJobs.length ? renderJobsTableHtml(upcomingJobs.slice(0, 12), { ariaLabel: 'Upcoming deadlines' }) : renderEmptyStateHtml('No upcoming deadlines published yet', '', '/jobs', 'Browse Jobs')}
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
        <span class="sector-row__icon"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-sliders"></use></svg></span>
        <div class="tool-card__body"><div class="tool-card__title">CBT Marks Calculator</div><div class="tool-card__desc">Check marks from a response sheet link.</div></div>
        <svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-chevron-right"></use></svg>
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
  const headline = String(update.h1_title || update.update_title || '').trim();
  const description = String(update.meta_description || update.description || headline + ' recruitment update.').replace(/\s+/g, ' ').trim().slice(0, 160);
  const official = /^https?:\/\/[^\s]+$/i.test(update.official_url || '');
  const schema = buildUpdateArticleSchema(update, relatedJob, env);
  const breadcrumbs = [
    { name: 'Home', url: '/' },
    { name: 'Updates', url: '/updates' },
    { name: headline, url: canonicalPath },
  ];
  const summaryText = update.content_summary || update.description || 'Check the official announcement for details.';
  const bodyHtml = `<main id="main-content" class="prose-page card" style="padding:20px;margin:20px auto;">
    ${renderBreadcrumbs(breadcrumbs)}
    <span class="badge badge--info" style="margin-bottom:8px;">${escapeHtml(update.update_type || 'Recruitment Update')}</span>
    <h1 style="font-size:1.35rem;color:var(--navy);margin-bottom:6px;">${escapeHtml(headline)}</h1>
    <div style="font-size:0.75rem;color:var(--text-secondary);margin-bottom:14px;">Published <time datetime="${escapeHtml(String(update.published_at || '').slice(0, 10))}">${escapeHtml(formatDisplayDate(update.published_at))}</time>${update.effective_date && update.effective_date !== update.published_at?.slice(0, 10) ? ` &middot; Effective <time datetime="${escapeHtml(String(update.effective_date).slice(0, 10))}">${escapeHtml(formatDisplayDate(update.effective_date))}</time>` : ''}</div>
    <p style="font-size:0.9375rem;line-height:1.6;">${escapeHtml(summaryText)}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;">
      ${official ? `<a href="${escapeHtml(update.official_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">Official notice</a>` : ''}
      ${relatedJob ? `<a href="/jobs/${escapeHtml(relatedJob.slug)}" class="btn btn--secondary btn--sm">View Linked Job: ${escapeHtml(jobDisplayTitle(relatedJob))}</a>` : ''}
    </div>
    <p class="notice-disclaimer" style="margin-top:16px;">GovtMatch is an independent portal. Verify final schedules and instructions on the official notice.</p>
  </main>`;

  const seoTitle = update.seo_title ? (String(update.seo_title).includes('GovtMatch') ? update.seo_title : `${update.seo_title} | GovtMatch`) : `${headline} | GovtMatch`;
  return renderDocument({
    env,
    title: seoTitle,
    description,
    canonicalPath,
    ogTitle: update.og_title || seoTitle,
    ogDescription: update.og_description || description,
    robots: update.indexable === false ? 'noindex, follow' : 'index, follow',
    schemas: [buildBreadcrumbSchema(breadcrumbs, env), schema],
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

export function renderListing(env,active,url,hasFilters=false,page=1) {
  const relatedLinksHtml = `<h2 style="font-size:0.95rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Browse by category</h2>
    <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
      ${Object.values(CATEGORY_LANDINGS).map((c) => `<a href="/jobs/${c.slug}" class="filter-chip">${c.h1}</a>`).join('')}
      <a href="/jobs/qualification/10th-pass" class="filter-chip">10th Pass</a>
      <a href="/jobs/qualification/12th-pass" class="filter-chip">12th Pass</a>
      <a href="/jobs/qualification/diploma" class="filter-chip">Diploma</a>
      <a href="/jobs/qualification/btech" class="filter-chip">B.Tech</a>
      <a href="/jobs/branch/computer-science" class="filter-chip">CSE &amp; IT</a>
    </div>`;

  return renderJobsInteractiveSsrPage({
    env,
    jobs: active,
    page: Math.min(page, Math.ceil(active.length / 12) || 1),
    query: url.searchParams.get('q') || '',
    title: hasFilters ? 'Government Job Search | GovtMatch' : 'Government Jobs in India | GovtMatch',
    h1: 'Government jobs',
    description: 'Search and explore verified Central, State, PSU, Banking, and Railway government recruitment notifications matched to your eligibility.',
    breadcrumbs: [
      { name: 'Home', url: '/' },
      { name: 'Government Jobs', url: '/jobs' },
    ],
    relatedLinksHtml,
    indexable: !hasFilters,
    hasSearchQuery: hasFilters,
  });
}
