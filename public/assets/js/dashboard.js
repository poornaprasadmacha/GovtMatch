/**
 * GovtMatch by CEERAS - User Dashboard & Eligible Jobs Controller
 */

import { apiRequest, getConfig } from './api.js';
import { requireUserSession, logoutUser } from './auth.js';
import { mountUserShell, renderJobCard, renderEmptyState, renderEligibilityBadge } from './components.js';
import { esc, formatDate } from './utils.js';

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

    root.innerHTML = `
      ${comp.percentage < 100 ? `
        <div class="alert alert--info" style="margin-bottom:16px;justify-content:space-between;flex-wrap:wrap;">
          <div>
            <strong>Profile Completion: ${esc(comp.percentage)}%</strong>
            <div style="font-size:0.8125rem;margin-top:2px;">Add missing fields to improve eligibility precision: ${comp.missing_fields.map(esc).join(', ')}</div>
          </div>
          <a href="/onboarding.html" class="btn btn--primary btn--sm">Update Profile</a>
        </div>
      ` : ''}

      ${!d.is_premium ? `
        <div class="card card--highlight" style="margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <strong style="color:var(--navy);">Unlock Full Eligibility Explanations & Automated Email Alerts</strong>
            <p style="font-size:0.8125rem;color:var(--text-secondary);margin-top:2px;">GovtMatch Premium is INR 49/year — one-time annual payment, no auto-renewal traps.</p>
          </div>
          <a href="/pricing.html" class="btn btn--primary btn--sm">Upgrade for INR 49/yr</a>
        </div>
      ` : ''}

      <div class="grid-4" style="margin-bottom:20px;">
        <div class="stat-tile"><div class="stat-tile__label">Eligible Jobs</div><div class="stat-tile__value">${esc(s.eligible_jobs)}</div><div class="stat-tile__meta">Matched to your profile</div></div>
        <div class="stat-tile"><div class="stat-tile__label">Closing Soon</div><div class="stat-tile__value">${esc(s.closing_soon)}</div><div class="stat-tile__meta">Within next 7 days</div></div>
        <div class="stat-tile"><div class="stat-tile__label">Central & PSU</div><div class="stat-tile__value">${esc((s.central_jobs || 0) + (s.psu_jobs || 0))}</div><div class="stat-tile__meta">State jobs: ${esc(s.state_jobs)}</div></div>
        <div class="stat-tile"><div class="stat-tile__label">Saved & Applied</div><div class="stat-tile__value">${esc(s.saved_jobs)} / ${esc(s.applied_jobs)}</div><div class="stat-tile__meta">Tracked in your workspace</div></div>
      </div>

      <div class="dashboard-grid">
        <div>
          <div class="section__head" style="margin-bottom:12px;">
            <div>
              <h2 class="section__title" style="font-size:1.125rem;">Recommended Eligible Jobs</h2>
              <p class="section__desc">Evaluated deterministically using your age, qualifications, category, and domicile.</p>
            </div>
            <a href="/eligible-jobs.html" class="btn btn--secondary btn--sm">View All Matches</a>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px;">
            ${d.recommended_jobs.length === 0
              ? renderEmptyState({
                  title: 'No confirmed eligible jobs yet',
                  description: 'Complete your date of birth, category, and qualifications or browse all public notifications.',
                  actionHtml: '<a href="/jobs.html" class="btn btn--primary btn--sm">Browse All Jobs</a>',
                })
              : d.recommended_jobs.map((j) => renderJobCard(j, { isSaved: savedSet.has(j.job_id) })).join('')}
          </div>
        </div>

        <aside style="display:flex;flex-direction:column;gap:16px;">
          <section class="card card--compact">
            <h3 class="card__title" style="margin-bottom:8px;">Closing Within 7 Days</h3>
            ${d.closing_soon_jobs.length === 0
              ? '<p style="font-size:0.8125rem;color:var(--text-secondary);">No active jobs closing within 7 days.</p>'
              : d.closing_soon_jobs.map((j) => `
                <div style="padding:8px 0;border-bottom:1px solid var(--border);">
                  <a href="/job.html?id=${encodeURIComponent(j.job_id)}" style="font-weight:600;font-size:0.875rem;color:var(--navy);">${esc(j.job_title)}</a>
                  <div style="font-size:0.75rem;color:var(--warning);">Closes ${esc(formatDate(j.application_end_date))}</div>
                </div>
              `).join('')}
          </section>

          <section class="card card--compact">
            <h3 class="card__title" style="margin-bottom:8px;">Recent Recruitment Updates</h3>
            ${d.recent_updates.length === 0
              ? '<p style="font-size:0.8125rem;color:var(--text-secondary);">No recent updates published.</p>'
              : d.recent_updates.slice(0, 5).map((u) => `
                <div style="padding:8px 0;border-bottom:1px solid var(--border);">
                  <span class="badge badge--teal" style="margin-bottom:3px;">${esc(u.update_type)}</span>
                  <div style="font-size:0.8125rem;font-weight:600;color:var(--navy);">${esc(u.update_title)}</div>
                  <div style="font-size:0.75rem;color:var(--text-secondary);">${esc(formatDate(u.effective_date))}</div>
                </div>
              `).join('')}
          </section>

          <section class="card card--compact">
            <h3 class="card__title" style="margin-bottom:6px;">Membership Status</h3>
            <p style="font-size:0.8125rem;color:var(--text-secondary);">
              ${d.is_premium
                ? `Active until ${esc(formatDate(d.subscription?.expiry_date))}`
                : 'Free account (limited eligibility preview).'}
            </p>
            <a href="/membership.html" class="btn btn--secondary btn--sm" style="margin-top:8px;">Manage Membership</a>
          </section>
        </aside>
      </div>
    `;
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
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
    const { items, counts, is_premium } = res.data;
    root.innerHTML = `
      <div class="grid-4" style="margin-bottom:16px;">
        <div class="stat-tile"><div class="stat-tile__label">Eligible</div><div class="stat-tile__value" style="color:var(--success);">${esc(counts.eligible)}</div></div>
        <div class="stat-tile"><div class="stat-tile__label">Potentially Eligible</div><div class="stat-tile__value" style="color:var(--info);">${esc(counts.potentially_eligible)}</div></div>
        <div class="stat-tile"><div class="stat-tile__label">Needs Verification</div><div class="stat-tile__value" style="color:var(--warning);">${esc(counts.needs_verification)}</div></div>
        <div class="stat-tile"><div class="stat-tile__label">Not Eligible</div><div class="stat-tile__value">${esc(counts.not_eligible)}</div></div>
      </div>

      ${!is_premium ? `
        <div class="alert alert--warning" style="margin-bottom:16px;justify-content:space-between;flex-wrap:wrap;">
          <span>Free Plan displays top 5 eligibility previews. Upgrade to GovtMatch Premium (INR 49/year) for all eligible jobs and condition-by-condition explanations.</span>
          <a href="/pricing.html" class="btn btn--primary btn--sm">Upgrade Now</a>
        </div>
      ` : ''}

      <div style="display:flex;flex-direction:column;gap:14px;">
        ${items.length === 0
          ? renderEmptyState({
              title: 'No jobs evaluated yet',
              description: 'Update your profile or check back when new recruitment notifications are published.',
              actionHtml: '<a href="/onboarding.html" class="btn btn--primary btn--sm">Update Eligibility Profile</a>',
            })
          : items.map((j) => `
            <div>
              ${renderJobCard(j)}
              ${j.eligibility && !j.eligibility.preview_only ? `
                <div class="card card--compact" style="border-top:none;border-top-left-radius:0;border-top-right-radius:0;background:var(--bg-page);">
                  <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
                    <strong>Eligibility Breakdown:</strong> ${renderEligibilityBadge(j.eligibility.overall_status)}
                  </div>
                  <ul style="margin:0;padding-left:18px;font-size:0.8125rem;color:var(--text-primary);">
                    ${(j.eligibility.rule_results || []).map((r) => `<li><strong>${esc(r.criterion)} (${esc(r.status)}):</strong> ${esc(r.reason)}</li>`).join('')}
                  </ul>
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
