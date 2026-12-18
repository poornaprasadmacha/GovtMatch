/**
 * GovtMatch - User Dashboard & Eligible Jobs Controller (Mobile-First Compact)
 */

import { apiRequest, getConfig } from './api.js?v=20261217h';
import { requireUserSession, logoutUser } from './auth.js?v=20261217h';
import { mountUserShell, renderJobCard, renderEmptyState, renderEligibilityBadge } from './components.js?v=20261217h';
import { esc, formatDate, showToast } from './utils.js?v=20261217h';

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

export async function initDashboard() {
  const session = await requireUserSession();
  if (!session) return;
  const config = await getConfig();
  mountUserShell({ activePage: 'dashboard', user: session.user, onLogout: () => logoutUser(), demoMode: config.demo_mode });

  const root = document.getElementById('dashboard-root');
  try {
    const res = await apiRequest('/api/dashboard');
    const d = res.data;
    const s = d.stats;
    const comp = d.profile_completion;
    const savedSet = new Set((d.saved_jobs || []).map((x) => x.job_id));
    const firstName = (session.user.full_name || 'Aspirant').split(' ')[0];

    // Avoid duplicating the same job across dashboard sections
    const seen = new Set();
    const recJobs = (d.recommended_jobs || []).slice(0, 4);
    recJobs.forEach((j) => seen.add(j.job_id));
    const closingJobs = (d.closing_soon_jobs || []).filter((j) => !seen.has(j.job_id)).slice(0, 4);
    closingJobs.forEach((j) => seen.add(j.job_id));

    root.innerHTML = `
      <div class="dash-summary-banner">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <h1 style="font-size:1rem;font-weight:700;color:#FFFFFF;margin:0;">Hi, ${esc(firstName)}</h1>
          <a href="/jobs" style="font-size:0.75rem;color:#E2E8F0;text-decoration:none;font-weight:500;">Browse Jobs &rarr;</a>
        </div>
        <div class="dash-summary-grid">
          <a href="/eligible-jobs" class="dash-summary-item">
            <div class="dash-summary-label">Eligible Jobs</div>
            <div class="dash-summary-value">${esc(s.eligible_jobs)}</div>
          </a>
          <a href="/jobs?sort=latest" class="dash-summary-item">
            <div class="dash-summary-label">New Matches</div>
            <div class="dash-summary-value">${esc(s.new_matching_jobs ?? s.eligible_jobs)}</div>
          </a>
          <a href="/jobs?status=CLOSING_SOON" class="dash-summary-item">
            <div class="dash-summary-label">Closing Soon</div>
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

      ${!d.is_premium ? `
        <div class="card card--premium-gradient" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <div>
            <div style="font-size:0.875rem;font-weight:700;color:#FFFFFF;">GovtMatch Premium &middot; &#8377;49/year</div>
            <div style="font-size:0.75rem;color:#CBD5E1;">Personalised job alerts. Never miss an opportunity.</div>
          </div>
          <a href="/pricing" class="btn btn--white btn--sm">Upgrade</a>
        </div>
      ` : ''}

      <div class="chip-bar" style="margin-bottom:14px;">
        <a href="/my-exam-scores" class="filter-chip">My Exam Scores</a>
        <a href="/answer-key-calculator" class="filter-chip">Answer Key Calculator</a>
        <a href="/applications" class="filter-chip">Applications (${esc(s.applied_jobs)})</a>
        <a href="/calendar" class="filter-chip">Calendar</a>
        <a href="/membership" class="filter-chip">${d.is_premium ? 'Premium Active' : 'Membership'}</a>
        <a href="/preferences" class="filter-chip">Email Alerts</a>
      </div>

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
                  description: 'Complete your profile or browse public notifications.',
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
                  <div style="font-weight:600;font-size:0.8125rem;color:var(--navy);">${esc(j.job_title)}</div>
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

export async function initEligibleJobsPage() {
  const session = await requireUserSession();
  if (!session) return;
  const config = await getConfig();
  mountUserShell({ activePage: 'eligible', user: session.user, onLogout: () => logoutUser(), demoMode: config.demo_mode });

  const root = document.getElementById('eligible-jobs-root');
  try {
    const res = await apiRequest('/api/jobs/eligible');
    const items = res.data || [];
    if (items.length === 0) {
      root.innerHTML = renderEmptyState({
        title: 'No matching jobs found',
        description: 'Update your education or browse all open jobs.',
        actionHtml: '<a href="/onboarding" class="btn btn--primary btn--sm">Update Profile</a> <a href="/jobs" class="btn btn--secondary btn--sm">All Jobs</a>',
      });
      return;
    }

    root.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${items.map((j) => `
          <div>
            ${renderJobCard(j, { showSave: true })}
            ${j.eligibility && !j.eligibility.preview_only ? `
              <div style="margin:-4px 4px 4px;padding:6px 10px;background:var(--bg-card);border:1px solid var(--border);border-top:none;border-radius:0 0 6px 6px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                ${renderEligibilityBadge(j.eligibility.overall_status)}
                ${(j.eligibility.passed_conditions || []).slice(0, 2).map((c) => `<span style="font-size:0.75rem;color:var(--success);">${esc(c)}</span>`).join('')}
                ${(j.eligibility.failed_conditions || []).slice(0, 1).map((c) => `<span style="font-size:0.75rem;color:var(--error);">${esc(c)}</span>`).join('')}
              </div>
            ` : ''}
          </div>
        `).join('')}
      </div>
    `;
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}
