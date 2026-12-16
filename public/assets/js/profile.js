/**
 * GovtMatch by CEERAS - Profile, Saved Jobs, Application Tracker & Preferences
 */

import { apiRequest, getConfig } from './api.js';
import { requireUserSession, logoutUser } from './auth.js';
import { mountUserShell, renderJobCard, renderEmptyState } from './components.js';
import { esc, safeJson, formatDate, showToast, confirmAction } from './utils.js';

export async function initProfilePage() {
  const session = await requireUserSession();
  if (!session) return;
  const config = await getConfig();
  mountUserShell({ activePage: 'profile', user: session.user, onLogout: () => logoutUser(), demoMode: config.demo_mode });

  const root = document.getElementById('profile-root');
  try {
    const res = await apiRequest('/api/user/profile');
    const { user, profile, qualifications, experience, certifications } = res.data;

    root.innerHTML = `
      <div class="card" style="margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
        <div>
          <h2 class="card__title">${esc(user.full_name || 'Candidate')}</h2>
          <p class="card__subtitle">${esc(user.email)} | Role: ${esc(user.role)}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a href="/onboarding.html" class="btn btn--primary btn--sm">Edit Full Eligibility Profile</a>
          <button type="button" id="export-data-btn" class="btn btn--secondary btn--sm">Export My Data (JSON)</button>
          <button type="button" id="delete-account-btn" class="btn btn--danger btn--sm">Delete Account</button>
        </div>
      </div>

      <div class="grid-2">
        <section class="card">
          <h3 class="card__title" style="margin-bottom:10px;">Personal & Category Details</h3>
          <table class="data-table">
            <tbody>
              <tr><th>Date of Birth</th><td>${esc(profile?.date_of_birth || 'Not set')}</td></tr>
              <tr><th>Domicile State / UT</th><td>${esc(profile?.domicile_state || 'Not set')}</td></tr>
              <tr><th>Central Category</th><td>${esc(profile?.central_category || 'Not set')} ${profile?.obc_ncl_status === 'YES' ? '(OBC-NCL)' : ''}</td></tr>
              <tr><th>State Category</th><td>${esc(profile?.state_category || 'Same / Not set')}</td></tr>
              <tr><th>PwBD / ESM / Govt Emp</th><td>PwBD: ${esc(profile?.pwbd_status || 'NO')} | ESM: ${esc(profile?.ex_serviceman || 'NO')} | Govt: ${esc(profile?.government_employee || 'NO')}</td></tr>
            </tbody>
          </table>
        </section>

        <section class="card">
          <h3 class="card__title" style="margin-bottom:10px;">Qualifications (${qualifications.length})</h3>
          ${qualifications.length === 0 ? '<p style="color:var(--text-secondary);">No qualifications added.</p>' : qualifications.map((q) => `
            <div style="padding:8px 0;border-bottom:1px solid var(--border);">
              <strong>${esc(q.degree_name || q.qualification_type)}</strong> — ${esc(q.specialisation)}
              <div style="font-size:0.75rem;color:var(--text-secondary);">${esc(q.institution)} | ${esc(q.completion_status)} ${q.percentage ? '| ' + esc(q.percentage) + '%' : ''}</div>
            </div>
          `).join('')}
          <h3 class="card__title" style="margin:14px 0 8px;">Experience (${experience.length}) & Certifications (${certifications.length})</h3>
          ${experience.map((e) => `<div style="font-size:0.8125rem;">${esc(e.designation)} at ${esc(e.organisation)} (${esc(e.start_date)} - ${e.currently_working ? 'Present' : esc(e.end_date)})</div>`).join('')}
          ${certifications.map((c) => `<div style="font-size:0.8125rem;margin-top:4px;">${esc(c.certification_type)}: ${esc(c.certification_name)} ${c.score ? '(' + esc(c.score) + ')' : ''}</div>`).join('')}
        </section>
      </div>
    `;

    document.getElementById('export-data-btn').onclick = () => {
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'govtmatch-my-data.json';
      a.click();
    };

    document.getElementById('delete-account-btn').onclick = async () => {
      const ok = await confirmAction({
        title: 'Delete GovtMatch Account',
        message: 'Your profile and sessions will be deleted/revoked permanently. Verified payment records are retained only where legally required. Proceed?',
        confirmLabel: 'Delete Permanently',
        danger: true,
      });
      if (!ok) return;
      await apiRequest('/api/user/account', { method: 'DELETE' });
      window.location.href = '/';
    };
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}

export async function initSavedJobsPage() {
  const session = await requireUserSession();
  if (!session) return;
  const config = await getConfig();
  mountUserShell({ activePage: 'saved', user: session.user, onLogout: () => logoutUser(), demoMode: config.demo_mode });

  const root = document.getElementById('saved-jobs-root');
  async function load() {
    try {
      const res = await apiRequest('/api/saved');
      const items = res.data || [];
      if (items.length === 0) {
        root.innerHTML = renderEmptyState({
          title: 'No saved jobs yet',
          description: 'Bookmark government recruitment posts to track deadlines and receive reminders.',
          actionHtml: '<a href="/jobs.html" class="btn btn--primary btn--sm">Explore Government Jobs</a>',
        });
        return;
      }
      root.innerHTML = `<div style="display:flex;flex-direction:column;gap:12px;">${items.filter((i) => i.job).map((i) => renderJobCard(i.job, { isSaved: true })).join('')}</div>`;
      root.querySelectorAll('.save-job-btn').forEach((btn) => {
        btn.onclick = async () => {
          await apiRequest(`/api/saved/${encodeURIComponent(btn.dataset.jobId)}`, { method: 'DELETE' });
          showToast('Removed from saved jobs.');
          load();
        };
      });
    } catch (err) {
      root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    }
  }
  load();
}

export async function initApplicationsPage() {
  const session = await requireUserSession();
  if (!session) return;
  const config = await getConfig();
  mountUserShell({ activePage: 'applications', user: session.user, onLogout: () => logoutUser(), demoMode: config.demo_mode });

  const statuses = config.masters?.application_statuses || [];
  const root = document.getElementById('applications-root');

  async function load() {
    try {
      const res = await apiRequest('/api/applications');
      const items = res.data || [];
      if (items.length === 0) {
        root.innerHTML = renderEmptyState({
          title: 'No tracked applications',
          description: 'Track application statuses, reference numbers, and personal notes for jobs you plan to apply to. Note: GovtMatch does not submit applications on your behalf.',
          actionHtml: '<a href="/jobs.html" class="btn btn--primary btn--sm">Browse Government Jobs</a>',
        });
        return;
      }
      root.innerHTML = `
        <div class="alert alert--info" style="margin-bottom:14px;">Application tracking data is private to your account. Always submit applications directly on official recruiting websites.</div>
        <div style="display:flex;flex-direction:column;gap:12px;">
          ${items.map((a) => `
            <div class="card" data-app-id="${esc(a.application_id)}">
              <div class="card__header">
                <div>
                  <h3 class="card__title">${esc(a.job?.job_title || a.job_id)}</h3>
                  <div class="card__subtitle">${esc(a.job?.organisation_name || '')} | Closing: ${esc(formatDate(a.job?.application_end_date))}</div>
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
                  <label class="form-label">Application Reference No.</label>
                  <input class="form-control app-ref-inp" value="${esc(a.application_reference || '')}" placeholder="e.g., REG-2026-001">
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Personal Notes</label>
                <input class="form-control app-notes-inp" value="${esc(a.notes || '')}" placeholder="Fee receipt, centre preference, etc.">
              </div>
              <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <div style="display:flex;gap:8px;">
                  <button type="button" class="btn btn--primary btn--sm save-app-btn">Save Update</button>
                  ${a.job?.application_url ? `<a href="${esc(a.job.application_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Official Portal</a>` : ''}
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
          showToast('Application updated.', 'success');
          load();
        };
        card.querySelector('.del-app-btn').onclick = async () => {
          await apiRequest(`/api/applications/${encodeURIComponent(id)}`, { method: 'DELETE' });
          showToast('Application removed.');
          load();
        };
      });
    } catch (err) {
      root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    }
  }
  load();
}

export async function initPreferencesPage() {
  const session = await requireUserSession();
  if (!session) return;
  const config = await getConfig();
  mountUserShell({ activePage: 'preferences', user: session.user, onLogout: () => logoutUser(), demoMode: config.demo_mode });

  const root = document.getElementById('preferences-root');
  const res = await apiRequest('/api/user/preferences');
  const pref = res.data || {};
  const cats = config.masters?.recruitment_categories || [];
  const selectedCats = safeJson(pref.recruitment_categories_json, []);

  root.innerHTML = `
    <form id="pref-form" class="card">
      <h2 class="card__title" style="margin-bottom:12px;">Email & Notification Preferences</h2>
      <div class="form-group">
        <label class="checkbox-label">
          <input type="checkbox" id="p-email-enabled" ${pref.email_enabled ? 'checked' : ''}>
          <span>Enable personalised recruitment email notifications (explicit consent)</span>
        </label>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="p-freq">Digest Frequency</label>
          <select id="p-freq" class="form-control">
            <option value="DAILY" ${pref.email_frequency === 'DAILY' ? 'selected' : ''}>Daily Digest</option>
            <option value="WEEKLY" ${pref.email_frequency === 'WEEKLY' ? 'selected' : ''}>Weekly Digest</option>
            <option value="IMPORTANT_ONLY" ${pref.email_frequency === 'IMPORTANT_ONLY' ? 'selected' : ''}>Important Updates Only</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label class="checkbox-label"><input type="checkbox" id="p-deadline" ${pref.deadline_alerts !== false ? 'checked' : ''}> Deadline reminders (7, 3, and 1 day before closing)</label>
        <label class="checkbox-label"><input type="checkbox" id="p-saved" ${pref.saved_job_alerts !== false ? 'checked' : ''}> Updates on saved jobs</label>
        <label class="checkbox-label"><input type="checkbox" id="p-applied" ${pref.applied_job_alerts !== false ? 'checked' : ''}> Exam, admit card, and result alerts for applied jobs</label>
      </div>
      <div class="form-group">
        <label class="form-label">Preferred Recruitment Categories</label>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:6px;">
          ${cats.map((c) => `<label class="checkbox-label"><input type="checkbox" name="p-cats" value="${esc(c)}" ${selectedCats.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
        </div>
      </div>
      <button type="submit" class="btn btn--primary">Save Preferences</button>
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
      showToast('Preferences saved.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}
