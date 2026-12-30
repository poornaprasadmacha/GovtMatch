/**
 * GovtMatch — Minimal Flat Loading Primitives
 * Strictly tied to real async/auth state. Zero artificial delays, zero tips, zero checklists.
 * Palette: #027F81 (Teal), #102A43 (Navy), #FFFFFF (White), #F1F5F9 / #E2E8F0 (Neutral).
 */

import { esc } from './utils.js?v=20261231a';

/**
 * Pattern 2: Simple Loading Page (Unknown content structure)
 * Use for initial cold start, auth/session hydration, and sign-in redirect.
 */
export function renderAppSplash({ ariaLabel = 'Loading GovtMatch' } = {}) {
  return `
    <div class="gm-splash" role="status" aria-live="polite" aria-label="${esc(ariaLabel)}">
      <div class="gm-splash__inner">
        <div class="brand-logo brand-logo--auth gm-splash__logo" aria-hidden="true">
          <span class="brand-logo__shield">
            <img src="/assets/images/shield.webp?v=20261217h" alt="" width="38" height="42" class="brand-logo__shield-img" decoding="async">
          </span>
          <span class="brand-logo__text">
            <span class="brand-logo__name"><span class="brand-logo__govt">Govt</span><span class="brand-logo__match">Match</span></span>
            <span class="brand-logo__sub">by <span class="brand-logo__ceeras">CEERAS</span></span>
          </span>
        </div>
        <div class="gm-progress-track" aria-hidden="true">
          <div class="gm-progress-track__bar"></div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Pattern 3: Inline Section / Button Spinner
 * Lightweight #027F81 SVG spinner for section refreshes, filters, modals, or save buttons.
 */
export function renderSpinner({ size = 16, ariaLabel = 'Loading' } = {}) {
  const px = Math.max(12, Math.min(40, Number(size) || 16));
  return `<span class="gm-spinner" role="status" aria-live="polite" aria-label="${esc(ariaLabel)}"><svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9.5" stroke="#E2E8F0" stroke-width="2.5"/><path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="#027F81" stroke-width="2.5" stroke-linecap="round"/></svg></span>`;
}

/**
 * Pattern 1: Flat Skeleton Screens (Known content structure)
 * No shadows, no gradients, no extra text, zero artificial delays.
 */
export function renderJobFeedSkeleton({ count = 5, ariaLabel = 'Loading notifications' } = {}) {
  const rows = Array.from({ length: Math.max(1, Math.min(12, Number(count) || 5)) }).map(() => `
    <div class="gm-skel-row" aria-hidden="true">
      <div class="gm-skel gm-skel--logo"></div>
      <div class="gm-skel-row__body">
        <div class="gm-skel gm-skel--meta"></div>
        <div class="gm-skel gm-skel--title"></div>
        <div class="gm-skel gm-skel--sub"></div>
      </div>
      <div class="gm-skel-row__side">
        <div class="gm-skel gm-skel--date"></div>
        <div class="gm-skel gm-skel--pill"></div>
      </div>
    </div>
  `).join('');

  return `<div class="gm-skel-list" role="status" aria-live="polite" aria-busy="true" aria-label="${esc(ariaLabel)}">${rows}</div>`;
}

export function renderDashboardSkeleton() {
  return `
    <div class="gm-skel-dash" role="status" aria-live="polite" aria-busy="true" aria-label="Loading dashboard">
      <div class="gm-skel-card" aria-hidden="true">
        <div class="gm-skel gm-skel--heading"></div>
        <div class="gm-skel gm-skel--sub"></div>
      </div>
      <div class="gm-skel-kpis" aria-hidden="true">
        ${Array.from({ length: 4 }).map(() => `
          <div class="gm-skel-kpi">
            <div class="gm-skel gm-skel--meta"></div>
            <div class="gm-skel gm-skel--kpi-num"></div>
          </div>
        `).join('')}
      </div>
      <div class="gm-skel-dash__grid" aria-hidden="true">
        ${renderJobFeedSkeleton({ count: 3, ariaLabel: 'Loading recommended jobs' }).replace('role="status" aria-live="polite" aria-busy="true"', '')}
        <div class="gm-skel-card">
          <div class="gm-skel gm-skel--meta"></div>
          <div class="gm-skel gm-skel--line"></div>
          <div class="gm-skel gm-skel--line gm-skel--short"></div>
          <div class="gm-skel gm-skel--line"></div>
        </div>
      </div>
    </div>
  `;
}

export function renderProfileSkeleton() {
  return `
    <div class="gm-skel-profile" role="status" aria-live="polite" aria-busy="true" aria-label="Loading profile">
      <div class="gm-skel-row" aria-hidden="true">
        <div class="gm-skel gm-skel--avatar"></div>
        <div class="gm-skel-row__body">
          <div class="gm-skel gm-skel--heading"></div>
          <div class="gm-skel gm-skel--meta"></div>
        </div>
      </div>
      <div class="gm-skel-card" aria-hidden="true">
        <div class="gm-skel gm-skel--line"></div>
        <div class="gm-skel gm-skel--line gm-skel--short"></div>
      </div>
      <div class="gm-skel-card" aria-hidden="true">
        <div class="gm-skel gm-skel--line"></div>
        <div class="gm-skel gm-skel--line"></div>
        <div class="gm-skel gm-skel--line gm-skel--short"></div>
      </div>
    </div>
  `;
}

export function renderOrgPageSkeleton({ count = 5 } = {}) {
  return renderJobFeedSkeleton({ count, ariaLabel: 'Loading organization notifications' });
}
