/**
 * GovtMatch - CSP-Compliant External Module Bootstrapper
 * Replaces all inline <script type="module"> blocks so strict script-src 'self' is preserved.
 */

import { mountPublicShell } from './components.js?v=20261216c';
import { getConfig, apiRequest } from './api.js?v=20261216c';
import { getSessionState, initClerkSignIn, getCachedUserHint } from './auth.js?v=20261216c';
import { initPwa } from './pwa.js?v=20261216c';
import { showToast } from './utils.js?v=20261216c';

const bootTag = document.querySelector('script[src^="/assets/js/boot.js"]');
const page = bootTag?.dataset.page || '';

async function boot() {
  initPwa();
  if (page === 'home') {
    const { initHomepage } = await import('./app.js?v=20261216c');
    await initHomepage();
  } else if (page === 'jobs') {
    const { initJobsListing } = await import('./jobs.js?v=20261216c');
    await initJobsListing();
  } else if (page === 'job') {
    const { initJobDetails } = await import('./jobs.js?v=20261216c');
    await initJobDetails();
  } else if (page === 'login') {
    mountPublicShell({ activePath: '/login', user: getCachedUserHint() });
    const [, session] = await Promise.all([getConfig().catch(() => ({})), getSessionState()]);
    mountPublicShell({ activePath: '/login', user: session.user });
    if (session.authenticated) {
      window.location.href = '/dashboard';
    } else {
      initClerkSignIn({ buttonContainerId: 'clerk-signin-container', statusContainerId: 'signin-status' });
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
    const { initOnboarding } = await import('./onboarding.js?v=20261216c');
    await initOnboarding();
  } else if (page === 'dashboard') {
    const { initDashboard } = await import('./dashboard.js?v=20261216c');
    await initDashboard();
  } else if (page === 'eligible-jobs') {
    const { initEligibleJobsPage } = await import('./dashboard.js?v=20261216c');
    await initEligibleJobsPage();
  } else if (page === 'profile') {
    const { initProfilePage } = await import('./profile.js?v=20261216c');
    await initProfilePage();
  } else if (page === 'saved-jobs') {
    const { initSavedJobsPage } = await import('./profile.js?v=20261216c');
    await initSavedJobsPage();
  } else if (page === 'applications') {
    const { initApplicationsPage } = await import('./profile.js?v=20261216c');
    await initApplicationsPage();
  } else if (page === 'preferences') {
    const { initPreferencesPage } = await import('./profile.js?v=20261216c');
    await initPreferencesPage();
  } else if (page === 'calendar') {
    const { initCalendarPage } = await import('./calendar.js?v=20261216c');
    await initCalendarPage();
  } else if (page === 'updates') {
    const { initUpdatesPage } = await import('./notifications.js?v=20261216c');
    await initUpdatesPage();
  } else if (page === 'pricing') {
    const { initPricingPage } = await import('./payments.js?v=20261216c');
    await initPricingPage();
  } else if (page === 'membership') {
    const { initMembershipPage } = await import('./payments.js?v=20261216c');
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
    const { initAdminPage } = await import('./admin.js?v=20261216c');
    await initAdminPage(bootTag.dataset.adminKey, bootTag.dataset.adminTitle);
  } else {
    mountPublicShell({ user: getCachedUserHint() });
    getSessionState().then((s) => { if (s.user) mountPublicShell({ user: s.user }); }).catch(() => {});
  }
}

boot();
