/**
 * GovtMatch - Mobile-First Jobs Listing (Bottom Filter Sheet) & Job Details Controller
 */

import { apiRequest, getConfig, fetchSwrJson } from './api.js?v=20261217h';
import { getSessionState, getCachedUserHint } from './auth.js?v=20261217h';
import {
  mountPublicShell,
  renderJobCard,
  renderEmptyState,
  renderEligibilityBadge,
  renderAppStatusBadge,
  iconSvg,
} from './components.js?v=20261226e';
import { esc, safeJson, formatDate, debounce, showToast } from './utils.js?v=20261217h';

export async function initJobsListing() {
  mountPublicShell({ activePath: '/jobs', user: getCachedUserHint() });
  const [config, session] = await Promise.all([
    getConfig().catch(() => ({ masters: {} })),
    getSessionState(),
  ]);
  mountPublicShell({ activePath: '/jobs', user: session.user });

  const masters = config.masters || {};
  const form = document.getElementById('jobs-filter-form');
  const filterPanel = document.getElementById('filter-panel');
  const sheetBackdrop = document.getElementById('filter-sheet-backdrop');
  const sheetBody = document.getElementById('filter-sheet-body');
  const toggleBtn = document.getElementById('toggle-filters-btn');
  const filterBtnLabel = document.getElementById('filter-btn-label');
  const closeSheetBtn = document.getElementById('close-sheet-btn');
  const sheetApplyBtn = document.getElementById('sheet-apply-btn');
  const sheetResetBtn = document.getElementById('sheet-reset-btn');
  const mobileSearchForm = document.getElementById('mobile-search-bar');
  const mobileSearchInput = document.getElementById('mobile-search-input');

  const fillSelect = (id, list) => {
    const sel = document.getElementById(id);
    if (sel && Array.isArray(list)) {
      list.forEach((v) => {
        const label = typeof v === 'string' ? v : (v?.name || v?.label || v?.code || '');
        if (label) sel.insertAdjacentHTML('beforeend', `<option value="${esc(label)}">${esc(label)}</option>`);
      });
    }
  };
  fillSelect('filter-category', masters.recruitment_categories);
  fillSelect('filter-qualification', masters.qualification_types);
  fillSelect('filter-specialisation', masters.specialisations);
  fillSelect('filter-state', masters.locations);

  let savedSet = new Set();
  if (session.authenticated) {
    try {
      const sRes = await apiRequest('/api/saved');
      savedSet = new Set((sRes.data || []).map((s) => s.job_id));
    } catch {}
  }

  const listEl = document.getElementById('jobs-list');
  const pagEl = document.getElementById('jobs-pagination');
  const countEl = document.getElementById('jobs-count');
  const previewEl = document.getElementById('job-preview-pane');
  const activeBar = document.getElementById('active-filters-bar');
  const quickChips = document.querySelectorAll('#quick-chips-bar .filter-chip');
  let selectedJobId = null;
  let latestLoadId = 0;
  let previousFocus = null;
  let previousBodyOverflow = '';

  const urlParams = new URLSearchParams(window.location.search);
  const requestedPage = Number(urlParams.get('page') || 1);
  let currentPage = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  if (form) {
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') el.checked = urlParams.get(el.name) === 'true';
      else if (urlParams.has(el.name)) el.value = urlParams.get(el.name);
    }
  }
  if (mobileSearchInput && form?.elements.q) {
    mobileSearchInput.value = form.elements.q.value;
  }

  // Move filter form cleanly into bottom sheet when opened on mobile/tablet, and restore on desktop resize
  function openFilterSheet() {
    if (!form || !sheetBody || !sheetBackdrop) return;
    previousFocus = document.activeElement;
    previousBodyOverflow = document.body.style.overflow;
    if (!sheetBody.contains(form)) sheetBody.appendChild(form);
    sheetBackdrop.hidden = false;
    sheetBackdrop.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    toggleBtn?.setAttribute('aria-expanded', 'true');
    closeSheetBtn?.focus();
  }

  function closeFilterSheet({ restoreFocus = true } = {}) {
    if (!sheetBackdrop) return;
    sheetBackdrop.classList.remove('is-open');
    sheetBackdrop.hidden = true;
    document.body.style.overflow = previousBodyOverflow;
    toggleBtn?.setAttribute('aria-expanded', 'false');
    if (filterPanel && form && window.innerWidth > 1024 && !filterPanel.contains(form)) {
      filterPanel.appendChild(form);
    }
    if (restoreFocus) {
      const focusTarget = toggleBtn?.getClientRects().length ? toggleBtn : previousFocus;
      focusTarget?.focus?.();
    }
  }

  toggleBtn?.addEventListener('click', () => {
    if (window.innerWidth <= 1024) openFilterSheet();
  });
  closeSheetBtn?.addEventListener('click', closeFilterSheet);
  sheetBackdrop?.addEventListener('click', (e) => {
    if (e.target === sheetBackdrop) closeFilterSheet();
  });
  document.addEventListener('keydown', (e) => {
    if (!sheetBackdrop?.classList.contains('is-open')) return;
    if (e.key === 'Escape') {
      closeFilterSheet();
      return;
    }
    if (e.key === 'Tab') {
      const focusable = Array.from(sheetBackdrop.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((el) => el.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 1024 && sheetBackdrop?.classList.contains('is-open')) {
      closeFilterSheet({ restoreFocus: false });
    }
    if (window.innerWidth > 1024 && filterPanel && form && !filterPanel.contains(form)) {
      filterPanel.appendChild(form);
    }
  });
  sheetApplyBtn?.addEventListener('click', () => {
    closeFilterSheet();
    loadJobs(1);
  });
  sheetResetBtn?.addEventListener('click', () => {
    form?.reset();
    if (mobileSearchInput) mobileSearchInput.value = '';
    loadJobs(1);
  });

  function updateFilterCount(params) {
    const filterKeys = ['q', 'category', 'scope', 'state', 'qualification', 'specialisation', 'age', 'employment_type', 'status', 'min_salary', 'eligible_only', 'fresher', 'cbt_only', 'no_interview', 'gate_required'];
    const count = filterKeys.filter((k) => Boolean(params.get(k))).length;
    if (filterBtnLabel) filterBtnLabel.textContent = count > 0 ? `Filters (${count})` : 'Filters';
  }

  function renderActiveFilterPills(params) {
    if (!activeBar) return;
    const labels = {
      q: 'Search', category: 'Sector', scope: 'Type', state: 'State',
      qualification: 'Qual', specialisation: 'Branch', age: 'Age',
      employment_type: 'Role', status: 'Status', min_salary: 'Pay',
      eligible_only: 'Eligible', fresher: 'Freshers', cbt_only: 'CBT',
      no_interview: 'No Interview', gate_required: 'GATE',
    };
    const pills = [];
    for (const [k, label] of Object.entries(labels)) {
      const v = params.get(k);
      if (v) {
        pills.push(`<span class="active-filter-pill">${esc(label)}: ${v === 'true' ? 'Yes' : esc(v)} <button type="button" data-clear="${esc(k)}" aria-label="Remove ${esc(label)}">&times;</button></span>`);
      }
    }
    if (pills.length === 0) {
      activeBar.hidden = true;
      activeBar.innerHTML = '';
      return;
    }
    activeBar.hidden = false;
    activeBar.innerHTML = pills.join('') + `<button type="button" id="inline-clear-filters" class="btn btn--ghost btn--sm" style="min-height:28px;padding:2px 8px;">Reset</button>`;
    activeBar.querySelectorAll('[data-clear]').forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.clear;
        const el = form?.elements[key];
        if (el) {
          if (el.type === 'checkbox') el.checked = false;
          else el.value = '';
        }
        if (key === 'q' && mobileSearchInput) mobileSearchInput.value = '';
        loadJobs(1);
      };
    });
    document.getElementById('inline-clear-filters')?.addEventListener('click', () => {
      form?.reset();
      if (mobileSearchInput) mobileSearchInput.value = '';
      loadJobs(1);
    });
  }

  function renderQuickPreview(job) {
    if (!previewEl) return;
    if (!job) {
      previewEl.innerHTML = '<p style="color:var(--text-secondary);font-size:0.875rem;">Select a job to preview eligibility and dates.</p>';
      return;
    }
    const selProc = safeJson(job.selection_process_json, []);
    const fees = safeJson(job.application_fee_json, {});
    const relaxations = job.age_relaxations || [];
    previewEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
        <div>
          <div style="font-size:0.75rem;color:var(--text-secondary);font-weight:500;">${esc(job.organisation_name || '')}</div>
          <h2 style="font-size:1rem;color:var(--navy);line-height:1.3;margin-top:2px;">${esc(job.job_title)}</h2>
        </div>
        ${renderAppStatusBadge(job.computed_application_status, job.application_end_date)}
      </div>
      ${job.eligibility_status ? `<div style="margin-bottom:10px;">${renderEligibilityBadge(job.eligibility_status)}</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
        <a href="/job?id=${encodeURIComponent(job.job_id)}" class="btn btn--primary btn--sm">Full Breakdown</a>
        ${job.application_url ? `<a href="${esc(job.application_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Apply Online ${iconSvg('icon-external', 'icon icon--sm')}</a>` : ''}
        ${job.notification_pdf_url ? `<a href="${esc(job.notification_pdf_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--ghost btn--sm">PDF</a>` : ''}
      </div>
      <div style="border-top:1px solid var(--border);padding-top:10px;font-size:0.8125rem;display:flex;flex-direction:column;gap:8px;">
        <div><strong style="color:var(--navy);">Advt No.:</strong> ${esc(job.advertisement_number || 'See PDF')}</div>
        <div><strong style="color:var(--navy);">Qualification:</strong> ${esc(job.qualification_summary || 'See PDF')}</div>
        <div><strong style="color:var(--navy);">Experience:</strong> ${esc(job.experience_summary || 'Fresher')}</div>
        <div><strong style="color:var(--navy);">Age:</strong> ${esc(job.minimum_age ?? 18)}–${esc(job.maximum_age ?? 'N/A')} yrs (${esc(formatDate(job.age_cutoff_date))})</div>
        ${relaxations.length > 0 ? `<div><strong style="color:var(--navy);">Relaxations:</strong> ${relaxations.map((r) => `${esc(r.applicable_category)} +${esc(r.relaxation_years)}y`).join(', ')}</div>` : ''}
        <div><strong style="color:var(--navy);">Deadline:</strong> ${esc(formatDate(job.application_end_date))}</div>
        <div><strong style="color:var(--navy);">Stages:</strong> ${(Array.isArray(selProc) && selProc.length > 0) ? selProc.map(esc).join(', ') : 'See PDF'}</div>
        ${Object.keys(fees).length > 0 ? `<div><strong style="color:var(--navy);">Fee:</strong> ${Object.entries(fees).map(([k, v]) => `${esc(k)} ₹${esc(v)}`).join(', ')}</div>` : ''}
      </div>
    `;
  }

  function syncQuickChipsState(params) {
    quickChips.forEach((chip) => {
      const q = chip.dataset.quick;
      let active = false;
      if (q === 'all') {
        const filterKeys = ['q', 'category', 'scope', 'state', 'qualification', 'specialisation', 'age', 'employment_type', 'status', 'min_salary', 'eligible_only', 'fresher', 'cbt_only', 'no_interview', 'gate_required'];
        active = !filterKeys.some((key) => params.get(key));
      }
      else if (q === 'eligible') active = params.get('eligible_only') === 'true';
      else if (q === 'central') active = params.get('scope') === 'CENTRAL';
      else if (q === 'state') active = params.get('scope') === 'STATE';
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
        if (mobileSearchInput) mobileSearchInput.value = '';
      } else if (q === 'eligible') {
        if (!session.authenticated) { window.location.href = '/login'; return; }
        form.elements.eligible_only.checked = !form.elements.eligible_only.checked;
      } else if (['central', 'state', 'psu'].includes(q)) {
        const val = q.toUpperCase();
        form.elements.scope.value = form.elements.scope.value === val ? '' : val;
      } else if (form.elements[q]) {
        form.elements[q].checked = !form.elements[q].checked;
      }
      loadJobs(1);
    };
  });

  async function loadJobs(page = 1) {
    const loadId = ++latestLoadId;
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
    updateFilterCount(params);
    renderActiveFilterPills(params);
    syncQuickChipsState(params);

    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
    if (countEl) countEl.textContent = 'Loading jobs...';
    listEl.setAttribute('aria-busy', 'true');
    listEl.innerHTML = '<div class="skeleton-card" aria-label="Loading job results"><div class="skeleton" style="width:45%;"></div><div class="skeleton" style="width:80%;"></div></div>';

    const jobsLayout = document.querySelector('.jobs-layout');
    const renderJobsPayload = (res) => {
      if (loadId !== latestLoadId) return;
      const items = res.data?.items || [];
      const pag = res.pagination || { page: 1, total: items.length, total_pages: 1 };
      if (pag.total > 0 && page > pag.total_pages) {
        loadJobs(pag.total_pages);
        return;
      }
      const shownCount = pag.total;
      if (countEl) countEl.textContent = `${shownCount} job${shownCount === 1 ? '' : 's'}`;
      if (sheetApplyBtn) sheetApplyBtn.textContent = 'Show matching jobs';

      if (items.length === 0) {
        if (previewEl) previewEl.hidden = true;
        jobsLayout?.classList.add('jobs-layout--empty');
        const hasFilters = ['q', 'category', 'scope', 'state', 'qualification', 'specialisation', 'age', 'employment_type', 'status', 'min_salary', 'eligible_only', 'fresher', 'cbt_only', 'no_interview', 'gate_required']
          .some((key) => params.get(key));
        const needsSignIn = params.get('eligible_only') === 'true' && !session.authenticated;
        listEl.innerHTML = renderEmptyState({
          title: needsSignIn ? 'Sign in to see eligible jobs' : hasFilters ? 'No matching jobs found' : 'No notifications published yet',
          description: needsSignIn
            ? 'Sign in to match notifications against your profile.'
            : hasFilters ? 'Try clearing one or more filters.' : 'New recruitment notifications will appear here when they are published.',
          actionHtml: needsSignIn
            ? '<a href="/login" class="btn btn--primary btn--sm">Sign In</a>'
            : hasFilters
              ? '<button type="button" id="clear-filters-btn" class="btn btn--secondary btn--sm">Reset filters</button>'
              : '<a href="/updates" class="btn btn--secondary btn--sm">View recruitment updates</a>',
        });
        renderQuickPreview(null);
        document.getElementById('clear-filters-btn')?.addEventListener('click', () => {
          form?.reset();
          if (mobileSearchInput) mobileSearchInput.value = '';
          loadJobs(1);
        });
        pagEl.innerHTML = '';
        return;
      }

      if (previewEl) previewEl.hidden = false;
      jobsLayout?.classList.remove('jobs-layout--empty');

      if (!selectedJobId || !items.some((i) => i.job_id === selectedJobId)) {
        selectedJobId = items[0].job_id;
      }

      listEl.innerHTML = items.map((j) => renderJobCard(j, {
        showSave: true,
        isSaved: savedSet.has(j.job_id),
        selected: j.job_id === selectedJobId,
      })).join('');
      bindSaveButtons(listEl, session, savedSet);

      listEl.querySelectorAll('.job-card').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('a, button')) return;
          if (window.innerWidth > 1180) {
            selectedJobId = card.dataset.jobId;
            listEl.querySelectorAll('.job-card').forEach((c) => c.classList.toggle('is-selected', c.dataset.jobId === selectedJobId));
            renderQuickPreview(items.find((i) => i.job_id === selectedJobId));
          }
        });
      });

      renderQuickPreview(items.find((i) => i.job_id === selectedJobId) || items[0]);

      pagEl.innerHTML = `
        <span style="font-size:0.75rem;color:var(--text-secondary);">Page ${pag.page} of ${pag.total_pages}</span>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn btn--secondary btn--sm" id="prev-page-btn" ${pag.page <= 1 ? 'disabled' : ''}>Prev</button>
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
      if (loadId !== latestLoadId) return;
      if (err.code === 'BACKEND_UNCONFIGURED' || err.status === 503) {
        if (countEl) countEl.textContent = 'Jobs unavailable';
        if (previewEl) previewEl.hidden = true;
        jobsLayout?.classList.add('jobs-layout--empty');
        listEl.innerHTML = renderEmptyState({
          title: 'Job listings are unavailable right now',
          description: 'Please try again in a moment.',
          actionHtml: '<button type="button" id="retry-jobs-btn" class="btn btn--secondary btn--sm">Try again</button>',
        });
        renderQuickPreview(null);
        pagEl.innerHTML = '';
        document.getElementById('retry-jobs-btn')?.addEventListener('click', () => loadJobs(currentPage));
      } else {
        listEl.innerHTML = `<div class="alert alert--error" role="alert"><div>${esc(err.message || 'Please try again.')}</div><button type="button" id="retry-jobs-btn" class="btn btn--secondary btn--sm" style="margin-top:8px;">Try again</button></div>`;
        document.getElementById('retry-jobs-btn')?.addEventListener('click', () => loadJobs(currentPage));
      }
    } finally {
      if (loadId === latestLoadId) {
        listEl.setAttribute('aria-busy', 'false');
      }
    }
  }

  const debouncedSearch = debounce((val) => {
    if (form?.elements.q) form.elements.q.value = val;
    loadJobs(1);
  }, 260);

  mobileSearchInput?.addEventListener('input', (e) => debouncedSearch(e.target.value));
  mobileSearchForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (form?.elements.q && mobileSearchInput) form.elements.q.value = mobileSearchInput.value;
    loadJobs(1);
  });

  form?.addEventListener('input', (e) => {
    if (e.target.name === 'q' && mobileSearchInput) mobileSearchInput.value = e.target.value;
    if (window.innerWidth > 1024) {
      if (e.target.name === 'q') debouncedSearch(e.target.value);
      else loadJobs(1);
    }
  });
  form?.addEventListener('submit', (e) => { e.preventDefault(); loadJobs(1); });
  document.getElementById('reset-filters-btn')?.addEventListener('click', () => {
    form?.reset();
    if (mobileSearchInput) mobileSearchInput.value = '';
    loadJobs(1);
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
      title: 'Job not found',
      description: 'Select a post from the Jobs list.',
      actionHtml: '<a href="/jobs" class="btn btn--primary btn--sm">Browse Jobs</a>',
    });
    return;
  }

  try {
    const res = await apiRequest(`/api/jobs/${encodeURIComponent(jobId)}`);
    const { job, eligibility } = res.data;
    document.title = `${job.job_title} | GovtMatch`;
    document.body.classList.add('has-sticky-job-bar');

    const locations = safeJson(job.locations_json, ['All India']);
    const fees = safeJson(job.application_fee_json, {});
    const selProc = safeJson(job.selection_process_json, []);
    const catVac = safeJson(job.category_vacancies_json, {});
    const vacancyCategoryLabels = { UR: 'UR', EWS: 'EWS', SC: 'SC', ST: 'ST', OBC_NCL: 'OBC-NCL' };
    const formatVacancyMap = (map = {}) => Object.entries(vacancyCategoryLabels)
      .filter(([key]) => Object.prototype.hasOwnProperty.call(map || {}, key))
      .map(([key, label]) => `${esc(label)}: ${esc(map[key])}`)
      .join(' · ');
    const structuredVacancyBreakdown = catVac && (catVac.fresh || catVac.backlog || catVac.pwbd_suitability);
    const categoryVacancyHtml = structuredVacancyBreakdown
      ? `
        <p style="margin-top:6px;"><strong>Fresh vacancies:</strong> ${formatVacancyMap(catVac.fresh || {}) || 'Not specified'}</p>
        <p style="margin-top:4px;"><strong>Backlog vacancies:</strong> ${formatVacancyMap(catVac.backlog || {}) || 'No backlog counts entered'}</p>
        ${catVac.total && Object.keys(catVac.total).length ? `<p style="margin-top:4px;"><strong>Category totals:</strong> ${formatVacancyMap(catVac.total)}</p>` : ''}
        ${Array.isArray(catVac.pwbd_suitability) && catVac.pwbd_suitability.length
          ? `<p style="margin-top:4px;"><strong>PwBD suitability (horizontal):</strong> ${catVac.pwbd_suitability.map((item) => `${esc(item.category)}: ${esc(item.count)}`).join(' · ')}</p>`
          : ''}
      `
      : Object.keys(catVac || {}).length > 0
        ? `<p style="margin-top:6px;"><strong>Category Vacancies:</strong> ${Object.entries(catVac).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(' · ')}</p>`
        : '';
    const relaxations = job.age_relaxations || [];
    const updates = job.updates || [];
    const salaryText = job.salary_min
      ? `₹${Number(job.salary_min).toLocaleString('en-IN')}${job.salary_max ? '–' + Number(job.salary_max).toLocaleString('en-IN') : ''}`
      : (job.pay_level || 'As per rules');
    const ageLimitText = job.maximum_age ? `${job.minimum_age ?? 18}–${job.maximum_age} yrs` : 'See PDF';
    const isClosed = job.computed_application_status === 'CLOSED' || job.computed_application_status === 'CANCELLED';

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
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
        <a href="/jobs" class="btn btn--ghost btn--sm" style="padding:4px 8px;">${iconSvg('icon-chevron-left', 'icon icon--sm')} Back</a>
        <div style="display:flex;align-items:center;gap:4px;">
          ${renderAppStatusBadge(job.computed_application_status, job.application_end_date)}
          <button type="button" id="detail-save-btn" class="icon-btn" aria-label="Save job">${iconSvg('icon-bookmark', 'icon icon--sm')}</button>
          <button type="button" id="detail-share-btn" class="icon-btn" aria-label="Share job">${iconSvg('icon-share', 'icon icon--sm')}</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:12px;">
        <div style="font-size:0.75rem;color:var(--text-secondary);font-weight:500;">${esc(job.organisation_name)} ${job.advertisement_number ? '&middot; ' + esc(job.advertisement_number) : ''}</div>
        <h1 style="font-size:1.125rem;color:var(--navy);line-height:1.3;margin:4px 0 8px;">${esc(job.job_title)}</h1>
        <div class="grid-2 compact-2col-grid" style="background:var(--bg-subtle);padding:10px;border-radius:6px;border:1px solid var(--border);gap:8px 12px;font-size:0.8125rem;">
          <div><div style="font-size:0.6875rem;color:var(--text-secondary);">Vacancies</div><strong>${esc(job.total_vacancies || 'See PDF')}</strong></div>
          <div><div style="font-size:0.6875rem;color:var(--text-secondary);">Qualification</div><strong>${esc(job.qualification_summary || 'See PDF')}</strong></div>
          <div><div style="font-size:0.6875rem;color:var(--text-secondary);">Age Limit</div><strong>${esc(ageLimitText)}</strong></div>
          <div><div style="font-size:0.6875rem;color:var(--text-secondary);">Experience</div><strong>${esc(job.experience_summary || 'Fresher')}</strong></div>
          <div><div style="font-size:0.6875rem;color:var(--text-secondary);">Salary</div><strong>${esc(salaryText)}</strong></div>
          <div><div style="font-size:0.6875rem;color:var(--text-secondary);">Last Date</div><strong style="color:var(--navy);">${esc(formatDate(job.application_end_date))}</strong></div>
        </div>
      </div>

      <section class="card ${eligibility?.overall_status === 'ELIGIBLE' ? 'card--success-gradient' : eligibility?.overall_status === 'NEEDS_VERIFICATION' ? 'card--warning-gradient' : eligibility ? 'card--info-gradient' : ''}" style="margin-bottom:12px;">
        <h2 class="card__title" style="margin-bottom:8px;">Your Eligibility</h2>
        ${renderEligibilitySection(eligibility, session)}
      </section>

      <details class="accordion" open>
        <summary>Educational Qualifications ${iconSvg('icon-chevron-right', 'icon icon--sm')}</summary>
        <div class="accordion__body">
          <p>${esc(job.qualification_summary || 'Refer to official notification PDF.')}</p>
        </div>
      </details>

      <details class="accordion">
        <summary>Age &amp; Relaxation ${iconSvg('icon-chevron-right', 'icon icon--sm')}</summary>
        <div class="accordion__body">
          <p>Minimum: ${esc(job.minimum_age ?? 'Not specified')} yrs &middot; Maximum (UR): ${esc(job.maximum_age ?? 'Not specified')} yrs</p>
          <p style="font-size:0.75rem;color:var(--text-secondary);margin-top:4px;">Cut-off date: ${esc(formatDate(job.age_cutoff_date))}</p>
          ${relaxations.length > 0 ? `<ul style="margin-top:6px;padding-left:16px;">${relaxations.map((r) => `<li>${esc(r.applicable_category)}: +${esc(r.relaxation_years)} yrs${r.maximum_relaxed_age ? ' (max ' + esc(r.maximum_relaxed_age) + ')' : ''}</li>`).join('')}</ul>` : ''}
        </div>
      </details>

      <details class="accordion">
        <summary>Experience &amp; Additional Conditions ${iconSvg('icon-chevron-right', 'icon icon--sm')}</summary>
        <div class="accordion__body">
          <p>${esc(job.experience_summary || 'Fresher eligible')}</p>
          ${job.additional_conditions ? `<p style="margin-top:6px;">${esc(job.additional_conditions)}</p>` : ''}
        </div>
      </details>

      <details class="accordion">
        <summary>Application Fees &amp; Selection Process ${iconSvg('icon-chevron-right', 'icon icon--sm')}</summary>
        <div class="accordion__body">
          <p><strong>Stages:</strong> ${(Array.isArray(selProc) && selProc.length > 0) ? selProc.map(esc).join(', ') : 'Refer to PDF'}</p>
          ${Object.keys(fees).length > 0 ? `<p style="margin-top:6px;"><strong>Fees:</strong> ${Object.entries(fees).map(([k, v]) => `${esc(k)} ₹${esc(v)}`).join(' · ')}</p>` : ''}
          ${categoryVacancyHtml}
        </div>
      </details>

      <details class="accordion">
        <summary>Important Dates ${iconSvg('icon-chevron-right', 'icon icon--sm')}</summary>
        <div class="accordion__body">
          <p>Opening: ${esc(formatDate(job.application_start_date))}</p>
          <p style="margin-top:4px;">Closing: ${esc(formatDate(job.application_end_date))} ${job.application_end_time ? '(' + esc(job.application_end_time) + ' IST)' : ''}</p>
        </div>
      </details>

      <details class="accordion">
        <summary>Official Notification &amp; Updates ${iconSvg('icon-chevron-right', 'icon icon--sm')}</summary>
        <div class="accordion__body">
          <p style="font-size:0.75rem;color:var(--text-secondary);">Source verified: ${esc(job.source_verified_at || 'Pending')}</p>
          ${job.official_source_url ? `<p style="margin-top:6px;"><a href="${esc(job.official_source_url)}" target="_blank" rel="noopener noreferrer">Official Website ${iconSvg('icon-external', 'icon icon--sm')}</a></p>` : ''}
          ${updates.map((u) => `<div style="margin-top:8px;padding-top:6px;border-top:1px solid var(--border);"><strong>${esc(u.update_type)}:</strong> ${esc(u.update_title)}</div>`).join('')}
          <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
            ${session.authenticated ? `<button type="button" id="detail-track-btn" class="btn btn--secondary btn--sm">Track Application</button>` : ''}
            <button type="button" id="report-issue-btn" class="btn btn--ghost btn--sm">Report Issue</button>
          </div>
        </div>
      </details>

      <div class="sticky-job-bar">
        ${job.notification_pdf_url
          ? `<a href="${esc(job.notification_pdf_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary" style="flex:1;">Official PDF</a>`
          : `<button type="button" disabled class="btn btn--secondary" style="flex:1;">No PDF</button>`}
        ${isClosed
          ? `<button type="button" disabled class="btn btn--secondary" style="flex:1.4;">Applications Closed</button>`
          : (job.application_url
              ? `<a href="${esc(job.application_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--primary" style="flex:1.4;">Apply Online ${iconSvg('icon-external', 'icon icon--sm')}</a>`
              : `<button type="button" disabled class="btn btn--primary" style="flex:1.4;">Apply Link Unavailable</button>`)}
      </div>
    `;

    document.getElementById('detail-save-btn')?.addEventListener('click', async () => {
      if (!session.authenticated) { window.location.href = '/login'; return; }
      try {
        await apiRequest('/api/saved', { method: 'POST', body: JSON.stringify({ job_id: job.job_id }) });
        showToast('Saved.', 'success');
      } catch (err) { showToast(err.message, 'error'); }
    });

    document.getElementById('detail-share-btn')?.addEventListener('click', async () => {
      try {
        if (navigator.share) await navigator.share({ title: job.job_title, url: window.location.href });
        else if (navigator.clipboard) {
          await navigator.clipboard.writeText(window.location.href);
          showToast('Link copied.', 'success');
        }
      } catch {}
    });

    document.getElementById('detail-track-btn')?.addEventListener('click', async () => {
      try {
        await apiRequest('/api/applications', { method: 'POST', body: JSON.stringify({ job_id: job.job_id, application_status: 'Planning to apply' }) });
        showToast('Added to tracker.', 'success');
      } catch (err) { showToast(err.message, 'error'); }
    });

    document.getElementById('report-issue-btn')?.addEventListener('click', () => openReportModal(job.job_id));
  } catch (err) {
    if (err.status === 404 || err.status === 503 || err.code === 'NOT_FOUND' || err.code === 'BACKEND_UNCONFIGURED') {
      container.innerHTML = renderEmptyState({
        title: 'Recruitment notification not found',
        description: 'This notification may have expired, been removed, or is not available yet.',
        actionHtml: '<a href="/jobs" class="btn btn--primary btn--sm">Browse All Jobs</a>',
      });
    } else {
      container.innerHTML = renderEmptyState({
        title: 'Unable to load job details',
        description: err.message || 'Please try again shortly.',
        actionHtml: '<a href="/jobs" class="btn btn--secondary btn--sm">Back to Jobs</a>',
      });
    }
  }
}

function renderEligibilitySection(eligibility, session) {
  if (!session.authenticated) {
    return `<p style="font-size:0.8125rem;color:var(--text-secondary);">Sign in to check eligibility for this post.</p>
      <a href="/login" class="btn btn--primary btn--sm" style="margin-top:8px;">Sign In</a>`;
  }
  if (!eligibility) {
    return `<p style="font-size:0.8125rem;color:var(--text-secondary);">Add date of birth and education to check eligibility.</p>
      <a href="/onboarding" class="btn btn--primary btn--sm" style="margin-top:8px;">Complete Profile</a>`;
  }
  if (eligibility.preview_only) {
    return `
      <div style="margin-bottom:8px;">${renderEligibilityBadge(eligibility.overall_status)}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--border);">
        <span style="font-size:0.8125rem;color:var(--text-secondary);">Upgrade to Premium (&#8377;49/yr) for rule-by-rule breakdown.</span>
        <a href="/pricing" class="btn btn--primary btn--sm">Upgrade for &#8377;49</a>
      </div>
    `;
  }
  return `
    <div style="margin-bottom:8px;">${renderEligibilityBadge(eligibility.overall_status)}</div>
    <div style="display:flex;flex-direction:column;gap:6px;">
      ${(eligibility.rule_results || []).map((r) => `
        <div style="padding:8px;background:#FFFFFF;border:1px solid var(--border);border-radius:6px;display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <div>
            <strong style="font-size:0.8125rem;color:var(--navy);">${esc(r.criterion)}</strong>
            <div style="font-size:0.75rem;color:var(--text-secondary);">${esc(r.reason)}</div>
          </div>
          <span class="badge ${r.status === 'PASSED' ? 'badge--success' : r.status === 'FAILED' ? 'badge--error' : 'badge--warning'}">${esc(r.status)}</span>
        </div>
      `).join('')}
    </div>
  `;
}

function bindSaveButtons(container, session, savedSet) {
  container.querySelectorAll('.save-job-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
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
        <h2 class="modal__title">Report Issue</h2>
        <button type="button" class="icon-btn" id="close-rpt" aria-label="Close">&times;</button>
      </div>
      <form id="report-form">
        <div class="form-group">
          <label class="form-label" for="rpt-type">Issue</label>
          <select id="rpt-type" class="form-control">
            <option value="INCORRECT_DATES">Incorrect Dates</option>
            <option value="INCORRECT_ELIGIBILITY">Incorrect Eligibility</option>
            <option value="BROKEN_LINK">Broken Official Link</option>
            <option value="OTHER">Other</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="rpt-desc">Details</label>
          <textarea id="rpt-desc" class="form-control" required placeholder="Specify clause or page number."></textarea>
        </div>
        <div class="modal__footer">
          <button type="button" class="btn btn--secondary" id="cancel-rpt">Cancel</button>
          <button type="submit" class="btn btn--primary">Submit</button>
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
      showToast('Report submitted.', 'success');
      backdrop.remove();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}
