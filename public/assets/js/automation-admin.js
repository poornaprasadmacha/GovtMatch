/**
 * GovtMatch Admin — Autonomous Recruitment Intelligence Control Portal (Section 16)
 * Overview, Source Registry, Extraction Review, Matching Tester, and Free-Tier Settings.
 */

import { apiRequest } from './api.js?v=20261231a';
import { esc, formatDate, showToast } from './utils.js?v=20261231a';

export async function renderRecruitmentAutomation(root) {
  let activeTab = 'overview';

  function renderTabs() {
    const tabs = [
      ['overview', 'Overview'],
      ['sources', 'Sources'],
      ['extractions', 'Extractions'],
      ['matching', 'Matching Inspector'],
      ['settings', 'Settings'],
    ];
    return `
      <div class="admin-subnav" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
        ${tabs.map(([key, label]) => `
          <button type="button" class="btn btn--sm ${activeTab === key ? 'btn--primary' : 'btn--secondary'} auto-tab-btn" data-tab="${key}">${esc(label)}</button>
        `).join('')}
      </div>
    `;
  }

  async function renderCurrent() {
    root.innerHTML = `${renderTabs()}<div id="auto-tab-panel"><p class="card__subtitle">Loading...</p></div>`;
    root.querySelectorAll('.auto-tab-btn').forEach((btn) => {
      btn.onclick = () => {
        activeTab = btn.dataset.tab;
        renderCurrent();
      };
    });
    const panel = document.getElementById('auto-tab-panel');
    if (activeTab === 'overview') await renderOverviewPanel(panel);
    else if (activeTab === 'sources') await renderSourcesPanel(panel);
    else if (activeTab === 'extractions') await renderExtractionsPanel(panel);
    else if (activeTab === 'matching') await renderMatchingPanel(panel);
    else await renderSettingsPanel(panel);
  }

  async function renderOverviewPanel(panel) {
    const res = await apiRequest('/api/admin/automation/overview');
    const d = res.data || {};
    const m = d.metrics || {};
    const sch = d.scheduler || {};
    const kpis = [
      ['Total Monitored Sources', m.total_sources ?? 0],
      ['Active Sources', m.active_sources ?? 0],
      ['Healthy Sources', m.healthy_sources ?? 0],
      ['Degraded / Failing Sources', m.failed_sources ?? 0],
      ['Sources Checked Today', m.sources_checked_today ?? 0],
      ['New Notifications Today', m.new_notifications_detected ?? 0],
      ['Recruitments Published', m.new_recruitments_published ?? 0],
      ['Updates Detected', m.recruitment_updates_detected ?? 0],
      ['Pending Extractions', m.pending_extraction_jobs ?? 0],
      ['Pending Verification', m.pending_verification_jobs ?? 0],
      ['Failed / Dead-Letter Jobs', m.failed_processing_jobs ?? 0],
      ['Gemini Requests Today', `${m.gemini_requests_today ?? 0} / ${m.gemini_daily_quota ?? 500}`],
      ['Remaining Gemini Quota', m.gemini_remaining_quota ?? 0],
    ];
    panel.innerHTML = `
      <div class="card" style="padding:14px;margin-bottom:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <strong>Autonomous Pipeline</strong>
            <div style="font-size:0.75rem;color:var(--text-secondary);">
              Status: <span class="badge ${sch.automation_enabled ? 'badge--success' : ''}">${sch.automation_enabled ? 'Enabled (5m Cron)' : 'Paused'}</span>
              Mode: <span class="badge badge--navy">${esc(sch.publishing_mode || 'MANUAL_APPROVAL')}</span>
              Gemini: <span class="badge ${sch.gemini_configured ? 'badge--success' : 'badge--warning'}">${sch.gemini_configured ? esc(sch.gemini_model || 'AUTO_FLASH_LITE') : 'Key Not Set'}</span>
            </div>
            <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:4px;">
              Last run: ${sch.last_run_at ? esc(formatDate(sch.last_run_at)) : 'Never'} (${esc(sch.last_status || 'IDLE')})
              ${sch.next_run_at ? ` · Next scheduled tick: ${esc(formatDate(sch.next_run_at))}` : ''}
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="auto-seed-btn" class="btn btn--secondary btn--sm">Seed Verified Sources</button>
            <button type="button" id="auto-run-tick-btn" class="btn btn--primary btn--sm">Run Pipeline Tick Now</button>
          </div>
        </div>
      </div>
      <div class="admin-kpi-grid">
        ${kpis.map(([label, val]) => `
          <div class="stat-tile"><div class="stat-tile__label">${esc(label)}</div><div class="stat-tile__value">${esc(val)}</div></div>
        `).join('')}
      </div>
    `;
    document.getElementById('auto-seed-btn').onclick = async () => {
      const out = await apiRequest('/api/admin/automation/sources', { method: 'POST', body: JSON.stringify({ action: 'seed' }) });
      showToast(out.message || 'Sources seeded.', 'success');
      renderCurrent();
    };
    document.getElementById('auto-run-tick-btn').onclick = async () => {
      const btn = document.getElementById('auto-run-tick-btn');
      btn.disabled = true;
      btn.textContent = 'Running...';
      try {
        const out = await apiRequest('/api/admin/automation/extractions', { method: 'POST', body: JSON.stringify({ action: 'runTick', phase: 'all' }) });
        const s = out.data?.summary || {};
        showToast(`Tick complete: ${s.sources_scanned || 0} sources scanned, ${s.new_documents || 0} new docs, ${s.extractions_processed || 0} extracted.`, 'success');
        renderCurrent();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Run Pipeline Tick Now';
      }
    };
  }

  async function renderSourcesPanel(panel) {
    const res = await apiRequest('/api/admin/automation/sources');
    const sources = res.data?.sources || [];
    const runs = res.data?.runs || [];
    panel.innerHTML = `
      <div class="card" style="padding:14px;margin-bottom:14px;">
        <h2 class="card__title" style="margin-bottom:10px;">Add or Update Official Source</h2>
        <form id="auto-src-form">
          <div class="form-row">
            <div class="form-group"><label class="form-label">Organisation Name</label><input id="src-name" class="form-control" required placeholder="e.g. ISRO"></div>
            <div class="form-group"><label class="form-label">Abbreviation</label><input id="src-abbr" class="form-control" placeholder="ISRO"></div>
            <div class="form-group"><label class="form-label">Scope</label>
              <select id="src-scope" class="form-control"><option>CENTRAL</option><option>STATE</option><option>PSU</option><option>AUTONOMOUS</option></select>
            </div>
            <div class="form-group"><label class="form-label">Priority / Frequency</label>
              <select id="src-priority" class="form-control">
                <option value="CRITICAL">CRITICAL (15 min)</option>
                <option value="HIGH">HIGH (30 min)</option>
                <option value="NORMAL" selected>NORMAL (60 min)</option>
                <option value="LOW">LOW (6 hours)</option>
                <option value="SEASONAL">SEASONAL (24 hours)</option>
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Official Recruitment URL (HTTPS)</label><input id="src-url" type="url" class="form-control" required placeholder="https://www.isro.gov.in/Careers.html"></div>
            <div class="form-group"><label class="form-label">State</label><input id="src-state" class="form-control" value="All India"></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="src-test-btn" class="btn btn--secondary btn--sm">Test URL</button>
            <button type="submit" class="btn btn--primary btn--sm">Save Source</button>
          </div>
          <div id="src-test-out" style="margin-top:8px;font-size:0.75rem;color:var(--text-secondary);"></div>
        </form>
      </div>

      <div class="card" style="padding:14px;margin-bottom:14px;">
        <h2 class="card__title" style="margin-bottom:10px;">Monitored Sources (${sources.length})</h2>
        <div class="table-wrap"><table class="data-table data-table--mobile-cards">
          <thead><tr><th>Organisation</th><th>Scope / State</th><th>Priority</th><th>Health</th><th>Last Checked</th><th>Actions</th></tr></thead>
          <tbody>
            ${sources.slice(0, 60).map((s) => `
              <tr>
                <td><strong>${esc(s.organisation_name)}</strong><div style="font-size:0.75rem;color:var(--text-secondary);overflow-wrap:anywhere;">${esc(s.recruitment_page_url)}</div></td>
                <td>${esc(s.recruitment_scope)} · ${esc(s.state)}</td>
                <td>${esc(s.priority)} (${esc(s.monitoring_frequency_minutes)}m)</td>
                <td><span class="badge ${s.health_status === 'HEALTHY' ? 'badge--success' : 'badge--warning'}">${esc(s.health_status)}</span> ${s.active ? '' : '<span class="badge">Paused</span>'}</td>
                <td>${s.last_checked_at ? esc(formatDate(s.last_checked_at)) : 'Due'}</td>
                <td style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn btn--primary btn--sm scan-src-btn" data-id="${esc(s.source_id)}">Scan Now</button>
                  <button type="button" class="btn btn--secondary btn--sm toggle-src-btn" data-id="${esc(s.source_id)}">${s.active ? 'Disable' : 'Enable'}</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table></div>
      </div>

      <div class="card" style="padding:14px;">
        <h2 class="card__title" style="margin-bottom:10px;">Recent Monitoring History (${runs.length})</h2>
        <div class="table-wrap"><table class="data-table data-table--mobile-cards">
          <thead><tr><th>Source</th><th>Trigger</th><th>Status</th><th>Links</th><th>New / Changed</th><th>Duration</th></tr></thead>
          <tbody>
            ${runs.slice(0, 20).map((r) => `
              <tr>
                <td>${esc(r.organisation_name || r.source_id)}</td>
                <td>${esc(r.trigger_type)}</td>
                <td><span class="badge ${r.status === 'SUCCESS' ? 'badge--success' : 'badge--warning'}">${esc(r.status)}</span></td>
                <td>${esc(r.links_discovered)}</td>
                <td>${esc(r.new_documents)} / ${esc(r.changed_documents)}</td>
                <td>${esc(r.duration_ms)} ms</td>
              </tr>
            `).join('')}
          </tbody>
        </table></div>
      </div>
    `;
    document.getElementById('src-test-btn').onclick = async () => {
      const target = document.getElementById('src-url').value.trim();
      const outEl = document.getElementById('src-test-out');
      outEl.textContent = 'Testing URL...';
      try {
        const out = await apiRequest('/api/admin/automation/sources', { method: 'POST', body: JSON.stringify({ action: 'testUrl', url: target }) });
        outEl.textContent = out.message;
      } catch (err) {
        outEl.textContent = err.message;
      }
    };
    document.getElementById('auto-src-form').onsubmit = async (e) => {
      e.preventDefault();
      await apiRequest('/api/admin/automation/sources', {
        method: 'POST',
        body: JSON.stringify({
          organisation_name: document.getElementById('src-name').value.trim(),
          abbreviation: document.getElementById('src-abbr').value.trim(),
          recruitment_scope: document.getElementById('src-scope').value,
          priority: document.getElementById('src-priority').value,
          recruitment_page_url: document.getElementById('src-url').value.trim(),
          state: document.getElementById('src-state').value.trim() || 'All India',
        }),
      });
      showToast('Source saved.', 'success');
      renderSourcesPanel(panel);
    };
    panel.querySelectorAll('.scan-src-btn').forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          const out = await apiRequest('/api/admin/automation/sources', { method: 'POST', body: JSON.stringify({ action: 'scanNow', source_id: btn.dataset.id }) });
          showToast(out.message || 'Source scanned.', 'success');
          renderSourcesPanel(panel);
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          btn.disabled = false;
        }
      };
    });
    panel.querySelectorAll('.toggle-src-btn').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const out = await apiRequest('/api/admin/automation/sources', { method: 'POST', body: JSON.stringify({ action: 'toggleActive', source_id: btn.dataset.id }) });
          showToast(out.message || 'Updated.', 'success');
          renderSourcesPanel(panel);
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    });
  }

  async function renderExtractionsPanel(panel) {
    const res = await apiRequest('/api/admin/automation/extractions');
    const results = res.data?.results || [];
    const jobs = res.data?.jobs || [];
    const unresolved = res.data?.unresolved_events || [];

    panel.innerHTML = `
      <div class="card" style="padding:14px;margin-bottom:14px;">
        <h2 class="card__title" style="margin-bottom:10px;">Pending, Review &amp; Failed Extraction Jobs (${jobs.length})</h2>
        <div class="table-wrap"><table class="data-table data-table--mobile-cards">
          <thead><tr><th>Document</th><th>Mode</th><th>Status</th><th>Attempts / Error</th><th>Actions</th></tr></thead>
          <tbody>
            ${jobs.length === 0 ? '<tr><td colspan="5" style="text-align:center;color:var(--text-secondary);">No pending or failed jobs.</td></tr>' : jobs.map((j) => `
              <tr>
                <td><strong>${esc(j.doc_title || j.document_id)}</strong><div style="font-size:0.75rem;color:var(--text-secondary);">${esc(j.event_type || '')} · ${esc(j.source_org_name || '')}</div></td>
                <td>${esc(j.extraction_mode)}</td>
                <td><span class="badge ${j.status === 'VALIDATED' ? 'badge--success' : j.status === 'DEAD_LETTER' || j.status === 'FAILED' ? 'badge--error' : 'badge--warning'}">${esc(j.status)}</span></td>
                <td>${esc(j.attempt_count)}/${esc(j.max_attempts)} ${esc(j.error_message || '')}</td>
                <td><button type="button" class="btn btn--secondary btn--sm retry-ext-btn" data-id="${esc(j.extraction_job_id)}">Retry Now</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table></div>
      </div>

      <div class="card" style="padding:14px;margin-bottom:14px;">
        <h2 class="card__title" style="margin-bottom:10px;">Extracted Notifications &amp; Verification (${results.length})</h2>
        ${results.length === 0 ? '<p class="card__subtitle">No extraction results recorded yet.</p>' : results.slice(0, 15).map((r) => {
          const flags = Array.isArray(r.validation_flags_json) ? r.validation_flags_json : [];
          const jsonStr = typeof r.extracted_json === 'string' ? r.extracted_json : JSON.stringify(r.extracted_json, null, 2);
          return `
            <details class="accordion" style="margin-bottom:8px;">
              <summary>
                <span><strong>${esc(r.doc_title || r.extraction_result_id)}</strong> · ${esc(r.source_org_name || '')}</span>
                <span style="margin-left:8px;" class="badge ${r.validation_status === 'VALID' ? 'badge--success' : 'badge--warning'}">${esc(r.validation_status)} · ${esc(r.publish_recommendation)}</span>
              </summary>
              <div class="accordion__body">
                ${flags.length ? `<div class="alert alert--warning" style="margin-bottom:8px;"><strong>Validation flags:</strong> ${flags.map((f) => esc(f.message || f.code)).join(' | ')}</div>` : ''}
                ${(r.evidence || []).length ? `<div style="margin-bottom:8px;font-size:0.75rem;"><strong>Official source evidence:</strong> ${r.evidence.slice(0, 5).map((e) => `<div><code>${esc(e.field_path)}</code>${e.page_number ? ` (p.${esc(e.page_number)})` : ''}: ${esc(e.excerpt)}</div>`).join('')}</div>` : ''}
                <label class="form-label">Editable Extracted JSON</label>
                <textarea class="form-control ext-json-editor" data-id="${esc(r.extraction_result_id)}" rows="8" style="font-family:monospace;font-size:0.75rem;">${esc(jsonStr)}</textarea>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
                  <button type="button" class="btn btn--secondary btn--sm save-ext-btn" data-id="${esc(r.extraction_result_id)}">Validate &amp; Save</button>
                  <button type="button" class="btn btn--primary btn--sm approve-ext-btn" data-id="${esc(r.extraction_result_id)}">Approve &amp; Publish</button>
                  <button type="button" class="btn btn--danger btn--sm reject-ext-btn" data-id="${esc(r.extraction_result_id)}">Reject</button>
                </div>
              </div>
            </details>
          `;
        }).join('')}
      </div>

      ${unresolved.length ? `
        <div class="card" style="padding:14px;">
          <h2 class="card__title" style="margin-bottom:10px;">Unresolved Lifecycle Updates (${unresolved.length})</h2>
          ${unresolved.map((u) => `<div style="padding:6px 0;border-bottom:1px solid var(--border);"><strong>${esc(u.event_type)}:</strong> ${esc(u.event_title)} (${esc(u.advertisement_number || 'No Advt')})</div>`).join('')}
        </div>
      ` : ''}
    `;

    panel.querySelectorAll('.retry-ext-btn').forEach((b) => {
      b.onclick = async () => {
        b.disabled = true;
        try {
          const out = await apiRequest('/api/admin/automation/extractions', { method: 'POST', body: JSON.stringify({ action: 'retry', extraction_job_id: b.dataset.id, run_now: true }) });
          showToast(out.message || 'Retried.', 'success');
          renderExtractionsPanel(panel);
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          b.disabled = false;
        }
      };
    });
    panel.querySelectorAll('.save-ext-btn').forEach((b) => {
      b.onclick = async () => {
        try {
          const jsonVal = panel.querySelector(`.ext-json-editor[data-id="${b.dataset.id}"]`).value;
          const out = await apiRequest('/api/admin/automation/extractions', { method: 'POST', body: JSON.stringify({ action: 'saveEdits', extraction_result_id: b.dataset.id, extracted_json: jsonVal }) });
          showToast(out.message || 'Saved.', 'success');
          renderExtractionsPanel(panel);
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    });
    panel.querySelectorAll('.approve-ext-btn').forEach((b) => {
      b.onclick = async () => {
        b.disabled = true;
        try {
          const jsonVal = panel.querySelector(`.ext-json-editor[data-id="${b.dataset.id}"]`).value;
          const out = await apiRequest('/api/admin/automation/extractions', { method: 'POST', body: JSON.stringify({ action: 'approvePublish', extraction_result_id: b.dataset.id, extracted_json: jsonVal }) });
          showToast(out.message || 'Published.', 'success');
          renderExtractionsPanel(panel);
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          b.disabled = false;
        }
      };
    });
    panel.querySelectorAll('.reject-ext-btn').forEach((b) => {
      b.onclick = async () => {
        try {
          await apiRequest('/api/admin/automation/extractions', { method: 'POST', body: JSON.stringify({ action: 'reject', extraction_result_id: b.dataset.id }) });
          showToast('Extraction rejected.', 'success');
          renderExtractionsPanel(panel);
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    });
  }

  async function renderMatchingPanel(panel) {
    const res = await apiRequest('/api/admin/automation/matching');
    const jobs = res.data?.jobs || [];
    const matches = res.data?.recent_matches || [];
    panel.innerHTML = `
      <div class="card" style="padding:14px;margin-bottom:14px;">
        <h2 class="card__title" style="margin-bottom:10px;">Candidate &amp; Complex AND/OR Rule Matching Tester</h2>
        <form id="auto-match-test-form">
          <div class="form-row">
            <div class="form-group"><label class="form-label">Select Recruitment Post</label>
              <select id="mt-job" class="form-control">
                <option value="">Custom Rule JSON Below</option>
                ${jobs.map((j) => `<option value="${esc(j.job_id)}">${esc(j.job_title)} (${esc(j.organisation_name || '')})</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label class="form-label">Candidate Email (Optional — or enter custom values)</label>
              <input id="mt-email" type="email" class="form-control" placeholder="candidate@example.com">
            </div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Custom Rule / Profile JSON (Optional)</label>
              <textarea id="mt-payload" class="form-control" rows="5" placeholder='{"profile":{"date_of_birth":"1999-05-10","central_category":"OBC","obc_ncl_status":"YES"},"qualifications":[{"degree_name":"B.Tech","specialisation":"CSE","percentage":72,"completion_status":"Completed","completion_date":"2021-06-01"}]}'></textarea>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="submit" class="btn btn--primary btn--sm">Evaluate Profile Match</button>
            <button type="button" id="mt-recalc-btn" class="btn btn--secondary btn--sm">Recalculate All Candidates for Selected Job</button>
          </div>
        </form>
        <div id="mt-output" style="margin-top:12px;"></div>
      </div>

      <div class="card" style="padding:14px;">
        <h2 class="card__title" style="margin-bottom:10px;">Recent Calculated Matches (${matches.length})</h2>
        <div class="table-wrap"><table class="data-table data-table--mobile-cards">
          <thead><tr><th>Candidate</th><th>Job</th><th>Status</th><th>Pathway</th><th>Experience</th></tr></thead>
          <tbody>
            ${matches.length === 0 ? '<tr><td colspan="5" style="text-align:center;color:var(--text-secondary);">No persisted matches yet.</td></tr>' : matches.map((m) => `
              <tr>
                <td>${esc(m.full_name || m.email || m.user_id)}</td>
                <td>${esc(m.job_title || m.job_id)}</td>
                <td><span class="badge ${m.overall_status === 'ELIGIBLE' ? 'badge--success' : m.overall_status === 'NOT_ELIGIBLE' ? 'badge--error' : 'badge--warning'}">${esc(m.status_label || m.overall_status)}</span></td>
                <td>${esc(m.applicable_pathway || '—')}</td>
                <td>${esc(m.experience_months_calculated || 0)} months</td>
              </tr>
            `).join('')}
          </tbody>
        </table></div>
      </div>
    `;

    document.getElementById('auto-match-test-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        let extra = {};
        const raw = document.getElementById('mt-payload').value.trim();
        if (raw) extra = JSON.parse(raw);
        const out = await apiRequest('/api/admin/automation/matching', {
          method: 'POST',
          body: JSON.stringify({
            action: 'testProfile',
            job_id: document.getElementById('mt-job').value,
            user_email: document.getElementById('mt-email').value.trim(),
            ...extra,
          }),
        });
        const r = out.data || {};
        document.getElementById('mt-output').innerHTML = `
          <div class="card card--compact" style="background:var(--bg-subtle);">
            <div><strong>Overall Status:</strong> <span class="badge">${esc(r.status_label || r.overall_status)}</span></div>
            <div style="margin-top:6px;"><strong>Explanation:</strong> ${esc(r.explanation || '')}</div>
            ${r.applicable_qualification_pathway ? `<div><strong>Pathway:</strong> ${esc(r.applicable_qualification_pathway)}</div>` : ''}
            ${r.experience_calculation ? `<div><strong>Experience Calculated:</strong> ${esc(r.experience_calculation.total_months)} months</div>` : ''}
            <ul style="margin:6px 0 0 18px;font-size:0.8125rem;">
              ${(r.rule_results || []).map((c) => `<li><strong>${esc(c.criterion)} [${esc(c.status)}]:</strong> ${esc(c.reason)}</li>`).join('')}
            </ul>
          </div>
        `;
      } catch (err) {
        showToast(err.message, 'error');
      }
    };

    document.getElementById('mt-recalc-btn').onclick = async () => {
      const jobId = document.getElementById('mt-job').value;
      if (!jobId) return showToast('Select a job post first.', 'error');
      try {
        const out = await apiRequest('/api/admin/automation/matching', { method: 'POST', body: JSON.stringify({ action: 'recalculateJob', job_id: jobId }) });
        showToast(out.message || 'Recalculated.', 'success');
        renderMatchingPanel(panel);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  }

  async function renderSettingsPanel(panel) {
    const res = await apiRequest('/api/admin/automation/settings');
    const cfg = res.data || {};
    panel.innerHTML = `
      <div class="card" style="padding:14px;">
        <h2 class="card__title" style="margin-bottom:10px;">Automation &amp; Free-Tier Settings (Super Admin)</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
          <span class="badge ${cfg.gemini_api_key_configured ? 'badge--success' : 'badge--warning'}">GEMINI_API_KEY: ${cfg.gemini_api_key_configured ? 'Configured' : 'Missing'}</span>
          <span class="badge ${cfg.cron_secret_configured ? 'badge--success' : 'badge--warning'}">CRON_SECRET: ${cfg.cron_secret_configured ? 'Configured' : 'Missing'}</span>
          <span class="badge ${cfg.fcm_configured ? 'badge--success' : 'badge--warning'}">Firebase FCM: ${cfg.fcm_configured ? 'Configured' : 'Missing'}</span>
        </div>
        <form id="auto-settings-form">
          <div class="form-row">
            <div class="form-group"><label class="checkbox-label"><input type="checkbox" id="as-enabled" ${cfg.automation_enabled ? 'checked' : ''}> Master Automation Enabled (5m Scheduler)</label></div>
            <div class="form-group"><label class="checkbox-label"><input type="checkbox" id="as-gemini-on" ${cfg.gemini_enabled !== false ? 'checked' : ''}> Gemini Extraction Enabled</label></div>
            <div class="form-group"><label class="checkbox-label"><input type="checkbox" id="as-free-only" ${cfg.free_tier_only !== false ? 'checked' : ''}> Enforce Zero-Cost Free-Tier Model Guard</label></div>
            <div class="form-group"><label class="checkbox-label"><input type="checkbox" id="as-notif-on" ${cfg.notifications_enabled !== false ? 'checked' : ''}> Enable Targeted Firebase Push Alerts</label></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Publishing Mode</label>
              <select id="as-pub-mode" class="form-control">
                <option value="MANUAL_APPROVAL" ${cfg.publishing_mode === 'MANUAL_APPROVAL' ? 'selected' : ''}>Manual Approval Required (Recommended)</option>
                <option value="AUTO_VALIDATED" ${cfg.publishing_mode === 'AUTO_VALIDATED' ? 'selected' : ''}>Auto-Publish Only Validated Zero-Flag Records</option>
                <option value="COLLECT_ONLY" ${cfg.publishing_mode === 'COLLECT_ONLY' ? 'selected' : ''}>Collect &amp; Store Drafts Without Publishing</option>
              </select>
            </div>
            <div class="form-group"><label class="form-label">Gemini Model ID</label><input id="as-model" class="form-control" value="${esc(cfg.gemini_model || 'AUTO_FLASH_LITE')}"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Requests / Minute</label><input id="as-rpm" type="number" class="form-control" value="${esc(cfg.requests_per_minute ?? 15)}"></div>
            <div class="form-group"><label class="form-label">Requests / Day</label><input id="as-rpd" type="number" class="form-control" value="${esc(cfg.requests_per_day ?? 500)}"></div>
            <div class="form-group"><label class="form-label">Tokens / Minute</label><input id="as-tpm" type="number" class="form-control" value="${esc(cfg.tokens_per_minute ?? 250000)}"></div>
            <div class="form-group"><label class="form-label">Monthly Budget (USD)</label><input id="as-budget" type="number" step="0.01" class="form-control" value="${esc(cfg.monthly_budget_usd ?? 0)}"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label class="form-label">Sources / 5m Tick</label><input id="as-sources-tick" type="number" class="form-control" value="${esc(cfg.max_sources_per_tick ?? 6)}"></div>
            <div class="form-group"><label class="form-label">Max Concurrent Extractions</label><input id="as-concurrent" type="number" class="form-control" value="${esc(cfg.max_concurrent_jobs ?? 2)}"></div>
            <div class="form-group"><label class="form-label">Retry Limit</label><input id="as-retries" type="number" class="form-control" value="${esc(cfg.retry_limit ?? 4)}"></div>
            <div class="form-group"><label class="form-label">Extraction Timeout (ms)</label><input id="as-timeout" type="number" class="form-control" value="${esc(cfg.extraction_timeout_ms ?? 25000)}"></div>
          </div>
          <button type="submit" class="btn btn--primary">Save Automation Settings</button>
        </form>
      </div>
    `;
    document.getElementById('auto-settings-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await apiRequest('/api/admin/automation/settings', {
          method: 'PUT',
          body: JSON.stringify({
            automation_enabled: document.getElementById('as-enabled').checked,
            gemini_enabled: document.getElementById('as-gemini-on').checked,
            free_tier_only: document.getElementById('as-free-only').checked,
            notifications_enabled: document.getElementById('as-notif-on').checked,
            publishing_mode: document.getElementById('as-pub-mode').value,
            gemini_model: document.getElementById('as-model').value.trim(),
            requests_per_minute: Number(document.getElementById('as-rpm').value),
            requests_per_day: Number(document.getElementById('as-rpd').value),
            tokens_per_minute: Number(document.getElementById('as-tpm').value),
            monthly_budget_usd: Number(document.getElementById('as-budget').value),
            max_sources_per_tick: Number(document.getElementById('as-sources-tick').value),
            max_concurrent_jobs: Number(document.getElementById('as-concurrent').value),
            retry_limit: Number(document.getElementById('as-retries').value),
            extraction_timeout_ms: Number(document.getElementById('as-timeout').value),
          }),
        });
        showToast('Automation settings saved.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  }

  await renderCurrent();
}
