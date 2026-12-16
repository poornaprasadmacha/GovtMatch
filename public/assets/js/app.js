/**
 * GovtMatch - Public Homepage Controller
 */

import { getConfig, fetchSwrJson } from './api.js';
import { getSessionState, getCachedUserHint } from './auth.js';
import { mountPublicShell, renderJobCard, renderEmptyState } from './components.js';
import { esc } from './utils.js';

export async function initHomepage() {
  mountPublicShell({ activePath: '/', user: getCachedUserHint() });

  const searchForm = document.getElementById('hero-search-form');
  const searchInput = document.getElementById('hero-search-input');
  if (searchForm) {
    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = searchInput?.value?.trim() || '';
      window.location.href = `/jobs${q ? '?q=' + encodeURIComponent(q) : ''}`;
    });
  }

  const stateSelect = document.getElementById('home-state-select');
  if (stateSelect) {
    stateSelect.addEventListener('change', () => {
      const val = stateSelect.value;
      if (val) {
        window.location.href = `/jobs?state=${encodeURIComponent(val)}`;
      }
    });
  }

  const latestEl = document.getElementById('home-latest-jobs');
  const closingSection = document.getElementById('home-closing-section');
  const closingEl = document.getElementById('home-closing-jobs');
  const statsSection = document.getElementById('home-stats-section');
  const statsContainer = document.getElementById('home-stats-grid');
  const suggestionsList = document.getElementById('hero-search-suggestions');

  const updateSuggestions = (masters, items) => {
    if (!suggestionsList) return;
    const seen = new Set();
    const values = [];
    const pushVal = (v) => {
      const clean = String(v || '').trim();
      if (!clean || seen.has(clean.toLowerCase())) return;
      seen.add(clean.toLowerCase());
      values.push(clean);
    };

    if (Array.isArray(items)) {
      items.forEach((j) => {
        pushVal(j.organisation_name);
        pushVal(j.job_title);
      });
    }
    if (masters) {
      (masters.degree_names || []).forEach((d) => pushVal(d.label || d.code));
      (masters.qualification_types || []).forEach((q) => pushVal(q.label || q.code));
    }
    if (values.length > 0) {
      suggestionsList.innerHTML = values.slice(0, 24).map((v) => `<option value="${esc(v)}"></option>`).join('');
    }
  };

  const renderHomeJobs = (payload) => {
    if (!latestEl) return;
    const items = payload?.data?.items || [];
    if (items.length === 0) {
      latestEl.innerHTML = renderEmptyState({
        title: 'No jobs available yet.',
        description: 'New recruitment notifications will appear here.',
      });
    } else {
      latestEl.innerHTML = items.slice(0, 6).map((j) => renderJobCard(j, { showSave: false })).join('');
    }

    if (closingSection && closingEl) {
      const closingItems = items.filter((j) => j.computed_application_status === 'CLOSING_SOON').slice(0, 6);
      if (closingItems.length > 0) {
        closingEl.innerHTML = closingItems.map((j) => renderJobCard(j, { showSave: false })).join('');
        closingSection.hidden = false;
      } else {
        closingEl.innerHTML = '';
        closingSection.hidden = true;
      }
    }
  };

  const renderHomeUnavailable = () => {
    if (!latestEl) return;
    latestEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state__title">Unable to load jobs.</div>
        <div class="empty-state__desc">Please try again.</div>
        <div style="margin-top:12px;">
          <button type="button" class="btn btn--primary btn--sm" id="retry-home-jobs-btn">Retry</button>
        </div>
      </div>
    `;
    const retryBtn = document.getElementById('retry-home-jobs-btn');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => loadHomepageData(true));
    }
    if (closingSection) closingSection.hidden = true;
  };

  const populateStateOptions = (locations) => {
    if (!stateSelect || !Array.isArray(locations) || locations.length === 0) return;
    const names = locations.map((loc) => (typeof loc === 'string' ? loc : (loc.name || loc.label || loc.code))).filter(Boolean);
    const sorted = [...names].sort((a, b) => a.localeCompare(b));
    stateSelect.innerHTML = '<option value="">Select state or union territory</option>'
      + sorted.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
  };

  const renderStats = (stats) => {
    if (!statsSection || !statsContainer) return;
    if (!stats || Number(stats.published_jobs || 0) <= 0) {
      statsSection.hidden = true;
      return;
    }
    statsSection.hidden = false;
    statsContainer.className = 'stats-strip';
    statsContainer.innerHTML = `
      <a href="/jobs" class="stats-strip__cell"><div class="stats-strip__label">Active Jobs</div><div class="stats-strip__value">${esc(stats.published_jobs)}</div></a>
      <a href="/jobs?status=CLOSING_SOON" class="stats-strip__cell"><div class="stats-strip__label">Closing Soon</div><div class="stats-strip__value">${esc(stats.closing_soon || 0)}</div></a>
      <a href="/jobs?scope=CENTRAL" class="stats-strip__cell"><div class="stats-strip__label">Central &amp; PSU</div><div class="stats-strip__value">${esc((stats.central_jobs || 0) + (stats.psu_jobs || 0))}</div></a>
      <a href="/jobs?scope=STATE" class="stats-strip__cell"><div class="stats-strip__label">State Jobs</div><div class="stats-strip__value">${esc(stats.state_jobs || 0)}</div></a>
    `;
  };

  const loadHomepageData = async (isRetry = false) => {
    if (isRetry && latestEl) {
      latestEl.innerHTML = '<div class="skeleton" style="height:108px"></div><div class="skeleton" style="height:108px"></div>';
    }

    const [cfgSettled, sessSettled, jobsSettled] = await Promise.allSettled([
      getConfig(),
      getSessionState(),
      fetchSwrJson('/api/jobs?limit=12&sort=latest', {
        cacheKey: 'gm_home_jobs_v1',
        maxAgeMs: isRetry ? 0 : 10 * 60 * 1000,
        onData: renderHomeJobs,
      }),
    ]);

    const config = cfgSettled.status === 'fulfilled' ? cfgSettled.value : { stats: null, masters: null };
    const session = sessSettled.status === 'fulfilled' ? sessSettled.value : { user: null };
    mountPublicShell({ activePath: '/', user: session.user });

    renderStats(config.stats);
    populateStateOptions(config.masters?.locations);

    const jobItems = jobsSettled.status === 'fulfilled' ? (jobsSettled.value?.data?.items || []) : [];
    updateSuggestions(config.masters, jobItems);

    if (jobsSettled.status === 'rejected' && !latestEl?.querySelector('.job-card')) {
      renderHomeUnavailable();
    }
  };

  await loadHomepageData(false);
}
