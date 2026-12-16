/**
 * GovtMatch by CEERAS - Reusable UI Shell, SVG Logo, Job Cards & State Components
 */

import { esc, safeJson, formatDate, daysUntil } from './utils.js';

export function iconSvg(id, cls = 'icon') {
  return `<svg class="${esc(cls)}" aria-hidden="true"><use href="/assets/svg/icons.svg#${esc(id)}"></use></svg>`;
}

export function renderLogo({ href = '/', dark = false } = {}) {
  return `
    <a class="brand-logo" href="${esc(href)}" aria-label="GovtMatch by CEERAS Home">
      <svg class="brand-logo__shield" viewBox="0 0 36 40" fill="none" aria-hidden="true">
        <path d="M18 2L4 7.5V18.5C4 27.6 10 34.8 18 38C26 34.8 32 27.6 32 18.5V7.5L18 2Z" fill="#E8F5F4" stroke="${dark ? '#FFFFFF' : '#102A43'}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M18 5.4L7.2 9.7V18.4C7.2 25.5 11.8 31.3 18 34.1C24.2 31.3 28.8 25.5 28.8 18.4V9.7L18 5.4Z" fill="#FFFFFF" stroke="#027F81" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M12.5 19.5L16.2 23.2L24 15.2" stroke="#027F81" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <span class="brand-logo__text">
        <span class="brand-logo__name">
          <span class="brand-logo__govt">Govt</span><span class="brand-logo__match">Match</span>
        </span>
        <span class="brand-logo__sub">by <span class="brand-logo__ceeras">CEERAS</span></span>
      </span>
    </a>
  `;
}

export function showDemoBannerIfNeeded(isDemo) {
  if (!isDemo || document.getElementById('gm-demo-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'gm-demo-banner';
  banner.className = 'demo-banner';
  banner.textContent = 'LOCAL DEMONSTRATION MODE: Displaying sample recruitment records and sample profiles for UI testing. Disabled in production.';
  const appMain = document.querySelector('.app-main');
  if (appMain) {
    appMain.prepend(banner);
  } else {
    document.body.prepend(banner);
  }
}

export function mountPublicShell({ activePath = '/', user = null, demoMode = false } = {}) {
  showDemoBannerIfNeeded(demoMode);
  const headerEl = document.getElementById('site-header');
  if (headerEl) {
    const navLinks = [
      { href: '/', label: 'Home' },
      { href: '/jobs.html', label: 'Government Jobs' },
      { href: '/#how-it-works', label: 'How It Works' },
      { href: '/pricing.html', label: 'Pricing' },
    ];
    headerEl.className = 'site-header';
    headerEl.innerHTML = `
      <div class="container site-header__inner">
        ${renderLogo({ href: '/' })}
        <nav class="site-nav" aria-label="Primary Navigation">
          ${navLinks.map((l) => `<a class="site-nav__link" href="${l.href}" ${activePath === l.href ? 'aria-current="page"' : ''}>${esc(l.label)}</a>`).join('')}
        </nav>
        <div class="site-header__actions">
          ${user
            ? `<a href="/dashboard.html" class="btn btn--primary btn--sm">Dashboard</a>`
            : `<a href="/login.html" class="btn btn--secondary btn--sm">Sign In</a>
               <a href="/login.html?intent=start" class="btn btn--primary btn--sm">Get Started</a>`}
        </div>
        <button type="button" class="mobile-menu-btn" id="mobile-menu-toggle" aria-expanded="false" aria-controls="mobile-drawer" aria-label="Toggle navigation menu">
          ${iconSvg('icon-menu')}
        </button>
      </div>
      <div class="mobile-drawer" id="mobile-drawer">
        <nav class="mobile-drawer__links" aria-label="Mobile Navigation">
          ${navLinks.map((l) => `<a class="sidebar-link" href="${l.href}">${esc(l.label)}</a>`).join('')}
          <hr style="border:none;border-top:1px solid var(--border);margin:6px 0;">
          ${user
            ? `<a class="btn btn--primary btn--sm" href="/dashboard.html">Go to Dashboard</a>`
            : `<a class="btn btn--secondary btn--sm" href="/login.html">Sign In</a>
               <a class="btn btn--primary btn--sm" href="/login.html?intent=start">Get Started</a>`}
        </nav>
      </div>
    `;
    const toggleBtn = document.getElementById('mobile-menu-toggle');
    const drawer = document.getElementById('mobile-drawer');
    if (toggleBtn && drawer) {
      toggleBtn.addEventListener('click', () => {
        const open = drawer.classList.toggle('is-open');
        toggleBtn.setAttribute('aria-expanded', String(open));
      });
    }
  }

  const footerEl = document.getElementById('site-footer');
  if (footerEl) {
    footerEl.className = 'site-footer';
    footerEl.innerHTML = `
      <div class="container">
        <div class="site-footer__grid">
          <div>
            ${renderLogo({ href: '/', dark: true })}
            <p style="margin-top:12px;font-size:0.875rem;color:#BCCCDC;">Right Jobs. Right Eligibility.<br>by CEERAS</p>
          </div>
          <div>
            <div class="site-footer__heading">Platform</div>
            <ul class="site-footer__list">
              <li><a href="/jobs.html">Government Jobs</a></li>
              <li><a href="/updates.html">Recruitment Updates</a></li>
              <li><a href="/pricing.html">Premium Membership (INR 49/yr)</a></li>
              <li><a href="/help.html">Help and Support</a></li>
            </ul>
          </div>
          <div>
            <div class="site-footer__heading">Company</div>
            <ul class="site-footer__list">
              <li><a href="/about.html">About GovtMatch</a></li>
              <li><a href="/contact.html">Contact Us</a></li>
              <li><a href="/disclaimer.html">Disclaimer</a></li>
              <li><a href="/admin/login.html">Admin Portal</a></li>
            </ul>
          </div>
          <div>
            <div class="site-footer__heading">Legal & Privacy</div>
            <ul class="site-footer__list">
              <li><a href="/privacy.html">Privacy Policy</a></li>
              <li><a href="/terms.html">Terms and Conditions</a></li>
              <li><a href="/refund.html">Refund & Cancellation</a></li>
            </ul>
          </div>
        </div>
        <div class="site-footer__bottom">
          <span>&copy; ${new Date().getFullYear()} CEERAS. All rights reserved.</span>
          <span>govtmatch.ceeras.in</span>
        </div>
      </div>
    `;
  }
}

export function mountUserShell({ activePage = 'dashboard', user = null, onLogout = null, demoMode = false } = {}) {
  showDemoBannerIfNeeded(demoMode);
  const sidebarItems = [
    { key: 'dashboard', href: '/dashboard.html', label: 'Overview', icon: 'icon-home' },
    { key: 'eligible', href: '/eligible-jobs.html', label: 'Eligible Jobs', icon: 'icon-check-circle' },
    { key: 'jobs', href: '/jobs.html', label: 'All Government Jobs', icon: 'icon-briefcase' },
    { key: 'saved', href: '/saved-jobs.html', label: 'Saved Jobs', icon: 'icon-bookmark' },
    { key: 'applications', href: '/applications.html', label: 'My Applications', icon: 'icon-file' },
    { key: 'calendar', href: '/calendar.html', label: 'Recruitment Calendar', icon: 'icon-calendar' },
    { key: 'updates', href: '/updates.html', label: 'Latest Updates', icon: 'icon-bell' },
    { key: 'preferences', href: '/preferences.html', label: 'Email Preferences', icon: 'icon-mail' },
    { key: 'profile', href: '/profile.html', label: 'My Profile', icon: 'icon-user' },
    { key: 'membership', href: '/membership.html', label: 'Membership', icon: 'icon-credit-card' },
    { key: 'help', href: '/help.html', label: 'Help and Support', icon: 'icon-help' },
  ];

  const sidebarEl = document.getElementById('app-sidebar');
  if (sidebarEl) {
    sidebarEl.className = 'app-sidebar';
    sidebarEl.innerHTML = `
      <div class="app-sidebar__head">
        ${renderLogo({ href: '/dashboard.html' })}
        <button type="button" class="btn btn--sm btn--ghost" id="sidebar-collapse-btn" aria-label="Collapse sidebar">
          ${iconSvg('icon-chevron-left', 'icon icon--sm')}
        </button>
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
    document.getElementById('sidebar-collapse-btn')?.addEventListener('click', () => {
      sidebarEl.classList.toggle('is-collapsed');
    });
    document.getElementById('sidebar-logout-btn')?.addEventListener('click', () => {
      if (onLogout) onLogout();
    });
  }

  const topbarEl = document.getElementById('app-topbar');
  if (topbarEl) {
    const firstName = (user?.full_name || 'Aspirant').split(' ')[0];
    const isPrem = Boolean(user?.is_premium || user?.role === 'PREMIUM' || user?.admin_role);
    topbarEl.className = 'app-topbar';
    topbarEl.innerHTML = `
      <div class="app-topbar__left">
        <button type="button" class="mobile-menu-btn" id="mobile-sidebar-open" aria-label="Open navigation">
          ${iconSvg('icon-menu')}
        </button>
        <div>
          <strong style="color:var(--navy);font-size:0.9375rem;">Hello, ${esc(firstName)}</strong>
          <span class="badge ${isPrem ? 'badge--teal' : 'badge--navy'}" style="margin-left:8px;">
            ${isPrem ? 'Premium Member' : 'Free Plan'}
          </span>
        </div>
      </div>
      <div class="app-topbar__right">
        <a href="/updates.html" class="btn btn--sm btn--ghost" aria-label="Recruitment Updates">${iconSvg('icon-bell')}</a>
        <a href="/profile.html" class="btn btn--sm btn--secondary">${iconSvg('icon-user', 'icon icon--sm')} Profile</a>
      </div>
    `;
    document.getElementById('mobile-sidebar-open')?.addEventListener('click', () => {
      sidebarEl?.classList.toggle('is-mobile-open');
    });
  }

  // Mobile Bottom Navigation
  if (!document.getElementById('mobile-bottom-nav')) {
    const bNav = document.createElement('nav');
    bNav.id = 'mobile-bottom-nav';
    bNav.className = 'mobile-bottom-nav';
    bNav.setAttribute('aria-label', 'Mobile Bottom Navigation');
    const bottomItems = [
      { key: 'dashboard', href: '/dashboard.html', label: 'Overview', icon: 'icon-home' },
      { key: 'eligible', href: '/eligible-jobs.html', label: 'Eligible', icon: 'icon-check-circle' },
      { key: 'jobs', href: '/jobs.html', label: 'Jobs', icon: 'icon-briefcase' },
      { key: 'saved', href: '/saved-jobs.html', label: 'Saved', icon: 'icon-bookmark' },
      { key: 'profile', href: '/profile.html', label: 'Profile', icon: 'icon-user' },
    ];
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
    document.body.appendChild(bNav);
  }
}

export function mountAdminShell({ activePage = 'overview', user = null, pageTitle = 'Admin Overview', onLogout = null, demoMode = false } = {}) {
  showDemoBannerIfNeeded(demoMode);
  const adminNav = [
    { key: 'overview', href: '/admin/index.html', label: 'Overview', icon: 'icon-home' },
    { key: 'notifications', href: '/admin/notifications.html', label: 'Recruitment Notifications', icon: 'icon-file' },
    { key: 'add-notification', href: '/admin/add-notification.html', label: 'Add Notification', icon: 'icon-briefcase' },
    { key: 'job-posts', href: '/admin/job-posts.html', label: 'Individual Job Posts', icon: 'icon-check-circle' },
    { key: 'organisations', href: '/admin/organisations.html', label: 'Organisations', icon: 'icon-building' },
    { key: 'updates', href: '/admin/updates.html', label: 'Recruitment Updates', icon: 'icon-bell' },
    { key: 'rules', href: '/admin/eligibility-rules.html', label: 'Eligibility Rules', icon: 'icon-sliders' },
    { key: 'users', href: '/admin/users.html', label: 'Users', icon: 'icon-user' },
    { key: 'subscriptions', href: '/admin/subscriptions.html', label: 'Memberships', icon: 'icon-shield' },
    { key: 'payments', href: '/admin/payments.html', label: 'Payments', icon: 'icon-credit-card' },
    { key: 'emails', href: '/admin/emails.html', label: 'Email Management', icon: 'icon-mail' },
    { key: 'reports', href: '/admin/reports.html', label: 'Reported Issues', icon: 'icon-alert-circle' },
    { key: 'audit-logs', href: '/admin/audit-logs.html', label: 'Audit Logs', icon: 'icon-clock' },
    { key: 'administrators', href: '/admin/administrators.html', label: 'Administrators', icon: 'icon-shield' },
    { key: 'settings', href: '/admin/settings.html', label: 'Settings', icon: 'icon-sliders' },
  ];

  const sidebarEl = document.getElementById('admin-sidebar');
  if (sidebarEl) {
    sidebarEl.className = 'app-sidebar admin-sidebar';
    sidebarEl.innerHTML = `
      <div class="app-sidebar__head">
        ${renderLogo({ href: '/admin/index.html', dark: true })}
      </div>
      <div class="sidebar-section-title">Administration</div>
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
    });
  }

  const topbarEl = document.getElementById('admin-topbar');
  if (topbarEl) {
    topbarEl.className = 'app-topbar';
    topbarEl.innerHTML = `
      <div class="app-topbar__left">
        <button type="button" class="mobile-menu-btn" id="admin-mobile-open" aria-label="Open menu">
          ${iconSvg('icon-menu')}
        </button>
        <h1 style="font-size:1.0625rem;font-weight:700;color:var(--navy);">${esc(pageTitle)}</h1>
      </div>
      <div class="app-topbar__right">
        <span class="badge badge--navy">${esc(user?.admin_role || 'ADMIN')}</span>
        <span style="font-size:0.8125rem;color:var(--text-secondary);">${esc(user?.email || '')}</span>
        <a href="/jobs.html" class="btn btn--sm btn--secondary">Public Site</a>
      </div>
    `;
    document.getElementById('admin-mobile-open')?.addEventListener('click', () => {
      sidebarEl?.classList.toggle('is-mobile-open');
    });
  }
}

export function renderEligibilityBadge(status) {
  switch (status) {
    case 'ELIGIBLE':
      return `<span class="badge badge--success">${iconSvg('icon-check-circle', 'icon icon--sm')} Eligible based on profile</span>`;
    case 'POTENTIALLY_ELIGIBLE':
      return `<span class="badge badge--info">${iconSvg('icon-alert-circle', 'icon icon--sm')} Potentially eligible</span>`;
    case 'NEEDS_VERIFICATION':
      return `<span class="badge badge--warning">${iconSvg('icon-alert-circle', 'icon icon--sm')} Needs verification</span>`;
    case 'NOT_ELIGIBLE':
      return `<span class="badge badge--error">${iconSvg('icon-x-circle', 'icon icon--sm')} Not eligible</span>`;
    default:
      return '';
  }
}

export function renderAppStatusBadge(status, endDate) {
  if (status === 'CANCELLED') return `<span class="badge badge--error">Cancelled</span>`;
  if (status === 'CLOSED') return `<span class="badge">Applications closed</span>`;
  if (status === 'OPENING_SOON') return `<span class="badge badge--info">Opening soon</span>`;
  const days = daysUntil(endDate);
  if (days !== null && days >= 0 && days <= 7) {
    return `<span class="badge badge--warning">Closing soon (${days}d left)</span>`;
  }
  return `<span class="badge badge--teal">Applications open</span>`;
}

export function getOrgMonogram(name, abbr) {
  const src = String(abbr || name || 'GM').replace(/sample[- ]?/i, '').trim();
  if (abbr && src.length <= 5) return src.toUpperCase();
  const words = src.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0] + (words[2]?.[0] || '')).toUpperCase();
  return src.slice(0, 3).toUpperCase();
}

export function renderJobCard(job, { showSave = true, isSaved = false, selected = false } = {}) {
  const locations = safeJson(job.locations_json, ['All India']);
  const selProc = safeJson(job.selection_process_json, []);
  const salaryText = job.salary_min
    ? `INR ${Number(job.salary_min).toLocaleString('en-IN')}${job.salary_max ? '–' + Number(job.salary_max).toLocaleString('en-IN') : ''}`
    : (job.pay_level || 'As per rules');
  const ageText = job.maximum_age ? `${job.minimum_age || 18}–${job.maximum_age} yrs` : 'See PDF';
  const eligStatus = job.eligibility_status || job.eligibility?.overall_status || null;
  const monogram = getOrgMonogram(job.organisation_name, job.organisation_abbr);

  return `
    <article class="job-card ${selected ? 'is-selected' : ''}" data-job-id="${esc(job.job_id)}">
      <div class="job-card__top">
        <div class="job-card__identity">
          <div class="org-monogram" aria-hidden="true">${esc(monogram)}</div>
          <div>
            <div class="job-card__org">${esc(job.organisation_name || job.organisation_abbr || 'Government Organisation')}</div>
            <h3 class="job-card__title">
              <a href="/job.html?id=${encodeURIComponent(job.job_id)}" class="job-card-link">${esc(job.job_title)}</a>
            </h3>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0;">
          ${renderAppStatusBadge(job.computed_application_status, job.application_end_date)}
          ${eligStatus ? renderEligibilityBadge(eligStatus) : ''}
        </div>
      </div>

      <div class="job-card__meta">
        <div class="job-card__meta-item">
          <strong>Sector &amp; Location</strong>
          <span>${esc(job.recruitment_category)}, ${esc(Array.isArray(locations) ? locations.slice(0, 2).join(', ') : locations)}</span>
        </div>
        <div class="job-card__meta-item">
          <strong>Vacancies &amp; Age</strong>
          <span>${job.total_vacancies ? esc(job.total_vacancies) + ' posts' : 'See PDF'}, ${esc(ageText)}</span>
        </div>
        <div class="job-card__meta-item">
          <strong>Qualification</strong>
          <span>${esc(job.qualification_summary || 'See official notification')}</span>
        </div>
        <div class="job-card__meta-item">
          <strong>Pay &amp; Deadline</strong>
          <span>${esc(salaryText)}, closes ${esc(formatDate(job.application_end_date))}</span>
        </div>
      </div>

      <div class="job-card__tags">
        <span class="badge badge--navy">${esc(job.employment_type || 'Permanent')}</span>
        <span class="badge">${esc(job.experience_summary || 'Check experience')}</span>
        ${(Array.isArray(selProc) ? selProc : []).slice(0, 1).map((s) => `<span class="badge">${esc(s)}</span>`).join('')}
      </div>

      <div class="job-card__actions">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a href="/job.html?id=${encodeURIComponent(job.job_id)}" class="btn btn--primary btn--sm">View Details &amp; Eligibility</a>
          ${job.application_url ? `<a href="${esc(job.application_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Official Apply ${iconSvg('icon-external', 'icon icon--sm')}</a>` : ''}
        </div>
        ${showSave ? `
          <button type="button" class="btn btn--ghost btn--sm save-job-btn" data-job-id="${esc(job.job_id)}" aria-pressed="${isSaved ? 'true' : 'false'}">
            ${iconSvg('icon-bookmark', 'icon icon--sm')}
            <span>${isSaved ? 'Saved' : 'Save Job'}</span>
          </button>
        ` : ''}
      </div>
    </article>
  `;
}

export function renderEmptyState({ title, description, actionHtml = '' }) {
  return `
    <div class="empty-state">
      ${iconSvg('icon-briefcase', 'empty-state__icon')}
      <h3 class="empty-state__title">${esc(title)}</h3>
      <p class="empty-state__desc">${esc(description)}</p>
      ${actionHtml}
    </div>
  `;
}
