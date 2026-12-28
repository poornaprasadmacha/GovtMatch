import { streamEditor } from './stream-editor.js';
import { streamsOf } from './streams.js';
/**
 * GovtMatch - Complete Administration Portal Controller
 */

import { apiRequest, getConfig } from './api.js?v=20261230c';
import { requireAdminSession, logoutUser } from './auth.js?v=20261230c';
import { mountAdminShell, renderEligibilityBadge } from './components.js?v=20261230c';
import { esc, formatDate, showToast, confirmAction, safeJson } from './utils.js?v=20261230c';

export async function initAdminPage(pageKey, pageTitle) {
  const [session, config] = await Promise.all([requireAdminSession(), getConfig().catch(() => ({}))]);
  if (!session) return;
  mountAdminShell({
    activePage: ['import-notifications', 'review-notification'].includes(pageKey) ? 'notifications' : pageKey,
    user: session.user,
    pageTitle,
    onLogout: () => logoutUser('/admin/login'),
    demoMode: config.demo_mode,
  });

  const root = document.getElementById('admin-root');
  if (!root) return;

  try {
    if (pageKey === 'overview') await renderOverview(root);
    else if (pageKey === 'automation') {
      const { renderRecruitmentAutomation } = await import('./automation-admin.js?v=20261230c');
      await renderRecruitmentAutomation(root);
    }
    else if (pageKey === 'exam-analytics') {
      const { renderExamAnalytics } = await import('./exam-admin.js?v=20261230c');
      await renderExamAnalytics(root);
    }
    else if (pageKey === 'notifications') await renderNotifications(root);
    else if (pageKey === 'import-notifications') {
      const { renderNotificationImport } = await import('./notification-import.js?v=20261230c');
      renderNotificationImport(root);
    }
    else if (pageKey === 'review-notification') {
      const { renderNotificationReview } = await import('./notification-review.js?v=20261230c');
      await renderNotificationReview(root);
    }
    else if (pageKey === 'add-notification' || pageKey === 'edit-notification') await renderNotificationWizard(root, config);
    else if (pageKey === 'job-posts') await renderJobPosts(root);
    else if (pageKey === 'rules') await renderEligibilityRulesTool(root, config);
    else if (pageKey === 'organisations') await renderOrganisations(root, config);
    else if (pageKey === 'updates') await renderAdminUpdates(root, config);
    else if (pageKey === 'users') await renderAdminTable(root, '/api/admin/users', 'Users', ['full_name', 'email']);
    else if (pageKey === 'subscriptions') await renderAdminTable(root, '/api/admin/subscriptions', 'Memberships', ['full_name', 'email', 'start_date', 'expiry_date', 'status']);
    else if (pageKey === 'payments') await renderAdminTable(root, '/api/admin/payments', 'Payments', ['full_name', 'email', 'created_at', 'amount_paise', 'payment_status']);
    else if (pageKey === 'emails') await renderEmails(root);
    else if (pageKey === 'seo') await renderSeoManagement(root);
    else if (pageKey === 'reports') await renderReports(root);
    else if (pageKey === 'administrators') await renderAdmins(root, session);
    else if (pageKey === 'audit-logs') await renderAdminTable(root, '/api/admin/audit-logs', 'Security & Audit Logs', ['audit_id', 'actor_user_id', 'actor_role', 'action_type', 'target_type', 'target_id', 'created_at']);
    else if (pageKey === 'settings') await renderSettings(root);
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}

async function renderOverview(root) {
  const res = await apiRequest('/api/admin/dashboard');
  const d = res.data;
  const kpis = [
    ['Total Users', d.total_users],
    ['New Registrations (7d)', d.new_registrations_7d],
    ['Free Users', d.free_users],
    ['Active Premium Users', d.active_premium_users],
    ['Expired Memberships', d.expired_memberships],
    ['Published Notifications', d.published_notifications],
    ['Active Job Posts', d.active_job_posts],
    ['Closing Soon (7d)', d.closing_soon],
    ['Draft Notifications', d.draft_notifications],
    ['Payments Received', d.payments_received],
    ['Verified Revenue', `₹${d.verified_revenue_inr || 0}`],
    ['Refunds', d.refunds],
    ['Pending Emails', d.pending_emails],
    ['Failed Emails', d.failed_emails],
  ];
  root.innerHTML = `
    <div class="admin-highlight-bar">
      <p style="font-size:0.8125rem;color:var(--navy);font-weight:600;">Live platform counts</p>
      <a href="/admin/add-notification" class="btn btn--primary btn--sm">Publish Job</a>
    </div>
    <div class="admin-kpi-grid">
      ${kpis.map(([label, val]) => `
        <div class="stat-tile">
          <div class="stat-tile__label">${esc(label)}</div>
          <div class="stat-tile__value">${esc(val)}</div>
        </div>
      `).join('')}
    </div>
  `;
}

async function renderNotifications(root) {
  const res = await apiRequest('/api/admin/notifications');
  const list = res.data || [];
  root.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h2 class="card__title">Recruitment Notifications (${list.length})</h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a href="/admin/import-notifications" class="btn btn--secondary btn--sm">Import CSV or Excel</a>
        <a href="/admin/add-notification" class="btn btn--primary btn--sm">New Notification</a>
      </div>
    </div>
    <div class="table-wrap">
      <table class="data-table data-table--mobile-cards">
        <thead><tr><th>Advt No.</th><th>Title</th><th>Year</th><th>Closing</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${list.map((n) => `
            <tr>
              <td><code>${esc(n.advertisement_number)}</code></td>
              <td><strong>${esc(n.notification_title)}</strong></td>
              <td>${esc(n.recruitment_year)}</td>
              <td>${esc(formatDate(n.application_end_date))}</td>
              <td><span class="badge ${n.publication_status === 'PUBLISHED' ? 'badge--success' : n.publication_status === 'CANCELLED' ? 'badge--error' : 'badge--warning'}">${esc(n.publication_status)}</span></td>
              <td style="display:flex;gap:6px;flex-wrap:wrap;">
                <a class="btn btn--secondary btn--sm" href="/admin/review-notification?id=${encodeURIComponent(n.notification_id)}">Review</a>
                ${n.publication_status === 'PUBLISHED'
                  ? `<button type="button" class="btn btn--secondary btn--sm pub-btn" data-id="${esc(n.notification_id)}" data-recheck="true">Recheck Alerts</button>`
                  : `<button type="button" class="btn btn--primary btn--sm pub-btn" data-id="${esc(n.notification_id)}">Publish</button>`}
                ${n.publication_status !== 'ARCHIVED' ? `<button type="button" class="btn btn--secondary btn--sm arch-btn" data-id="${esc(n.notification_id)}">Archive</button>` : ''}
                ${n.publication_status !== 'CANCELLED' ? `<button type="button" class="btn btn--danger btn--sm cancel-btn" data-id="${esc(n.notification_id)}">Cancel</button>` : ''}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll('.pub-btn').forEach((btn) => {
    btn.onclick = async () => {
      const recheck = btn.dataset.recheck === 'true';
      const ok = await confirmAction({
        title: recheck ? 'Recheck Candidate Alerts' : 'Publish Recruitment Notification',
        message: recheck
          ? 'Re-run eligibility and preference matching for this published notification. Existing alert emails will not be duplicated.'
          : 'Publishing will make this notification and all linked job posts visible publicly and queue eligible user email alerts. Continue?',
        confirmLabel: recheck ? 'Recheck Alerts' : 'Publish Now',
      });
      if (!ok) return;
      const result = await apiRequest(`/api/admin/notifications/${encodeURIComponent(btn.dataset.id)}/publish`, { method: 'POST' });
      const alerts = result.data?.alerts;
      if (alerts?.error) {
        showToast('Notification is published, but alert matching failed. Check the Neon configuration and recheck alerts.', 'error');
      } else {
        showToast(`${recheck ? 'Alert matching completed' : 'Notification published'}; ${alerts?.alerts_queued || 0} profile-matched email alerts queued.`, 'success');
      }
      renderNotifications(root);
    };
  });

  root.querySelectorAll('.arch-btn').forEach((btn) => {
    btn.onclick = async () => {
      const ok = await confirmAction({ title: 'Archive Notification', message: 'Archive this notification and its job posts?', confirmLabel: 'Archive' });
      if (!ok) return;
      await apiRequest(`/api/admin/notifications/${encodeURIComponent(btn.dataset.id)}/archive`, { method: 'POST', body: JSON.stringify({ status: 'ARCHIVED' }) });
      showToast('Notification archived.');
      renderNotifications(root);
    };
  });

  root.querySelectorAll('.cancel-btn').forEach((btn) => {
    btn.onclick = async () => {
      const ok = await confirmAction({ title: 'Cancel Recruitment', message: 'Mark this recruitment as officially CANCELLED? History will be preserved.', confirmLabel: 'Mark Cancelled', danger: true });
      if (!ok) return;
      await apiRequest(`/api/admin/notifications/${encodeURIComponent(btn.dataset.id)}/archive`, { method: 'POST', body: JSON.stringify({ status: 'CANCELLED' }) });
      showToast('Marked as cancelled.');
      renderNotifications(root);
    };
  });
}

async function renderNotificationWizard(root, config) {
  const orgRes = await apiRequest('/api/admin/organisations');
  const orgs = orgRes.data || [];
  const masters = config.masters || {};
  const cats = masters.recruitment_categories || [];
  const employmentTypes = masters.employment_types || [];
  const degrees = masters.degree_names || [];
  const specs = masters.specialisations || [];

  root.innerHTML = `
    <div class="card">
      <h2 class="card__title" style="margin-bottom:6px;">10-Step Recruitment Notification & Multi-Post Builder</h2>
      <p class="card__subtitle" style="margin-bottom:16px;">Configure organisation, official source PDF, one or multiple posts, eligibility rules, relaxations, and preview eligibility before publishing.</p>

      <form id="notif-wizard-form">
        <details class="accordion" open>
          <summary>1. Organisation, Notification &amp; Source PDF</summary>
          <div class="accordion__body">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Recruiting Organisation</label>
              <select id="nw-org" class="form-control" required>
                <option value="">Select Organisation</option>
                ${orgs.map((o) => `<option value="${esc(o.organisation_id)}">${esc(o.organisation_name)} (${esc(o.abbreviation)})</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label class="form-label">Advertisement Number</label><input id="nw-advt" class="form-control" required placeholder="e.g., SSC/CGL/2026/01"></div>
            <div class="form-group"><label class="form-label">Recruitment Year</label><input id="nw-year" type="number" class="form-control" value="2026" required></div>
          </div>
          <div class="form-group"><label class="form-label">Notification Title</label><input id="nw-title" class="form-control" required></div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Official Source URL <span class="form-label__req">*</span></label><input id="nw-src-url" type="url" class="form-control" required></div>
            <div class="form-group"><label class="form-label">Official Application URL</label><input id="nw-app-url" type="url" class="form-control"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Official Notification PDF URL</label><input id="nw-pdf-url" type="url" class="form-control" placeholder="Paste official PDF link or upload below"></div>
            <div class="form-group"><label class="form-label">Or Upload PDF to Authorised Drive</label><input id="nw-pdf-file" type="file" accept="application/pdf" class="form-control"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Notification Date</label><input id="nw-ntf-date" type="date" class="form-control"></div>
            <div class="form-group"><label class="form-label">Application Opening Date</label><input id="nw-start" type="date" class="form-control"></div>
            <div class="form-group"><label class="form-label">Application Closing Date</label><input id="nw-end" type="date" class="form-control"></div>
          </div>
          </div>
        </details>

        <details class="accordion" open>
          <summary>2. Posts, Eligibility Rules &amp; Fees</summary>
          <div class="accordion__body">
          <div id="wizard-posts-container"></div>
          <button type="button" id="add-post-block-btn" class="btn btn--secondary btn--sm">+ Add Another Post to This Notification</button>
          </div>
        </details>

        <details class="accordion">
          <summary>3. Eligibility Engine Preview</summary>
          <div class="accordion__body">
          <div class="form-row">
            <div class="form-group"><label class="form-label">Candidate DOB</label><input id="prev-dob" type="date" class="form-control" value="1999-06-15"></div>
            <div class="form-group"><label class="form-label">Central Category</label><select id="prev-cat" class="form-control"><option>UR</option><option>OBC</option><option>SC</option><option>ST</option><option>EWS</option></select></div>
            <div class="form-group"><label class="form-label">PwBD</label><select id="prev-pwbd" class="form-control"><option value="NO">No</option><option value="YES">Yes</option></select></div>
            <div class="form-group"><label class="form-label">Degree</label><select id="prev-deg" class="form-control">${degrees.map((d) => `<option ${d === 'B.Tech' ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div>
            <div class="form-group"><label class="form-label">Specialisation</label><select id="prev-spec" class="form-control">${specs.map((s) => `<option>${esc(s)}</option>`).join('')}</select></div>
            <div class="form-group"><label class="form-label">Percentage</label><input id="prev-pct" type="number" class="form-control" value="72"></div>
          </div>
          <button type="button" id="run-preview-btn" class="btn btn--secondary btn--sm">Run Eligibility Engine Preview</button>
          <div id="preview-output" style="margin-top:10px;"></div>
          </div>
        </details>

        <div class="admin-sticky-actions" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
          <button type="submit" data-mode="DRAFT" class="btn btn--secondary" style="flex:1;">Save Draft</button>
          <button type="submit" data-mode="PUBLISHED" class="btn btn--primary" style="flex:1.4;">Publish Notification</button>
        </div>
      </form>
    </div>
  `;

  let postCount = 0;
  const postsContainer = document.getElementById('wizard-posts-container');
  const vacancyCategories = [
    { key: 'UR', label: 'UR' },
    { key: 'EWS', label: 'EWS' },
    { key: 'SC', label: 'SC' },
    { key: 'ST', label: 'ST' },
    { key: 'OBC_NCL', label: 'OBC-NCL' },
  ];

  function renderVacancyCategoryInputs(group, heading) {
    return `
      <div style="margin-top:10px;">
        <strong style="font-size:0.8125rem;">${heading}</strong>
        <div class="form-row" style="margin-top:6px;">
          ${vacancyCategories.map((category) => `
            <div class="form-group" style="min-width:105px;">
              <label class="form-label">${category.label}</label>
              <input type="number" min="0" step="1" class="form-control vacancy-count"
                data-vacancy-group="${group}" data-vacancy-category="${category.key}" placeholder="—">
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function addPostBlock() {
    postCount++;
    const idx = postCount;
    const div = document.createElement('div');
    div.className = 'card card--compact post-block';
    div.style.marginBottom = '12px';
    div.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <strong>Post #${idx}</strong>
        ${idx > 1 ? '<button type="button" class="btn btn--danger btn--sm remove-post-btn">Remove Post</button>' : ''}
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Post / Job Title</label><input class="form-control p-title" required></div>
        <div class="form-group"><label class="form-label">Recruitment Category</label><select class="form-control p-cat" required><option value="">Select from notice</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label">Scope</label><select class="form-control p-scope" required><option value="">Select scope</option><option value="CENTRAL">CENTRAL</option><option value="STATE">STATE</option><option value="PSU">PSU</option><option value="AUTONOMOUS">AUTONOMOUS</option></select></div>
        <div class="form-group"><label class="form-label">Employment Type</label><select class="form-control p-employment-type" required><option value="">Select from notice</option>${employmentTypes.map((type) => `<option>${esc(type)}</option>`).join('')}</select></div>
      </div>
      <div class="form-group"><label class="form-label">Job description from the official notice</label>
        <textarea class="form-control p-description" rows="3" maxlength="12000" placeholder="Optional. Enter the stated duties and requirements."></textarea></div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Total Vacancies</label><input type="number" min="0" step="1" class="form-control p-vac" required></div>
        <div class="form-group"><label class="form-label">Min Age</label><input type="number" min="0" class="form-control p-min-age" required></div>
        <div class="form-group"><label class="form-label">Max Age (UR)</label><input type="number" min="0" class="form-control p-max-age" required></div>
        <div class="form-group"><label class="form-label">Age Cut-off Date</label><input type="date" class="form-control p-cutoff" required></div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="checkbox-label"><input type="checkbox" class="p-no-upper-age-cap"> The notice has no general upper age limit</label>
        </div>
      </div>
      <details class="accordion">
        <summary>Vacancy Breakdown by Category &amp; PwBD</summary>
        <div class="accordion__body">
          <p style="font-size:0.75rem;color:var(--text-secondary);">Enter category counts when the official notice provides them. If you enter any UR/EWS/SC/ST/OBC-NCL counts, Total Vacancies is calculated from fresh plus backlog counts. PwBD counts are horizontal reservations and are not added again to that total.</p>
          ${renderVacancyCategoryInputs('fresh', 'Fresh Vacancies')}
          ${renderVacancyCategoryInputs('backlog', 'Backlog Vacancies')}
          <div class="form-group" style="margin-top:10px;">
            <label class="form-label">PwBD / horizontal reservation suitability counts</label>
            <div class="p-pwbd-rows" style="display:flex;flex-direction:column;gap:6px;"></div>
            <button type="button" class="btn btn--secondary btn--sm p-add-pwbd-row" style="margin-top:6px;">Add PwBD category</button>
          </div>
        </div>
      </details>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Locations / States</label><input class="form-control p-locations" required placeholder="All India or state names, comma-separated"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Accepted Degrees (comma-separated)</label><input class="form-control p-degrees" required placeholder="Enter the degree(s) from the notice"></div>
        <div class="form-group"><label class="form-label">Accepted Specialisations (comma-separated)</label><input class="form-control p-specs" placeholder="Optional; enter only if the notice restricts branches"></div>
        <div class="form-group"><label class="form-label">Min Marks UR / EWS / OBC-NCL (%)</label><input type="number" min="0" max="100" step="0.01" class="form-control p-min-pct" placeholder="Optional e.g. 60"></div>
        <div class="form-group"><label class="form-label">Min Marks SC / ST / PwBD (%)</label><input type="number" min="0" max="100" step="0.01" class="form-control p-min-pct-reserved" placeholder="Optional e.g. 55"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Min Experience (Months; enter 0 if none)</label><input type="number" min="0" step="1" required class="form-control p-exp-months" placeholder="e.g. 0"></div>
        <div class="form-group"><label class="form-label">OBC-NCL Relaxation (Yrs)</label><input type="number" min="0" class="form-control p-rel-obc" placeholder="Optional"></div>
        <div class="form-group"><label class="form-label">SC/ST Relaxation (Yrs)</label><input type="number" min="0" class="form-control p-rel-sc" placeholder="Optional"></div>
        <div class="form-group"><label class="form-label">PwBD Relaxation (Yrs)</label><input type="number" min="0" class="form-control p-rel-pwbd" placeholder="Optional"></div>
        <div class="form-group"><label class="form-label">Maximum Relaxed Age</label><input type="number" min="0" class="form-control p-age-cap" placeholder="Optional, e.g. 56"></div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="checkbox-label"><input type="checkbox" class="p-stack-relaxations"> Stack category and PwBD relaxations when the notice explicitly allows it</label>
        </div>
        <div class="form-group">
          <label class="checkbox-label"><input type="checkbox" class="p-no-age-bar-departmental"> Departmental candidates have no upper age limit</label>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Basic Salary Min (INR)</label><input type="number" min="0" class="form-control p-sal-min"></div>
        <div class="form-group"><label class="form-label">Pay Level</label><input class="form-control p-pay-level" placeholder="As stated in the notice"></div>
        <div class="form-group"><label class="form-label">Selection Process (comma-separated)</label><input class="form-control p-sel" placeholder="Enter stated stages, e.g. CBT Only"></div>
      </div>
    `;
    div.querySelector('.remove-post-btn')?.addEventListener('click', () => div.remove());

    const maxAgeInput = div.querySelector('.p-max-age');
    const noUpperAgeCap = div.querySelector('.p-no-upper-age-cap');
    noUpperAgeCap.addEventListener('change', () => {
      maxAgeInput.disabled = noUpperAgeCap.checked;
      maxAgeInput.required = !noUpperAgeCap.checked;
      if (noUpperAgeCap.checked) maxAgeInput.value = '';
    });

    const totalInput = div.querySelector('.p-vac');
    const vacancyInputs = [...div.querySelectorAll('.vacancy-count')];
    const syncTotalVacancies = () => {
      const entered = vacancyInputs.filter((input) => input.value.trim() !== '');
      totalInput.readOnly = entered.length > 0;
      if (entered.length > 0) {
        totalInput.value = vacancyInputs.reduce((sum, input) => sum + Number(input.value || 0), 0);
      }
    };
    vacancyInputs.forEach((input) => input.addEventListener('input', syncTotalVacancies));

    const pwbdRows = div.querySelector('.p-pwbd-rows');
    div.querySelector('.p-add-pwbd-row').addEventListener('click', () => {
      const row = document.createElement('div');
      row.className = 'form-row p-pwbd-row';
      row.innerHTML = `
        <div class="form-group" style="flex:2;">
          <label class="form-label">Disability category as stated in notice</label>
          <input class="form-control p-pwbd-label" required maxlength="100" placeholder="e.g. HH or OH (OA, OL, Dw)">
        </div>
        <div class="form-group" style="flex:1;">
          <label class="form-label">Suitable vacancies</label>
          <input type="number" min="0" step="1" class="form-control p-pwbd-count" required>
        </div>
        <div class="form-group" style="align-self:flex-end;">
          <button type="button" class="btn btn--danger btn--sm p-remove-pwbd-row">Remove</button>
        </div>
      `;
      row.querySelector('.p-remove-pwbd-row').addEventListener('click', () => row.remove());
      pwbdRows.appendChild(row);
    });

    const editor = document.createElement('div');
    div.append(editor);
    div.querySelector('.p-degrees').required=false;
    div.readStreams=streamEditor(editor,esc);
    postsContainer.appendChild(div);
  }
  addPostBlock();
  document.getElementById('add-post-block-btn').onclick = addPostBlock;

  // Handle PDF file upload
  document.getElementById('nw-pdf-file').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf') {
      showToast('Only PDF files are allowed.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const b64 = String(reader.result).split(',')[1];
      try {
        const res = await apiRequest('/api/admin/upload-pdf', {
          method: 'POST',
          body: JSON.stringify({ filename: file.name, base64: b64 }),
        });
        document.getElementById('nw-pdf-url').value = res.data.url;
        showToast('PDF uploaded securely.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  function collectPostBlock(block) {
    const streams=block.readStreams(Number(block.querySelector('.p-vac').value));
    const routes=streams.flatMap(p=>p.routes);
    const degs = routes.length ? [...new Set(routes.flatMap(r=>r.degrees))] : block.querySelector('.p-degrees').value.split(',').map((s) => s.trim()).filter(Boolean);
    const sp = routes.length ? [...new Set(routes.flatMap(r=>r.branches))] : block.querySelector('.p-specs').value.split(',').map((s) => s.trim()).filter(Boolean);
    const minPct = block.querySelector('.p-min-pct').value;
    const reservedMinPct = block.querySelector('.p-min-pct-reserved').value;
    const expMonthsText = block.querySelector('.p-exp-months').value.trim();
    const expMonths = expMonthsText === '' ? NaN : Number(expMonthsText);
    const obcRel = Number(block.querySelector('.p-rel-obc').value || 0);
    const scRel = Number(block.querySelector('.p-rel-sc').value || 0);
    const pwbdRel = Number(block.querySelector('.p-rel-pwbd').value || 0);
    const maxAgeCapText = block.querySelector('.p-age-cap').value.trim();
    const maxAgeCap = maxAgeCapText
      ? Number(block.querySelector('.p-age-cap').value)
      : null;
    if (degs.length === 0) throw new Error('Enter at least one accepted degree from the official notice.');
    if (!Number.isInteger(expMonths) || expMonths < 0) throw new Error('Enter minimum experience in whole months; use 0 if the notice allows freshers.');
    for (const [label, value] of [['OBC-NCL', obcRel], ['SC/ST', scRel], ['PwBD', pwbdRel]]) {
      if (!Number.isInteger(value) || value < 0) throw new Error(`${label} age relaxation must be a non-negative whole number of years.`);
    }
    if (maxAgeCap !== null && (!Number.isInteger(maxAgeCap) || maxAgeCap < 0)) throw new Error('Maximum relaxed age must be a non-negative whole number.');
    for (const [label, value] of [['UR/EWS/OBC-NCL', minPct], ['SC/ST/PwBD', reservedMinPct]]) {
      if (value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100)) {
        throw new Error(`${label} minimum marks must be between 0 and 100.`);
      }
    }
    const stackRelaxations = block.querySelector('.p-stack-relaxations').checked;
    const ageCombinationRules = stackRelaxations ? { stackable: true } : {};
    const relaxations = [];
    if (obcRel > 0) relaxations.push({ applicable_category: 'OBC', relaxation_years: obcRel, maximum_relaxed_age: maxAgeCap, combination_rules: ageCombinationRules });
    if (scRel > 0) {
      relaxations.push({ applicable_category: 'SC', relaxation_years: scRel, maximum_relaxed_age: maxAgeCap, combination_rules: ageCombinationRules });
      relaxations.push({ applicable_category: 'ST', relaxation_years: scRel, maximum_relaxed_age: maxAgeCap, combination_rules: ageCombinationRules });
    }
    if (pwbdRel > 0) relaxations.push({
      applicable_category: '',
      applicable_conditions: { pwbd: true },
      relaxation_years: pwbdRel,
      maximum_relaxed_age: maxAgeCap,
      combination_rules: ageCombinationRules,
    });
    if (block.querySelector('.p-no-age-bar-departmental').checked) relaxations.push({
      applicable_category: '',
      applicable_conditions: { departmental_candidate: true },
      relaxation_years: 0,
      maximum_relaxed_age: null,
      combination_rules: { no_upper_age_limit: true },
    });
    const minAgeText = block.querySelector('.p-min-age').value.trim();
    const maxAgeText = block.querySelector('.p-max-age').value.trim();
    const minAge = minAgeText === '' ? NaN : Number(minAgeText);
    const hasNoUpperAgeCap = block.querySelector('.p-no-upper-age-cap').checked;
    const maxAge = hasNoUpperAgeCap ? null : (maxAgeText === '' ? NaN : Number(maxAgeText));
    const cutoff = block.querySelector('.p-cutoff').value;
    if (!Number.isInteger(minAge) || minAge < 0) throw new Error('Enter the minimum age from the official notice as a whole number.');
    if (!hasNoUpperAgeCap && (!Number.isFinite(maxAge) || maxAge < minAge)) {
      throw new Error('Enter a valid maximum age, or select that the notice has no general upper age limit.');
    }
    if (!hasNoUpperAgeCap && !Number.isInteger(maxAge)) throw new Error('Maximum age must be a whole number of years.');
    if (!cutoff) throw new Error('Enter the age cut-off date stated in the official notice.');
    const freshVacancies = {};
    const backlogVacancies = {};
    let hasVerticalBreakdown = false;
    for (const group of ['fresh', 'backlog']) {
      const groupInputs = [...block.querySelectorAll(`.vacancy-count[data-vacancy-group="${group}"]`)];
      const enteredInputs = groupInputs.filter((input) => input.value.trim() !== '');
      if (enteredInputs.length > 0 && enteredInputs.length !== groupInputs.length) {
        throw new Error(`Enter a count for all ${group} vacancy categories, using 0 where there are no vacancies.`);
      }
      if (enteredInputs.length > 0) {
        hasVerticalBreakdown = true;
        const target = group === 'fresh' ? freshVacancies : backlogVacancies;
        for (const input of enteredInputs) {
          const count = Number(input.value);
          if (!Number.isInteger(count) || count < 0) throw new Error('Vacancy counts must be non-negative whole numbers.');
          target[input.dataset.vacancyCategory] = count;
        }
      }
    }
    const freshInputs = [...block.querySelectorAll('.vacancy-count[data-vacancy-group="fresh"]')];
    const backlogInputs = [...block.querySelectorAll('.vacancy-count[data-vacancy-group="backlog"]')];
    if (backlogInputs.some((input) => input.value.trim() !== '') && freshInputs.some((input) => input.value.trim() === '')) {
      throw new Error('Enter all fresh category counts before entering backlog counts. Use 0 where there are no fresh vacancies.');
    }
    const categoryTotals = {};
    if (hasVerticalBreakdown) {
      for (const category of vacancyCategories) {
        categoryTotals[category.key] = Number(freshVacancies[category.key] || 0) + Number(backlogVacancies[category.key] || 0);
      }
    }
    const horizontalVacancies = [...block.querySelectorAll('.p-pwbd-row')]
      .map((row) => {
        const category = row.querySelector('.p-pwbd-label').value.trim();
        const countValue = row.querySelector('.p-pwbd-count').value.trim();
        if (!category && !countValue) return null;
        const count = Number(countValue);
        if (!category || countValue === '' || !Number.isInteger(count) || count < 0) {
          throw new Error('Each PwBD row needs a category label and a non-negative whole-number count.');
        }
        return { category, count };
      })
      .filter(Boolean);
    const categoryVacancies = hasVerticalBreakdown || horizontalVacancies.length
      ? {
          ...(hasVerticalBreakdown ? { fresh: freshVacancies, backlog: backlogVacancies, total: categoryTotals } : {}),
          ...(horizontalVacancies.length ? { pwbd_suitability: horizontalVacancies } : {}),
        }
      : {};
    const totalVacanciesText = block.querySelector('.p-vac').value.trim();
    const totalVacancies = hasVerticalBreakdown
      ? Object.values(categoryTotals).reduce((sum, count) => sum + count, 0)
      : (totalVacanciesText === '' ? NaN : Number(totalVacanciesText));
    if (!Number.isInteger(totalVacancies) || totalVacancies < 0) throw new Error('Enter a non-negative whole-number total vacancy count.');
    const locations = block.querySelector('.p-locations').value.split(',').map((s) => s.trim()).filter(Boolean);
    if (locations.length === 0) throw new Error('Enter All India or the locations stated in the official notice.');
    const selectionProcess = block.querySelector('.p-sel').value.split(',').map((s) => s.trim()).filter(Boolean);
    const employmentType = block.querySelector('.p-employment-type').value;
    const recruitmentCategory = block.querySelector('.p-cat').value;
    const recruitmentScope = block.querySelector('.p-scope').value;
    const jobTitle = block.querySelector('.p-title').value.trim();
    if (!jobTitle) throw new Error('Enter the post title from the official notice.');
    if (!recruitmentCategory || !recruitmentScope) throw new Error('Select the recruitment category and scope for this post.');
    if (!employmentType) throw new Error('Select the employment type stated in the official notice.');
    const markRequirements = [
      minPct ? `UR/EWS/OBC-NCL ${minPct}% min` : '',
      reservedMinPct ? `SC/ST/PwBD ${reservedMinPct}% min` : '',
    ].filter(Boolean);
    const qualificationSummary = [degs.join(' / '), sp.length ? `in ${sp.join(' / ')}` : ''].filter(Boolean).join(' ');

    return {
      job_title: jobTitle,
      job_description: block.querySelector('.p-description').value.trim(),
      recruitment_category: recruitmentCategory,
      recruitment_scope: recruitmentScope,
      employment_type: employmentType,
      locations,
      total_vacancies: totalVacancies,
      category_vacancies: streams.length ? {...categoryVacancies,streams} : categoryVacancies,
      minimum_age: minAge,
      maximum_age: maxAge,
      age_cutoff_date: cutoff,
      qualification_summary: `${qualificationSummary}${markRequirements.length ? ` (${markRequirements.join('; ')})` : ''}`,
      experience_summary: expMonths > 0 ? `Minimum ${expMonths} months experience` : 'Fresher eligible',
      salary_min: Number(block.querySelector('.p-sal-min').value || 0),
      pay_level: block.querySelector('.p-pay-level').value,
      selection_process: selectionProcess,
      application_start_date: document.getElementById('nw-start').value,
      application_end_date: document.getElementById('nw-end').value,
      rule_group: {
        education: {
          type: 'QUALIFICATION',
          use_streams: !!streams.length,
          degrees: degs,
          specialisations: sp,
          min_percentage: minPct ? Number(minPct) : undefined,
          min_percentage_by_category: {
            ...(minPct ? { UR: Number(minPct), EWS: Number(minPct), OBC_NCL: Number(minPct) } : {}),
            ...(reservedMinPct ? { SC: Number(reservedMinPct), ST: Number(reservedMinPct), PWBD: Number(reservedMinPct) } : {}),
          },
        },
        experience: { min_experience_months: expMonths },
      },
      age_relaxations: relaxations,
    };
  }

  document.getElementById('run-preview-btn').onclick = async () => {
    const blocks = [...postsContainer.querySelectorAll('.post-block')];
    if (!blocks.length) return;
    const profile = {
      date_of_birth: document.getElementById('prev-dob').value,
      central_category: document.getElementById('prev-cat').value,
      obc_ncl_status: 'YES',
      pwbd_status: document.getElementById('prev-pwbd').value,
      nationality: 'Indian',
    };
    const qualifications = [{
      degree_name: document.getElementById('prev-deg').value,
      specialisation: document.getElementById('prev-spec').value,
      percentage: Number(document.getElementById('prev-pct').value),
      completion_status: 'Completed',
    }];
    let previewResults;
    try {
      previewResults = await Promise.all(blocks.map(async (block) => {
        const postData = collectPostBlock(block);
        const res = await apiRequest('/api/admin/eligibility/preview', {
          method: 'POST',
          body: JSON.stringify({
            job: postData,
            rule_group: postData.rule_group,
            age_relaxations: postData.age_relaxations,
            profile,
            qualifications,
            experience: [],
          }),
        });
        return { title: postData.job_title || 'Untitled post', evaluation: res.data };
      }));
    } catch (err) {
      showToast(err.message || 'Unable to preview these posts.', 'error');
      return;
    }
    document.getElementById('preview-output').innerHTML = `
      ${previewResults.map(({ title, evaluation }) => `
        <div class="card card--compact" style="margin-bottom:8px;">
          <strong>${esc(title)}</strong>
          <div style="margin:6px 0;">${renderEligibilityBadge(evaluation.overall_status)}</div>
          <ul style="margin:0;padding-left:18px;font-size:0.8125rem;">
            ${evaluation.rule_results.map((r) => `<li><strong>${esc(r.criterion)} (${esc(r.status)}):</strong> ${esc(r.reason)}</li>`).join('')}
          </ul>
        </div>
      `).join('')}
    `;
  };

  let submitMode = 'DRAFT';
  document.querySelectorAll('#notif-wizard-form button[type="submit"]').forEach((b) => {
    b.onclick = () => { submitMode = b.dataset.mode; };
  });

  document.getElementById('notif-wizard-form').onsubmit = async (e) => {
    e.preventDefault();
    if (submitMode === 'PUBLISHED') {
      const ok = await confirmAction({
        title: 'Publish Recruitment Notification',
        message: 'Confirm publishing this notification and all attached posts?',
        confirmLabel: 'Publish',
      });
      if (!ok) return;
    }

    let postPayloads;
    try {
      postPayloads = [...postsContainer.querySelectorAll('.post-block')].map(collectPostBlock);
    } catch (err) {
      showToast(err.message || 'Check the vacancy breakdown fields.', 'error');
      return;
    }

    const ntfRes = await apiRequest('/api/admin/notifications', {
      method: 'POST',
      body: JSON.stringify({
        organisation_id: document.getElementById('nw-org').value,
        advertisement_number: document.getElementById('nw-advt').value,
        notification_title: document.getElementById('nw-title').value,
        recruitment_year: document.getElementById('nw-year').value,
        official_source_url: document.getElementById('nw-src-url').value,
        application_url: document.getElementById('nw-app-url').value,
        notification_pdf_url: document.getElementById('nw-pdf-url').value,
        notification_date: document.getElementById('nw-ntf-date').value,
        application_start_date: document.getElementById('nw-start').value,
        application_end_date: document.getElementById('nw-end').value,
        publication_status: 'DRAFT',
      }),
    });
    const notifId = ntfRes.data.notification_id;
    const orgId = document.getElementById('nw-org').value;

    for (const p of postPayloads) {
      await apiRequest('/api/admin/jobs', {
        method: 'POST',
        body: JSON.stringify({ ...p, notification_id: notifId, organisation_id: orgId, publication_status: 'DRAFT' }),
      });
    }

    let alertSummary = null;
    if (submitMode === 'PUBLISHED') {
      const publishRes = await apiRequest(`/api/admin/notifications/${encodeURIComponent(notifId)}/publish`, { method: 'POST' });
      alertSummary = publishRes.data?.alerts || null;
    }
    if (alertSummary?.error) {
      showToast('Notification is published, but alert matching failed. Check the Neon configuration and recheck alerts from the notifications list.', 'error');
    } else {
      const alertMessage = alertSummary
        ? ` ${alertSummary.alerts_queued} profile-matched email alert${alertSummary.alerts_queued === 1 ? '' : 's'} queued.`
        : '';
      showToast(`Notification saved (${submitMode}).${alertMessage}`, 'success');
    }
    window.location.href = '/admin/notifications';
  };
}

async function renderJobPosts(root) {
  const res = await apiRequest('/api/admin/jobs');
  const jobs = res.data || [];
  const vacancySummary = (job) => {
    const breakdown = safeJson(job.category_vacancies_json, {});
    const totals = breakdown.total || breakdown;
    const labels = { UR: 'UR', EWS: 'EWS', SC: 'SC', ST: 'ST', OBC_NCL: 'OBC-NCL' };
    const vertical = Object.entries(labels)
      .filter(([key]) => Object.prototype.hasOwnProperty.call(totals || {}, key))
      .map(([key, label]) => `${label} ${totals[key]}`);
    const horizontal = Array.isArray(breakdown.pwbd_suitability)
      ? breakdown.pwbd_suitability.map((item) => `PwBD ${item.category} ${item.count}`)
      : [];
    return [...vertical, ...horizontal].join(' / ') || '-';
  };
  root.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h2 class="card__title">Individual Job Posts (${jobs.length})</h2>
      <a href="/admin/add-notification" class="btn btn--primary btn--sm">Add via Notification Builder</a>
    </div>
    <div class="table-wrap">
      <table class="data-table data-table--mobile-cards">
        <thead><tr><th>Job ID</th><th>Title</th><th>Category</th><th>Total</th><th>Category / PwBD Breakdown</th><th>Closing</th><th>Rule Ver</th><th>Status</th></tr></thead>
        <tbody>
          ${jobs.map((j) => `
            <tr>
              <td><code>${esc(j.job_id)}</code></td>
              <td><a href="/job?id=${encodeURIComponent(j.job_id)}" target="_blank">${esc(j.job_title)}</a></td>
              <td>${esc(j.recruitment_category)}</td>
              <td>${esc(j.total_vacancies)}</td>
              <td>${esc(vacancySummary(j))}</td>
              <td>${esc(formatDate(j.application_end_date))}</td>
              <td>v${esc(j.eligibility_rule_version || 1)}</td>
              <td><span class="badge">${esc(j.publication_status)}</span></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    ${jobs.length ? '<details class="card" style="padding:16px"><summary>Edit streams and seats</summary><div id="edit-streams"></div></details>' : ''}
    ${jobs.length ? `<details class="card" style="margin-top:16px;padding:16px;">
      <summary>Official job description</summary>
      <form id="job-description-form" style="margin-top:12px;">
        <div class="form-group"><label class="form-label" for="job-description-id">Job post</label>
          <select id="job-description-id" class="form-control">${jobs.map((j) => `<option value="${esc(j.job_id)}">${esc(j.job_title)} (${esc(j.job_id)})</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label" for="job-description-text">Duties and requirements from the official notice</label>
          <textarea id="job-description-text" class="form-control" rows="5" maxlength="12000"></textarea></div>
        <button type="submit" class="btn btn--primary btn--sm">Save description</button>
      </form>
    </details>` : ''}
    ${jobs.length ? `<details class="card" style="margin-top:16px;padding:16px;">
      <summary>Application fee</summary>
      <form id="job-fee-form" style="margin-top:12px;">
        <div class="form-group"><label class="form-label" for="job-fee-id">Job post</label>
          <select id="job-fee-id" class="form-control">${jobs.map((j) => `<option value="${esc(j.job_id)}">${esc(j.job_title)} (${esc(j.job_id)})</option>`).join('')}</select></div>
        <div class="form-row">
          <div class="form-group"><label class="form-label" for="job-fee-general">General / UR (₹)</label><input id="job-fee-general" type="number" min="0" class="form-control" placeholder="e.g. 500"></div>
          <div class="form-group"><label class="form-label" for="job-fee-obc">OBC (₹)</label><input id="job-fee-obc" type="number" min="0" class="form-control" placeholder="e.g. 500"></div>
          <div class="form-group"><label class="form-label" for="job-fee-ews">EWS (₹)</label><input id="job-fee-ews" type="number" min="0" class="form-control" placeholder="e.g. 500"></div>
          <div class="form-group"><label class="form-label" for="job-fee-sc">SC (₹)</label><input id="job-fee-sc" type="number" min="0" class="form-control" placeholder="e.g. 0"></div>
          <div class="form-group"><label class="form-label" for="job-fee-st">ST (₹)</label><input id="job-fee-st" type="number" min="0" class="form-control" placeholder="e.g. 0"></div>
          <div class="form-group"><label class="form-label" for="job-fee-pwbd">PwBD (₹)</label><input id="job-fee-pwbd" type="number" min="0" class="form-control" placeholder="e.g. 0"></div>
          <div class="form-group"><label class="form-label" for="job-fee-women">Women (₹)</label><input id="job-fee-women" type="number" min="0" class="form-control" placeholder="e.g. 0"></div>
          <div class="form-group"><label class="form-label" for="job-fee-esm">Ex-Servicemen (₹)</label><input id="job-fee-esm" type="number" min="0" class="form-control" placeholder="e.g. 0"></div>
        </div>
        <div class="form-group"><label class="form-label" for="job-fee-exempt">Exemption / refund notes</label>
          <input id="job-fee-exempt" type="text" class="form-control" maxlength="500" placeholder="Optional official fee exemption or refund condition"></div>
        <button type="submit" class="btn btn--primary btn--sm">Save application fee</button>
      </form>
    </details>` : ''}
  `;
  const editor=root.querySelector('#edit-streams');
  if(editor) {
    editor.innerHTML='<label>Job post<select class="form-control">'+jobs.map((j,i)=>'<option value="'+i+'">'+esc(j.job_title)+' · '+esc(j.total_vacancies)+' seats · '+esc(j.job_id.slice(-6))+'</option>').join('')+'</select></label><div></div><button type="button" class="btn btn--primary">Save streams</button>';
    const pick=editor.querySelector('select'),save=editor.querySelector('button');
    pick.onchange=()=>{
      const job=jobs[Number(pick.value)], previous=streamsOf(job);
      const collect=streamEditor(editor.querySelector('div'),esc,previous);
      save.onclick=async()=>{
        try {
          save.disabled=true;
          const streams=collect(Number(job.total_vacancies));
          await apiRequest('/api/admin/jobs/'+encodeURIComponent(job.job_id),{method:'PATCH',body:JSON.stringify({previous,streams})});
          job.category_vacancies_json=JSON.stringify({...safeJson(job.category_vacancies_json,{}),streams});
          pick.onchange();
          showToast('Streams saved.','success');
        } catch(err){showToast(err.message,'error');} finally {save.disabled=false;}
      };
    };
    pick.onchange();
  }
  const descriptionForm = root.querySelector('#job-description-form');
  if (descriptionForm) {
    const select = descriptionForm.querySelector('#job-description-id');
    const input = descriptionForm.querySelector('#job-description-text');
    const loadDescription = () => { input.value = jobs.find((j) => j.job_id === select.value)?.job_description || ''; };
    select.addEventListener('change', loadDescription);
    loadDescription();
    descriptionForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await apiRequest('/api/admin/jobs/' + encodeURIComponent(select.value), {
          method: 'PATCH', body: JSON.stringify({ job_description: input.value }),
        });
        const job = jobs.find((j) => j.job_id === select.value);
        if (job) job.job_description = input.value;
        showToast('Job description saved.', 'success');
      } catch (error) {
        showToast(error.message, 'error');
      }
    });
  }
  const feeForm = root.querySelector('#job-fee-form');
  if (feeForm) {
    const feeKeys = ['general', 'obc', 'ews', 'sc', 'st', 'pwbd', 'women', 'ex_servicemen'];
    const feeInputs = Object.fromEntries(feeKeys.map((k) => [k, feeForm.querySelector('#job-fee-' + (k === 'ex_servicemen' ? 'esm' : k))]));
    const feeSelect = feeForm.querySelector('#job-fee-id');
    const exemptInput = feeForm.querySelector('#job-fee-exempt');
    const loadFee = () => {
      const job = jobs.find((j) => j.job_id === feeSelect.value);
      const fee = safeJson(job?.application_fee_json, {}) || {};
      for (const k of feeKeys) feeInputs[k].value = fee[k] ?? '';
      exemptInput.value = fee.exemption_conditions || '';
    };
    feeSelect.addEventListener('change', loadFee);
    loadFee();
    feeForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const payload = {};
      for (const k of feeKeys) {
        const v = feeInputs[k].value.trim();
        if (v !== '') payload[k] = Number(v);
      }
      if (exemptInput.value.trim()) payload.exemption_conditions = exemptInput.value.trim();
      try {
        await apiRequest('/api/admin/jobs/' + encodeURIComponent(feeSelect.value), {
          method: 'PATCH', body: JSON.stringify({ application_fee_json: payload }),
        });
        const job = jobs.find((j) => j.job_id === feeSelect.value);
        if (job) job.application_fee_json = JSON.stringify(payload);
        showToast('Application fee saved.', 'success');
      } catch (error) {
        showToast(error.message, 'error');
      }
    });
  }
}

async function renderEligibilityRulesTool(root) {
  const res = await apiRequest('/api/admin/jobs');
  const jobs = res.data || [];
  root.innerHTML = `
    <div class="card">
      <h2 class="card__title" style="margin-bottom:8px;">Visual Eligibility Rule Builder (AND / OR / NOT)</h2>
      <p class="card__subtitle" style="margin-bottom:14px;">Build structured JSON rules visually without writing code, then save to a Job Post.</p>
      <div class="form-group">
        <label class="form-label">Target Job Post</label>
        <select id="rb-job" class="form-control">
          ${jobs.map((j) => `<option value="${esc(j.job_id)}">${esc(j.job_title)} (${esc(j.job_id)})</option>`).join('')}
        </select>
      </div>
      <div class="rule-builder-group">
        <div class="form-row">
          <div class="form-group"><label class="form-label">Top-Level Logic Operator</label><select id="rb-op" class="form-control"><option value="OR">OR (Any pathway qualifies)</option><option value="AND">AND (All pathways mandatory)</option><option value="NOT">NOT (Exclude condition)</option></select></div>
          <div class="form-group"><label class="form-label">PDF Page Reference</label><input id="rb-page" class="form-control" placeholder="e.g., Page 4, Para 5.2"></div>
        </div>
        <div id="rb-rows"></div>
        <button type="button" id="rb-add-row" class="btn btn--secondary btn--sm">+ Add Qualification Condition</button>
      </div>
      <div style="display:flex;gap:10px;">
        <button type="button" id="rb-save" class="btn btn--primary">Save Rule Group (Increments Rule Version)</button>
      </div>
      <pre id="rb-json-preview" style="margin-top:14px;background:var(--bg-page);border:1px solid var(--border);padding:12px;border-radius:6px;font-size:0.75rem;overflow:auto;"></pre>
    </div>
  `;

  const rowsEl = document.getElementById('rb-rows');
  function addRow() {
    const div = document.createElement('div');
    div.className = 'rule-builder-row';
    div.innerHTML = `
      <input class="form-control r-deg" placeholder="Degrees (B.E., B.Tech)" value="B.E., B.Tech">
      <input class="form-control r-spec" placeholder="Branches (CSE, IT)" value="Computer Science and Engineering">
      <input class="form-control r-pct" type="number" placeholder="Min % (optional)">
      <button type="button" class="btn btn--danger btn--sm r-del">Remove</button>
    `;
    div.querySelector('.r-del').onclick = () => { div.remove(); syncPreview(); };
    div.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', syncPreview));
    rowsEl.appendChild(div);
    syncPreview();
  }

  function buildRuleGroup() {
    const rules = Array.from(rowsEl.querySelectorAll('.rule-builder-row')).map((r) => ({
      type: 'QUALIFICATION',
      degrees: r.querySelector('.r-deg').value.split(',').map((s) => s.trim()).filter(Boolean),
      specialisations: r.querySelector('.r-spec').value.split(',').map((s) => s.trim()).filter(Boolean),
      min_percentage: r.querySelector('.r-pct').value ? Number(r.querySelector('.r-pct').value) : undefined,
    }));
    return { education: { operator: document.getElementById('rb-op').value, rules } };
  }

  function syncPreview() {
    document.getElementById('rb-json-preview').textContent = JSON.stringify(buildRuleGroup(), null, 2);
  }

  document.getElementById('rb-op').onchange = syncPreview;
  document.getElementById('rb-add-row').onclick = addRow;
  addRow();

  document.getElementById('rb-save').onclick = async () => {
    const jobId = document.getElementById('rb-job').value;
    if (!jobId) return;
    await apiRequest(`/api/admin/jobs/${encodeURIComponent(jobId)}`, {
      method: 'PUT',
      body: JSON.stringify({
        job_id: jobId,
        rule_group: buildRuleGroup(),
        source_page_reference: document.getElementById('rb-page').value,
      }),
    });
    showToast('Eligibility rules saved and version incremented.', 'success');
  };
}

async function renderOrganisations(root, config) {
  const res = await apiRequest('/api/admin/organisations');
  const orgs = res.data || [];
  const cats = config.masters?.recruitment_categories || [];
  root.innerHTML = `
    <div class="grid-2" style="align-items:start;">
      <form id="org-form" class="card">
        <h2 class="card__title" style="margin-bottom:12px;">Add Recruiting Organisation</h2>
        <div class="form-group"><label class="form-label">Organisation Name</label><input id="o-name" class="form-control" required></div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Abbreviation</label><input id="o-abbr" class="form-control" required></div>
          <div class="form-group"><label class="form-label">Category</label><select id="o-cat" class="form-control">${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">State / Scope</label><input id="o-state" class="form-control" value="All India"></div>
          <div class="form-group"><label class="form-label">Official Website</label><input id="o-web" type="url" class="form-control"></div>
        </div>
        <button type="submit" class="btn btn--primary">Save Organisation</button>
      </form>
      <div class="card">
        <h2 class="card__title" style="margin-bottom:12px;">Registered Organisations (${orgs.length})</h2>
        <div class="table-wrap"><table class="data-table data-table--mobile-cards">
          <thead><tr><th>Abbr</th><th>Name</th><th>Category</th><th>State</th></tr></thead>
          <tbody>${orgs.map((o) => `<tr><td><strong>${esc(o.abbreviation)}</strong></td><td>${esc(o.organisation_name)}</td><td>${esc(o.recruitment_category)}</td><td>${esc(o.state)}</td></tr>`).join('')}</tbody>
        </table></div>
      </div>
    </div>
  `;
  document.getElementById('org-form').onsubmit = async (e) => {
    e.preventDefault();
    await apiRequest('/api/admin/organisations', {
      method: 'POST',
      body: JSON.stringify({
        organisation_name: document.getElementById('o-name').value,
        abbreviation: document.getElementById('o-abbr').value,
        recruitment_category: document.getElementById('o-cat').value,
        state: document.getElementById('o-state').value,
        official_website: document.getElementById('o-web').value,
      }),
    });
    showToast('Organisation saved.', 'success');
    renderOrganisations(root, config);
  };
}

async function renderAdminUpdates(root, config) {
  const [jobsRes, updRes] = await Promise.all([apiRequest('/api/admin/jobs'), apiRequest('/api/jobs/updates')]);
  const jobs = jobsRes.data || [];
  const updates = updRes.data || [];
  const types = config.masters?.update_types || [];

  root.innerHTML = `
    <div class="grid-2" style="align-items:start;">
      <form id="upd-form" class="card">
        <h2 class="card__title" style="margin-bottom:12px;">Publish Recruitment Update</h2>
        <div class="form-group"><label class="form-label">Job Post</label><select id="u-job" class="form-control">${jobs.map((j) => `<option value="${esc(j.job_id)}">${esc(j.job_title)}</option>`).join('')}</select></div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Update Type</label><select id="u-type" class="form-control">${types.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Effective Date</label><input id="u-date" type="date" class="form-control"></div>
        </div>
        <div class="form-group"><label class="form-label">Update Title</label><input id="u-title" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Description</label><textarea id="u-desc" class="form-control" required></textarea></div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Official Link</label><input id="u-url" type="url" class="form-control"></div>
          <div class="form-group"><label class="form-label">New Closing Date (if extended)</label><input id="u-new-end" type="date" class="form-control"></div>
        </div>
        <button type="submit" class="btn btn--primary">Publish Update & Notify Trackers</button>
      </form>
      <div class="card">
        <h2 class="card__title" style="margin-bottom:12px;">Recent Updates (${updates.length})</h2>
        ${updates.slice(0, 10).map((u) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);"><span class="badge badge--teal">${esc(u.update_type)}</span> <strong>${esc(u.update_title)}</strong></div>`).join('')}
      </div>
    </div>
  `;
  document.getElementById('upd-form').onsubmit = async (e) => {
    e.preventDefault();
    await apiRequest('/api/admin/updates', {
      method: 'POST',
      body: JSON.stringify({
        job_id: document.getElementById('u-job').value,
        update_type: document.getElementById('u-type').value,
        effective_date: document.getElementById('u-date').value,
        update_title: document.getElementById('u-title').value,
        description: document.getElementById('u-desc').value,
        official_url: document.getElementById('u-url').value,
        new_application_end_date: document.getElementById('u-new-end').value,
      }),
    });
    showToast('Recruitment update published.', 'success');
    renderAdminUpdates(root, config);
  };
}

async function renderEmails(root) {
  const { mountNotificationAdmin } = await import('./notification-admin.js?v=20261230c');
  if (await mountNotificationAdmin(root)) return;
  const res = await apiRequest('/api/admin/email-queue');
  const { queue = [], logs = [], remaining_daily_quota } = res.data;
  root.innerHTML = `
    <div class="alert alert--info" style="margin-bottom:14px;">Remaining Daily MailApp Quota: <strong>${esc(remaining_daily_quota ?? 'N/A')}</strong></div>
    <div class="card" style="margin-bottom:16px;">
      <h2 class="card__title" style="margin-bottom:10px;">Email Queue (${queue.length})</h2>
      <div class="table-wrap"><table class="data-table data-table--mobile-cards">
        <thead><tr><th>Queue ID</th><th>User</th><th>Type</th><th>Status</th><th>Retries</th><th>Action</th></tr></thead>
        <tbody>${queue.map((q) => `<tr><td><code>${esc(q.queue_id)}</code></td><td>${esc(q.user_id)}</td><td>${esc(q.email_type)}</td><td><span class="badge">${esc(q.processing_status)}</span></td><td>${esc(q.retry_count)}</td><td>${q.processing_status === 'FAILED' ? `<button class="btn btn--sm btn--secondary retry-btn" data-id="${esc(q.queue_id)}">Retry</button>` : '-'}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>
    <div class="card">
      <h2 class="card__title" style="margin-bottom:10px;">Recent Delivery Logs (${logs.length})</h2>
      <div class="table-wrap"><table class="data-table data-table--mobile-cards">
        <thead><tr><th>Log ID</th><th>Queue ID</th><th>Type</th><th>Status</th><th>Sent At</th></tr></thead>
        <tbody>${logs.map((l) => `<tr><td><code>${esc(l.email_log_id)}</code></td><td>${esc(l.queue_id)}</td><td>${esc(l.email_type)}</td><td>${esc(l.delivery_status)}</td><td>${esc(l.sent_at)}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>
  `;
  root.querySelectorAll('.retry-btn').forEach((b) => {
    b.onclick = async () => {
      await apiRequest('/api/admin/email-queue', { method: 'POST', body: JSON.stringify({ queue_id: b.dataset.id }) });
      showToast('Re-queued for retry.', 'success');
      renderEmails(root);
    };
  });
}

async function renderReports(root) {
  const res = await apiRequest('/api/admin/reports');
  const list = res.data || [];
  root.innerHTML = `
    <div class="card"><h2 class="card__title" style="margin-bottom:12px;">Reported Issues (${list.length})</h2>
    <div class="table-wrap"><table class="data-table data-table--mobile-cards">
      <thead><tr><th>ID</th><th>Job ID</th><th>Type</th><th>Description</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>${list.map((r) => `<tr><td><code>${esc(r.report_id)}</code></td><td>${esc(r.job_id)}</td><td>${esc(r.report_type)}</td><td>${esc(r.description)}</td><td><span class="badge">${esc(r.status)}</span></td><td>${r.status !== 'RESOLVED' ? `<button class="btn btn--sm btn--primary res-rpt-btn" data-id="${esc(r.report_id)}">Resolve</button>` : 'Resolved'}</td></tr>`).join('')}</tbody>
    </table></div></div>
  `;
  root.querySelectorAll('.res-rpt-btn').forEach((b) => {
    b.onclick = async () => {
      await apiRequest('/api/admin/reports', { method: 'PUT', body: JSON.stringify({ report_id: b.dataset.id, status: 'RESOLVED' }) });
      showToast('Report marked resolved.', 'success');
      renderReports(root);
    };
  });
}

async function renderAdmins(root, session) {
  const res = await apiRequest('/api/admin/administrators');
  const admins = res.data || [];
  const isSuper = session.user.admin_role === 'SUPER_ADMIN';
  root.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <h2 class="card__title" style="margin-bottom:10px;">Configured Administrators</h2>
      ${isSuper ? `
        <form id="add-admin-form" class="form-row" style="margin-bottom:14px;">
          <input id="adm-email" type="email" class="form-control" placeholder="Google email address" required>
          <select id="adm-role" class="form-control"><option value="ADMIN">ADMIN</option><option value="SUPER_ADMIN">SUPER_ADMIN</option></select>
          <button type="submit" class="btn btn--primary">Add / Update Admin</button>
        </form>
      ` : '<p class="card__subtitle">Only Super Administrators can add or modify admin accounts.</p>'}
      <div class="table-wrap"><table class="data-table data-table--mobile-cards">
        <thead><tr><th>Email</th><th>Role</th><th>Active</th><th>Created</th></tr></thead>
        <tbody>${admins.map((a) => `<tr><td>${esc(a.email)}</td><td><span class="badge badge--navy">${esc(a.admin_role)}</span></td><td>${esc(String(a.active))}</td><td>${esc(formatDate(a.created_at))}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>
  `;
  document.getElementById('add-admin-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await apiRequest('/api/admin/administrators', {
      method: 'POST',
      body: JSON.stringify({ email: document.getElementById('adm-email').value, admin_role: document.getElementById('adm-role').value, active: true }),
    });
    showToast('Administrator saved.', 'success');
    renderAdmins(root, session);
  });
}

async function renderSettings(root) {
  const res = await apiRequest('/api/admin/settings');
  const settings = res.data || [];
  root.innerHTML = `
    <div class="card"><h2 class="card__title" style="margin-bottom:12px;">System Settings (Super Admin)</h2>
    <div class="table-wrap"><table class="data-table data-table--mobile-cards">
      <thead><tr><th>Key</th><th>Value</th><th>Description</th><th>Action</th></tr></thead>
      <tbody>${settings.map((s) => `
        <tr>
          <td><code>${esc(s.setting_key)}</code></td>
          <td><input class="form-control set-val" data-key="${esc(s.setting_key)}" value="${esc(s.setting_value)}"></td>
          <td>${esc(s.description)}</td>
          <td><button type="button" class="btn btn--secondary btn--sm save-set-btn" data-key="${esc(s.setting_key)}">Save</button></td>
        </tr>`).join('')}
      </tbody>
    </table></div></div>
  `;
  root.querySelectorAll('.save-set-btn').forEach((b) => {
    b.onclick = async () => {
      const key = b.dataset.key;
      const val = root.querySelector(`.set-val[data-key="${key}"]`).value;
      await apiRequest('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ setting_key: key, setting_value: val }) });
      showToast(`Saved ${key}.`, 'success');
    };
  });
}

async function renderAdminTable(root, endpoint, title, cols) {
  const labels = { full_name: 'Name', email: 'Email', created_at: 'Date', start_date: 'Starts', expiry_date: 'Expires', status: 'Status', amount_paise: 'Amount', payment_status: 'Status' };
  const label = key => labels[key] || key.replaceAll('_', ' ');
  const display = (key, value) => {
    if (value == null || value === '') return '—';
    if (key === 'amount_paise') return '₹' + (Number(value) / 100).toLocaleString('en-IN');
    if (['start_date', 'expiry_date', 'created_at'].includes(key) && labels[cols[0]]) return formatDate(value);
    if (['payment_status', 'status'].includes(key)) {
      return value === 'CAPTURED' ? 'Paid' : String(value).toLowerCase().replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
    }
    return value;
  };
  const res = await apiRequest(endpoint);
  const rows = res.data || [];
  root.innerHTML = `
    <div class="card">
      <h2 class="card__title" style="margin-bottom:12px;">${esc(title)} (${rows.length})</h2>
      <div class="table-wrap"><table class="data-table data-table--mobile-cards">
        <thead><tr>${cols.map((c) => `<th>${esc(label(c))}</th>`).join('')}</tr></thead>
        <tbody>
          ${rows.length === 0 ? `<tr><td colspan="${cols.length}" style="text-align:center;color:var(--text-secondary);">No records found.</td></tr>`
            : rows.map((r) => `<tr>${cols.map((c) => `<td data-label="${esc(label(c))}">${esc(display(c, r[c]))}</td>`).join('')}</tr>`).join('')}
        </tbody>
      </table></div>
    </div>
  `;
}

async function renderSeoManagement(root) {
  const res = await apiRequest('/api/admin/seo');
  const d = res.data || { metrics: {}, jobs: [], indexing_events: [], landing_pages: [], latest_audit: null };
  const m = d.metrics || {};
  const kpis = [
    ['Published Pages', m.published_jobs || 0],
    ['Indexable', m.indexable_job_pages || 0],
    ['Non-Indexable', m.non_indexable_pages || 0],
    ['Missing Titles', m.missing_titles ?? m.missing_metadata ?? 0],
    ['Duplicate Titles', m.duplicate_titles ?? m.duplicate_metadata ?? 0],
    ['Missing Descriptions', m.missing_descriptions || 0],
    ['Duplicate Descriptions', m.duplicate_descriptions || 0],
    ['Broken Canonicals', m.broken_canonicals ?? m.duplicate_slugs ?? 0],
    ['Schema Errors', m.schema_errors || 0],
    ['Thin Content', m.thin_content_warnings || 0],
    ['Duplicate Content', m.duplicate_content_warnings || 0],
    ['Sitemap Health', m.sitemap_health || 'HEALTHY'],
    ['Broken Links', m.broken_official_links || 0],
    ['SEO Queue', m.seo_generation_queue || 0],
    ['SEO Failures', m.seo_generation_failures || 0],
    ['Expired Active', m.expired_active_status || 0],
    ['Last SEO Audit', m.last_seo_audit_at ? String(m.last_seo_audit_at).slice(0, 16).replace('T', ' ') : 'Pending'],
  ];

  const auditIssues = Array.isArray(d.latest_audit?.issues_json)
    ? d.latest_audit.issues_json
    : [];
  const defaultPreviewJob = (d.jobs || [])[0] || null;

  root.innerHTML = `
    <div class="admin-kpi-grid" style="margin-bottom:16px;">
      ${kpis.map(([label, val]) => `<div class="stat-tile"><div class="stat-tile__label">${esc(label)}</div><div class="stat-tile__value">${esc(val)}</div></div>`).join('')}
    </div>

    <div class="card" style="padding:14px;margin-bottom:16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
        <h2 class="card__title">Search submissions &amp; automated SEO audit</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <span class="badge ${d.google_auto && d.google_configured ? 'badge--success' : ''}">${!d.google_configured?'Google off':d.google_auto?'Google automatic':'Google manual'}</span>
          ${d.google_configured ? `<span class="badge">Google quota ${esc(d.google_daily_usage ?? 0)}/${esc(d.google_daily_quota ?? 200)}</span>` : ''}
          <span class="badge ${d.indexnow_configured ? 'badge--success' : ''}">${d.indexnow_configured ? 'IndexNow automatic' : 'IndexNow off'}</span>
          <a href="/sitemap.xml" target="_blank" class="btn btn--secondary btn--sm">View Sitemap Index</a>
          <a href="/robots.txt" target="_blank" class="btn btn--secondary btn--sm">Robots.txt</a>
          <button type="button" id="seo-run-audit-btn" class="btn btn--secondary btn--sm">Run SEO Audit Now</button>
          <button type="button" id="seo-process-idx-btn" class="btn btn--primary btn--sm">Process Indexing Queue</button>
        </div>
      </div>
      <p style="font-size:0.75rem;color:var(--text-secondary);margin-bottom:10px;">
        ${d.google_configured && !d.google_auto
          ? 'Google Indexing API is configured for manual queue runs. Set <strong>GOOGLE_INDEXING_AUTO=true</strong> on Cloudflare Pages (plus shared CRON_SECRET and the scheduler Worker) to run automatic Google JobPosting submissions. Non-job pages are indexed via Sitemap Index and IndexNow.'
          : 'Google Indexing API submits eligible open JobPosting URLs. IndexNow submits all indexable public routes, jobs, updates, guides, organisations, tools, experience hubs and active collections.'}
      </p>
      ${auditIssues.length ? `<div style="margin-bottom:12px;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-subtle);">
        <strong style="font-size:0.8125rem;color:var(--navy);">Latest Audit Warnings (${auditIssues.length})</strong>
        <ul style="margin:6px 0 0 18px;font-size:0.75rem;color:var(--text-secondary);">
          ${auditIssues.slice(0, 8).map((iss) => `<li><strong>${esc(iss.title || iss.slug || iss.entity_id)}</strong>: ${esc((iss.issues || []).join(', '))}</li>`).join('')}
        </ul>
      </div>` : ''}
      <div class="table-wrap"><table class="data-table data-table--mobile-cards">
        <thead><tr><th>Provider</th><th>Action</th><th>URL</th><th>Status</th><th>HTTP / Error</th><th>Action</th></tr></thead>
        <tbody>
          ${(d.indexing_events || []).length === 0 ? '<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);">No indexing events queued yet.</td></tr>'
            : d.indexing_events.slice(0, 25).map((e) => `
              <tr>
                <td>${e.provider==='indexnow'?'IndexNow':esc(e.provider)}</td>
                <td><code>${esc(e.action_type)}</code></td>
                <td style="max-width:260px;overflow-wrap:anywhere;">${esc(e.url)}</td>
                <td><span class="badge ${e.status === 'SUBMITTED' ? 'badge--success' : e.status === 'FAILED' ? 'badge--error' : 'badge--warning'}">${esc(e.status)}</span></td>
                <td>${esc(e.http_status || '')} ${esc(e.error_message || '')}</td>
                <td>${e.status !== 'SUBMITTED' ? `<button type="button" class="btn btn--secondary btn--sm retry-idx-btn" data-id="${esc(e.event_id)}">Retry</button>` : 'Done'}</td>
              </tr>`).join('')}
        </tbody>
      </table></div>
    </div>

    <div id="seo-preview-drawer" class="card" style="padding:14px;margin-bottom:16px;" ${defaultPreviewJob ? '' : 'hidden'}>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <h2 class="card__title">Search, Social &amp; Content Preview</h2>
        <span id="seo-preview-mode-badge" class="badge">Preview</span>
      </div>
      <div id="seo-preview-body" style="display:grid;gap:10px;font-size:0.8125rem;"></div>
    </div>

    <div class="card" style="padding:14px;">
      <h2 class="card__title" style="margin-bottom:10px;">Programmatic SEO Metadata, Content Quality &amp; Regeneration</h2>
      <div class="table-wrap"><table class="data-table data-table--mobile-cards">
        <thead><tr><th>Job &amp; Mode</th><th>Slug</th><th>SEO Title</th><th>Meta Description</th><th>Indexable</th><th>Actions</th></tr></thead>
        <tbody>
          ${(d.jobs || []).length === 0 ? '<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);">No jobs found.</td></tr>'
            : d.jobs.slice(0, 60).map((j) => {
              const titleLen = String(j.seo_title || '').length;
              const descLen = String(j.meta_description || '').length;
              return `
              <tr data-seo-job="${esc(j.job_id)}">
                <td>
                  <strong>${esc(j.display_title || j.job_title)}</strong>
                  <div style="font-size:0.75rem;color:var(--text-secondary);">${esc(j.organisation_name)} &middot; ${esc(j.content_word_count || 0)} words</div>
                  <div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap;">
                    <span class="badge">${j.seo_manual_override ? 'Manual Override' : esc(j.seo_generation_status || 'PENDING')}</span>
                  </div>
                </td>
                <td><input class="form-control seo-slug" value="${esc(j.slug || '')}"></td>
                <td>
                  <input class="form-control seo-title" value="${esc(j.seo_title || '')}" placeholder="Custom SEO title (50-70 chars)">
                  <div style="font-size:0.7rem;color:var(--text-secondary);margin-top:2px;">${titleLen} chars</div>
                </td>
                <td>
                  <input class="form-control seo-desc" value="${esc(j.meta_description || '')}" placeholder="Custom meta description (140-160 chars)">
                  <div style="font-size:0.7rem;color:var(--text-secondary);margin-top:2px;">${descLen} chars</div>
                </td>
                <td><input type="checkbox" class="seo-idx" ${j.indexable !== false ? 'checked' : ''}></td>
                <td style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn btn--secondary btn--sm preview-seo-btn" data-id="${esc(j.job_id)}">Inspect</button>
                  <button type="button" class="btn btn--secondary btn--sm regen-seo-btn" data-id="${esc(j.job_id)}">Regen</button>
                  <button type="button" class="btn btn--primary btn--sm save-seo-btn" data-id="${esc(j.job_id)}">Save</button>
                </td>
              </tr>`;
            }).join('')}
        </tbody>
      </table></div>
    </div>
  `;

  function showSeoPreview(job) {
    const drawer = document.getElementById('seo-preview-drawer');
    const body = document.getElementById('seo-preview-body');
    const badge = document.getElementById('seo-preview-mode-badge');
    if (!drawer || !body || !job) return;
    drawer.hidden = false;
    badge.textContent = job.seo_manual_override ? 'Manual Override Protected' : (job.seo_generation_status || 'PENDING');
    const url = `https://govtmatch.ceeras.in/jobs/${job.slug || ''}`;
    const warns = Array.isArray(job.seo_warnings_json) ? job.seo_warnings_json : [];
    const sections = Array.isArray(job.content_sections) ? job.content_sections : [];
    body.innerHTML = `
      <div style="padding:12px;border:1px solid var(--border);border-radius:10px;background:#fff;">
        <div style="font-size:0.72rem;color:#016567;margin-bottom:2px;">Google SERP Preview &middot; ${esc(url)}</div>
        <div style="font-size:1.05rem;font-weight:700;color:#1a0dab;margin-bottom:4px;">${esc(job.seo_title || job.display_title || job.job_title)}</div>
        <div style="font-size:0.8125rem;color:#4d5156;">${esc(job.meta_description || 'No meta description set yet.')}</div>
      </div>
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
        <a href="/jobs/${esc(job.slug || '')}" target="_blank" class="btn btn--secondary btn--sm">Open Live Page</a>
        ${job.slug ? `<a href="/api/og/job?slug=${encodeURIComponent(job.slug)}" target="_blank" class="btn btn--secondary btn--sm">View Social Card SVG</a>` : ''}
        <span style="color:var(--text-secondary);">H1: <strong>${esc(job.h1_title || job.display_title || job.job_title)}</strong> &middot; Sections: ${sections.length} &middot; Words: ${esc(job.content_word_count || 0)}</span>
      </div>
      ${warns.length ? `<div style="color:var(--warning);font-size:0.75rem;">Warnings: ${esc(warns.join(' | '))}</div>` : ''}
    `;
  }

  if (defaultPreviewJob) showSeoPreview(defaultPreviewJob);

  document.getElementById('seo-run-audit-btn')?.addEventListener('click', async () => {
    const out = await apiRequest('/api/admin/seo', { method: 'POST', body: JSON.stringify({ action: 'runAudit' }) });
    showToast(out.message || 'SEO audit completed.', 'success');
    renderSeoManagement(root);
  });

  document.getElementById('seo-process-idx-btn')?.addEventListener('click', async () => {
    const out = await apiRequest('/api/admin/seo/indexing', { method: 'POST', body: JSON.stringify({ limit: 25 }) });
    showToast(`Processed ${out.data?.processed || 0} indexing event(s).`, 'success');
    renderSeoManagement(root);
  });

  root.querySelectorAll('.retry-idx-btn').forEach((b) => {
    b.onclick = async () => {
      await apiRequest('/api/admin/seo/indexing', { method: 'POST', body: JSON.stringify({ event_id: b.dataset.id }) });
      showToast('Retry processed.', 'success');
      renderSeoManagement(root);
    };
  });

  root.querySelectorAll('.preview-seo-btn').forEach((b) => {
    b.onclick = () => {
      const job = (d.jobs || []).find((x) => x.job_id === b.dataset.id);
      if (job) showSeoPreview(job);
    };
  });

  root.querySelectorAll('.regen-seo-btn').forEach((b) => {
    b.onclick = async () => {
      const out = await apiRequest('/api/admin/seo', {
        method: 'POST',
        body: JSON.stringify({ action: 'regenerateJobSeo', job_id: b.dataset.id, force_override: true }),
      });
      showToast(out.message || 'SEO regenerated.', 'success');
      renderSeoManagement(root);
    };
  });

  root.querySelectorAll('.save-seo-btn').forEach((b) => {
    b.onclick = async () => {
      const row = root.querySelector(`tr[data-seo-job="${b.dataset.id}"]`);
      await apiRequest('/api/admin/seo', {
        method: 'POST',
        body: JSON.stringify({
          job_id: b.dataset.id,
          slug: row.querySelector('.seo-slug').value,
          seo_title: row.querySelector('.seo-title').value,
          meta_description: row.querySelector('.seo-desc').value,
          indexable: row.querySelector('.seo-idx').checked,
        }),
      });
      showToast('Manual SEO override saved & cache refreshed.', 'success');
      renderSeoManagement(root);
    };
  });
}
