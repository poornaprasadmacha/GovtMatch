import { hasPremium, renderAvatar, renderMembershipBadge, renderViewSwitcher } from './account.js?v=20261230c';
/**
 * GovtMatch - Reusable UI Shell, SVG Logo, Compact Job Cards & Mobile Navigation
 */

import { esc, formatDate, daysUntil } from './utils.js?v=20261230c';

export function iconSvg(id, cls = 'icon') {
  return `<svg class="${esc(cls)}" aria-hidden="true"><use href="/assets/svg/icons.svg#${esc(id)}"></use></svg>`;
}

export function renderLogo({ href = '/' } = {}) {
  return `
    <a class="brand-logo" href="${esc(href)}" aria-label="GovtMatch Home">
      <span class="brand-logo__shield" aria-hidden="true">
        <img src="/assets/images/shield.webp" alt="" width="37" height="42" class="brand-logo__shield-img" decoding="async">
      </span>
      <span class="brand-logo__text">
        <span class="brand-logo__name">
          <span class="brand-logo__govt">Govt</span><span class="brand-logo__match">Match</span>
        </span>
        <span class="brand-logo__sub">by <span class="brand-logo__ceeras">CEERAS</span></span>
      </span>
    </a>
  `;
}

export function mountBottomNav(activePage, { authenticated = true } = {}) {
  document.body.classList.add('has-bottom-nav');
  let bNav = document.getElementById('mobile-bottom-nav');
  if (!bNav) {
    bNav = document.createElement('nav');
    bNav.id = 'mobile-bottom-nav';
    bNav.className = 'mobile-bottom-nav';
    bNav.setAttribute('aria-label', 'Primary Mobile Navigation');
    document.body.appendChild(bNav);
  }
  const bottomItems = authenticated
    ? [
        { key: 'dashboard', href: '/dashboard', label: 'Home', icon: 'icon-home' },
        { key: 'jobs', href: '/jobs', label: 'Jobs', icon: 'icon-briefcase' },
        { key: 'saved', href: '/saved-jobs', label: 'Saved', icon: 'icon-bookmark' },
        { key: 'updates', href: '/updates', label: 'Updates', icon: 'icon-bell' },
        { key: 'profile', href: '/profile', label: 'Profile', icon: 'icon-user' },
      ]
    : [
        { key: 'home', href: '/', label: 'Home', icon: 'icon-home' },
        { key: 'jobs', href: '/jobs', label: 'Jobs', icon: 'icon-briefcase' },
        { key: 'updates', href: '/updates', label: 'Updates', icon: 'icon-bell' },
        { key: 'login', href: '/login', label: 'Sign In', icon: 'icon-user' },
      ];
  bNav.classList.toggle('mobile-bottom-nav--six', bottomItems.length === 6);
  bNav.innerHTML = `
    <div class="mobile-bottom-nav__list">
      ${bottomItems.map((it) => `
        <a class="mobile-bottom-nav__item" href="${it.href}" ${activePage === it.key ? 'aria-current="page"' : ''}>
          ${iconSvg(it.icon)}
          <span>${esc(it.label)}</span>
        </a>
      `).join('')}
    </div>
  `;
}

export function showDemoBannerIfNeeded(isDemo) {
  if (!isDemo || document.getElementById('gm-demo-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'gm-demo-banner';
  banner.className = 'demo-banner';
  banner.textContent = 'Demo Mode: Sample records only.';
  document.body.prepend(banner);
}

export function mountPublicShell({ activePath = window.location.pathname, user = null, demoMode = false } = {}) {
  showDemoBannerIfNeeded(demoMode);
  const headerEl = document.getElementById('site-header');
  if (headerEl) {
    const navLinks = [
      { href: user ? '/dashboard' : '/', label: user ? 'Dashboard' : 'Home' },
      { href: '/jobs', label: 'Jobs' },
      { href: '/updates', label: 'Updates' },
      hasPremium(user) ? { href: '/membership', label: 'My membership' } : { href: '/pricing', label: 'Premium' },
    ];
    headerEl.className = 'site-header';
    headerEl.innerHTML = `
      <div class="container site-header__inner">
        ${renderLogo({ href: user ? '/dashboard' : '/' })}
        <nav class="site-nav" aria-label="Primary Navigation">
          ${navLinks.map((l) => `<a class="site-nav__link" href="${l.href}" ${activePath.replace(/\/$/, '') === l.href.replace(/\/$/, '') ? 'aria-current="page"' : ''}>${esc(l.label)}</a>`).join('')}
        </nav>
        <div class="site-header__actions">
          ${['ADMIN', 'SUPER_ADMIN'].includes(user?.admin_role) ? `<a href="/admin" class="btn btn--secondary btn--sm mobile-hidden-btn">View as Admin</a>` : ''}
          <a href="/jobs" class="icon-btn" aria-label="Search jobs">${iconSvg('icon-search')}</a>
          <a href="/updates" class="icon-btn" aria-label="Recruitment updates">${iconSvg('icon-bell')}</a>
          ${user
            ? `<a href="/profile" class="member-link" aria-label="Profile">${renderAvatar(user)}</a>`
            : `<a href="/login" class="icon-btn mobile-only-flex" aria-label="Sign in">${iconSvg('icon-user')}</a>
               <a href="/login" class="btn btn--primary btn--sm mobile-hidden-btn" style="margin-left:4px;">Sign In</a>`}
        </div>
      </div>
    `;
  }

  if (user) {
    const pathMap = { '/jobs': 'jobs', '/updates': 'updates', '/saved-jobs': 'saved', '/profile': 'profile', '/dashboard': 'dashboard' };
    mountBottomNav(pathMap[activePath] || (activePath.startsWith('/jobs') ? 'jobs' : ''), { authenticated: true });
  } else {
    const guestMap = { '/': 'home', '/jobs': 'jobs', '/job': 'jobs', '/updates': 'updates', '/pricing': 'pricing', '/login': 'login' };
    mountBottomNav(guestMap[activePath] || (activePath.startsWith('/jobs') ? 'jobs' : ''), { authenticated: false });
  }

  const footerEl = document.getElementById('site-footer');
  if (footerEl) {
    footerEl.className = 'site-footer';
    footerEl.innerHTML = `
      <div class="site-footer__art" aria-hidden="true">
        <picture>
          <source media="(max-width: 767.98px)" srcset="/assets/images/footer-mobile-v2.webp" type="image/webp">
          <source media="(min-width: 768px)" srcset="/assets/images/footer-desktop-v2.webp" type="image/webp">
          <img
            src="/assets/images/footer-desktop-v2.webp"
            alt=""
            width="1920"
            height="597"
            loading="lazy"
            decoding="async"
            class="site-footer__img"
          >
        </picture>
      </div>
      <div class="site-footer__body">
        <div class="container">
          <div class="site-footer__grid">
            <div class="site-footer__brand">
              ${renderLogo({ href: user ? '/dashboard' : '/', dark: true })}
              <p class="site-footer__tagline">Right Jobs. Right Eligibility.</p>
            </div>
            <div>
              <div class="site-footer__heading">Platform</div>
              <ul class="site-footer__list">
                <li><a href="/jobs">Government Jobs</a></li>
                <li><a href="/updates">Updates</a></li>
                <li>${hasPremium(user) ? '<a href="/membership">My membership</a>' : '<a href="/pricing">Premium (&#8377;49/yr)</a>'}</li>
                <li><a href="/help">Help</a></li>
              </ul>
            </div>
            <div>
              <div class="site-footer__heading">GovtMatch</div>
              <ul class="site-footer__list">
                <li><a href="/about">About</a></li>
                <li><a href="/contact">Contact</a></li>
                <li><a href="/disclaimer">Disclaimer</a></li>
                <li><a href="/admin/login">Admin</a></li>
              </ul>
            </div>
            <div>
              <div class="site-footer__heading">Legal</div>
              <ul class="site-footer__list">
                <li><a href="/privacy">Privacy Policy</a></li>
                <li><a href="/terms">Terms</a></li>
                <li><a href="/refund">Refund Policy</a></li>
              </ul>
            </div>
          </div>
          <div class="site-footer__bottom">
            <span>&copy; ${new Date().getFullYear()} GovtMatch. All rights reserved.</span>
            <span>govtmatch.ceeras.in</span>
          </div>
        </div>
      </div>
    `;
  }
}

export function mountUserShell({ activePage = 'dashboard', user = null, onLogout = null, demoMode = false } = {}) {
  showDemoBannerIfNeeded(demoMode);
  const sidebarItems = [
    { key: 'dashboard', href: '/dashboard', label: 'Home', icon: 'icon-home' },
    { key: 'exam-scores', href: '/my-exam-scores', label: 'My Exam Scores', icon: 'icon-file' },
    { key: 'eligible', href: '/eligible-jobs', label: 'Eligible Jobs', icon: 'icon-check-circle' },
    { key: 'jobs', href: '/jobs', label: 'All Jobs', icon: 'icon-briefcase' },
    { key: 'saved', href: '/saved-jobs', label: 'Saved', icon: 'icon-bookmark' },
    { key: 'updates', href: '/updates', label: 'Updates', icon: 'icon-bell' },
    { key: 'applications', href: '/applications', label: 'Applications', icon: 'icon-file' },
    { key: 'calendar', href: '/calendar', label: 'Calendar', icon: 'icon-calendar' },
    { key: 'preferences', href: '/preferences', label: 'Notifications', icon: 'icon-mail' },
    { key: 'membership', href: '/membership', label: 'Membership', icon: 'icon-credit-card' },
    { key: 'profile', href: '/profile', label: 'Profile', icon: 'icon-user' },
  ];

  const sidebarEl = document.getElementById('app-sidebar');
  if (sidebarEl) {
    sidebarEl.className = 'app-sidebar';
    sidebarEl.innerHTML = `
      <div class="app-sidebar__head">
        ${renderLogo({ href: '/dashboard' })}
      </div>
      <nav class="app-sidebar__nav" aria-label="Dashboard Navigation">
        ${sidebarItems.map((item) => `
          <a class="sidebar-link" href="${item.href}" ${activePage === item.key ? 'aria-current="page"' : ''}>
            ${iconSvg(item.icon)}
            <span class="sidebar-label">${esc(item.label)}</span>
          </a>
        `).join('')}
        <button type="button" class="sidebar-link" id="sidebar-logout-btn" style="border:none;background:transparent;width:100%;text-align:left;margin-top:auto;color:var(--error);">
          ${iconSvg('icon-logout')}
          <span class="sidebar-label">Sign Out</span>
        </button>
      </nav>
    `;
    document.getElementById('sidebar-logout-btn')?.addEventListener('click', () => {
      if (onLogout) onLogout();
      else import('./auth.js?v=20261230c').then(({ logoutUser }) => logoutUser());
    });
  }

  const topbarEl = document.getElementById('app-topbar');
  if (topbarEl) {

    topbarEl.className = 'app-topbar';
    topbarEl.innerHTML = `
      <div class="app-topbar__left">
        <div class="desktop-hidden-btn">${renderLogo({ href: '/dashboard' })}</div>
        ${['dashboard', 'profile', 'membership'].includes(activePage)
          ? `<span class="workspace-title">${activePage === 'dashboard' ? 'Dashboard' : 'My account'}</span>`
          : `<a class="topbar-plan" href="/membership">${renderMembershipBadge(user)}</a>`}
      </div>
      <div class="app-topbar__right" style="gap:4px;">
        <a href="/jobs" class="icon-btn" aria-label="Search jobs">${iconSvg('icon-search')}</a>
        <a href="/updates" class="icon-btn" aria-label="Notifications">${iconSvg('icon-bell')}</a>
        <a href="/profile" class="member-link" aria-label="Profile">${renderAvatar(user)}</a>
      </div>
    `;
  }

  if (topbarEl && user?.admin_role) {
    topbarEl.parentElement.querySelector('.view-switch')?.remove();
    topbarEl.insertAdjacentHTML('afterend', renderViewSwitcher(user));
  }

  // Exact 5 primary mobile bottom navigation destinations: Home, Jobs, Saved, Updates, Profile
  mountBottomNav(['dashboard', 'eligible'].includes(activePage) ? 'dashboard' : activePage);
}

export function mountAdminShell({ activePage = 'overview', user = null, pageTitle = 'Admin', onLogout = null, demoMode = false } = {}) {
  showDemoBannerIfNeeded(demoMode);
  const adminNav = [
    { key: 'overview', href: '/admin', label: 'Overview', icon: 'icon-home' },
    { key: 'exam-analytics', href: '/admin/exam-analytics', label: 'Exam Analytics', icon: 'icon-file' },
    { key: 'notifications', href: '/admin/notifications', label: 'Notifications', icon: 'icon-file' },
    { key: 'add-notification', href: '/admin/add-notification', label: 'Publish Job', icon: 'icon-briefcase' },
    { key: 'job-posts', href: '/admin/job-posts', label: 'Posts', icon: 'icon-check-circle' },
    { key: 'organisations', href: '/admin/organisations', label: 'Orgs', icon: 'icon-building' },
    { key: 'updates', href: '/admin/updates', label: 'Updates', icon: 'icon-bell' },
    { key: 'rules', href: '/admin/eligibility-rules', label: 'Rules', icon: 'icon-sliders' },
    { key: 'users', href: '/admin/users', label: 'Users', icon: 'icon-user' },
    { key: 'subscriptions', href: '/admin/subscriptions', label: 'Members', icon: 'icon-shield' },
    { key: 'payments', href: '/admin/payments', label: 'Payments', icon: 'icon-credit-card' },
    { key: 'emails', href: '/admin/emails', label: 'Emails', icon: 'icon-mail' },
    { key: 'seo', href: '/admin/seo', label: 'SEO', icon: 'icon-search' },
    { key: 'reports', href: '/admin/reports', label: 'Reports', icon: 'icon-alert-circle' },
    { key: 'audit-logs', href: '/admin/audit-logs', label: 'Audit', icon: 'icon-clock' },
    { key: 'administrators', href: '/admin/administrators', label: 'Admins', icon: 'icon-shield' },
    { key: 'settings', href: '/admin/settings', label: 'Settings', icon: 'icon-sliders' },
  ];

  const sidebarEl = document.getElementById('admin-sidebar');
  if (sidebarEl) {
    sidebarEl.className = 'app-sidebar admin-sidebar';
    sidebarEl.innerHTML = `
      <div class="app-sidebar__head">
        ${renderLogo({ href: '/admin', dark: true })}
        <button type="button" id="admin-mobile-close" class="icon-btn desktop-hidden-btn" aria-label="Close menu">&times;</button>
      </div>
      <div class="sidebar-section-title">Admin</div>
      <nav class="app-sidebar__nav" aria-label="Admin Navigation">
        ${adminNav.map((item) => `
          <a class="sidebar-link" href="${item.href}" ${activePage === item.key ? 'aria-current="page"' : ''}>
            ${iconSvg(item.icon)}
            <span class="sidebar-label">${esc(item.label)}</span>
          </a>
        `).join('')}
        <button type="button" class="sidebar-link" id="admin-logout-btn" style="border:none;background:transparent;width:100%;text-align:left;margin-top:auto;color:#FCA5A5;">
          ${iconSvg('icon-logout')}
          <span class="sidebar-label">Sign Out</span>
        </button>
      </nav>
    `;
    document.getElementById('admin-logout-btn')?.addEventListener('click', () => {
      if (onLogout) onLogout();
      else import('./auth.js?v=20261230c').then(({ logoutUser }) => logoutUser());
    });
  }

  const topbarEl = document.getElementById('admin-topbar');
  if (topbarEl) {
    topbarEl.className = 'app-topbar';
    topbarEl.innerHTML = `
      <div class="app-topbar__left">
        <button type="button" class="icon-btn desktop-hidden-btn" id="admin-mobile-open" aria-label="Open menu">
          ${iconSvg('icon-menu')}
        </button>
        <h1 style="font-size:1rem;font-weight:700;color:var(--navy);">${esc(pageTitle)}</h1>
      </div>
      <div class="app-topbar__right">
        <span class="badge badge--navy">${esc(user?.admin_role || 'ADMIN')}</span>
        <a href="/jobs" class="btn btn--sm btn--secondary">Jobs</a>
      </div>
    `;
    const toggle = document.getElementById('admin-mobile-open');
    const setMenu = open => {
      sidebarEl?.classList.toggle('is-mobile-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      if (open) sidebarEl?.querySelector('a')?.focus();
    };
    document.getElementById('admin-mobile-close')?.addEventListener('click', () => {
      setMenu(false);
      toggle.focus();
    });
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', sidebarEl?.id || 'admin-sidebar');
    toggle.onclick = () => setMenu(!sidebarEl?.classList.contains('is-mobile-open'));
    document.addEventListener('click', event => {
      if (!sidebarEl?.contains(event.target) && !toggle.contains(event.target)) setMenu(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && sidebarEl?.classList.contains('is-mobile-open')) {
        setMenu(false);
        toggle.focus();
      }
    });
    topbarEl.parentElement.querySelector('.view-switch')?.remove();
    topbarEl.insertAdjacentHTML('afterend', renderViewSwitcher(user, true));

    if (!document.getElementById('admin-mobile-tabs')) {
      const strip = document.createElement('nav');
      strip.id = 'admin-mobile-tabs';
      strip.className = 'admin-mobile-tabs';
      strip.setAttribute('aria-label', 'Quick Admin Sections');
      strip.innerHTML = adminNav.slice(0, 10).map((item) => `
        <a href="${item.href}" class="filter-chip ${activePage === item.key ? 'is-active' : ''}">${esc(item.label)}</a>
      `).join('');
      (topbarEl.parentElement.querySelector('.view-switch') || topbarEl).insertAdjacentElement('afterend', strip);
    }
  }
}

export function renderEligibilityBadge(status) {
  switch (status) {
    case 'ELIGIBLE':
      return `<span class="badge badge--success">${iconSvg('icon-check-circle', 'icon icon--sm')} Eligible</span>`;
    case 'POTENTIALLY_ELIGIBLE':
      return `<span class="badge badge--info">${iconSvg('icon-alert-circle', 'icon icon--sm')} Potential</span>`;
    case 'NEEDS_VERIFICATION':
      return `<span class="badge badge--warning">${iconSvg('icon-alert-circle', 'icon icon--sm')} Verify</span>`;
    case 'NOT_ELIGIBLE':
      return `<span class="badge badge--error">${iconSvg('icon-x-circle', 'icon icon--sm')} Not eligible</span>`;
    default:
      return '';
  }
}

export function renderAppStatusBadge(status, endDate) {
  if (status === 'CANCELLED') return `<span class="badge badge--error">Cancelled</span>`;
  if (status === 'CLOSED') return `<span class="badge">Closed</span>`;
  if (status === 'OPENING_SOON') return `<span class="badge badge--info">Soon</span>`;
  const days = daysUntil(endDate);
  if (days !== null && days >= 0 && days <= 7) {
    return `<span class="badge badge--warning">${days === 0 ? 'Closes today' : `${days}d left`}</span>`;
  }
  return `<span class="badge badge--teal">Open</span>`;
}

export function getOrgMonogram(name, abbr) {
  const src = String(abbr || name || 'GM').replace(/sample[- ]?/i, '').trim();
  if (abbr && src.length <= 5) return src.toUpperCase();
  const words = src.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0] + (words[2]?.[0] || '')).toUpperCase();
  return src.slice(0, 3).toUpperCase();
}

const ORG_LOGO_MAP = {
  bel: '/assets/images/organisations/bel.webp',
  hal: '/assets/images/organisations/hal.webp',
  csir: '/assets/images/organisations/csir.webp',
  ibps: '/assets/images/organisations/ibps.webp',
  'exim-bank': '/assets/images/organisations/exim-bank.webp',
  eximbank: '/assets/images/organisations/exim-bank.webp',
  aiims: '/assets/images/organisations/aiims.webp',
  bhel: '/assets/images/organisations/bhel.svg',
  ecil: '/assets/images/organisations/ecil.svg',
  gail: '/assets/images/organisations/gail.svg',
  icar: '/assets/images/organisations/icar.svg',
  iocl: '/assets/images/organisations/iocl.svg',
  isro: '/assets/images/organisations/isro.svg',
  ntpc: '/assets/images/organisations/ntpc.svg',
  ongc: '/assets/images/organisations/ongc.svg',
  rbi: '/assets/images/organisations/rbi.svg',
  rrb: '/assets/images/organisations/rrb.svg',
  sail: '/assets/images/organisations/sail.svg',
  sbi: '/assets/images/organisations/sbi.svg',
};

export function getOrgLogoPath(slug, abbr) {
  const keys = [slug, abbr]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, ''));
  for (const k of keys) {
    if (ORG_LOGO_MAP[k]) return ORG_LOGO_MAP[k];
  }
  return null;
}

export function renderJobCard(job, { showSave = true, isSaved = false, selected = false } = {}) {
  const eligStatus = job.eligibility_status || job.eligibility?.overall_status || null;
  const monogram = getOrgMonogram(job.organisation_name, job.organisation_abbr);
  const logoPath = getOrgLogoPath(job.organisation_slug, job.organisation_abbr);
  const salaryText = job.salary_min
    ? `₹${Number(job.salary_min).toLocaleString('en-IN')}+`
    : (job.pay_level || '');
  const expText = job.experience_summary || 'Fresher';
  const deadline = formatDate(job.application_end_date);
  const vacText = job.total_vacancies ? `${job.total_vacancies} posts` : '';
  const jobUrl = job.slug ? `/jobs/${encodeURIComponent(job.slug)}` : `/job?id=${encodeURIComponent(job.job_id)}`;

  return `
    <article class="job-card ${selected ? 'is-selected' : ''}" data-job-id="${esc(job.job_id)}" data-href="${esc(jobUrl)}">
      <div class="job-card__top">
        <div class="job-card__identity">
          ${logoPath ? `<div class="org-logo-box org-logo-box--sm"><img src="${esc(logoPath)}" alt="${esc(job.organisation_abbr || job.organisation_name || 'Organisation')} logo" loading="lazy" decoding="async"></div>` : `<div class="org-monogram" aria-hidden="true">${esc(monogram)}</div>`}
          <span class="job-card__org">${esc(job.organisation_name || job.organisation_abbr || 'Government Organisation')}</span>
        </div>
        <div class="job-card__actions">
          ${eligStatus ? renderEligibilityBadge(eligStatus) : renderAppStatusBadge(job.computed_application_status, job.application_end_date)}
          ${showSave ? `
            <button type="button" class="bookmark-btn save-job-btn ${isSaved ? 'is-saved' : ''}" data-job-id="${esc(job.job_id)}" aria-pressed="${isSaved ? 'true' : 'false'}" aria-label="${isSaved ? 'Remove bookmark' : 'Save job'}">
              ${iconSvg('icon-bookmark', 'icon icon--sm')}
            </button>
          ` : ''}
        </div>
      </div>

      <div class="job-card__title-row">
        <h3 class="job-card__title">
          <a href="${esc(jobUrl)}" class="job-card-link">${esc(job.job_title)}</a>
        </h3>
        <span style="color:var(--text-secondary);flex-shrink:0;" aria-hidden="true">${iconSvg('icon-chevron-right', 'icon icon--sm')}</span>
      </div>

      <div class="job-card__summary-line">
        <span class="job-card__summary-item">${iconSvg('icon-file', 'icon icon--sm')} ${esc(job.qualification_summary || 'Check official PDF')}</span>
        <span class="job-card__summary-item">&middot; ${esc(expText)}</span>
        ${vacText ? `<span class="job-card__summary-item">&middot; ${esc(vacText)}</span>` : ''}
        ${salaryText ? `<span class="job-card__summary-item">&middot; ${esc(salaryText)}</span>` : ''}
        <span class="job-card__summary-item" style="color:var(--navy);font-weight:500;">${iconSvg('icon-clock', 'icon icon--sm')} ${esc(deadline)}</span>
      </div>
    </article>
  `;
}

export function renderEmptyState({ title, description, actionHtml = '' }) {
  return `
    <div class="empty-state">
      ${iconSvg('icon-briefcase', 'empty-state__icon')}
      <h3 class="empty-state__title">${esc(title)}</h3>
      ${description ? `<p class="empty-state__desc">${esc(description)}</p>` : ''}
      ${actionHtml}
    </div>
  `;
}
