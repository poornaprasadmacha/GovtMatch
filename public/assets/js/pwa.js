/**
 * GovtMatch - PWA Installation Prompt, Offline Status Bar & Clickable Job Card Router
 */

import { esc, showToast } from './utils.js';

const DISMISS_KEY = 'gm_pwa_dismissed_v1';
let deferredInstallPrompt = null;
let hasInteracted = false;

export function isStandaloneMode() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isIosSafari() {
  const ua = navigator.userAgent || '';
  const iOS = /iPhone|iPad|iPod/i.test(ua);
  const webkit = /WebKit/i.test(ua);
  const crios = /CriOS|FxiOS|EdgiOS/i.test(ua);
  return iOS && webkit && !crios;
}

export function canOfferInstall() {
  if (isStandaloneMode()) return false;
  return Boolean(deferredInstallPrompt || isIosSafari());
}

export async function triggerPwaInstall() {
  if (isStandaloneMode()) {
    showToast('GovtMatch is already installed.');
    return;
  }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
    if (choice.outcome === 'accepted') {
      deferredInstallPrompt = null;
      document.getElementById('pwa-install-banner')?.remove();
    }
    return;
  }
  if (isIosSafari()) {
    const existing = document.getElementById('pwa-ios-sheet');
    if (existing) existing.remove();
    const sheet = document.createElement('div');
    sheet.id = 'pwa-ios-sheet';
    sheet.className = 'filter-sheet-backdrop is-open';
    sheet.innerHTML = `
      <div class="filter-sheet" role="dialog" aria-modal="true" aria-label="Install GovtMatch on iPhone or iPad">
        <div class="filter-sheet__head">
          <strong style="font-size:0.9375rem;color:var(--navy);">Install GovtMatch</strong>
          <button type="button" class="icon-btn" id="close-ios-sheet" aria-label="Close">&times;</button>
        </div>
        <div class="filter-sheet__body">
          <ol style="padding-left:18px;font-size:0.875rem;display:flex;flex-direction:column;gap:8px;">
            <li>Tap <strong>Share</strong> in Safari.</li>
            <li>Select <strong>Add to Home Screen</strong>.</li>
            <li>Tap <strong>Add</strong>.</li>
          </ol>
        </div>
      </div>
    `;
    document.body.appendChild(sheet);
    document.getElementById('close-ios-sheet')?.addEventListener('click', () => sheet.remove());
    sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.remove(); });
    return;
  }
  showToast('Use your browser menu and choose Install App or Add to Home Screen.');
}

function maybeShowInstallBanner() {
  if (isStandaloneMode()) return;
  const headerInstallBtn = document.getElementById('header-install-btn');
  if (headerInstallBtn && canOfferInstall()) {
    headerInstallBtn.hidden = false;
    if (!headerInstallBtn.dataset.bound) {
      headerInstallBtn.dataset.bound = '1';
      headerInstallBtn.addEventListener('click', () => triggerPwaInstall());
    }
  }
  if (!hasInteracted) return;
  if (localStorage.getItem(DISMISS_KEY) === '1') return;
  if (document.getElementById('pwa-install-banner')) return;
  if (!deferredInstallPrompt && !isIosSafari()) return;

  const banner = document.createElement('aside');
  banner.id = 'pwa-install-banner';
  banner.className = 'pwa-install-banner';
  banner.setAttribute('aria-label', 'Install GovtMatch App');
  banner.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;min-width:0;">
      <img src="/assets/svg/favicon.svg" alt="" width="24" height="24" style="flex-shrink:0;">
      <strong style="font-size:0.8125rem;color:var(--navy);">Install GovtMatch</strong>
    </div>
    <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
      <button type="button" id="pwa-install-cta" class="btn btn--primary btn--sm" style="min-height:34px;padding:4px 12px;">Install</button>
      <button type="button" id="pwa-dismiss-cta" class="icon-btn" style="min-width:34px;min-height:34px;" aria-label="Dismiss">&times;</button>
    </div>
  `;
  const headerEl = document.getElementById('site-header');
  if (headerEl) headerEl.insertAdjacentElement('afterend', banner);
  else document.body.prepend(banner);
  document.getElementById('pwa-install-cta')?.addEventListener('click', () => triggerPwaInstall());
  document.getElementById('pwa-dismiss-cta')?.addEventListener('click', () => {
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch {}
    banner.remove();
  });
}

function syncOfflineBanner() {
  const existing = document.getElementById('gm-offline-banner');
  if (navigator.onLine) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const bar = document.createElement('div');
  bar.id = 'gm-offline-banner';
  bar.className = 'offline-banner';
  let cachedNote = '';
  try {
    const raw = localStorage.getItem('gm_home_jobs_v1') || localStorage.getItem('gm_jobs_listing_p1_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.ts) cachedNote = ` Cached data from ${new Date(parsed.ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}. Verify deadlines online.`;
    }
  } catch {}
  bar.innerHTML = `
    <span>Offline.${esc(cachedNote)}</span>
    <button type="button" id="offline-retry-btn" class="btn btn--ghost btn--sm" style="min-height:28px;padding:2px 8px;">Retry</button>
  `;
  document.body.prepend(bar);
  document.getElementById('offline-retry-btn')?.addEventListener('click', () => window.location.reload());
}

export function initPwa() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    maybeShowInstallBanner();
  });

  const markInteracted = () => {
    if (hasInteracted) return;
    hasInteracted = true;
    setTimeout(maybeShowInstallBanner, 1200);
  };
  window.addEventListener('scroll', markInteracted, { once: true, passive: true });
  window.addEventListener('pointerdown', markInteracted, { once: true, passive: true });

  window.addEventListener('offline', syncOfflineBanner);
  window.addEventListener('online', syncOfflineBanner);
  syncOfflineBanner();

  // Delegated click handler so tapping any compact job card opens its detail page smoothly
  document.addEventListener('click', (e) => {
    if (e.target.closest('button, a, input, select, summary')) return;
    const card = e.target.closest('.job-card[data-href]');
    if (!card) return;
    // On desktop /jobs master-detail split, preview pane listens; only navigate when not inside preview listing desktop
    const isDesktopListing = window.innerWidth > 1180 && document.getElementById('job-preview-pane');
    if (!isDesktopListing) {
      window.location.href = card.dataset.href;
    }
  });
}
