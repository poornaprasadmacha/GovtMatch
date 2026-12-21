import { jobDisplayTitle } from './job-display.js?v=20261230c';
import { hasPremium, renderAvatar, renderMembershipBadge } from './account.js?v=20261230c';
/**
 * GovtMatch - Settings-Style Profile, Saved Jobs, Applications & Preferences
 */

import { apiRequest, getConfig } from './api.js?v=20261230c';
import { requireUserSession, logoutUser, setCachedUserHint } from './auth.js?v=20261230c';
import { mountUserShell, renderJobCard, renderEmptyState, iconSvg } from './components.js?v=20261230c';
import { canOfferInstall, isStandaloneMode, triggerPwaInstall } from './pwa.js?v=20261230c';
import { esc, safeJson, formatDate, showToast, confirmAction } from './utils.js?v=20261230c';

export async function initProfilePage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  mountUserShell({ activePage: 'profile', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('profile-root');
  try {
    const res = await read('/api/user/profile');
    const { user, profile, qualifications = [], experience = [], certifications = [], subscription } = res.data;
    const rawGender = String(profile?.gender || '').trim().toLowerCase();
    const avatarKey = ['male', 'female'].includes(rawGender) ? rawGender : 'tiger';
    const isPremiumMember = Boolean(hasPremium(session.user) || subscription?.is_active);
    const member = { ...session.user, avatar: avatarKey, is_premium: isPremiumMember };
    setCachedUserHint(member);
    if (member.is_premium !== Boolean(session.user.is_premium) || member.avatar !== session.user.avatar) {
      mountUserShell({ activePage: 'profile', user: member, onLogout: () => logoutUser(), demoMode: session.demo_mode });
    }
    const showInstall = !isStandaloneMode() && canOfferInstall();

    root.innerHTML = `
      <div class="profile-page ${hasPremium(member) ? 'profile-page--gold' : ''}">
      <section class="profile-intro ${hasPremium(member) ? 'profile-intro--gold' : ''}">
        ${renderAvatar(member)}
        <div class="profile-identity">
          <h2>${esc(user.full_name || 'Aspirant')}</h2>
          <p>${esc(user.email)}</p>
          <a href="/membership">${renderMembershipBadge(member)}
            ${subscription?.is_active ? 'Valid until ' + esc(formatDate(subscription.expiry_date)) : ''}
          </a>
        </div>
      </section>

      <div class="settings-group">
        <div class="settings-row settings-row--avatar">
          <span class="settings-row__left">${iconSvg('icon-user', 'icon icon--sm')}<span><span class="settings-row__label">Gender &amp; Avatar</span><div class="settings-row__meta">Male, Female or Tiger avatar when unspecified</div></span></span>
          <select id="profile-gender-select" class="form-control form-control--compact" aria-label="Profile gender for avatar" style="width:auto;min-width:136px;">
            <option value="" ${!['Male', 'Female'].includes(profile?.gender) ? 'selected' : ''}>Tiger (Not set)</option>
            <option value="Male" ${profile?.gender === 'Male' ? 'selected' : ''}>Male</option>
            <option value="Female" ${profile?.gender === 'Female' ? 'selected' : ''}>Female</option>
          </select>
        </div>
        <a href="/onboarding?step=0" class="settings-row">
          <span class="settings-row__left">${iconSvg('icon-user', 'icon icon--sm')}<span><span class="settings-row__label">Personal Details</span><div class="settings-row__meta">${esc(profile?.central_category || 'Not set')} &middot; ${esc(profile?.domicile_state || 'State not set')}</div></span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </a>
        <a href="/onboarding?step=1" class="settings-row">
          <span class="settings-row__left">${iconSvg('icon-file', 'icon icon--sm')}<span><span class="settings-row__label">Qualifications</span><div class="settings-row__meta">Education records · ${qualifications.length} &nbsp; Exam scores · ${certifications.length}</div></span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </a>
        <a href="/onboarding?step=2" class="settings-row">
          <span class="settings-row__left">${iconSvg('icon-briefcase', 'icon icon--sm')}<span><span class="settings-row__label">Work Experience</span><div class="settings-row__meta">${experience.length === 0 ? 'Fresher' : `${experience.length} record(s)`}</div></span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </a>
        <a href="/onboarding?step=3" class="settings-row">
          <span class="settings-row__left">${iconSvg('icon-sliders', 'icon icon--sm')}<span class="settings-row__label">Job Preferences</span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </a>
        <a href="/preferences" class="settings-row">
          <span class="settings-row__left">${iconSvg('icon-mail', 'icon icon--sm')}<span class="settings-row__label">Notification settings</span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </a>
      </div>

      <div class="settings-group">
        <a href="/applications" class="settings-row">
          <span class="settings-row__left">${iconSvg('icon-check-circle', 'icon icon--sm')}<span class="settings-row__label">My Applications</span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </a>
        <a href="/calendar" class="settings-row">
          <span class="settings-row__left">${iconSvg('icon-calendar', 'icon icon--sm')}<span class="settings-row__label">Recruitment Calendar</span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </a>
        <a href="/membership" class="settings-row">
          <span class="settings-row__left">${iconSvg('icon-shield', 'icon icon--sm')}<span class="settings-row__label">Membership</span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </a>
        <a href="/membership#history" class="settings-row">
          <span class="settings-row__left">${iconSvg('icon-credit-card', 'icon icon--sm')}<span class="settings-row__label">Payment History</span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </a>
      </div>

      <div class="settings-group">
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
          <span class="settings-row__left">${iconSvg('icon-shield', 'icon icon--sm')}<span class="settings-row__label">Privacy &amp; Security</span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </button>
        <button type="button" id="profile-logout-btn" class="settings-row">
          <span class="settings-row__left" style="color:var(--error);">${iconSvg('icon-logout', 'icon icon--sm')}<span class="settings-row__label" style="color:var(--error);">Sign Out</span></span>
          ${iconSvg('icon-chevron-right', 'icon icon--sm')}
        </button>
      </div>

      <div id="privacy-panel" class="card" hidden style="margin-bottom:12px;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <button type="button" id="export-data-btn" class="btn btn--secondary btn--sm">Export My Data</button>
          <button type="button" id="delete-account-btn" class="btn btn--danger btn--sm">Delete Account</button>
        </div>
        <div style="font-size:0.75rem;color:var(--text-secondary);">
          <a href="/privacy">Privacy Policy</a> &middot; <a href="/terms">Terms</a>
        </div>
      </div>
      </div>
    `;

    const genderSelect = document.getElementById('profile-gender-select');
    genderSelect?.addEventListener('change', async () => {
      const nextGender = genderSelect.value;
      genderSelect.disabled = true;
      try {
        await apiRequest('/api/user/profile', {
          method: 'PUT',
          body: JSON.stringify({
            date_of_birth: profile?.date_of_birth || '',
            gender: nextGender,
            nationality: profile?.nationality || 'Indian',
            domicile_state: profile?.domicile_state || '',
            central_category: profile?.central_category || '',
            state_category: profile?.state_category || '',
            obc_ncl_status: profile?.obc_ncl_status || '',
            pwbd_status: profile?.pwbd_status || 'NO',
            disability_category: profile?.disability_category || '',
            ex_serviceman: profile?.ex_serviceman || 'NO',
            government_employee: profile?.government_employee || 'NO',
            departmental_candidate: profile?.departmental_candidate || 'NO',
          }),
        });
        if (profile) profile.gender = nextGender;
        const nextAvatar = ['male', 'female'].includes(nextGender.toLowerCase()) ? nextGender.toLowerCase() : 'tiger';
        const updatedMember = { ...member, avatar: nextAvatar };
        setCachedUserHint(updatedMember);
        mountUserShell({ activePage: 'profile', user: updatedMember, onLogout: () => logoutUser(), demoMode: session.demo_mode });
        const intro = root.querySelector('.profile-intro');
        const oldAvatar = intro?.querySelector('.member-avatar');
        if (oldAvatar) oldAvatar.outerHTML = renderAvatar(updatedMember);
        showToast('Avatar updated.', 'success');
      } catch (err) {
        showToast(err.message || 'Couldn\u2019t update gender.', 'error');
      } finally {
        genderSelect.disabled = false;
      }
    });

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
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'govtmatch-my-data.json';
      a.click();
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
    try {
      const res = await read('/api/saved');
      const items = res.data || [];
      if (items.length === 0) {
        root.innerHTML = renderEmptyState({
          title: 'No saved jobs',
          description: 'Bookmark jobs to track deadlines.',
          actionHtml: '<a href="/jobs" class="btn btn--primary btn--sm">Browse Jobs</a>',
        });
        return;
      }
      root.innerHTML = `<div style="display:flex;flex-direction:column;gap:8px;">${items.map((i) => i.job ? renderJobCard(i.job, { isSaved: true }) : `<div class="card">This posting is no longer available. <button type="button" class="btn btn--ghost save-job-btn" data-job-id="${esc(i.job_id)}">Remove bookmark</button></div>`).join('')}</div>`;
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
      root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    }
  }
  load();
}

export async function initApplicationsPage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  const config = await getConfig().catch(() => ({}));
  mountUserShell({ activePage: 'applications', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const statuses = config.masters?.application_statuses || [];
  const root = document.getElementById('applications-root');

  async function load() {
    try {
      const res = await read('/api/applications');
      const items = res.data || [];
      if (items.length === 0) {
        root.innerHTML = renderEmptyState({
          title: 'No applications tracked',
          description: 'Track application statuses and notes privately.',
          actionHtml: '<a href="/jobs" class="btn btn--primary btn--sm">Browse Jobs</a>',
        });
        return;
      }
      root.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${items.map((a) => `
            <div class="card" data-app-id="${esc(a.application_id)}">
              <div class="card__header" style="margin-bottom:8px;">
                <div>
                  <h3 class="card__title">${esc(a.job ? jobDisplayTitle(a.job) : a.job_id)}</h3>
                  <div class="card__subtitle">${esc(a.job?.organisation_name || '')} &middot; Closes ${esc(formatDate(a.job?.application_end_date))}</div>
                </div>
                <span class="badge badge--teal">${esc(a.application_status)}</span>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">Status</label>
                  <select class="form-control app-status-sel">
                    ${statuses.map((st) => `<option value="${esc(st)}" ${a.application_status === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Applied Date</label>
                  <input type="date" class="form-control app-date-inp" value="${esc(a.applied_date || '')}">
                </div>
                <div class="form-group">
                  <label class="form-label">Reference No.</label>
                  <input class="form-control app-ref-inp" value="${esc(a.application_reference || '')}" placeholder="REG-2026-001">
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Notes</label>
                <input class="form-control app-notes-inp" value="${esc(a.notes || '')}" placeholder="Exam city, fee note">
              </div>
              <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <div style="display:flex;gap:8px;">
                  <button type="button" class="btn btn--primary btn--sm save-app-btn">Save</button>
                  ${a.job?.application_url ? `<a href="${esc(a.job.application_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Portal</a>` : ''}
                </div>
                <button type="button" class="btn btn--danger btn--sm del-app-btn">Remove</button>
              </div>
            </div>
          `).join('')}
        </div>
      `;

      root.querySelectorAll('.card[data-app-id]').forEach((card) => {
        const id = card.dataset.appId;
        card.querySelector('.save-app-btn').onclick = async () => {
          await apiRequest(`/api/applications/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify({
              application_status: card.querySelector('.app-status-sel').value,
              applied_date: card.querySelector('.app-date-inp').value,
              application_reference: card.querySelector('.app-ref-inp').value,
              notes: card.querySelector('.app-notes-inp').value,
            }),
          });
          showToast('Saved.', 'success');
          load();
        };
        card.querySelector('.del-app-btn').onclick = async () => {
          await apiRequest(`/api/applications/${encodeURIComponent(id)}`, { method: 'DELETE' });
          showToast('Removed.');
          load();
        };
      });
    } catch (err) {
      root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    }
  }
  load();
}

export async function initPreferencesPage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  const config = await getConfig().catch(() => ({}));
  mountUserShell({ activePage: 'preferences', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('preferences-root');
  const { mountNotificationPreferences } = await import('./notification-preferences.js?v=20261230c');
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
