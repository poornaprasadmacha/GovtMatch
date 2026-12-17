/**
 * GovtMatch - Complete Administration Portal Controller
 */

import { apiRequest, getConfig } from './api.js?v=20261217g';
import { requireAdminSession, logoutUser } from './auth.js?v=20261217g';
import { mountAdminShell, renderEligibilityBadge } from './components.js?v=20261217g';
import { esc, formatDate, showToast, confirmAction } from './utils.js?v=20261217g';

export async function initAdminPage(pageKey, pageTitle) {
  const session = await requireAdminSession();
  if (!session) return;
  const config = await getConfig();
  mountAdminShell({
    activePage: pageKey,
    user: session.user,
    pageTitle,
    onLogout: () => logoutUser('/admin/login'),
    demoMode: config.demo_mode,
  });

  const root = document.getElementById('admin-root');
  if (!root) return;

  try {
    if (pageKey === 'overview') await renderOverview(root);
    else if (pageKey === 'notifications') await renderNotifications(root);
    else if (pageKey === 'add-notification' || pageKey === 'edit-notification') await renderNotificationWizard(root, config);
    else if (pageKey === 'job-posts') await renderJobPosts(root);
    else if (pageKey === 'rules') await renderEligibilityRulesTool(root, config);
    else if (pageKey === 'organisations') await renderOrganisations(root, config);
    else if (pageKey === 'updates') await renderAdminUpdates(root, config);
    else if (pageKey === 'users') await renderAdminTable(root, '/api/admin/users', 'Registered Users', ['user_id', 'email', 'full_name', 'role', 'account_status', 'onboarding_completed', 'created_at']);
    else if (pageKey === 'subscriptions') await renderAdminTable(root, '/api/admin/subscriptions', 'Memberships & Subscriptions', ['subscription_id', 'user_id', 'plan_id', 'start_date', 'expiry_date', 'status']);
    else if (pageKey === 'payments') await renderAdminTable(root, '/api/admin/payments', 'Payment Records', ['payment_record_id', 'user_id', 'razorpay_order_id', 'razorpay_payment_id', 'amount_paise', 'payment_status', 'verification_status', 'refund_status']);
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
      <a href="/admin/add-notification" class="btn btn--primary btn--sm">New Notification</a>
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
                ${n.publication_status !== 'PUBLISHED' ? `<button type="button" class="btn btn--primary btn--sm pub-btn" data-id="${esc(n.notification_id)}">Publish</button>` : ''}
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
      const ok = await confirmAction({
        title: 'Publish Recruitment Notification',
        message: 'Publishing will make this notification and all linked job posts visible publicly and queue eligible user email alerts. Continue?',
        confirmLabel: 'Publish Now',
      });
      if (!ok) return;
      await apiRequest(`/api/admin/notifications/${encodeURIComponent(btn.dataset.id)}/publish`, { method: 'POST' });
      showToast('Notification published.', 'success');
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
        <div class="form-group"><label class="form-label">Recruitment Category</label><select class="form-control p-cat">${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label">Scope</label><select class="form-control p-scope"><option value="CENTRAL">CENTRAL</option><option value="STATE">STATE</option><option value="PSU">PSU</option><option value="AUTONOMOUS">AUTONOMOUS</option></select></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Total Vacancies</label><input type="number" class="form-control p-vac" value="10"></div>
        <div class="form-group"><label class="form-label">Min Age</label><input type="number" class="form-control p-min-age" value="18"></div>
        <div class="form-group"><label class="form-label">Max Age (UR)</label><input type="number" class="form-control p-max-age" value="30"></div>
        <div class="form-group"><label class="form-label">Age Cut-off Date</label><input type="date" class="form-control p-cutoff"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Accepted Degrees (comma-separated)</label><input class="form-control p-degrees" value="B.E., B.Tech" placeholder="e.g., B.E., B.Tech, B.Sc."></div>
        <div class="form-group"><label class="form-label">Accepted Specialisations (comma-separated)</label><input class="form-control p-specs" value="Computer Science and Engineering, Information Technology"></div>
        <div class="form-group"><label class="form-label">Min Marks (%)</label><input type="number" class="form-control p-min-pct" placeholder="Optional e.g. 60"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Min Experience (Months)</label><input type="number" class="form-control p-exp-months" value="0"></div>
        <div class="form-group"><label class="form-label">OBC Relaxation (Yrs)</label><input type="number" class="form-control p-rel-obc" value="3"></div>
        <div class="form-group"><label class="form-label">SC/ST Relaxation (Yrs)</label><input type="number" class="form-control p-rel-sc" value="5"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Basic Salary Min (₹)</label><input type="number" class="form-control p-sal-min" value="44900"></div>
        <div class="form-group"><label class="form-label">Pay Level</label><input class="form-control p-pay-level" value="Level 7"></div>
        <div class="form-group"><label class="form-label">Selection Process (comma-separated)</label><input class="form-control p-sel" value="CBT Only, No Interview"></div>
      </div>
    `;
    div.querySelector('.remove-post-btn')?.addEventListener('click', () => div.remove());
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
        showToast('PDF uploaded securely to Drive.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  function collectPostBlock(block) {
    const degs = block.querySelector('.p-degrees').value.split(',').map((s) => s.trim()).filter(Boolean);
    const sp = block.querySelector('.p-specs').value.split(',').map((s) => s.trim()).filter(Boolean);
    const minPct = block.querySelector('.p-min-pct').value;
    const expMonths = Number(block.querySelector('.p-exp-months').value || 0);
    const obcRel = Number(block.querySelector('.p-rel-obc').value || 0);
    const scRel = Number(block.querySelector('.p-rel-sc').value || 0);
    const relaxations = [];
    if (obcRel > 0) relaxations.push({ applicable_category: 'OBC', relaxation_years: obcRel });
    if (scRel > 0) {
      relaxations.push({ applicable_category: 'SC', relaxation_years: scRel });
      relaxations.push({ applicable_category: 'ST', relaxation_years: scRel });
    }
    const minAge = Number(block.querySelector('.p-min-age').value || 18);
    const maxAge = Number(block.querySelector('.p-max-age').value || 30);
    const cutoff = block.querySelector('.p-cutoff').value || document.getElementById('nw-end').value;

    return {
      job_title: block.querySelector('.p-title').value,
      recruitment_category: block.querySelector('.p-cat').value,
      recruitment_scope: block.querySelector('.p-scope').value,
      total_vacancies: Number(block.querySelector('.p-vac').value || 0),
      minimum_age: minAge,
      maximum_age: maxAge,
      age_cutoff_date: cutoff,
      qualification_summary: `${degs.join(' / ')} in ${sp.join(' / ')}${minPct ? ' (' + minPct + '% min)' : ''}`,
      experience_summary: expMonths > 0 ? `Minimum ${expMonths} months experience` : 'Fresher eligible',
      salary_min: Number(block.querySelector('.p-sal-min').value || 0),
      pay_level: block.querySelector('.p-pay-level').value,
      selection_process: block.querySelector('.p-sel').value.split(',').map((s) => s.trim()).filter(Boolean),
      application_start_date: document.getElementById('nw-start').value,
      application_end_date: document.getElementById('nw-end').value,
      rule_group: {
        education: {
          type: 'QUALIFICATION',
          degrees: degs,
          specialisations: sp,
          min_percentage: minPct ? Number(minPct) : undefined,
        },
        experience: { min_experience_months: expMonths },
      },
      age_relaxations: relaxations,
    };
  }

  document.getElementById('run-preview-btn').onclick = async () => {
    const firstBlock = postsContainer.querySelector('.post-block');
    if (!firstBlock) return;
    const postData = collectPostBlock(firstBlock);
    const res = await apiRequest('/api/admin/eligibility/preview', {
      method: 'POST',
      body: JSON.stringify({
        job: postData,
        rule_group: postData.rule_group,
        age_relaxations: postData.age_relaxations,
        profile: {
          date_of_birth: document.getElementById('prev-dob').value,
          central_category: document.getElementById('prev-cat').value,
          obc_ncl_status: 'YES',
          nationality: 'Indian',
        },
        qualifications: [{
          degree_name: document.getElementById('prev-deg').value,
          specialisation: document.getElementById('prev-spec').value,
          percentage: Number(document.getElementById('prev-pct').value),
          completion_status: 'Completed',
        }],
        experience: [],
      }),
    });
    const ev = res.data;
    document.getElementById('preview-output').innerHTML = `
      <div style="margin-bottom:8px;">${renderEligibilityBadge(ev.overall_status)}</div>
      <ul style="margin:0;padding-left:18px;font-size:0.8125rem;">
        ${ev.rule_results.map((r) => `<li><strong>${esc(r.criterion)} (${esc(r.status)}):</strong> ${esc(r.reason)}</li>`).join('')}
      </ul>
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

    const blocks = postsContainer.querySelectorAll('.post-block');
    for (const block of blocks) {
      const p = collectPostBlock(block);
      await apiRequest('/api/admin/jobs', {
        method: 'POST',
        body: JSON.stringify({ ...p, notification_id: notifId, organisation_id: orgId, publication_status: 'DRAFT' }),
      });
    }

    if (submitMode === 'PUBLISHED') {
      await apiRequest(`/api/admin/notifications/${encodeURIComponent(notifId)}/publish`, { method: 'POST' });
    }
    showToast(`Notification saved (${submitMode}).`, 'success');
    window.location.href = '/admin/notifications';
  };
}

async function renderJobPosts(root) {
  const res = await apiRequest('/api/admin/jobs');
  const jobs = res.data || [];
  root.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h2 class="card__title">Individual Job Posts (${jobs.length})</h2>
      <a href="/admin/add-notification" class="btn btn--primary btn--sm">Add via Notification Builder</a>
    </div>
    <div class="table-wrap">
      <table class="data-table data-table--mobile-cards">
        <thead><tr><th>Job ID</th><th>Title</th><th>Category</th><th>Vacancies</th><th>Closing</th><th>Rule Ver</th><th>Status</th></tr></thead>
        <tbody>
          ${jobs.map((j) => `
            <tr>
              <td><code>${esc(j.job_id)}</code></td>
              <td><a href="/job?id=${encodeURIComponent(j.job_id)}" target="_blank">${esc(j.job_title)}</a></td>
              <td>${esc(j.recruitment_category)}</td>
              <td>${esc(j.total_vacancies)}</td>
              <td>${esc(formatDate(j.application_end_date))}</td>
              <td>v${esc(j.eligibility_rule_version || 1)}</td>
              <td><span class="badge">${esc(j.publication_status)}</span></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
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
  const res = await apiRequest(endpoint);
  const rows = res.data || [];
  root.innerHTML = `
    <div class="card">
      <h2 class="card__title" style="margin-bottom:12px;">${esc(title)} (${rows.length})</h2>
      <div class="table-wrap"><table class="data-table data-table--mobile-cards">
        <thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>
          ${rows.length === 0 ? `<tr><td colspan="${cols.length}" style="text-align:center;color:var(--text-secondary);">No records found.</td></tr>`
            : rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c] ?? '')}</td>`).join('')}</tr>`).join('')}
        </tbody>
      </table></div>
    </div>
  `;
}

async function renderSeoManagement(root) {
  const res = await apiRequest('/api/admin/seo');
  const d = res.data || { metrics: {}, jobs: [], indexing_events: [], landing_pages: [] };
  const m = d.metrics || {};
  const kpis = [
    ['Published Jobs', m.published_jobs || 0],
    ['Indexable Job Pages', m.indexable_job_pages || 0],
    ['Landing Pages', m.published_landing_pages || 0],
    ['Missing Metadata', m.missing_metadata || 0],
    ['Duplicate Metadata', m.duplicate_metadata || 0],
    ['Duplicate Slugs', m.duplicate_slugs || 0],
    ['Broken Official Links', m.broken_official_links || 0],
    ['Expired Still Active', m.expired_active_status || 0],
    ['Pending Indexing', m.pending_indexing || 0],
    ['Submitted Indexing', m.submitted_indexing || 0],
    ['Failed Indexing', m.failed_indexing || 0],
    ['Verified Sources', m.official_sources_logged || 0],
  ];

  root.innerHTML = `
    <div class="admin-kpi-grid" style="margin-bottom:16px;">
      ${kpis.map(([label, val]) => `<div class="stat-tile"><div class="stat-tile__label">${esc(label)}</div><div class="stat-tile__value">${esc(val)}</div></div>`).join('')}
    </div>

    <div class="card" style="padding:14px;margin-bottom:16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
        <h2 class="card__title">Google Indexing API &amp; Sitemap Queue</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a href="/sitemap.xml" target="_blank" class="btn btn--secondary btn--sm">View Sitemap Index</a>
          <a href="/robots.txt" target="_blank" class="btn btn--secondary btn--sm">Robots.txt</a>
          <button type="button" id="seo-process-idx-btn" class="btn btn--primary btn--sm">Process Indexing Queue</button>
        </div>
      </div>
      <div class="table-wrap"><table class="data-table data-table--mobile-cards">
        <thead><tr><th>Provider</th><th>Action</th><th>URL</th><th>Status</th><th>HTTP / Error</th><th>Action</th></tr></thead>
        <tbody>
          ${(d.indexing_events || []).length === 0 ? '<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);">No indexing events queued yet.</td></tr>'
            : d.indexing_events.slice(0, 25).map((e) => `
              <tr>
                <td>${esc(e.provider)}</td>
                <td><code>${esc(e.action_type)}</code></td>
                <td style="max-width:260px;overflow-wrap:anywhere;">${esc(e.url)}</td>
                <td><span class="badge ${e.status === 'SUBMITTED' ? 'badge--success' : e.status === 'FAILED' ? 'badge--error' : 'badge--warning'}">${esc(e.status)}</span></td>
                <td>${esc(e.http_status || '')} ${esc(e.error_message || '')}</td>
                <td>${e.status !== 'SUBMITTED' ? `<button type="button" class="btn btn--secondary btn--sm retry-idx-btn" data-id="${esc(e.event_id)}">Retry</button>` : 'Done'}</td>
              </tr>`).join('')}
        </tbody>
      </table></div>
    </div>

    <div class="card" style="padding:14px;">
      <h2 class="card__title" style="margin-bottom:10px;">Job SEO Metadata, Slugs &amp; Search Snippet Preview</h2>
      <div class="table-wrap"><table class="data-table data-table--mobile-cards">
        <thead><tr><th>Job Title</th><th>Slug</th><th>SEO Title</th><th>Meta Description</th><th>Indexable</th><th>Save</th></tr></thead>
        <tbody>
          ${(d.jobs || []).length === 0 ? '<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);">No jobs found.</td></tr>'
            : d.jobs.slice(0, 50).map((j) => `
              <tr data-seo-job="${esc(j.job_id)}">
                <td><strong>${esc(j.job_title)}</strong><div style="font-size:0.75rem;color:var(--text-secondary);">${esc(j.organisation_name)}</div></td>
                <td><input class="form-control seo-slug" value="${esc(j.slug || '')}"></td>
                <td><input class="form-control seo-title" value="${esc(j.seo_title || '')}" placeholder="Custom SEO title"></td>
                <td><input class="form-control seo-desc" value="${esc(j.meta_description || '')}" placeholder="Custom meta description"></td>
                <td><input type="checkbox" class="seo-idx" ${j.indexable !== false ? 'checked' : ''}></td>
                <td><button type="button" class="btn btn--primary btn--sm save-seo-btn" data-id="${esc(j.job_id)}">Save</button></td>
              </tr>`).join('')}
        </tbody>
      </table></div>
    </div>
  `;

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
      showToast('SEO metadata saved & cache refreshed.', 'success');
      renderSeoManagement(root);
    };
  });
}
