import { requestPushPermission, registerDevice } from './push-notifications.js?v=20261231a';
import { jobDisplayTitle, deadlineHint } from './job-display.js?v=20261231e';
import { hasPremium } from './account.js?v=20261231a';
/**
 * GovtMatch - User Dashboard & Eligible Jobs Controller (Mobile-First Compact)
 */

import { apiRequest } from './api.js?v=20261231a';
import { requireUserSession, logoutUser, setCachedUserHint } from './auth.js?v=20261231c';
import { mountUserShell, renderJobsTable, renderEmptyState, setBookmarkButtonState } from './components.js?v=20261231e';
import { esc, formatDate, showToast } from './utils.js?v=20261231a';

export function getTimeGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 21) return 'Good evening';
  return 'Good night';
}

export function computeDashboardSubtitle(data = {}) {
  const stats = data.stats || {};
  const comp = data.profile_completion || { percentage: 0 };
  const closingSoon = Number(stats.closing_soon || 0);
  const eligibleCount = Number(stats.eligible_jobs || 0);
  const parts = [];
  if (closingSoon > 0) {
    parts.push(`${closingSoon} application${closingSoon === 1 ? '' : 's'} closing within 7 days`);
  }
  if (eligibleCount > 0) {
    parts.push(`${eligibleCount} active eligible match${eligibleCount === 1 ? '' : 'es'}`);
  }
  if (parts.length) return `${parts.join(' · ')}.`;
  if (Number(comp.percentage || 0) < 100) {
    return 'Complete your profile to match against live recruitment notices.';
  }
  return 'Track openings, deadlines and official updates from your workspace.';
}

export function renderDashboardWorkspace(d, { sessionUser = {}, now = Date.now(), date = new Date() } = {}) {
  const s = d.stats || {};
  const comp = d.profile_completion || { percentage: 100, missing_fields: [] };
  const savedSet = new Set((d.saved_jobs || []).map((x) => x.job_id));
  const rawName = (sessionUser.full_name || d.user?.full_name || '').trim();
  const firstName = rawName.split(/\s+/)[0] || 'Aspirant';
  const greeting = getTimeGreeting(date);
  const subtitle = computeDashboardSubtitle(d);

  const genderKey = String(d.profile?.gender || '').trim().toLowerCase();
  const avatar = d.user?.avatar || (['male', 'female'].includes(genderKey) ? genderKey : sessionUser.avatar || 'tiger');
  const premium = Boolean(d.is_premium || d.subscription?.is_active || hasPremium(sessionUser));
  const member = { ...sessionUser, ...d.user, avatar, is_premium: premium, admin_role: sessionUser.admin_role ?? d.user?.admin_role ?? null };

  // Avoid duplicating the same job across dashboard sections
  const seen = new Set();
  const recJobs = (d.recommended_jobs || []).slice(0, 4);
  recJobs.forEach((j) => seen.add(j.job_id));
  const closingJobs = (d.closing_soon_jobs || []).filter((j) => !seen.has(j.job_id)).slice(0, 4);
  closingJobs.forEach((j) => seen.add(j.job_id));
  const recentUpdates = (d.recent_updates || []).slice(0, 4);
  const closingCount = Number(s.closing_soon || 0);
  const appliedCount = Number(s.applied_jobs ?? (d.applications || []).length ?? 0);
  const defaultAside = closingJobs.length > 0 || recentUpdates.length === 0 ? 'closing' : 'updates';

  const jobHref = (j) => (j.slug ? `/jobs/${encodeURIComponent(j.slug)}` : `/job?id=${encodeURIComponent(j.job_id)}`);

  const html = `
    <div class="dash-workspace" data-active-view="recommended" data-active-aside="${esc(defaultAside)}">
      <section class="dash-hero-card">
        <div class="dash-hero">
          <div class="dash-hero__text">
            <h1 class="dashboard-greeting">${esc(greeting)}, ${esc(firstName)}</h1>
            <p class="dashboard-subtitle">${esc(subtitle)}</p>
          </div>
          <a href="/jobs" class="btn btn--secondary btn--sm dash-hero__cta">Browse jobs</a>
        </div>
        ${Number(comp.percentage) < 100 ? `
          <a href="/onboarding" class="dash-progress-row">
            <div class="dash-progress-meta">
              <span class="dash-progress-title">Profile ${esc(comp.percentage)}% complete</span>
              ${Array.isArray(comp.missing_fields) && comp.missing_fields.length ? `<span class="dash-progress-next">Next: ${esc(comp.missing_fields[0])}</span>` : ''}
            </div>
            <div class="dash-progress-right">
              <div class="progress-bar dash-progress-track"><div class="progress-bar__fill" style="width:${esc(comp.percentage)}%;"></div></div>
              <span class="dash-progress-cta">Finish setup &rarr;</span>
            </div>
          </a>
        ` : ''}
      </section>

      <div class="dash-stats-strip" role="region" aria-label="Dashboard summary">
        <a href="/eligible-jobs" class="dash-stat-cell">
          <span class="dash-stat-label">Eligible matches</span>
          <span class="dash-stat-value">${esc(s.eligible_jobs ?? 0)}</span>
          ${Number(s.new_matching_jobs || 0) > 0 ? `<span class="dash-stat-sub">${esc(s.new_matching_jobs)} this month</span>` : ''}
        </a>
        <a href="/jobs?status=CLOSING_SOON" class="dash-stat-cell${closingCount > 0 ? ' is-warn' : ''}">
          <span class="dash-stat-label">Closing in 7 days</span>
          <span class="dash-stat-value">${esc(closingCount)}</span>
        </a>
        <a href="/saved-jobs" class="dash-stat-cell">
          <span class="dash-stat-label">Saved jobs</span>
          <span class="dash-stat-value">${esc(s.saved_jobs ?? savedSet.size)}</span>
        </a>
        <a href="/applications" class="dash-stat-cell">
          <span class="dash-stat-label">Applications</span>
          <span class="dash-stat-value">${esc(appliedCount)}</span>
        </a>
      </div>

      <div class="dash-view-tabs" role="tablist" aria-label="Dashboard sections">
        <button type="button" role="tab" class="dash-tab-btn is-active" aria-selected="true" data-dash-view="recommended">Recommended${recJobs.length ? ` (${esc(recJobs.length)})` : ''}</button>
        <button type="button" role="tab" class="dash-tab-btn" aria-selected="false" data-dash-view="closing">Closing Soon${closingJobs.length ? ` (${esc(closingJobs.length)})` : ''}</button>
        <button type="button" role="tab" class="dash-tab-btn" aria-selected="false" data-dash-view="updates">Updates${recentUpdates.length ? ` (${esc(recentUpdates.length)})` : ''}</button>
      </div>

      <div class="dashboard-grid">
        <div class="dash-primary-pane" data-dash-panel="recommended">
          <div class="section__head dash-section-head">
            <div>
              <h2 class="section__title">Recommended for You</h2>
              <p class="dash-section-sub">Matched to your qualifications, age and category.</p>
            </div>
            <a href="/eligible-jobs" class="dash-more-link">View all &rarr;</a>
          </div>
          <div class="dash-rec-list">
            ${recJobs.length === 0
              ? renderEmptyState({
                  title: 'No matched jobs yet',
                  description: Number(comp.percentage) < 100 ? 'Add your qualifications and category to see matched notifications.' : 'Browse all open jobs or check back when new notices are published.',
                  actionHtml: Number(comp.percentage) < 100
                    ? '<a href="/onboarding" class="btn btn--primary btn--sm">Complete Profile</a> <a href="/jobs" class="btn btn--secondary btn--sm">Browse Jobs</a>'
                    : '<a href="/jobs" class="btn btn--primary btn--sm">Browse Jobs</a>',
                })
              : renderJobsTable(recJobs, { showSave: true, savedSet, now, ariaLabel: 'Recommended jobs' })}
          </div>
        </div>

        <aside class="dash-aside">
          <section class="dash-activity-card">
            <div class="dash-aside-tabs" role="tablist" aria-label="Activity">
              <button type="button" role="tab" class="dash-aside-tab${defaultAside === 'closing' ? ' is-active' : ''}" aria-selected="${defaultAside === 'closing' ? 'true' : 'false'}" data-dash-aside="closing">Closing Soon (${esc(closingJobs.length)})</button>
              <button type="button" role="tab" class="dash-aside-tab${defaultAside === 'updates' ? ' is-active' : ''}" aria-selected="${defaultAside === 'updates' ? 'true' : 'false'}" data-dash-aside="updates">Updates (${esc(recentUpdates.length)})</button>
            </div>

            <div class="dash-aside-panel" data-aside-panel="closing">
              ${closingJobs.length === 0
                ? '<p class="dash-aside-empty">No closing deadlines within 7 days.</p>'
                : `<div class="dash-feed-list">${closingJobs.map((j) => {
                    const hint = deadlineHint({ ...j, computed_application_status: j.computed_application_status || 'CLOSING_SOON' }, now);
                    return `
                      <a href="${esc(jobHref(j))}" class="dash-feed-item">
                        <div class="dash-feed-title">${esc(jobDisplayTitle(j))}</div>
                        <div class="dash-feed-meta dash-feed-meta--warn">
                          ${hint ? `<span class="dash-feed-pill">${esc(hint)}</span>` : ''}
                          <span>Closes ${esc(formatDate(j.application_end_date))}</span>
                        </div>
                      </a>
                    `;
                  }).join('')}</div>`}
              <a href="/jobs?status=CLOSING_SOON" class="dash-panel-foot-link">All closing deadlines &rarr;</a>
            </div>

            <div class="dash-aside-panel" data-aside-panel="updates">
              ${recentUpdates.length === 0
                ? '<p class="dash-aside-empty">No official updates yet.</p>'
                : `<div class="dash-feed-list">${recentUpdates.map((u) => {
                    const href = u.slug ? `/updates/${encodeURIComponent(u.slug)}` : (u.job_slug ? `/jobs/${encodeURIComponent(u.job_slug)}` : '');
                    const inner = `
                      <div class="dash-feed-title">${esc(u.update_title)}</div>
                      <div class="dash-feed-meta">
                        ${u.update_type ? `<span class="badge badge--teal">${esc(u.update_type)}</span>` : ''}
                        ${u.effective_date ? `<span>${esc(formatDate(u.effective_date))}</span>` : ''}
                      </div>
                    `;
                    return href
                      ? `<a href="${esc(href)}" class="dash-feed-item">${inner}</a>`
                      : `<div class="dash-feed-item">${inner}</div>`;
                  }).join('')}</div>`}
              <a href="/updates" class="dash-panel-foot-link">All official updates &rarr;</a>
            </div>
          </section>
        </aside>
      </div>

      <nav class="dash-utility-links" aria-label="Quick tools">
        <a href="/calendar" class="dash-utility-link">Calendar</a>
        <a href="/my-exam-scores" class="dash-utility-link">Exam Scores</a>
        <a href="/applications" class="dash-utility-link">Applications</a>
        <a href="/preferences" class="dash-utility-link">Alerts</a>
      </nav>
      <div id="notification-prompt" hidden></div>
    </div>
  `;

  return { html, member, savedSet };
}

function bindDashboardTabs(container) {
  const workspace = container.querySelector('.dash-workspace');
  if (!workspace) return;
  container.querySelectorAll('[data-dash-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.dashView;
      workspace.dataset.activeView = target;
      container.querySelectorAll('[data-dash-view]').forEach((tab) => {
        const active = tab.dataset.dashView === target;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    });
  });
  container.querySelectorAll('[data-dash-aside]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.dashAside;
      workspace.dataset.activeAside = target;
      container.querySelectorAll('[data-dash-aside]').forEach((tab) => {
        const active = tab.dataset.dashAside === target;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    });
  });
}

function bindDashboardBookmarks(container, savedSet) {
  container.querySelectorAll('.job-item[data-href], .job-card[data-href]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('a, button, details, summary')) return;
      window.location.href = row.dataset.href;
    });
  });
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
          setBookmarkButtonState(btn, false);
        } else {
          await apiRequest('/api/saved', { method: 'POST', body: JSON.stringify({ job_id: jobId }) });
          savedSet.add(jobId);
          setBookmarkButtonState(btn, true);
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
    const d = res.data || {};
    const { html, member, savedSet } = renderDashboardWorkspace(d, { sessionUser: session.user });
    setCachedUserHint(member);
    if (member.is_premium !== Boolean(session.user.is_premium) || member.avatar !== session.user.avatar) {
      mountUserShell({ activePage: 'dashboard', user: member, onLogout: () => logoutUser(), demoMode: session.demo_mode });
    }

    root.innerHTML = html;

    bindDashboardTabs(root);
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
      prompt.className='alert alert--info dash-notify-prompt';
      prompt.innerHTML='<p role="status">'+message+'</p><div class="dash-notify-actions">'+
        (supported?'<button type="button" class="btn btn--primary btn--sm" data-enable>Enable alerts</button>':'')+
        '<a href="/preferences" class="btn btn--secondary btn--sm">Preferences</a><button type="button" class="btn btn--ghost btn--sm" data-dismiss>Not now</button></div>';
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
        ${renderJobsTable(items, {
          showSave: true,
          savedSet,
          ariaLabel: 'Eligible jobs',
          renderReasons: (j) => (j.eligibility?.rule_results?.length && !j.eligibility.preview_only
            ? `<details class="match-reasons"><summary>Why this result?</summary>${j.eligibility.rule_results.map((rule) => `<p><strong>${esc(rule.criterion)}</strong> ${esc(rule.reason)}</p>`).join('')}</details>`
            : ''),
        })}
      </div>
    `;
    bindDashboardBookmarks(root, savedSet);
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}
