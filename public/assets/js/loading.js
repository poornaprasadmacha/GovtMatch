/**
 * GovtMatch — Reusable Flat Loading System
 * Pure CSS + thin-stroke SVG icons. Zero shadows, zero gradients, zero emojis.
 */

import { esc } from './utils.js?v=20261231a';
import {
  SPLASH_TAGLINE,
  AUTH_STATUS_RETURNING,
  AUTH_STATUS_FIRST_TIME,
  AUTH_TRUST_FOOTER,
  ELIGIBILITY_STEPS,
  ELIGIBILITY_TRUST_NOTES,
  ASPIRANT_TIPS,
  orgFetchingLabel,
} from './loadingMessages.js?v=20261231b';

const CHECK_SVG = `<svg class="gm-step__check" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
  <path d="M3.2 8.4L6.4 11.6L12.8 4.8" stroke="#027F81" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const INFO_SVG = `<svg class="gm-tip__icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
  <circle cx="8" cy="8" r="6.5" stroke="#027F81" stroke-width="1.4"/>
  <path d="M8 7.2V11" stroke="#027F81" stroke-width="1.4" stroke-linecap="round"/>
  <circle cx="8" cy="4.9" r="0.8" fill="#027F81"/>
</svg>`;

/**
 * 1. Minimal Brand Splash (AppSplashLoader)
 * Pure white flat layout for cold start & post-auth redirect. Zero artificial delay.
 */
export function renderAppSplash({ message = '', returning = null, trustFooter = '' } = {}) {
  const statusLine = message || (returning === true
    ? AUTH_STATUS_RETURNING
    : returning === false
      ? AUTH_STATUS_FIRST_TIME
      : SPLASH_TAGLINE);
  const footerLine = trustFooter || (returning !== null ? AUTH_TRUST_FOOTER : '');
  return `
    <div class="gm-splash" role="status" aria-live="polite" aria-label="Loading GovtMatch">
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
        <p class="gm-splash__status">${esc(statusLine)}</p>
        ${footerLine ? `<p class="gm-splash__trust">${esc(footerLine)}</p>` : ''}
      </div>
    </div>
  `;
}

/**
 * 2. Flat Job Feed Skeleton (JobFeedSkeleton)
 * Matches horizontal editorial job rows with zero artificial delays.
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

/**
 * Flat Dashboard Skeleton (Hero + 4 KPI cells + Feed + Aside)
 */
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

/**
 * Flat Calendar Skeleton (CalendarSkeleton)
 */
export function renderCalendarSkeleton() {
  const days = Array.from({ length: 35 }).map(() => '<div class="gm-skel gm-skel--day"></div>').join('');
  return `
    <div class="gm-skel-cal" role="status" aria-live="polite" aria-busy="true" aria-label="Loading calendar">
      <div class="gm-skel-cal__stats" aria-hidden="true">
        ${Array.from({ length: 3 }).map(() => '<div class="gm-skel gm-skel--stat-box"></div>').join('')}
      </div>
      <div class="gm-skel-cal__grid" aria-hidden="true">
        <div class="gm-skel-card">
          <div class="gm-skel gm-skel--meta"></div>
          <div class="gm-skel-cal__days">${days}</div>
        </div>
        <div class="gm-skel-list">
          ${Array.from({ length: 3 }).map(() => `
            <div class="gm-skel-row gm-skel-row--agenda">
              <div class="gm-skel gm-skel--logo"></div>
              <div class="gm-skel-row__body">
                <div class="gm-skel gm-skel--meta"></div>
                <div class="gm-skel gm-skel--title"></div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

/**
 * Flat Profile Skeleton
 */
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

/**
 * 3. Flat Organization Page Skeleton (OrgPageSkeleton)
 */
export function renderOrgPageSkeleton({ orgName = '', count = 5 } = {}) {
  const label = orgFetchingLabel(orgName);
  return `
    <div class="gm-skel-org" role="status" aria-live="polite" aria-busy="true">
      <p class="gm-inline-status">${esc(label)}</p>
      <div class="gm-skel-list" aria-hidden="true">
        ${Array.from({ length: Math.max(1, Math.min(10, Number(count) || 5)) }).map(() => `
          <div class="gm-skel-row">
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
        `).join('')}
      </div>
    </div>
  `;
}

/**
 * 4. Optional Rotating Aspirant Tips (LoadingTipBanner)
 * Appears ONLY if a network request lasts longer than delayMs (default 2000ms).
 * Holds each tip for at least holdMs (default 3500ms).
 * Returns a cleanup function to cancel timers and remove the banner.
 */
export function mountLoadingTipBanner(container, { delayMs = 2000, holdMs = 3500 } = {}) {
  if (!container) return () => {};
  let tipIndex = Math.floor(Math.random() * ASPIRANT_TIPS.length);
  let rotateTimer = null;
  let bannerEl = null;
  let stopped = false;

  const showTimer = setTimeout(() => {
    if (stopped || !container.isConnected) return;
    bannerEl = document.createElement('div');
    bannerEl.className = 'gm-tip';
    bannerEl.setAttribute('role', 'status');
    bannerEl.setAttribute('aria-live', 'polite');
    bannerEl.innerHTML = `${INFO_SVG}<span class="gm-tip__text">${esc(ASPIRANT_TIPS[tipIndex])}</span>`;
    container.appendChild(bannerEl);

    rotateTimer = setInterval(() => {
      if (stopped || !bannerEl?.isConnected) return;
      tipIndex = (tipIndex + 1) % ASPIRANT_TIPS.length;
      const textEl = bannerEl.querySelector('.gm-tip__text');
      if (textEl) textEl.textContent = ASPIRANT_TIPS[tipIndex];
    }, Math.max(3000, holdMs));
  }, Math.max(0, delayMs));

  return () => {
    stopped = true;
    clearTimeout(showTimer);
    if (rotateTimer) clearInterval(rotateTimer);
    if (bannerEl?.isConnected) bannerEl.remove();
  };
}

/**
 * 5. Eligibility Matching Step Loader (EligibilityMatchLoader)
 * Operational transparency ("Labor Illusion") step loader for onboarding save & match calculation.
 * Syncs with real API promise, enforces readable min duration (~2.8s), handles errors with Retry.
 */
export async function runEligibilityMatchLoader({
  container,
  run,
  minDurationMs = 2800,
  title = 'Matching your eligibility profile',
} = {}) {
  if (!container) return run();

  const trustIndex = Math.floor(Math.random() * ELIGIBILITY_TRUST_NOTES.length);
  const steps = ELIGIBILITY_STEPS;
  const stepMs = Math.max(600, Math.floor(minDurationMs / steps.length));

  const overlay = document.createElement('div');
  overlay.className = 'gm-match-loader';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.innerHTML = `
    <div class="gm-match-loader__card">
      <div class="gm-match-loader__head">
        <span class="gm-match-loader__brand" aria-hidden="true">Govt<span>Match</span></span>
        <h2 class="gm-match-loader__title">${esc(title)}</h2>
      </div>
      <div class="gm-match-bar" aria-hidden="true">
        <div class="gm-match-bar__fill" style="width:12%;"></div>
      </div>
      <ol class="gm-match-steps">
        ${steps.map((label, i) => `
          <li class="gm-match-step ${i === 0 ? 'is-active' : 'is-pending'}" data-step-idx="${i}">
            <span class="gm-match-step__icon" aria-hidden="true">
              <span class="gm-step__dot"></span>
            </span>
            <span class="gm-match-step__label">${esc(label)}</span>
          </li>
        `).join('')}
      </ol>
      <p class="gm-match-loader__trust">${esc(ELIGIBILITY_TRUST_NOTES[trustIndex])}</p>
      <div class="gm-match-loader__error" hidden></div>
    </div>
  `;

  document.body.appendChild(overlay);
  const barFill = overlay.querySelector('.gm-match-bar__fill');
  const trustEl = overlay.querySelector('.gm-match-loader__trust');
  const errorBox = overlay.querySelector('.gm-match-loader__error');
  const stepEls = Array.from(overlay.querySelectorAll('.gm-match-step'));

  const setStepState = (activeIdx, markAllDone = false) => {
    stepEls.forEach((el, idx) => {
      const icon = el.querySelector('.gm-match-step__icon');
      if (markAllDone || idx < activeIdx) {
        el.className = 'gm-match-step is-completed';
        if (icon) icon.innerHTML = CHECK_SVG;
      } else if (idx === activeIdx) {
        el.className = 'gm-match-step is-active';
        if (icon) icon.innerHTML = '<span class="gm-step__dot gm-step__dot--active"></span>';
      } else {
        el.className = 'gm-match-step is-pending';
        if (icon) icon.innerHTML = '<span class="gm-step__dot"></span>';
      }
    });
    if (barFill) {
      const pct = markAllDone ? 100 : Math.min(92, Math.round(((activeIdx + 1) / steps.length) * 90));
      barFill.style.width = `${pct}%`;
    }
  };

  let currentNote = trustIndex;
  const noteTimer = setInterval(() => {
    currentNote = (currentNote + 1) % ELIGIBILITY_TRUST_NOTES.length;
    if (trustEl) trustEl.textContent = ELIGIBILITY_TRUST_NOTES[currentNote];
  }, 2600);

  let stepIdx = 0;
  const stepTimer = setInterval(() => {
    if (stepIdx < steps.length - 1) {
      stepIdx += 1;
      setStepState(stepIdx);
    }
  }, stepMs);

  const startedAt = Date.now();
  try {
    const result = await run();
    const elapsed = Date.now() - startedAt;
    if (elapsed < minDurationMs) {
      await new Promise((resolve) => setTimeout(resolve, minDurationMs - elapsed));
    }
    clearInterval(stepTimer);
    clearInterval(noteTimer);
    setStepState(steps.length, true);
    await new Promise((resolve) => setTimeout(resolve, 260));
    overlay.remove();
    return result;
  } catch (err) {
    clearInterval(stepTimer);
    clearInterval(noteTimer);
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.innerHTML = `
        <p class="gm-match-loader__err-msg">${esc(err?.message || 'Could not save your profile right now. Please try again.')}</p>
        <div class="gm-match-loader__err-actions">
          <button type="button" class="btn btn--secondary btn--sm" data-action="close">Back to form</button>
          <button type="button" class="btn btn--primary btn--sm" data-action="retry">Retry</button>
        </div>
      `;
      const decision = await new Promise((resolve) => {
        errorBox.querySelector('[data-action="close"]')?.addEventListener('click', () => resolve('close'));
        errorBox.querySelector('[data-action="retry"]')?.addEventListener('click', () => resolve('retry'));
      });
      overlay.remove();
      if (decision === 'retry') {
        return runEligibilityMatchLoader({ container, run, minDurationMs, title });
      }
    } else {
      overlay.remove();
    }
    throw err;
  }
}
