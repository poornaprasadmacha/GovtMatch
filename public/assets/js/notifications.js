/**
 * GovtMatch - Public & User Recruitment Updates Feed
 */

import { getConfig, fetchSwrJson } from './api.js?v=20261230b';
import { getSessionState, getCachedUserHint } from './auth.js?v=20261230b';
import { mountPublicShell, mountUserShell, renderEmptyState } from './components.js?v=20261230b';
import { esc, formatDate } from './utils.js?v=20261230b';

export async function initUpdatesPage() {
  const appShell = document.querySelector('.app-shell');
  const cachedUser = getCachedUserHint();
  if (appShell) appShell.classList.toggle('is-guest-shell', !cachedUser);
  mountPublicShell({ activePath: '/updates', user: cachedUser });
  const [config, session] = await Promise.all([
    getConfig().catch(() => ({})),
    getSessionState(),
  ]);
  const headerEl = document.getElementById('site-header');
  if (appShell) appShell.classList.toggle('is-guest-shell', !session.authenticated);
  if (session.authenticated) {
    mountPublicShell({ activePath: '/updates', user: session.user });
    if (headerEl) headerEl.hidden = true;
    mountUserShell({ activePage: 'updates', user: session.user, demoMode: config.demo_mode });
  } else {
    if (headerEl) headerEl.hidden = false;
    mountPublicShell({ activePath: '/updates', user: null, demoMode: config.demo_mode });
  }

  const root = document.getElementById('updates-root');
  const renderUpdates = (res) => {
    const list = res.data || [];
    if (list.length === 0) {
      root.innerHTML = renderEmptyState({
        title: 'No recruitment updates published',
        description: 'Official exam schedules, admit card releases, corrigendums, and results will appear here.',
      });
      return;
    }
    root.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${list.map((u) => `
          <article class="card card--compact">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
              <span class="badge badge--teal">${esc(u.update_type)}</span>
              <span style="font-size:0.75rem;color:var(--text-secondary);">Effective: ${esc(formatDate(u.effective_date))}</span>
            </div>
            <h2 style="font-size:1rem;color:var(--navy);">${esc(u.update_title)}</h2>
            <p style="font-size:0.875rem;color:var(--text-secondary);margin-top:4px;">${esc(u.description)}</p>
            <div style="margin-top:10px;display:flex;gap:10px;">
              ${u.job_id ? `<a href="/job?id=${encodeURIComponent(u.job_id)}" class="btn btn--secondary btn--sm">View Job Post</a>` : ''}
              ${u.official_url ? `<a href="${esc(u.official_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--ghost btn--sm">Official Link</a>` : ''}
            </div>
          </article>
        `).join('')}
      </div>
    `;
  };
  try {
    await fetchSwrJson('/api/jobs/updates', { cacheKey: 'gm_public_updates_v1', maxAgeMs: 10 * 60 * 1000, onData: renderUpdates });
  } catch (err) {
    if (err.code === 'BACKEND_UNCONFIGURED' || err.status === 503) {
      root.innerHTML = renderEmptyState({
        title: 'No recruitment updates published',
        description: 'Official exam schedules, admit card releases, corrigendums, and results will appear here.',
        actionHtml: '<a href="/jobs" class="btn btn--secondary btn--sm">Browse Jobs</a>',
      });
    } else {
      root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    }
  }
}
