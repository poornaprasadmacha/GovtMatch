/**
 * GovtMatch - Public Homepage Controller
 */

import { getConfig, fetchSwrJson } from './api.js?v=20261231a';
import { getSessionState, getCachedUserHint } from './auth.js?v=20261231a';
import { mountPublicShell, renderJobsTable, renderEmptyState } from './components.js?v=20261231d';
import { esc } from './utils.js?v=20261231a';

export async function initHomepage(sessionState = getSessionState()) {
  mountPublicShell({ activePath: '/', user: getCachedUserHint() });

  const searchForm = document.getElementById('hero-search-form');
  if (searchForm) {
    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = document.getElementById('hero-search-input')?.value?.trim() || '';
      window.location.href = `/jobs${q ? '?q=' + encodeURIComponent(q) : ''}`;
    });
  }

  const latestEl = document.getElementById('home-latest-jobs');
  const closingEl = document.getElementById('home-closing-jobs');
  const closingSection = document.getElementById('home-closing-section');
  const renderHomeJobs = (payload) => {
    if (!latestEl) return;
    const items = payload?.data?.items || [];
    if (items.length === 0) {
      latestEl.innerHTML = renderEmptyState({
        title: 'No recruitment notifications published yet',
        description: 'Published government recruitment notifications will appear here once added by administrators.',
      });
    } else {
      latestEl.classList.remove('grid-2');
      latestEl.innerHTML = renderJobsTable(items.slice(0, 5), { showSave: false, ariaLabel: 'Latest government jobs' });
    }
    if (closingEl) {
      const closingItems = items.filter((j) => j.computed_application_status === 'CLOSING_SOON').slice(0, 4);
      if (closingItems.length > 0) {
        if (closingSection) closingSection.hidden = false;
        closingEl.classList.remove('grid-2');
        closingEl.innerHTML = renderJobsTable(closingItems, { showSave: false, ariaLabel: 'Jobs closing soon' });
      } else {
        if (closingSection) closingSection.hidden = true;
        closingEl.innerHTML = '';
      }
    }
  };

  // Fire all initial network calls in parallel (with 0ms SWR localStorage replay on repeat visits)
  const [cfgSettled, sessSettled, jobsSettled] = await Promise.allSettled([
    getConfig({ includeStats: true }),
    sessionState,
    fetchSwrJson('/api/jobs?limit=12&sort=latest', {
      cacheKey: 'gm_home_jobs_v2',
      maxAgeMs: 10 * 60 * 1000,
      onData: renderHomeJobs,
    }),
  ]);

  const config = cfgSettled.status === 'fulfilled' ? cfgSettled.value : { stats: null };
  const session = sessSettled.status === 'fulfilled' ? sessSettled.value : { user: null };
  mountPublicShell({ activePath: '/', user: session.user });

  // Populate real database-derived stats
  const statsContainer = document.getElementById('home-stats-grid');
  if (statsContainer) {
    const s = config.stats || { published_jobs: 0, closing_soon: 0, central_jobs: 0, psu_jobs: 0, state_jobs: 0, updates_count: 0 };
    statsContainer.className = 'stats-strip';
    statsContainer.innerHTML = `
      <div class="stats-strip__cell"><div class="stats-strip__label"><span class="stats-label--desktop">Published Jobs</span><span class="stats-label--mobile">Active Jobs</span></div><div class="stats-strip__value">${esc(s.published_jobs)}</div><div class="stats-strip__sub">Active official notifications</div></div>
      <div class="stats-strip__cell"><div class="stats-strip__label"><span class="stats-label--desktop">Closing Within 7 Days</span><span class="stats-label--mobile">Closing Soon</span></div><div class="stats-strip__value">${esc(s.closing_soon)}</div><div class="stats-strip__sub">Verify deadlines in official PDFs</div></div>
      <div class="stats-strip__cell"><div class="stats-strip__label"><span class="stats-label--desktop">Central &amp; PSU Posts</span><span class="stats-label--mobile">Central &amp; PSU</span></div><div class="stats-strip__value">${esc((s.central_jobs || 0) + (s.psu_jobs || 0))}</div><div class="stats-strip__sub">All-India opportunities</div></div>
      <div class="stats-strip__cell"><div class="stats-strip__label"><span class="stats-label--desktop">State &amp; Updates</span><span class="stats-label--mobile">State Jobs</span></div><div class="stats-strip__value">${esc(s.state_jobs || 0)}</div><div class="stats-strip__sub">${esc(s.updates_count || 0)} recruitment updates</div></div>
    `;
  }

  if (latestEl && jobsSettled.status === 'rejected') {
    const err = jobsSettled.reason;
    if (err?.code === 'BACKEND_UNCONFIGURED') {
      latestEl.innerHTML = renderEmptyState({
        title: 'No recruitment notifications published yet',
        description: 'Published Central, State, and PSU notifications will appear here once added.',
      });
      if (closingSection) closingSection.hidden = true;
      if (closingEl) closingEl.innerHTML = '';
    } else if (!latestEl.querySelector('.jobs-table__row, .job-card')) {
      latestEl.innerHTML = `<div class="alert alert--warning">${esc(err?.message || 'Unable to load jobs.')}</div>`;
    }
  }
}
