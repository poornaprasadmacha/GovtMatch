/**
 * GovtMatch - CSP-Compliant External Module Bootstrapper
 * Replaces all inline <script type="module"> blocks so strict script-src 'self' is preserved.
 */

import { mountPublicShell } from './components.js?v=20261226e';
import { getConfig, apiRequest } from './api.js?v=20261226e';
import { getSessionState, initClerkSignIn, getCachedUserHint } from './auth.js?v=20261228a';
import { initPwa } from './pwa.js?v=20261226e';
import { showToast } from './utils.js?v=20261226e';

const bootTag = document.querySelector('script[src^="/assets/js/boot.js"]');
const page = bootTag?.dataset.page || '';

async function boot() {
  initPwa();
  if (page === 'home') {
    const { initHomepage } = await import('./app.js?v=20261226e');
    await initHomepage();
  } else if (page === 'jobs') {
    const { initJobsListing } = await import('./jobs.js?v=20261226e');
    await initJobsListing();
  } else if (page === 'job') {
    const { initJobDetails } = await import('./jobs.js?v=20261226e');
    await initJobDetails();
  } else if (page === 'login' || page === 'signup') {
    const accessPath = page === 'signup' ? '/signup' : '/login';
    mountPublicShell({ activePath: accessPath, user: getCachedUserHint() });
    const [, session] = await Promise.all([getConfig().catch(() => ({})), getSessionState()]);
    mountPublicShell({ activePath: accessPath, user: session.user });
    if (session.authenticated) {
      window.location.href = '/dashboard';
    } else {
      initClerkSignIn({
        buttonContainerId: 'clerk-signin-container', statusContainerId: 'signin-status', signUp: page === 'signup',
      });
    }
  } else if (page === 'admin-login') {
    mountPublicShell({ user: getCachedUserHint() });
    const [, session] = await Promise.all([getConfig().catch(() => ({})), getSessionState()]);
    mountPublicShell({ user: session.user });
    if (session.authenticated && session.user?.admin_role) {
      window.location.href = '/admin';
    } else {
      initClerkSignIn({ buttonContainerId: 'admin-clerk-signin', statusContainerId: 'admin-signin-status', adminLogin: true });
    }
  } else if (page === 'onboarding') {
    const { initOnboarding } = await import('./onboarding.js?v=20261226e');
    await initOnboarding();
  } else if (page === 'dashboard') {
    const { initDashboard } = await import('./dashboard.js?v=20261226e');
    await initDashboard();
  } else if (page === 'score-analyzer') {
    await import('./answer-key-calculator.js?v=20261226e');
  } else if (page === 'my-exam-scores') {
    const { initMyExamScores } = await import('./score-analyzer.js?v=20261226e');
    await initMyExamScores();
  } else if (page === 'eligible-jobs') {
    const { initEligibleJobsPage } = await import('./dashboard.js?v=20261226e');
    await initEligibleJobsPage();
  } else if (page === 'profile') {
    const { initProfilePage } = await import('./profile.js?v=20261226e');
    await initProfilePage();
  } else if (page === 'saved-jobs') {
    const { initSavedJobsPage } = await import('./profile.js?v=20261226e');
    await initSavedJobsPage();
  } else if (page === 'applications') {
    const { initApplicationsPage } = await import('./profile.js?v=20261226e');
    await initApplicationsPage();
  } else if (page === 'preferences') {
    const { initPreferencesPage } = await import('./profile.js?v=20261226e');
    await initPreferencesPage();
  } else if (page === 'calendar') {
    const { initCalendarPage } = await import('./calendar.js?v=20261226e');
    await initCalendarPage();
  } else if (page === 'updates') {
    const { initUpdatesPage } = await import('./notifications.js?v=20261226e');
    await initUpdatesPage();
  } else if (page === 'pricing') {
    const { initPricingPage } = await import('./payments.js?v=20261226e');
    await initPricingPage();
  } else if (page === 'membership') {
    const { initMembershipPage } = await import('./payments.js?v=20261226e');
    await initMembershipPage();
  } else if (page === 'payment-success') {
    mountPublicShell({ user: getCachedUserHint() });
    const pid = new URLSearchParams(window.location.search).get('payment_id');
    const el = document.getElementById('pay-id-line');
    if (pid && el) el.textContent = `Razorpay Payment Reference: ${pid}`;
  } else if (page === 'payment-failed') {
    mountPublicShell({ user: getCachedUserHint() });
    const reason = new URLSearchParams(window.location.search).get('reason');
    const el = document.getElementById('fail-reason');
    if (reason && el) el.textContent = reason;
  } else if (page === 'contact') {
    mountPublicShell({ activePath: '/contact', user: getCachedUserHint() });
    document.getElementById('contact-report-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiRequest('/api/reports', {
          method: 'POST',
          body: JSON.stringify({
            report_type: document.getElementById('cr-type').value,
            description: document.getElementById('cr-desc').value,
          }),
        });
        showToast('Message submitted. Our team will respond via email.', 'success');
        e.target.reset();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  } else if (page === 'admin') {
    const { initAdminPage } = await import('./admin.js?v=20261226f');
    await initAdminPage(bootTag.dataset.adminKey, bootTag.dataset.adminTitle);
  } else if (page === 'tool') {
    mountPublicShell({ activePath: '/tools', user: getCachedUserHint() });
    const { initPublicTools } = await import('./tools.js?v=20261226e');
    initPublicTools();
    getSessionState().then((s) => { if (s.user) mountPublicShell({ activePath: '/tools', user: s.user }); }).catch(() => {});
  } else if (page === 'organisations') {
    mountPublicShell({ activePath: '/organisations', user: getCachedUserHint() });
    const { initOrganisationsDirectory } = await import('./organisations.js?v=20261226e');
    initOrganisationsDirectory();
    getSessionState().then((s) => { if (s.user) mountPublicShell({ activePath: '/organisations', user: s.user }); }).catch(() => {});
  } else if (page === 'ssr') {
    mountPublicShell({ user: getCachedUserHint() });
    document.querySelectorAll('.job-card[data-href]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('a, button')) return;
        window.location.href = card.dataset.href;
      });
    });
    document.querySelectorAll('[data-track="apply-click"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigator.sendBeacon?.('/api/analytics', JSON.stringify({ event_type: 'APPLY_CLICK', entity_type: 'JOB', entity_id: btn.dataset.jobId || '', path: window.location.pathname }));
      });
    });
    getSessionState().then(async (s) => {
      if (s.user) mountPublicShell({ user: s.user });
      const eligBox = document.getElementById('ssr-job-eligibility-box');
      if (s.authenticated && eligBox?.dataset.jobId) {
        try {
          const res = await apiRequest(`/api/jobs/${encodeURIComponent(eligBox.dataset.jobId)}/eligibility`);
          const ev = res.data;
          if (ev?.overall_status) {
            eligBox.innerHTML = `<div class="card" style="padding:12px;background:var(--gradient-soft);border-color:var(--border-teal);">
              <strong style="color:var(--navy);font-size:0.875rem;">Your Eligibility Result: ${ev.overall_status.replace(/_/g, ' ')}</strong>
              <p style="font-size:0.8125rem;color:var(--text-secondary);margin:4px 0 0;">${(ev.human_readable_explanations || []).slice(0, 3).join(' · ') || 'Profile evaluated against official notification rules.'}</p>
            </div>`;
          }
        } catch {}
      }
    }).catch(() => {});
  } else {
    mountPublicShell({ user: getCachedUserHint() });
    getSessionState().then((s) => { if (s.user) mountPublicShell({ user: s.user }); }).catch(() => {});
  }
}

boot();
