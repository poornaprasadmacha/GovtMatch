/**
 * GovtMatch by CEERAS - Public Jobs Listing & Individual Job Details Controller
 */

import { apiRequest, getConfig, fetchSwrJson } from './api.js';
import { getSessionState, getCachedUserHint } from './auth.js';
import {
  mountPublicShell,
  renderJobCard,
  renderEmptyState,
  renderEligibilityBadge,
  renderAppStatusBadge,
  iconSvg,
} from './components.js';
import { esc, safeJson, formatDate, debounce, showToast } from './utils.js';

export async function initJobsListing() {
  mountPublicShell({ activePath: '/jobs', user: getCachedUserHint() });
  const [config, session] = await Promise.all([
    getConfig().catch(() => ({ masters: {} })),
    getSessionState(),
  ]);
  mountPublicShell({ activePath: '/jobs', user: session.user });

  const masters = config.masters || {};
  const catSel = document.getElementById('filter-category');
  const qualSel = document.getElementById('filter-qualification');
  const specSel = document.getElementById('filter-specialisation');

  if (catSel && masters.recruitment_categories) {
    masters.recruitment_categories.forEach((c) => {
      catSel.insertAdjacentHTML('beforeend', `<option value="${esc(c)}">${esc(c)}</option>`);
    });
  }
  if (qualSel && masters.qualification_types) {
    masters.qualification_types.forEach((q) => {
      qualSel.insertAdjacentHTML('beforeend', `<option value="${esc(q)}">${esc(q)}</option>`);
    });
  }
  if (specSel && masters.specialisations) {
    masters.specialisations.forEach((s) => {
      specSel.insertAdjacentHTML('beforeend', `<option value="${esc(s)}">${esc(s)}</option>`);
    });
  }

  let savedSet = new Set();
  if (session.authenticated) {
    try {
      const sRes = await apiRequest('/api/saved');
      savedSet = new Set((sRes.data || []).map((s) => s.job_id));
    } catch {}
  }

  const form = document.getElementById('jobs-filter-form');
  const listEl = document.getElementById('jobs-list');
  const pagEl = document.getElementById('jobs-pagination');
  const countEl = document.getElementById('jobs-count');
  const previewEl = document.getElementById('job-preview-pane');
  const activeBar = document.getElementById('active-filters-bar');
  const quickChips = document.querySelectorAll('#quick-chips-bar .filter-chip');
  let selectedJobId = null;

  // Hydrate filters from URL query string
  const urlParams = new URLSearchParams(window.location.search);
  let currentPage = Number(urlParams.get('page') || 1);
  if (form) {
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') el.checked = urlParams.get(el.name) === 'true';
      else if (urlParams.has(el.name)) el.value = urlParams.get(el.name);
    }
  }

  function renderActiveFilterPills(params) {
    if (!activeBar) return;
    const pills = [];
    const labels = {
      q: 'Search', category: 'Category', scope: 'Scope', qualification: 'Qualification',
      specialisation: 'Branch', employment_type: 'Type', status: 'Status',
      fresher: 'Fresher Eligible', cbt_only: 'CBT Only', no_interview: 'No Interview', gate_required: 'GATE-Based',
    };
    for (const [k, label] of Object.entries(labels)) {
      const v = params.get(k);
      if (v) {
        pills.push(`<span class="active-filter-pill">${esc(label)}: ${v === 'true' ? 'Yes' : esc(v)} <button type="button" data-clear="${esc(k)}" aria-label="Remove ${esc(label)} filter">&times;</button></span>`);
      }
    }
    if (pills.length === 0) {
      activeBar.hidden = true;
      activeBar.innerHTML = '';
      return;
    }
    activeBar.hidden = false;
    activeBar.innerHTML = pills.join('') + `<button type="button" id="inline-clear-filters" class="btn btn--ghost btn--sm">Clear all</button>`;
    activeBar.querySelectorAll('[data-clear]').forEach((b) => {
      b.onclick = () => {
        const el = form?.elements[b.dataset.clear];
        if (el) {
          if (el.type === 'checkbox') el.checked = false;
          else el.value = '';
        }
        loadJobs(1);
      };
    });
    document.getElementById('inline-clear-filters')?.addEventListener('click', () => {
      form?.reset();
      loadJobs(1);
    });
  }

  function renderQuickPreview(job) {
    if (!previewEl) return;
    if (!job) {
      previewEl.innerHTML = '<p style="color:var(--text-secondary);font-size:0.875rem;">Select a job post from the list to inspect eligibility, dates, and official links.</p>';
      return;
    }
    const selProc = safeJson(job.selection_process_json, []);
    const fees = safeJson(job.application_fee_json, {});
    const relaxations = job.age_relaxations || [];
    previewEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:10px;">
        <div>
          <div style="font-size:0.8125rem;color:var(--text-secondary);font-weight:500;">${esc(job.organisation_name || '')}</div>
          <h2 style="font-size:1.125rem;color:var(--navy);line-height:1.3;margin-top:2px;">${esc(job.job_title)}</h2>
        </div>
        ${renderAppStatusBadge(job.computed_application_status, job.application_end_date)}
      </div>

      ${job.eligibility_status ? `<div style="margin-bottom:12px;">${renderEligibilityBadge(job.eligibility_status)}</div>` : ''}

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
        <a href="/job?id=${encodeURIComponent(job.job_id)}" class="btn btn--primary btn--sm">Full Eligibility Breakdown</a>
        ${job.application_url ? `<a href="${esc(job.application_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Official Apply ${iconSvg('icon-external', 'icon icon--sm')}</a>` : ''}
        ${job.notification_pdf_url ? `<a href="${esc(job.notification_pdf_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--ghost btn--sm">Official PDF</a>` : ''}
      </div>

      <div style="border-top:1px solid var(--border);padding-top:12px;font-size:0.8125rem;display:flex;flex-direction:column;gap:10px;">
        <div><strong style="color:var(--navy);">Advertisement No.:</strong> ${esc(job.advertisement_number || 'See notification')}</div>
        <div><strong style="color:var(--navy);">Qualification:</strong> ${esc(job.qualification_summary || 'See official notification')}</div>
        <div><strong style="color:var(--navy);">Experience:</strong> ${esc(job.experience_summary || 'Refer to PDF')}</div>
        <div><strong style="color:var(--navy);">Age Limit:</strong> ${esc(job.minimum_age ?? 18)}–${esc(job.maximum_age ?? 'N/A')} yrs (cut-off: ${esc(formatDate(job.age_cutoff_date))})</div>
        ${relaxations.length > 0 ? `<div><strong style="color:var(--navy);">Age Relaxations:</strong> ${relaxations.map((r) => `${esc(r.applicable_category)} +${esc(r.relaxation_years)}y`).join(', ')}</div>` : ''}
        <div><strong style="color:var(--navy);">Application Window:</strong> ${esc(formatDate(job.application_start_date))} to ${esc(formatDate(job.application_end_date))}</div>
        <div><strong style="color:var(--navy);">Selection Stages:</strong> ${(Array.isArray(selProc) && selProc.length > 0) ? selProc.map(esc).join(', ') : 'Refer to PDF'}</div>
        ${Object.keys(fees).length > 0 ? `<div><strong style="color:var(--navy);">Application Fee:</strong> ${Object.entries(fees).map(([k, v]) => `${esc(k)} INR ${esc(v)}`).join(', ')}</div>` : ''}
      </div>
    `;
  }

  function syncQuickChipsState(params) {
    quickChips.forEach((chip) => {
      const q = chip.dataset.quick;
      let active = false;
      if (q === 'all') active = !params.get('status') && !params.get('fresher') && !params.get('no_interview') && !params.get('cbt_only') && !params.get('gate_required') && !params.get('scope');
      else if (q === 'closing_soon') active = params.get('status') === 'CLOSING_SOON';
      else if (q === 'central') active = params.get('scope') === 'CENTRAL';
      else if (q === 'psu') active = params.get('scope') === 'PSU';
      else active = params.get(q) === 'true';
      chip.classList.toggle('is-active', active);
    });
  }

  quickChips.forEach((chip) => {
    chip.onclick = () => {
      const q = chip.dataset.quick;
      if (!form) return;
      if (q === 'all') {
        form.reset();
      } else if (q === 'closing_soon') {
        form.elements.status.value = form.elements.status.value === 'CLOSING_SOON' ? '' : 'CLOSING_SOON';
      } else if (q === 'central') {
        form.elements.scope.value = form.elements.scope.value === 'CENTRAL' ? '' : 'CENTRAL';
      } else if (q === 'psu') {
        form.elements.scope.value = form.elements.scope.value === 'PSU' ? '' : 'PSU';
      } else if (form.elements[q]) {
        form.elements[q].checked = !form.elements[q].checked;
      }
      loadJobs(1);
    };
  });

  async function loadJobs(page = 1) {
    currentPage = page;
    const params = new URLSearchParams();
    if (form) {
      for (const el of form.elements) {
        if (!el.name) continue;
        if (el.type === 'checkbox') {
          if (el.checked) params.set(el.name, 'true');
        } else if (el.value) {
          params.set(el.name, el.value);
        }
      }
    }
    params.set('page', String(page));
    params.set('limit', '12');
    renderActiveFilterPills(params);
    syncQuickChipsState(params);

    const newUrl = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState({}, '', newUrl);

    listEl.innerHTML = '<div class="skeleton-card"><div class="skeleton" style="width:45%;"></div><div class="skeleton" style="width:80%;"></div><div class="skeleton" style="width:65%;"></div></div>';

    const renderJobsPayload = (res) => {
      const items = res.data?.items || [];
      const pag = res.pagination || { page: 1, total: items.length, total_pages: 1 };
      if (countEl) countEl.textContent = `${pag.total} job post${pag.total === 1 ? '' : 's'} matched`;

      if (items.length === 0) {
        listEl.innerHTML = renderEmptyState({
          title: 'No government jobs matched your filters',
          description: 'Try clearing one or more filters or broadening your search keywords.',
          actionHtml: '<button type="button" id="clear-filters-btn" class="btn btn--secondary btn--sm">Reset All Filters</button>',
        });
        renderQuickPreview(null);
        document.getElementById('clear-filters-btn')?.addEventListener('click', () => {
          form?.reset();
          loadJobs(1);
        });
        pagEl.innerHTML = '';
        return;
      }

      if (!selectedJobId || !items.some((i) => i.job_id === selectedJobId)) {
        selectedJobId = items[0].job_id;
      }

      listEl.innerHTML = items.map((j) => renderJobCard(j, {
        showSave: true,
        isSaved: savedSet.has(j.job_id),
        selected: j.job_id === selectedJobId,
      })).join('');
      bindSaveButtons(listEl, session, savedSet);

      // Master-Detail click selection on desktop
      listEl.querySelectorAll('.job-card').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('a, button')) return;
          selectedJobId = card.dataset.jobId;
          listEl.querySelectorAll('.job-card').forEach((c) => c.classList.toggle('is-selected', c.dataset.jobId === selectedJobId));
          const jobObj = items.find((i) => i.job_id === selectedJobId);
          renderQuickPreview(jobObj);
        });
      });

      renderQuickPreview(items.find((i) => i.job_id === selectedJobId) || items[0]);

      pagEl.innerHTML = `
        <span style="font-size:0.8125rem;color:var(--text-secondary);">Page ${pag.page} of ${pag.total_pages}</span>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn btn--secondary btn--sm" id="prev-page-btn" ${pag.page <= 1 ? 'disabled' : ''}>Previous</button>
          <button type="button" class="btn btn--secondary btn--sm" id="next-page-btn" ${pag.page >= pag.total_pages ? 'disabled' : ''}>Next</button>
        </div>
      `;
      document.getElementById('prev-page-btn')?.addEventListener('click', () => loadJobs(pag.page - 1));
      document.getElementById('next-page-btn')?.addEventListener('click', () => loadJobs(pag.page + 1));
    };

    try {
      const qs = params.toString();
      if (!session.authenticated && (qs === 'page=1&limit=12' || qs === 'sort=latest&page=1&limit=12')) {
        await fetchSwrJson(`/api/jobs?${qs}`, {
          cacheKey: 'gm_jobs_listing_p1_v1',
          maxAgeMs: 10 * 60 * 1000,
          onData: renderJobsPayload,
        });
      } else {
        const res = await apiRequest(`/api/jobs?${qs}`);
        renderJobsPayload(res);
      }
    } catch (err) {
      if (err.code === 'BACKEND_UNCONFIGURED') {
        if (countEl) countEl.textContent = '0 job posts published';
        listEl.innerHTML = renderEmptyState({
          title: 'No live notifications connected yet',
          description: 'Connect your Google Apps Script backend to display published government jobs.',
        });
        renderQuickPreview(null);
        pagEl.innerHTML = '';
      } else {
        listEl.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
      }
    }
  }

  const debouncedLoad = debounce(() => loadJobs(1), 300);
  form?.addEventListener('input', (e) => {
    if (e.target.name === 'q') debouncedLoad();
    else loadJobs(1);
  });
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    loadJobs(1);
  });
  document.getElementById('reset-filters-btn')?.addEventListener('click', () => {
    form?.reset();
    loadJobs(1);
  });

  // Mobile filter toggle
  const drawerBtn = document.getElementById('toggle-filters-btn');
  const filterPanel = document.getElementById('filter-panel');
  if (filterPanel && window.innerWidth <= 1024) {
    filterPanel.style.display = 'none';
  }
  drawerBtn?.addEventListener('click', () => {
    const isHidden = filterPanel.style.display === 'none';
    filterPanel.style.display = isHidden ? 'block' : 'none';
    drawerBtn.setAttribute('aria-expanded', String(isHidden));
  });

  loadJobs(currentPage);
}

export async function initJobDetails() {
  mountPublicShell({ activePath: '/jobs', user: getCachedUserHint() });
  const [, session] = await Promise.all([
    getConfig().catch(() => ({})),
    getSessionState(),
  ]);
  mountPublicShell({ activePath: '/jobs', user: session.user });

  const container = document.getElementById('job-detail-root');
  const url = new URL(window.location.href);
  let jobId = url.searchParams.get('id');
  if (!jobId && url.pathname.startsWith('/jobs/')) {
    jobId = decodeURIComponent(url.pathname.replace('/jobs/', ''));
  }

  if (!jobId) {
    container.innerHTML = renderEmptyState({
      title: 'Job ID not specified',
      description: 'Select a recruitment notification from the Government Jobs directory.',
      actionHtml: '<a href="/jobs" class="btn btn--primary btn--sm">Browse Government Jobs</a>',
    });
    return;
  }

  try {
    const res = await apiRequest(`/api/jobs/${encodeURIComponent(jobId)}`);
    const { job, eligibility } = res.data;
    document.title = `${job.job_title} - GovtMatch by CEERAS`;

    const locations = safeJson(job.locations_json, ['All India']);
    const fees = safeJson(job.application_fee_json, {});
    const selProc = safeJson(job.selection_process_json, []);
    const catVac = safeJson(job.category_vacancies_json, {});
    const relaxations = job.age_relaxations || [];

    // Inject accurate JobPosting structured data only if active
    if (job.publication_status === 'PUBLISHED' && job.job_title && job.organisation_name) {
      const ld = {
        '@context': 'https://schema.org/',
        '@type': 'JobPosting',
        title: job.job_title,
        description: `${job.qualification_summary || ''} ${job.experience_summary || ''}`.trim(),
        datePosted: job.application_start_date || job.created_at?.slice(0, 10),
        validThrough: job.application_end_date || undefined,
        employmentType: job.employment_type || 'FULL_TIME',
        hiringOrganization: { '@type': 'Organization', name: job.organisation_name, sameAs: job.official_source_url || undefined },
        jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressCountry: 'IN', addressRegion: Array.isArray(locations) ? locations.join(', ') : String(locations) } },
      };
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.textContent = JSON.stringify(ld);
      document.head.appendChild(script);
    }

    container.innerHTML = `
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a> <span>/</span> <a href="/jobs">Government Jobs</a> <span>/</span> <span>${esc(job.job_title)}</span>
      </nav>

      <div class="card" style="margin-bottom:20px;">
        <div class="job-card__top">
          <div>
            <div class="job-card__org">${esc(job.organisation_name)} ${job.advertisement_number ? '| Advt: ' + esc(job.advertisement_number) : ''}</div>
            <h1 style="font-size:1.5rem;color:var(--navy);margin-top:4px;">${esc(job.job_title)}</h1>
            <p style="color:var(--text-secondary);font-size:0.875rem;margin-top:4px;">
              ${esc(job.department || '')} | ${esc(job.recruitment_category)} | ${esc(job.employment_type)}
            </p>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;">
            ${renderAppStatusBadge(job.computed_application_status, job.application_end_date)}
            ${eligibility ? renderEligibilityBadge(eligibility.overall_status) : ''}
          </div>
        </div>

        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;">
          ${job.application_url ? `<a href="${esc(job.application_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--primary">Official Application Link ${iconSvg('icon-external', 'icon icon--sm')}</a>` : ''}
          ${job.notification_pdf_url ? `<a href="${esc(job.notification_pdf_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary">Official Notification PDF ${iconSvg('icon-file', 'icon icon--sm')}</a>` : ''}
          ${session.authenticated ? `<button type="button" id="detail-save-btn" class="btn btn--secondary">Save Job</button><button type="button" id="detail-track-btn" class="btn btn--secondary">Track Application</button>` : `<a href="/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}" class="btn btn--secondary">Sign in to Check Eligibility</a>`}
          <button type="button" id="report-issue-btn" class="btn btn--ghost btn--sm">Report Incorrect Information</button>
        </div>
      </div>

      <div class="grid-2" style="align-items:start;">
        <div>
          <section class="card" style="margin-bottom:16px;">
            <h2 class="card__title" style="margin-bottom:12px;">Your Eligibility Evaluation</h2>
            ${renderEligibilitySection(eligibility, session)}
          </section>

          <section class="card" style="margin-bottom:16px;">
            <h2 class="card__title" style="margin-bottom:12px;">Important Dates</h2>
            <table class="data-table">
              <tbody>
                <tr><th>Application Opening</th><td>${esc(formatDate(job.application_start_date))}</td></tr>
                <tr><th>Application Closing</th><td>${esc(formatDate(job.application_end_date))} ${job.application_end_time ? '(' + esc(job.application_end_time) + ' IST)' : ''}</td></tr>
                <tr><th>Age Cut-off Date</th><td>${esc(formatDate(job.age_cutoff_date))}</td></tr>
              </tbody>
            </table>
          </section>

          <section class="card" style="margin-bottom:16px;">
            <h2 class="card__title" style="margin-bottom:12px;">Educational & Experience Eligibility</h2>
            <p><strong>Essential Qualifications:</strong> ${esc(job.qualification_summary || 'Refer to official notification PDF.')}</p>
            <p style="margin-top:8px;"><strong>Experience:</strong> ${esc(job.experience_summary || 'Refer to official notification PDF.')}</p>
            ${job.additional_conditions ? `<p style="margin-top:8px;"><strong>Additional Conditions:</strong> ${esc(job.additional_conditions)}</p>` : ''}
          </section>
        </div>

        <div>
          <section class="card" style="margin-bottom:16px;">
            <h2 class="card__title" style="margin-bottom:12px;">Age Limit & Relaxations</h2>
            <p><strong>Minimum Age:</strong> ${esc(job.minimum_age ?? 'Not specified')} years | <strong>Maximum Age (UR):</strong> ${esc(job.maximum_age ?? 'Not specified')} years</p>
            ${relaxations.length > 0 ? `
              <table class="data-table" style="margin-top:10px;">
                <thead><tr><th>Category</th><th>Relaxation</th><th>Max Age Cap</th></tr></thead>
                <tbody>
                  ${relaxations.map((r) => `<tr><td>${esc(r.applicable_category)}</td><td>+${esc(r.relaxation_years)} yrs</td><td>${esc(r.maximum_relaxed_age || 'Per rule')}</td></tr>`).join('')}
                </tbody>
              </table>
            ` : '<p style="font-size:0.8125rem;color:var(--text-secondary);margin-top:6px;">No separate relaxations recorded; check official PDF.</p>'}
          </section>

          <section class="card" style="margin-bottom:16px;">
            <h2 class="card__title" style="margin-bottom:12px;">Vacancies, Pay Scale & Fees</h2>
            <p><strong>Total Vacancies:</strong> ${esc(job.total_vacancies || 'See notification')}</p>
            ${Object.keys(catVac).length > 0 ? `<p style="font-size:0.8125rem;color:var(--text-secondary);margin-top:4px;">Category breakup: ${Object.entries(catVac).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(', ')}</p>` : ''}
            <p style="margin-top:8px;"><strong>Pay Scale (${esc(job.salary_type || 'Basic Pay')}):</strong> ${job.salary_min ? `INR ${Number(job.salary_min).toLocaleString('en-IN')}${job.salary_max ? ' - ' + Number(job.salary_max).toLocaleString('en-IN') : ''}` : 'As per rules'} ${job.pay_level ? '(' + esc(job.pay_level) + ')' : ''}</p>
            <p style="font-size:0.75rem;color:var(--text-secondary);">Note: Basic pay is shown separately from gross allowances unless officially specified.</p>
            <p style="margin-top:8px;"><strong>Selection Process:</strong> ${(Array.isArray(selProc) && selProc.length > 0) ? selProc.map(esc).join(', ') : 'Refer to official notification'}</p>
            ${Object.keys(fees).length > 0 ? `<p style="margin-top:8px;"><strong>Application Fee (INR):</strong> ${Object.entries(fees).map(([k, v]) => `${esc(k)}: INR ${esc(v)}`).join(' | ')}</p>` : ''}
          </section>

          <section class="card">
            <h2 class="card__title" style="margin-bottom:8px;">Official Source & Verification</h2>
            <p style="font-size:0.8125rem;color:var(--text-secondary);">Source Verified At: ${esc(job.source_verified_at || 'Pending timestamp')}</p>
            ${job.official_source_url ? `<p style="margin-top:6px;"><a href="${esc(job.official_source_url)}" target="_blank" rel="noopener noreferrer">Official Recruiting Website ${iconSvg('icon-external', 'icon icon--sm')}</a></p>` : ''}
          </section>
        </div>
      </div>
    `;

    // Bind Save, Track & Report
    document.getElementById('detail-save-btn')?.addEventListener('click', async () => {
      try {
        await apiRequest('/api/saved', { method: 'POST', body: JSON.stringify({ job_id: job.job_id }) });
        showToast('Job saved to your account.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('detail-track-btn')?.addEventListener('click', async () => {
      try {
        await apiRequest('/api/applications', {
          method: 'POST',
          body: JSON.stringify({ job_id: job.job_id, application_status: 'Planning to apply' }),
        });
        showToast('Added to your Application Tracker.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('report-issue-btn')?.addEventListener('click', () => openReportModal(job.job_id));
  } catch (err) {
    container.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}

function renderEligibilitySection(eligibility, session) {
  if (!session.authenticated) {
    return `<p style="color:var(--text-secondary);">Sign in with Google and complete your eligibility profile to see an exact rule-by-rule assessment for this post.</p>
      <a href="/login" class="btn btn--primary btn--sm" style="margin-top:8px;">Sign In to Evaluate</a>`;
  }
  if (!eligibility) {
    return `<p style="color:var(--text-secondary);">Complete your eligibility profile (date of birth and qualifications) to evaluate this post.</p>
      <a href="/onboarding" class="btn btn--primary btn--sm" style="margin-top:8px;">Complete Profile</a>`;
  }
  if (eligibility.preview_only) {
    return `
      <div style="margin-bottom:10px;">${renderEligibilityBadge(eligibility.overall_status)}</div>
      <div class="alert alert--info">
        <div>
          <strong>Condition-by-condition explanations are a GovtMatch Premium feature (INR 49/year).</strong>
          <p style="margin-top:4px;font-size:0.8125rem;">Upgrade to see exact age calculations, branch matching, category relaxation breakdowns, and email alerts.</p>
          <a href="/pricing" class="btn btn--primary btn--sm" style="margin-top:8px;">Upgrade for INR 49/year</a>
        </div>
      </div>
    `;
  }
  return `
    <div style="margin-bottom:12px;">${renderEligibilityBadge(eligibility.overall_status)}</div>
    <table class="data-table">
      <thead><tr><th>Criterion</th><th>Result</th><th>Explanation</th></tr></thead>
      <tbody>
        ${(eligibility.rule_results || []).map((r) => `
          <tr>
            <td><strong>${esc(r.criterion)}</strong></td>
            <td><span class="badge ${r.status === 'PASSED' ? 'badge--success' : r.status === 'FAILED' ? 'badge--error' : 'badge--warning'}">${esc(r.status)}</span></td>
            <td style="font-size:0.8125rem;">${esc(r.reason)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function bindSaveButtons(container, session, savedSet) {
  container.querySelectorAll('.save-job-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!session.authenticated) {
        window.location.href = '/login';
        return;
      }
      const jobId = btn.dataset.jobId;
      const isSaved = savedSet.has(jobId);
      try {
        if (isSaved) {
          await apiRequest(`/api/saved/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
          savedSet.delete(jobId);
          btn.querySelector('span').textContent = 'Save Job';
          btn.setAttribute('aria-pressed', 'false');
        } else {
          await apiRequest('/api/saved', { method: 'POST', body: JSON.stringify({ job_id: jobId }) });
          savedSet.add(jobId);
          btn.querySelector('span').textContent = 'Saved';
          btn.setAttribute('aria-pressed', 'true');
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openReportModal(jobId) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal__header">
        <h2 class="modal__title">Report Incorrect Information</h2>
        <button type="button" class="btn btn--sm btn--ghost" id="close-rpt">&times;</button>
      </div>
      <form id="report-form">
        <div class="form-group">
          <label class="form-label" for="rpt-type">Issue Type</label>
          <select id="rpt-type" class="form-control">
            <option value="INCORRECT_DATES">Incorrect Dates / Deadline</option>
            <option value="INCORRECT_ELIGIBILITY">Incorrect Eligibility Criteria</option>
            <option value="BROKEN_LINK">Broken Official Link / PDF</option>
            <option value="OTHER">Other Discrepancy</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="rpt-desc">Description</label>
          <textarea id="rpt-desc" class="form-control" required placeholder="Mention the specific clause or page number from the official notification."></textarea>
        </div>
        <div class="modal__footer">
          <button type="button" class="btn btn--secondary" id="cancel-rpt">Cancel</button>
          <button type="submit" class="btn btn--primary">Submit Report</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(backdrop);
  backdrop.querySelector('#close-rpt').onclick = () => backdrop.remove();
  backdrop.querySelector('#cancel-rpt').onclick = () => backdrop.remove();
  backdrop.querySelector('#report-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          job_id: jobId,
          report_type: document.getElementById('rpt-type').value,
          description: document.getElementById('rpt-desc').value,
        }),
      });
      showToast('Thank you. Your report has been queued for administrator review.', 'success');
      backdrop.remove();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}
