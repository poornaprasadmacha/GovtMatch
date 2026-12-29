import { jobDisplayTitle, getOrgLogoPath, getOrgMonogram, jobsTableDeadline } from './job-display.js?v=20261231i';
import { hasPremium, renderAvatar, renderMembershipBadge } from './account.js?v=20261231a';
/**
 * GovtMatch - Settings-Style Profile, Saved Jobs, Applications & Preferences
 */

import { apiRequest, getConfig } from './api.js?v=20261231a';
import { requireUserSession, logoutUser, setCachedUserHint } from './auth.js?v=20261231c';
import { mountUserShell, renderJobsTable, renderEmptyState, iconSvg } from './components.js?v=20261231i';
import { canOfferInstall, isStandaloneMode, triggerPwaInstall } from './pwa.js?v=20261231a';
import { esc, safeJson, formatDate, showToast, confirmAction } from './utils.js?v=20261231a';
import { renderProfileSkeleton, renderJobFeedSkeleton, mountLoadingTipBanner } from './loading.js?v=20261231a';

export function computeProfileStrength(data = {}) {
  const user = data.user || {};
  const profile = data.profile || {};
  const quals = Array.isArray(data.qualifications) ? data.qualifications : [];
  const sectors = safeJson(data.preferences?.recruitment_categories_json, []);
  const checks = [
    { ok: Boolean(String(user.full_name || '').trim()), weight: 10, label: 'Add full name', href: '/onboarding?step=0' },
    { ok: Boolean(String(profile.date_of_birth || '').trim()), weight: 20, label: 'Add date of birth', href: '/onboarding?step=0' },
    { ok: Boolean(String(profile.domicile_state || '').trim()), weight: 15, label: 'Set domicile state', href: '/onboarding?step=0' },
    { ok: Boolean(String(profile.central_category || '').trim()), weight: 15, label: 'Set category', href: '/onboarding?step=0' },
    { ok: quals.length > 0, weight: 25, label: 'Add qualification', href: '/onboarding?step=1' },
    { ok: Array.isArray(sectors) && sectors.length > 0, weight: 15, label: 'Choose sectors', href: '/onboarding?step=3' },
  ];
  const percentage = checks.reduce((sum, item) => sum + (item.ok ? item.weight : 0), 0);
  const missing = checks.filter((item) => !item.ok).map(({ label, href }) => ({ label, href }));
  return { percentage: Math.min(100, percentage), missing };
}

function summarizeQualifications(qualifications = [], certifications = []) {
  if (!qualifications.length && !certifications.length) return 'Add degree, diploma or 10th/12th marks';
  const parts = [];
  if (qualifications.length) {
    const first = qualifications[0];
    const topLabel = [first.degree_name || first.qualification_type, first.specialisation].filter(Boolean).join(' · ');
    parts.push(qualifications.length > 1 ? `${topLabel} (+${qualifications.length - 1} more)` : topLabel);
  }
  if (certifications.length) parts.push(`${certifications.length} exam score${certifications.length === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

function summarizeExperience(experience = []) {
  if (!experience.length) return 'No work history added (fresher)';
  const first = experience[0];
  const top = [first.designation, first.organisation].filter(Boolean).join(' at ');
  if (experience.length === 1) return top || '1 experience record';
  return top ? `${top} (+${experience.length - 1} more)` : `${experience.length} experience records`;
}

export function renderProfileWorkspace(data = {}, { sessionUser = {}, showInstall = false } = {}) {
  const user = data.user || sessionUser || {};
  const profile = data.profile || {};
  const qualifications = Array.isArray(data.qualifications) ? data.qualifications : [];
  const experience = Array.isArray(data.experience) ? data.experience : [];
  const certifications = Array.isArray(data.certifications) ? data.certifications : [];
  const preferences = data.preferences || {};
  const subscription = data.subscription || {};

  const rawGender = String(profile.gender || '').trim().toLowerCase();
  const avatarKey = ['male', 'female'].includes(rawGender) ? rawGender : 'tiger';
  const isPremiumMember = Boolean(hasPremium(sessionUser) || hasPremium(user) || subscription.is_active);
  const member = { ...sessionUser, ...user, avatar: avatarKey, is_premium: isPremiumMember };

  const strength = computeProfileStrength({ user: member, profile, qualifications, preferences });
  const sectors = safeJson(preferences.recruitment_categories_json, []);
  const prefStates = safeJson(preferences.preferred_states_json, []);
  const flags = [
    profile.pwbd_status === 'YES' && (profile.disability_category ? `PwBD (${profile.disability_category})` : 'PwBD'),
    profile.ex_serviceman === 'YES' && 'Ex-Serviceman',
    profile.government_employee === 'YES' && 'Govt Employee',
    profile.departmental_candidate === 'YES' && (profile.other_conditions?.department ? `Departmental (${profile.other_conditions.department})` : 'Departmental'),
  ].filter(Boolean);

  const personalParts = [
    profile.date_of_birth ? `DOB ${formatDate(profile.date_of_birth)}` : 'DOB not set',
    profile.central_category ? String(profile.central_category).replaceAll('_', '-') : 'Category not set',
    profile.domicile_state || 'State not set',
  ];
  const sectorBadges = Array.isArray(sectors) ? sectors.slice(0, 4) : [];
  const extraSectors = Array.isArray(sectors) && sectors.length > 4 ? sectors.length - 4 : 0;
  const prefSummary = !sectorBadges.length && (!Array.isArray(prefStates) || !prefStates.length)
    ? 'Select target sectors and states'
    : [
        Array.isArray(sectors) && sectors.length ? `${sectors.length} sector${sectors.length === 1 ? '' : 's'}` : '',
        Array.isArray(prefStates) && prefStates.length ? `${prefStates.length} state${prefStates.length === 1 ? '' : 's'}` : '',
      ].filter(Boolean).join(' · ');

  const html = `
    <div class="profile-page">
      <section class="profile-intro" aria-label="Account summary">
        ${renderAvatar(member)}
        <div class="profile-identity">
          <h2>${esc(member.full_name || 'Aspirant')}</h2>
          <p>${esc(member.email || '')}</p>
          <a href="/membership">${renderMembershipBadge(member)}
            ${subscription.is_active && subscription.expiry_date ? 'Valid until ' + esc(formatDate(subscription.expiry_date)) : ''}
          </a>
        </div>
        <a href="/onboarding?step=0" class="btn btn--secondary btn--sm profile-edit-cta"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg><span>Edit profile</span></a>
      </section>

      ${strength.percentage < 100 ? `<section class="profile-strength" aria-label="Eligibility profile completeness">
        <div class="profile-strength__head">
          <div>
            <strong>Eligibility profile ${strength.percentage}% complete</strong>
            <p>Add these missing details so eligibility checks stay accurate:</p>
          </div>
        </div>
        <div class="profile-strength__track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${strength.percentage}" aria-label="Profile completion">
          <div class="profile-strength__fill" style="width:${strength.percentage}%"></div>
        </div>
        ${strength.missing.length ? `
          <div class="profile-missing-list">
            ${strength.missing.map((item) => `<a href="${esc(item.href)}" class="profile-missing-chip">+ ${esc(item.label)}</a>`).join('')}
          </div>
        ` : ''}
      </section>` : ''}

      <div class="profile-grid">
        <div class="profile-col">
          <h2 class="profile-section-title">Eligibility Profile</h2>
          <div class="settings-group">
            <a href="/onboarding?step=0" class="settings-row">
              <span class="settings-row__left">
                ${iconSvg('icon-user', 'icon icon--sm')}
                <span class="settings-row__content">
                  <span class="settings-row__head">
                    <span class="settings-row__label">Personal &amp; Category</span>
                    <span class="profile-status ${profile.date_of_birth && profile.domicile_state && profile.central_category ? 'is-ready' : 'is-pending'}">${profile.date_of_birth && profile.domicile_state ? 'Ready' : 'Needs info'}</span>
                  </span>
                  <div class="settings-row__meta">${esc(personalParts.join(' · '))}</div>
                  ${flags.length ? `<div class="profile-mini-chips">${flags.map((f) => `<span class="badge badge--navy">${esc(f)}</span>`).join('')}</div>` : ''}
                </span>
              </span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </a>

            <a href="/onboarding?step=1" class="settings-row">
              <span class="settings-row__left">
                ${iconSvg('icon-file', 'icon icon--sm')}
                <span class="settings-row__content">
                  <span class="settings-row__head">
                    <span class="settings-row__label">Education &amp; Exam Scores</span>
                    <span class="profile-status ${qualifications.length ? 'is-ready' : 'is-pending'}">${qualifications.length ? `${qualifications.length} added` : 'Required'}</span>
                  </span>
                  <div class="settings-row__meta">${esc(summarizeQualifications(qualifications, certifications))}</div>
                </span>
              </span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </a>

            <a href="/onboarding?step=2" class="settings-row">
              <span class="settings-row__left">
                ${iconSvg('icon-briefcase', 'icon icon--sm')}
                <span class="settings-row__content">
                  <span class="settings-row__head">
                    <span class="settings-row__label">Work Experience</span>
                    <span class="profile-status">${experience.length ? `${experience.length} record${experience.length === 1 ? '' : 's'}` : 'Optional'}</span>
                  </span>
                  <div class="settings-row__meta">${esc(summarizeExperience(experience))}</div>
                </span>
              </span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </a>

            <a href="/onboarding?step=3" class="settings-row">
              <span class="settings-row__left">
                ${iconSvg('icon-sliders', 'icon icon--sm')}
                <span class="settings-row__content">
                  <span class="settings-row__head">
                    <span class="settings-row__label">Job Preferences</span>
                    <span class="profile-status ${sectorBadges.length ? 'is-ready' : 'is-pending'}">${sectorBadges.length ? 'Active' : 'Set up'}</span>
                  </span>
                  <div class="settings-row__meta">${esc(prefSummary)}</div>
                  ${sectorBadges.length ? `
                    <div class="profile-mini-chips">
                      ${sectorBadges.map((s) => `<span class="badge badge--teal">${esc(s)}</span>`).join('')}
                      ${extraSectors ? `<span class="badge badge--navy">+${extraSectors} more</span>` : ''}
                    </div>
                  ` : ''}
                </span>
              </span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </a>
          </div>
        </div>

        <div class="profile-col">
          <h2 class="profile-section-title">Tools &amp; Alerts</h2>
          <div class="settings-group">
            <a href="/preferences" class="settings-row">
              <span class="settings-row__left">
                ${iconSvg('icon-mail', 'icon icon--sm')}
                <span class="settings-row__content">
                  <span class="settings-row__label">Notification Settings</span>
                  <div class="settings-row__meta">Job alerts, digests &amp; device push</div>
                </span>
              </span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </a>
            <a href="/applications" class="settings-row">
              <span class="settings-row__left">
                ${iconSvg('icon-check-circle', 'icon icon--sm')}
                <span class="settings-row__content">
                  <span class="settings-row__label">My Applications</span>
                  <div class="settings-row__meta">Track status, reference IDs &amp; notes</div>
                </span>
              </span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </a>
            <a href="/calendar" class="settings-row">
              <span class="settings-row__left">
                ${iconSvg('icon-calendar', 'icon icon--sm')}
                <span class="settings-row__content">
                  <span class="settings-row__label">Recruitment Calendar</span>
                  <div class="settings-row__meta">Closing dates, openings &amp; .ics export</div>
                </span>
              </span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </a>
          </div>

          <h2 class="profile-section-title">Account &amp; Privacy</h2>
          <div class="settings-group">
            <a href="/membership" class="settings-row">
              <span class="settings-row__left">
                ${iconSvg('icon-credit-card', 'icon icon--sm')}
                <span class="settings-row__content">
                  <span class="settings-row__label">Membership &amp; Payments</span>
                  <div class="settings-row__meta">${isPremiumMember ? 'Premium active' : 'Free plan · Upgrade options'}</div>
                </span>
              </span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </a>
            ${showInstall ? `
              <button type="button" id="profile-install-btn" class="settings-row">
                <span class="settings-row__left">${iconSvg('icon-download', 'icon icon--sm')}<span class="settings-row__label">Install App</span></span>
                ${iconSvg('icon-chevron-right', 'icon icon--sm')}
              </button>
            ` : ''}
            <a href="/help" class="settings-row">
              <span class="settings-row__left">${iconSvg('icon-help', 'icon icon--sm')}<span class="settings-row__label">Help &amp; Support</span></span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </a>
            <button type="button" id="toggle-privacy-panel" class="settings-row" aria-controls="privacy-panel" aria-expanded="false">
              <span class="settings-row__left">
                ${iconSvg('icon-shield', 'icon icon--sm')}
                <span class="settings-row__content">
                  <span class="settings-row__label">Privacy &amp; Data Controls</span>
                  <div class="settings-row__meta">Export data JSON or delete account</div>
                </span>
              </span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </button>
            <button type="button" id="profile-logout-btn" class="settings-row">
              <span class="settings-row__left" style="color:var(--error);">${iconSvg('icon-logout', 'icon icon--sm')}<span class="settings-row__label" style="color:var(--error);">Sign Out</span></span>
              ${iconSvg('icon-chevron-right', 'icon icon--sm')}
            </button>
          </div>

          <div id="privacy-panel" class="card profile-privacy-panel" hidden>
            <p class="profile-privacy-copy">Download a JSON copy of your profile, qualifications and preferences, or permanently remove your GovtMatch account and active sessions.</p>
            <div class="profile-privacy-actions">
              <button type="button" id="export-data-btn" class="btn btn--secondary btn--sm">Export My Data (.json)</button>
              <button type="button" id="delete-account-btn" class="btn btn--danger btn--sm">Delete Account</button>
            </div>
            <div class="profile-privacy-links">
              <a href="/privacy">Privacy Policy</a> &middot; <a href="/terms">Terms</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  return { html, member, strength };
}

export async function initProfilePage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  mountUserShell({ activePage: 'profile', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('profile-root');
  if (root && !root.innerHTML.trim()) {
    root.innerHTML = renderProfileSkeleton();
  }
  try {
    const res = await read('/api/user/profile');
    const data = res.data || {};
    const showInstall = !isStandaloneMode() && canOfferInstall();
    const { html, member } = renderProfileWorkspace(data, { sessionUser: session.user, showInstall });
    setCachedUserHint(member);
    if (member.is_premium !== Boolean(session.user.is_premium) || member.avatar !== session.user.avatar) {
      mountUserShell({ activePage: 'profile', user: member, onLogout: () => logoutUser(), demoMode: session.demo_mode });
    }

    root.innerHTML = html;

    document.getElementById('profile-install-btn')?.addEventListener('click', () => triggerPwaInstall());
    document.getElementById('profile-logout-btn')?.addEventListener('click', () => logoutUser());
    document.getElementById('toggle-privacy-panel')?.addEventListener('click', () => {
      const p = document.getElementById('privacy-panel');
      if (p) {
        p.hidden = !p.hidden;
        document.getElementById('toggle-privacy-panel')?.setAttribute('aria-expanded', String(!p.hidden));
      }
    });

    document.getElementById('export-data-btn').onclick = () => {
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'govtmatch-my-data.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Profile data downloaded.', 'success');
    };

    document.getElementById('delete-account-btn').onclick = async () => {
      const ok = await confirmAction({
        title: 'Delete Account',
        message: 'Delete your GovtMatch profile and active sessions permanently?',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) return;
      try {
        await apiRequest('/api/user/account', { method: 'DELETE' });
        await logoutUser('/');
      } catch (err) {
        showToast(err.message || 'Couldn’t delete your account.', 'error');
      }
    };
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}

export async function initSavedJobsPage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  mountUserShell({ activePage: 'saved', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('saved-jobs-root');
  async function load() {
    if (root && !root.innerHTML.trim()) {
      root.innerHTML = renderJobFeedSkeleton({ count: 4, ariaLabel: 'Loading saved jobs' });
    }
    const stopTip = mountLoadingTipBanner(root);
    try {
      const res = await read('/api/saved');
      stopTip();
      const items = res.data || [];
      if (items.length === 0) {
        root.innerHTML = renderEmptyState({
          title: 'No saved jobs',
          description: 'Bookmark jobs to track deadlines.',
          actionHtml: '<a href="/jobs" class="btn btn--primary btn--sm">Browse Jobs</a>',
        });
        return;
      }
      const validJobs = items.filter((i) => i.job).map((i) => i.job);
      const unavailableItems = items.filter((i) => !i.job);
      root.innerHTML = `<div style="display:flex;flex-direction:column;gap:8px;">
        ${validJobs.length ? renderJobsTable(validJobs, { showSave: true, savedSet: new Set(validJobs.map((j) => j.job_id)), ariaLabel: 'Saved jobs' }) : ''}
        ${unavailableItems.map((i) => `<div class="card">This posting is no longer available. <button type="button" class="btn btn--ghost save-job-btn" data-job-id="${esc(i.job_id)}">Remove bookmark</button></div>`).join('')}
      </div>`;
      root.querySelectorAll('.job-item[data-href]').forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('a, button, details, summary')) return;
          window.location.href = row.dataset.href;
        });
      });
      root.querySelectorAll('.save-job-btn').forEach((btn) => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          btn.disabled = true;
          try {
            await apiRequest(`/api/saved/${encodeURIComponent(btn.dataset.jobId)}`, { method: 'DELETE' });
            showToast('Bookmark removed.');
            await load();
          } catch (err) {
            btn.disabled = false;
            showToast(err.message, 'error');
          }
        };
      });
    } catch (err) {
      stopTip();
      root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    }
  }
  load();
}

const TRACKER_STAGES = [
  { key: 'all', label: 'All' },
  { key: 'plan', label: 'To apply' },
  { key: 'active', label: 'In progress' },
  { key: 'success', label: 'Shortlisted' },
  { key: 'closed', label: 'Closed' },
];

export function getApplicationStage(status = '') {
  const s = String(status || '').trim();
  if (['Interested', 'Saved', 'Planning to apply', 'Correction pending'].includes(s)) return 'plan';
  if (['Shortlisted', 'Interview scheduled', 'Document verification', 'Selected'].includes(s)) return 'success';
  if (['Not selected', 'Withdrawn'].includes(s)) return 'closed';
  return 'active';
}

export function renderApplicationsWorkspace(items = [], { statuses = [], activeFilter = 'all', expandedId = null } = {}) {
  const counts = { all: items.length, plan: 0, active: 0, success: 0, closed: 0 };
  items.forEach((a) => {
    counts[getApplicationStage(a.application_status)] += 1;
  });
  const filterKey = counts[activeFilter] > 0 || activeFilter === 'all' ? activeFilter : 'all';
  const visible = filterKey === 'all'
    ? items
    : items.filter((a) => getApplicationStage(a.application_status) === filterKey);

  if (items.length === 0) {
    return renderEmptyState({
      title: 'No applications tracked yet',
      description: 'Save a job or open any recruitment notice and click Track application to keep forms, dates and roll numbers in one private place.',
      actionHtml: '<a href="/jobs" class="btn btn--primary btn--sm">Browse open jobs</a> <a href="/saved-jobs" class="btn btn--secondary btn--sm">View saved jobs</a>',
    });
  }

  return `
    <div class="tracker-toolbar">
      <div class="tracker-filters" role="tablist" aria-label="Filter applications by stage">
        ${TRACKER_STAGES.filter((st) => st.key === 'all' || counts[st.key] > 0).map((st) => `
          <button type="button" role="tab" class="tracker-filter-chip${filterKey === st.key ? ' is-active' : ''}" aria-selected="${filterKey === st.key ? 'true' : 'false'}" data-tracker-filter="${st.key}">
            ${esc(st.label)} <span class="tracker-filter-count">${counts[st.key]}</span>
          </button>
        `).join('')}
      </div>
    </div>

    ${visible.length === 0
      ? `<p class="tracker-empty-filter">No applications in this stage.</p>`
      : `<div class="tracker-list" role="list">
          ${visible.map((a) => {
            const job = a.job || null;
            const title = job ? jobDisplayTitle(job) : a.job_id;
            const jobHref = job?.slug ? `/jobs/${encodeURIComponent(job.slug)}` : `/job?id=${encodeURIComponent(a.job_id)}`;
            const orgFull = job?.organisation_name || job?.organisation_abbr || 'Recruitment';
            const orgShort = job?.organisation_abbr || job?.organisation_name || 'Govt';
            const logoPath = job ? getOrgLogoPath(job.organisation_slug, job.organisation_abbr, job.organisation_name) : null;
            const logoHtml = logoPath
              ? `<div class="job-item__logo"><img src="${esc(logoPath)}" alt="" width="28" height="28" loading="lazy" decoding="async"></div>`
              : `<div class="job-item__logo job-item__logo--mono" aria-hidden="true">${esc(getOrgMonogram(orgFull, orgShort))}</div>`;
            const dl = job ? jobsTableDeadline(job) : { dateLabel: '—', pillText: '', tone: '' };
            const stage = getApplicationStage(a.application_status);
            const pillTone = stage === 'success' ? 'ok' : stage === 'plan' ? 'plan' : stage === 'closed' ? 'muted' : 'active';
            const isExpanded = expandedId === a.application_id;
            const optionList = statuses.length && !statuses.includes(a.application_status)
              ? [a.application_status, ...statuses].filter(Boolean)
              : (statuses.length ? statuses : [a.application_status].filter(Boolean));

            return `
              <article class="tracker-card${isExpanded ? ' is-expanded' : ''}" role="listitem" data-app-id="${esc(a.application_id)}">
                <div class="tracker-summary">
                  ${logoHtml}
                  <div class="tracker-body">
                    <div class="tracker-meta">
                      <span class="tracker-org" title="${esc(orgFull)}">${esc(orgShort)}</span>
                      ${dl.dateLabel && dl.dateLabel !== '—' ? `<span class="tracker-sep" aria-hidden="true">&middot;</span><span class="tracker-close tracker-close--${esc(dl.tone || 'none')}">${dl.pillText === 'Closed' ? 'Closed' : `Closes ${esc(dl.dateLabel)}`}</span>` : ''}
                    </div>
                    <div class="tracker-title-row">
                      <a href="${esc(jobHref)}" class="tracker-title-link">${esc(title)}</a>
                    </div>
                    ${(a.applied_date || a.application_reference || a.notes) ? `
                      <div class="tracker-facts">
                        ${a.applied_date ? `<span class="tracker-fact">Applied ${esc(formatDate(a.applied_date))}</span>` : ''}
                        ${a.application_reference ? `<span class="tracker-ref">Ref: ${esc(a.application_reference)}</span>` : ''}
                        ${a.notes ? `<span class="tracker-note">${esc(a.notes)}</span>` : ''}
                      </div>
                    ` : ''}
                  </div>
                  <div class="tracker-side">
                    <span class="tracker-pill tracker-pill--${pillTone}">${esc(a.application_status)}</span>
                    <div class="tracker-actions">
                      ${job?.application_url ? `<a href="${esc(job.application_url)}" target="_blank" rel="noopener noreferrer" class="tracker-portal-link">Portal</a>` : ''}
                      <button type="button" class="tracker-edit-btn" aria-expanded="${isExpanded ? 'true' : 'false'}" data-toggle-edit="${esc(a.application_id)}">${isExpanded ? 'Close' : 'Update'}</button>
                    </div>
                  </div>
                </div>

                <div class="tracker-editor" ${isExpanded ? '' : 'hidden'}>
                  <div class="tracker-editor-grid">
                    <div class="form-group">
                      <label class="form-label">Status</label>
                      <select class="form-control app-status-sel">
                        ${optionList.map((st) => `<option value="${esc(st)}" ${a.application_status === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
                      </select>
                    </div>
                    <div class="form-group">
                      <label class="form-label">Applied date</label>
                      <input type="date" class="form-control app-date-inp" value="${esc(a.applied_date || '')}">
                    </div>
                    <div class="form-group">
                      <label class="form-label">Reference no.</label>
                      <input class="form-control app-ref-inp" value="${esc(a.application_reference || '')}" placeholder="REG-2026-001">
                    </div>
                    <div class="form-group tracker-editor-notes">
                      <label class="form-label">Private notes</label>
                      <input class="form-control app-notes-inp" value="${esc(a.notes || '')}" placeholder="Exam city, fee note, shift time">
                    </div>
                  </div>
                  <div class="tracker-editor-foot">
                    <div class="tracker-editor-btns">
                      <button type="button" class="btn btn--primary btn--sm save-app-btn">Save changes</button>
                      <button type="button" class="btn btn--ghost btn--sm cancel-app-btn">Cancel</button>
                    </div>
                    <button type="button" class="tracker-del-btn del-app-btn">Remove</button>
                  </div>
                </div>
              </article>
            `;
          }).join('')}
        </div>`}
  `;
}

export async function initApplicationsPage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  const config = await getConfig().catch(() => ({}));
  mountUserShell({ activePage: 'applications', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const statuses = config.masters?.application_statuses || [];
  const root = document.getElementById('applications-root');
  let items = [];
  let activeFilter = 'all';
  let expandedId = null;

  function render() {
    root.innerHTML = renderApplicationsWorkspace(items, { statuses, activeFilter, expandedId });

    root.querySelectorAll('[data-tracker-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.trackerFilter;
        render();
      });
    });

    root.querySelectorAll('.tracker-card[data-app-id]').forEach((card) => {
      const id = card.dataset.appId;
      const toggleBtn = card.querySelector(`[data-toggle-edit="${CSS.escape ? CSS.escape(id) : id}"]`) || card.querySelector('.tracker-edit-btn');
      const editor = card.querySelector('.tracker-editor');
      const setOpen = (open) => {
        expandedId = open ? id : null;
        if (editor) editor.hidden = !open;
        card.classList.toggle('is-expanded', open);
        if (toggleBtn) {
          toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
          toggleBtn.textContent = open ? 'Close' : 'Update';
        }
      };

      toggleBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        setOpen(editor?.hidden !== false);
      });

      card.querySelector('.tracker-summary')?.addEventListener('click', (e) => {
        if (e.target.closest('a, button')) return;
        setOpen(editor?.hidden !== false);
      });

      card.querySelector('.cancel-app-btn')?.addEventListener('click', () => setOpen(false));

      const saveBtn = card.querySelector('.save-app-btn');
      saveBtn?.addEventListener('click', async () => {
        const origLabel = saveBtn.textContent;
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
        try {
          await apiRequest(`/api/applications/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify({
              application_status: card.querySelector('.app-status-sel').value,
              applied_date: card.querySelector('.app-date-inp').value,
              application_reference: card.querySelector('.app-ref-inp').value,
              notes: card.querySelector('.app-notes-inp').value,
            }),
          });
          expandedId = null;
          showToast('Saved.', 'success');
          await load();
        } catch (err) {
          showToast(err.message || 'Could not update application.', 'error');
          saveBtn.disabled = false;
          saveBtn.textContent = origLabel;
        }
      });

      const delBtn = card.querySelector('.del-app-btn');
      let confirmTimer = null;
      delBtn?.addEventListener('click', async () => {
        if (delBtn.dataset.confirm !== '1') {
          delBtn.dataset.confirm = '1';
          delBtn.textContent = 'Confirm remove?';
          delBtn.classList.add('is-confirming');
          clearTimeout(confirmTimer);
          confirmTimer = setTimeout(() => {
            delBtn.dataset.confirm = '0';
            delBtn.textContent = 'Remove';
            delBtn.classList.remove('is-confirming');
          }, 4000);
          return;
        }
        delBtn.disabled = true;
        delBtn.textContent = 'Removing...';
        try {
          await apiRequest(`/api/applications/${encodeURIComponent(id)}`, { method: 'DELETE' });
          expandedId = null;
          showToast('Removed from tracker.');
          await load();
        } catch (err) {
          showToast(err.message || 'Could not remove application.', 'error');
          delBtn.disabled = false;
          delBtn.dataset.confirm = '0';
          delBtn.textContent = 'Remove';
        }
      });
    });
  }

  async function load() {
    if (root && !root.innerHTML.trim()) {
      root.innerHTML = renderJobFeedSkeleton({ count: 3, ariaLabel: 'Loading applications' });
    }
    const stopTip = mountLoadingTipBanner(root);
    try {
      const res = await read('/api/applications');
      stopTip();
      items = res.data || [];
      render();
    } catch (err) {
      stopTip();
      root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    }
  }
  await load();
}

export async function initPreferencesPage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  const config = await getConfig().catch(() => ({}));
  mountUserShell({ activePage: 'preferences', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('preferences-root');
  const { mountNotificationPreferences } = await import('./notification-preferences.js?v=20261231a');
  if (await mountNotificationPreferences(root, config, read)) return;
  const res = await apiRequest('/api/user/preferences');
  const pref = res.data || {};
  const cats = config.masters?.recruitment_categories || [];
  const selectedCats = safeJson(pref.recruitment_categories_json, []);

  root.innerHTML = `
    <form id="pref-form" class="card">
      <h2 class="card__title" style="margin-bottom:10px;">Notification settings</h2>
      <div class="form-group">
        <label class="checkbox-label">
          <input type="checkbox" id="p-email-enabled" ${pref.email_enabled ? 'checked' : ''}>
          <span>Receive matching recruitment alerts</span>
        </label>
      </div>
      <div class="form-group">
        <label class="form-label" for="p-freq">Frequency</label>
        <select id="p-freq" class="form-control">
          <option value="DAILY" ${pref.email_frequency === 'DAILY' ? 'selected' : ''}>Daily Digest</option>
          <option value="WEEKLY" ${pref.email_frequency === 'WEEKLY' ? 'selected' : ''}>Weekly Digest</option>
          <option value="IMPORTANT_ONLY" ${pref.email_frequency === 'IMPORTANT_ONLY' ? 'selected' : ''}>Important Updates Only</option>
        </select>
      </div>
      <div class="form-group">
        <label class="checkbox-label"><input type="checkbox" id="p-deadline" ${pref.deadline_alerts !== false ? 'checked' : ''}> Deadline reminders</label>
        <label class="checkbox-label"><input type="checkbox" id="p-saved" ${pref.saved_job_alerts !== false ? 'checked' : ''}> Saved job updates</label>
        <label class="checkbox-label"><input type="checkbox" id="p-applied" ${pref.applied_job_alerts !== false ? 'checked' : ''}> Exam &amp; result alerts</label>
      </div>
      <div class="form-group">
        <label class="form-label">Sectors</label>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:6px;">
          ${cats.map((c) => `<label class="checkbox-label"><input type="checkbox" name="p-cats" value="${esc(c)}" ${selectedCats.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
        </div>
      </div>
      <button type="submit" class="btn btn--primary">Save</button>
    </form>
  `;

  document.getElementById('pref-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/user/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          email_enabled: document.getElementById('p-email-enabled').checked,
          email_frequency: document.getElementById('p-freq').value,
          deadline_alerts: document.getElementById('p-deadline').checked,
          saved_job_alerts: document.getElementById('p-saved').checked,
          applied_job_alerts: document.getElementById('p-applied').checked,
          recruitment_categories: Array.from(document.querySelectorAll('input[name="p-cats"]:checked')).map((el) => el.value),
          preferred_states: safeJson(pref.preferred_states_json, []),
          selection_process: safeJson(pref.selection_process_json, []),
          employment_types: safeJson(pref.employment_types_json, []),
        }),
      });
      showToast('Saved.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}
