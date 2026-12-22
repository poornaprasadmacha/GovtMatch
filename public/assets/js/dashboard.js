import { requestPushPermission, registerDevice } from './push-notifications.js?v=20261230c';
import { jobDisplayTitle } from './job-display.js?v=20261230c';
import { hasPremium } from './account.js?v=20261230c';
/**
 * GovtMatch - User Dashboard & Eligible Jobs Controller (Mobile-First Compact)
 */

import { apiRequest } from './api.js?v=20261230c';
import { requireUserSession, logoutUser, setCachedUserHint } from './auth.js?v=20261230c';
import { mountUserShell, renderJobCard, renderEmptyState } from './components.js?v=20261230c';
import { esc, formatDate, showToast } from './utils.js?v=20261230c';

function bindDashboardBookmarks(container, savedSet) {
  container.querySelectorAll('.save-job-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const jobId = btn.dataset.jobId;
      const isSaved = savedSet.has(jobId);
      btn.disabled = true;
      try {
        if (isSaved) {
          await apiRequest(`/api/saved/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
          savedSet.delete(jobId);
          btn.classList.remove('is-saved');
          btn.setAttribute('aria-pressed', 'false');
          btn.setAttribute('aria-label', 'Save job');
        } else {
          await apiRequest('/api/saved', { method: 'POST', body: JSON.stringify({ job_id: jobId }) });
          savedSet.add(jobId);
          btn.classList.add('is-saved');
          btn.setAttribute('aria-pressed', 'true');
          btn.setAttribute('aria-label', 'Remove bookmark');
        }
      } catch (err) {
        showToast(err.message || 'Could not update saved jobs. Please try again.', 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });
}

export async function initDashboard({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  mountUserShell({ activePage: 'dashboard', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('dashboard-root');
  try {
    const res = await read('/api/dashboard');
    const d = res.data;
    const s = d.stats;
    const comp = d.profile_completion;
    const savedSet = new Set((d.saved_jobs || []).map((x) => x.job_id));
    const firstName = session.user.full_name?.trim().split(/\s+/)[0] || 'Aspirant';
    const genderKey = String(d.profile?.gender || '').trim().toLowerCase();
    const avatar = d.user?.avatar || (['male', 'female'].includes(genderKey) ? genderKey : session.user.avatar || 'tiger');
    const premium = Boolean(d.is_premium || d.subscription?.is_active || hasPremium(session.user));
    const member = { ...session.user, ...d.user, avatar, is_premium: premium, admin_role: session.user.admin_role ?? d.user?.admin_role ?? null };
    setCachedUserHint(member);
    if (member.is_premium !== Boolean(session.user.is_premium) || member.avatar !== session.user.avatar) {
      mountUserShell({ activePage: 'dashboard', user: member, onLogout: () => logoutUser(), demoMode: session.demo_mode });
    }

    // Avoid duplicating the same job across dashboard sections
    const seen = new Set();
    const recJobs = (d.recommended_jobs || []).slice(0, 4);
    recJobs.forEach((j) => seen.add(j.job_id));
    const closingJobs = (d.closing_soon_jobs || []).filter((j) => !seen.has(j.job_id)).slice(0, 4);
    closingJobs.forEach((j) => seen.add(j.job_id));

    root.innerHTML = `
      <h1 class="dashboard-greeting">Hi, ${esc(firstName)}</h1>
      <div class="dash-summary-banner">
        <div class="dash-summary-grid">
          <a href="/eligible-jobs" class="dash-summary-item">
            <div class="dash-summary-label">Matches</div>
            <div class="dash-summary-value">${esc(s.eligible_jobs)}</div>
          </a>
          <a href="/saved-jobs" class="dash-summary-item">
            <div class="dash-summary-label">Saved jobs</div>
            <div class="dash-summary-value">${esc(s.saved_jobs ?? savedSet.size)}</div>
          </a>
          <a href="/jobs?status=CLOSING_SOON" class="dash-summary-item">
            <div class="dash-summary-label">Closing soon</div>
            <div class="dash-summary-value">${esc(s.closing_soon)}</div>
          </a>
        </div>
      </div>

      ${comp.percentage < 100 ? `
        <a href="/onboarding" class="card card--highlight" style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;text-decoration:none;">
          <div style="min-width:0;flex:1;">
            <div style="display:flex;justify-content:space-between;font-size:0.75rem;font-weight:600;color:var(--navy);margin-bottom:4px;">
              <span>Profile ${esc(comp.percentage)}% complete</span>
              <span style="color:var(--primary);">Finish &rarr;</span>
            </div>
            <div class="progress-bar" style="height:6px;"><div class="progress-bar__fill" style="width:${esc(comp.percentage)}%;"></div></div>
          </div>
        </a>
      ` : ''}

      <div class="chip-bar dashboard-links" style="margin-bottom:14px;">
        <a href="/my-exam-scores" class="filter-chip">My Exam Scores</a>
        <a href="/applications" class="filter-chip">Applications (${esc(s.applied_jobs)})</a>
        <a href="/calendar" class="filter-chip">Calendar</a>
        <a href="/preferences" class="filter-chip">Notifications</a>
      </div>
      <div id="notification-prompt" hidden></div>

      <div class="dashboard-grid">
        <div>
          <div class="section__head" style="margin-bottom:8px;">
            <h2 class="section__title">Recommended for You</h2>
            <a href="/eligible-jobs" class="btn btn--ghost btn--sm">View All</a>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${recJobs.length === 0
              ? renderEmptyState({
                  title: 'No matched jobs yet',
                  description: comp.percentage < 100 ? 'Add your qualifications to help us find matches.' : 'Browse all jobs or check back when new posts are published.',
                  actionHtml: '<a href="/jobs" class="btn btn--primary btn--sm">Browse Jobs</a>',
                })
              : recJobs.map((j) => renderJobCard(j, { isSaved: savedSet.has(j.job_id) })).join('')}
          </div>
        </div>

        <aside style="display:flex;flex-direction:column;gap:12px;">
          <section class="card card--warning-gradient">
            <div class="section__head" style="margin-bottom:6px;">
              <h3 class="card__title">Closing Soon</h3>
              <a href="/jobs?status=CLOSING_SOON" style="font-size:0.75rem;">View All</a>
            </div>
            ${closingJobs.length === 0
              ? '<p style="font-size:0.8125rem;color:var(--text-secondary);">No additional deadlines within 7 days.</p>'
              : closingJobs.map((j) => `
                <a href="/job?id=${encodeURIComponent(j.job_id)}" style="display:block;padding:8px 0;border-bottom:1px solid var(--border);text-decoration:none;">
                  <div style="font-weight:600;font-size:0.8125rem;color:var(--navy);">${esc(jobDisplayTitle(j))}</div>
                  <div style="font-size:0.75rem;color:var(--warning);">Closes ${esc(formatDate(j.application_end_date))}</div>
                </a>
              `).join('')}
          </section>

          <section class="card">
            <div class="section__head" style="margin-bottom:6px;">
              <h3 class="card__title">Updates</h3>
              <a href="/updates" style="font-size:0.75rem;">View All</a>
            </div>
            ${(d.recent_updates || []).length === 0
              ? '<p style="font-size:0.8125rem;color:var(--text-secondary);">No updates yet.</p>'
              : (d.recent_updates || []).slice(0, 4).map((u) => `
                <div style="padding:7px 0;border-bottom:1px solid var(--border);">
                  <div style="font-size:0.8125rem;font-weight:600;color:var(--navy);">${esc(u.update_title)}</div>
                  <div style="font-size:0.75rem;color:var(--text-secondary);">${esc(u.update_type)} &middot; ${esc(formatDate(u.effective_date))}</div>
                </div>
              `).join('')}
          </section>
        </aside>
      </div>
    `;

    bindDashboardBookmarks(root, savedSet);
    apiRequest('/api/user/notification-preferences').then(({data})=>{
      if (data.preferences && !data.preferences.push_enabled) return;
      const prompt=root.querySelector('#notification-prompt');
      if (!prompt) return;
      const key='gm_alerts_dismissed_'+session.user.user_id;
      try {
        if (localStorage.getItem(key) || (data.preferences?.push_enabled && localStorage.getItem('gm_push_device_v1')==='1' && window.Notification?.permission==='granted')) return;
      } catch {}
      if (!data.push_available || window.Notification?.permission==='denied') return;
      const supported=window.isSecureContext && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
      if (!supported && !/iPhone|iPad|iPod/.test(navigator.userAgent)) return;
      const message=supported ? (data.preferences ? 'Get your selected alerts on this device.' : 'Get matching jobs and application deadlines on this device.') : 'Add GovtMatch to your Home Screen and open it there to enable alerts.';
      prompt.innerHTML='<p role="status">'+message+'</p>'+
        (supported?'<button type="button" class="btn btn--primary btn--sm" data-enable>Enable alerts</button>':'')+
        ' <a href="/preferences">Preferences</a> <button type="button" class="btn btn--ghost btn--sm" data-dismiss>Not now</button>';
      prompt.hidden=false;
      const dismiss=prompt.querySelector('[data-dismiss]');
      dismiss.onclick=()=>{
        prompt.hidden=true;
        try { localStorage.setItem(key,'1'); } catch {}
      };
      const enable=prompt.querySelector('[data-enable]');
      if (enable) enable.onclick=async()=>{
        enable.disabled=dismiss.disabled=true;
        try {
          await requestPushPermission();
          await registerDevice(!data.preferences);
          prompt.hidden=true;
          showToast('This device is registered for alerts.','success');
        } catch (err) {
          prompt.querySelector('p').textContent=err.message;
          enable.hidden=window.Notification?.permission==='denied';
          enable.disabled=dismiss.disabled=false;
        }
      };
    }).catch(()=>{});
  } catch (err) {
    if (err.code === 'BACKEND_UNCONFIGURED') {
      root.innerHTML = renderEmptyState({
        title: 'Database setup pending',
        description: 'Connect Neon Postgres in environment settings to activate live jobs.',
      });
    } else {
      root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    }
  }
}

export async function initEligibleJobsPage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  mountUserShell({ activePage: 'eligible', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('eligible-jobs-root');
  try {
    const res = await read('/api/jobs/eligible');
    const { items = [], saved_job_ids = [], counts = {}, is_premium } = res.data;
    const savedSet = new Set(saved_job_ids);
    if (items.length === 0) {
      root.innerHTML = renderEmptyState({
        title: 'No matching jobs found',
        description: 'Update your education or browse all open jobs.',
        actionHtml: '<a href="/onboarding" class="btn btn--primary btn--sm">Update Profile</a> <a href="/jobs" class="btn btn--secondary btn--sm">All Jobs</a>',
      });
      return;
    }

    const total = Object.values(counts).reduce((sum, value) => sum + Number(value), 0);
    root.innerHTML = `
      ${!is_premium && !hasPremium(session.user) ? `
        <p class="match-preview">${total > items.length ? 'Showing ' + items.length + ' of ' + total + ' assessed posts. ' : ''}
          <a href="/pricing">See all results and detailed explanations with Premium</a>
        </p>` : ''}
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${items.map((j) => `
          <div>
            ${renderJobCard(j, { isSaved: savedSet.has(j.job_id) })}
            ${j.eligibility?.rule_results?.length && !j.eligibility.preview_only ? `
              <details class="match-reasons">
                <summary>Why this result?</summary>
                ${j.eligibility.rule_results.map(rule => `<p><strong>${esc(rule.criterion)}</strong> ${esc(rule.reason)}</p>`).join('')}
              </details>` : ''}
          </div>
        `).join('')}
      </div>
    `;
    bindDashboardBookmarks(root, savedSet);
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}
