/**
 * GovtMatch by CEERAS - Public Homepage Controller
 */

import { getConfig, fetchSwrJson } from './api.js';
import { getSessionState, getCachedUserHint } from './auth.js';
import { mountPublicShell, renderJobCard, renderEmptyState } from './components.js';
import { esc } from './utils.js';

export async function initHomepage() {
  mountPublicShell({ activePath: '/', user: getCachedUserHint() });

  const searchForm = document.getElementById('hero-search-form');
  if (searchForm) {
    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = document.getElementById('hero-search-input')?.value?.trim() || '';
      window.location.href = `/jobs${q ? '?q=' + encodeURIComponent(q) : ''}`;
    });
  }

  // Interactive Hero Rule Engine Simulator (runs synchronously, zero network wait)
  const simScenarios = {
    btech: {
      badgeClass: 'badge badge--success',
      badgeText: 'ELIGIBLE',
      rows: [
        ['Age on Cut-off Date', '24y 3m 11d within permitted 21–30y range', 'badge--success', 'Passed'],
        ['Educational Pathway & Branch', 'B.Tech CSE matched rule pathway (60%+ verified)', 'badge--success', 'Passed'],
        ['Experience Requirement', 'Fresher eligible (overlapping intervals merged)', 'badge--teal', 'Fresher OK'],
        ['Domicile & Category Rules', 'Central vs State reservation evaluated separately', 'badge--success', 'Passed'],
      ],
    },
    diploma: {
      badgeClass: 'badge badge--success',
      badgeText: 'ELIGIBLE',
      rows: [
        ['Age on Cut-off Date', '27y 0m 0d within base 18–27y inclusive limit', 'badge--success', 'Passed'],
        ['Educational Pathway & Branch', 'Polytechnic Diploma evaluated independently of degree', 'badge--success', 'Passed'],
        ['Experience Requirement', '14 months post-qualification experience verified', 'badge--success', 'Passed'],
        ['Higher Degree Rule', 'Lower qualification retained without substitution errors', 'badge--teal', 'Exact Match'],
      ],
    },
    cgpa: {
      badgeClass: 'badge badge--warning',
      badgeText: 'NEEDS VERIFICATION',
      rows: [
        ['Age on Cut-off Date', '25y 8m 4d within permitted limit', 'badge--success', 'Passed'],
        ['Marks / CGPA Check', 'CGPA 7.6/10 provided without official % conversion', 'badge--warning', 'Verify'],
        ['Experience Requirement', 'Fresher eligible (no prior experience required)', 'badge--teal', 'Fresher OK'],
        ['Audit Guarantee', 'Never guesses conversion; prompts university rule check', 'badge--info', 'Transparent'],
      ],
    },
  };

  const simTabs = document.querySelectorAll('.sim-tab');
  const simRowsEl = document.getElementById('sim-rows');
  const simBadgeEl = document.getElementById('sim-overall-badge');
  simTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const data = simScenarios[tab.dataset.sim];
      if (!data || !simRowsEl) return;
      simTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
      if (simBadgeEl) {
        simBadgeEl.className = data.badgeClass;
        simBadgeEl.textContent = data.badgeText;
      }
      simRowsEl.innerHTML = data.rows.map(([title, sub, bCls, bTxt]) => `
        <div class="hero-preview__row">
          <div>
            <strong style="font-size:0.875rem;color:var(--navy);">${esc(title)}</strong>
            <div style="font-size:0.75rem;color:var(--text-secondary);">${esc(sub)}</div>
          </div>
          <span class="badge ${esc(bCls)}">${esc(bTxt)}</span>
        </div>
      `).join('');
    });
  });

  const latestEl = document.getElementById('home-latest-jobs');
  const closingEl = document.getElementById('home-closing-jobs');
  const renderHomeJobs = (payload) => {
    if (!latestEl) return;
    const items = payload?.data?.items || [];
    if (items.length === 0) {
      latestEl.innerHTML = renderEmptyState({
        title: 'No recruitment notifications published yet',
        description: 'Published government recruitment notifications will appear here once added by administrators.',
      });
    } else {
      latestEl.innerHTML = items.slice(0, 4).map((j) => renderJobCard(j, { showSave: false })).join('');
    }
    if (closingEl) {
      const closingItems = items.filter((j) => j.computed_application_status === 'CLOSING_SOON').slice(0, 4);
      closingEl.innerHTML = closingItems.length > 0
        ? closingItems.map((j) => renderJobCard(j, { showSave: false })).join('')
        : '<div class="card card--compact"><p style="color:var(--text-secondary);">No published jobs are closing within the next seven days.</p></div>';
    }
  };

  // Fire all initial network calls in parallel (with 0ms SWR localStorage replay on repeat visits)
  const [cfgSettled, sessSettled, jobsSettled] = await Promise.allSettled([
    getConfig(),
    getSessionState(),
    fetchSwrJson('/api/jobs?limit=12&sort=latest', {
      cacheKey: 'gm_home_jobs_v1',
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
      <div class="stats-strip__cell"><div class="stats-strip__label">Published Jobs</div><div class="stats-strip__value">${esc(s.published_jobs)}</div><div class="stats-strip__sub">Active official notifications</div></div>
      <div class="stats-strip__cell"><div class="stats-strip__label">Closing Within 7 Days</div><div class="stats-strip__value">${esc(s.closing_soon)}</div><div class="stats-strip__sub">Verify deadlines in official PDFs</div></div>
      <div class="stats-strip__cell"><div class="stats-strip__label">Central &amp; PSU Posts</div><div class="stats-strip__value">${esc((s.central_jobs || 0) + (s.psu_jobs || 0))}</div><div class="stats-strip__sub">All-India opportunities</div></div>
      <div class="stats-strip__cell"><div class="stats-strip__label">State &amp; Updates</div><div class="stats-strip__value">${esc(s.state_jobs || 0)}</div><div class="stats-strip__sub">${esc(s.updates_count || 0)} recruitment updates</div></div>
    `;
  }

  if (latestEl && jobsSettled.status === 'rejected') {
    const err = jobsSettled.reason;
    if (err?.code === 'BACKEND_UNCONFIGURED') {
      latestEl.innerHTML = renderEmptyState({
        title: 'Ready for Live Recruitment Data',
        description: 'Configure your Google Sheets Apps Script backend in environment secrets to publish and display live government job notifications.',
      });
      if (closingEl) closingEl.innerHTML = '';
    } else if (!latestEl.querySelector('.job-card')) {
      latestEl.innerHTML = `<div class="alert alert--warning">${esc(err?.message || 'Unable to load jobs.')}</div>`;
    }
  }
}
