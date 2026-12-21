import { jobDisplayTitle } from './job-display.js?v=20261230c';
/**
 * GovtMatch - Personal Recruitment Calendar (.ics export, IST)
 */

import { apiRequest } from './api.js?v=20261230c';
import { requireUserSession, logoutUser } from './auth.js?v=20261230c';
import { mountUserShell, renderEmptyState } from './components.js?v=20261230c';
import { esc, formatDate, downloadIcsEvent } from './utils.js?v=20261230c';

export async function initCalendarPage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  mountUserShell({ activePage: 'calendar', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('calendar-root');
  try {
    const res = await read('/api/dashboard');
    const { saved_jobs, applications, recommended_jobs, subscription, recent_updates } = res.data;
    const savedSet = new Set((saved_jobs || []).map((s) => s.job_id));
    const appSet = new Set((applications || []).map((a) => a.job_id));

    // Build real event list (never fabricated exam dates)
    const events = [];
    const seenJobs = new Set();
    const jobsList = [...(res.data.tracked_jobs || []), ...(recommended_jobs || [])];
    jobsList.forEach((j) => {
      if (seenJobs.has(j.job_id)) return;
      seenJobs.add(j.job_id);
      const isTracked = savedSet.has(j.job_id) || appSet.has(j.job_id);
      if (j.application_start_date) {
        events.push({ date: j.application_start_date, title: `Opening: ${jobDisplayTitle(j)}`, type: 'OPENING', tracked: isTracked, jobId: j.job_id });
      }
      if (j.application_end_date) {
        events.push({ date: j.application_end_date, title: `Deadline: ${jobDisplayTitle(j)}`, type: 'DEADLINE', tracked: isTracked, jobId: j.job_id });
      }
    });
    (recent_updates || []).forEach((u) => {
      if (u.effective_date) {
        events.push({ date: u.effective_date, title: `${u.update_type}: ${u.update_title}`, type: 'UPDATE', tracked: savedSet.has(u.job_id) || appSet.has(u.job_id), jobId: u.job_id });
      }
    });
    if (subscription?.is_active && subscription.expiry_date) {
      events.push({ date: subscription.expiry_date, title: 'GovtMatch Premium Membership Renewal Date', type: 'RENEWAL', tracked: true });
    }

    events.sort((a, b) => a.date.localeCompare(b.date));

    let filterTracked = false;
    function render() {
      const list = filterTracked ? events.filter((e) => e.tracked) : events;
      root.innerHTML = `
        <div class="card card--compact" style="margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <div>
            <strong>Timezone: Asia/Kolkata (IST)</strong>
            <div style="font-size:0.75rem;color:var(--text-secondary);">Showing official opening, closing, update, and renewal dates.</div>
          </div>
          <label class="checkbox-label">
            <input type="checkbox" id="cal-tracked-only" ${filterTracked ? 'checked' : ''}>
            <span>Show saved & applied jobs only</span>
          </label>
        </div>

        ${list.length === 0
          ? renderEmptyState({ title: 'No upcoming calendar events', description: 'Save or track jobs to populate your recruitment calendar.' })
          : `<div class="table-wrap"><table class="data-table calendar-agenda-table">
              <thead><tr><th>Date (IST)</th><th>Category</th><th>Event</th><th>Action</th></tr></thead>
              <tbody>
                ${list.map((ev, idx) => `
                  <tr>
                    <td><strong>${esc(formatDate(ev.date))}</strong></td>
                    <td><span class="badge ${ev.type === 'DEADLINE' ? 'badge--warning' : ev.type === 'RENEWAL' ? 'badge--navy' : 'badge--teal'}">${esc(ev.type)}</span></td>
                    <td>${ev.jobId ? `<a href="/job?id=${encodeURIComponent(ev.jobId)}">${esc(ev.title)}</a>` : esc(ev.title)}</td>
                    <td><button type="button" class="btn btn--secondary btn--sm ics-btn" data-idx="${idx}">Download .ics</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table></div>`}
      `;

      document.getElementById('cal-tracked-only').onchange = (e) => {
        filterTracked = e.target.checked;
        render();
      };
      root.querySelectorAll('.ics-btn').forEach((btn) => {
        btn.onclick = () => {
          const ev = list[Number(btn.dataset.idx)];
          downloadIcsEvent({
            title: ev.title,
            description: 'GovtMatch Recruitment Calendar Event',
            startDate: ev.date,
            url: ev.jobId ? `${window.location.origin}/job?id=${ev.jobId}` : window.location.origin,
          });
        };
      });
    }
    render();
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}
