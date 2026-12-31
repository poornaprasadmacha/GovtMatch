import './search-choices.js?v=2';
import { initMobileKeyboardGuards } from './mobile-keyboard.js?v=20261231a';
initMobileKeyboardGuards();
/**
 * GovtMatch - CSP-Compliant External Module Bootstrapper
 * Replaces all inline <script type="module"> blocks so strict script-src 'self' is preserved.
 */

import { mountPublicShell, setBookmarkButtonState } from './components.js?v=20261231i';
import { apiRequest, getConfig } from './api.js?v=20261231a';
import {
  getSessionState,
  initClerkSignIn,
  prefetchAuthProvider,
  getCachedUserHint,
  safeNext,
  showSessionProblem,
  logoutUser,
} from './auth.js?v=20261231c';
import { initPwa } from './pwa.js?v=20261231e';
import { showToast } from './utils.js?v=20261231a';

// Web fonts are decorative. Start rendering with the site's local fallback stack.
for (const link of document.querySelectorAll('link[data-webfont]')) link.media = 'all';
const bootTag = document.querySelector('script[src^="/assets/js/boot.js"]');
const page = bootTag?.dataset.page || '';

async function boot() {
  document.addEventListener('input', async event => {
    if (event.target.matches?.('[data-find-stream]')) {
      const {searchStreams}=await import('./streams.js?v=20261231c');
      searchStreams(event.target);
    }
  });
  try { if (localStorage.getItem('gm_push_device_v1')==='1' || new URL(location.href).searchParams.has('gm_delivery')) import('./push-notifications.js?v=20261231a').then(m=>m.resumePush()).catch(()=>{}); } catch {}
  initPwa();
  if (page === 'home') {
    const main = document.querySelector('main');
    const hinted = Boolean(getCachedUserHint());
    if (hinted && main) main.style.visibility = 'hidden';
    const [session, { initHomepage }] = await Promise.all([
      getSessionState(),
      import('./app.js?v=20261231i'),
    ]);
    if (session.authenticated) return location.replace('/dashboard');
    if (main) main.style.visibility = '';
    await initHomepage(session);
  } else if (page === 'jobs') {
    const { initJobsListing } = await import('./jobs.js?v=20261231i');
    await initJobsListing();
  } else if (page === 'job') {
    const { initJobDetails } = await import('./jobs.js?v=20261231i');
    await initJobDetails();
  } else if (page === 'login' || page === 'signup') {
    const accessPath = page === 'signup' ? '/signup' : '/login';
    const hint = getCachedUserHint();
    mountPublicShell({ activePath: accessPath, user: hint });
    const configPromise = getConfig().catch(() => null);
    if (!hint) configPromise.then((cfg) => prefetchAuthProvider(cfg));
    const [session, config] = await Promise.all([getSessionState(), configPromise]);
    if (session.unavailable) return showSessionProblem();
    if (session.authenticated) {
      location.replace(safeNext(new URLSearchParams(location.search).get('next')) || '/dashboard');
    } else {
      await initClerkSignIn({
        buttonContainerId: 'clerk-signin-container',
        statusContainerId: 'signin-status',
        signUp: page === 'signup',
        config,
      });
    }
  } else if (page === 'admin-login') {
    const hint = getCachedUserHint();
    mountPublicShell({ user: hint });
    const configPromise = getConfig().catch(() => null);
    if (!hint) configPromise.then((cfg) => prefetchAuthProvider(cfg));
    const [session, config] = await Promise.all([getSessionState(), configPromise]);
    if (session.unavailable) return showSessionProblem();
    if (session.authenticated && session.user?.admin_role) {
      location.replace('/admin');
    } else if (session.authenticated) {
      document.getElementById('admin-clerk-signin').replaceChildren();
      const status = document.getElementById('admin-signin-status');
      status.innerHTML = '<p>This account has aspirant access.</p><a class="btn btn--primary" href="/dashboard">Go to dashboard</a> <button type="button" class="btn btn--secondary">Use another account</button>';
      status.querySelector('button').onclick = () => logoutUser('/admin/login');
    } else {
      await initClerkSignIn({
        buttonContainerId: 'admin-clerk-signin',
        statusContainerId: 'admin-signin-status',
        adminLogin: true,
        config,
      });
    }
  } else if (document.getElementById('app-topbar') && page !== 'updates') {
    const { initAccountNavigation } = await import('./account-navigation.js?v=20261231i');
    await initAccountNavigation();
  } else if (page === 'score-analyzer') {
    await import('./answer-key-calculator.js?v=20261231a');
  } else if (page === 'updates') {
    const { initUpdatesPage } = await import('./notifications.js?v=20261231a');
    await initUpdatesPage();
  } else if (page === 'pricing') {
    const { initPricingPage } = await import('./payments.js?v=20261231a');
    await initPricingPage();
  } else if (page === 'payment-success') {
    const session = await getSessionState();
    if (!session.user?.is_premium) return location.replace('/membership?check=payment');
    mountPublicShell({ user: session.user });
    document.querySelector('main h1').textContent = 'Your Premium access is active';
    document.getElementById('pay-id-line').textContent = 'View your membership for payment history and validity.';
  } else if (page === 'payment-failed') {
    const session = await getSessionState();
    if (session.user?.is_premium) return location.replace('/membership');
    mountPublicShell({ user: session.user });
  } else if (page === 'contact') {
    mountPublicShell({ activePath: '/contact', user: getCachedUserHint() });
    getSessionState().then(s => mountPublicShell({ activePath: '/contact', user: s.user }));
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
    const { initAdminPage } = await import('./admin.js?v=20261231a');
    await initAdminPage(bootTag.dataset.adminKey, bootTag.dataset.adminTitle);
  } else if (page === 'tool') {
    mountPublicShell({ activePath: '/tools', user: getCachedUserHint() });
    const { initPublicTools } = await import('./tools.js?v=20261231a');
    initPublicTools();
    getSessionState().then((s) => { mountPublicShell({ activePath: '/tools', user: s.user }); }).catch(() => {});
  } else if (page === 'organisations') {
    mountPublicShell({ activePath: '/organisations', user: getCachedUserHint() });
    const { initOrganisationsDirectory } = await import('./organisations.js?v=20261231a');
    initOrganisationsDirectory();
    getSessionState().then((s) => { mountPublicShell({ activePath: '/organisations', user: s.user }); }).catch(() => {});
  } else if (page === 'ssr') {
    const jobBack = document.querySelector('.notice-back');
    const activePath = jobBack ? '/jobs' : undefined;
    if (jobBack && document.referrer) {
      const previous = new URL(document.referrer);
      if (previous.origin === location.origin && previous.pathname === '/jobs' && previous.search) {
        jobBack.href = previous.pathname + previous.search;
        jobBack.lastChild.textContent = 'Back to results';
      }
    }
    mountPublicShell({ activePath, user: getCachedUserHint() });
    document.querySelectorAll('.job-item[data-href], .job-card[data-href]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('a, button')) return;
        window.location.href = card.dataset.href;
      });
    });
    document.querySelectorAll('[data-share-job]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const title = document.querySelector('.notice-heading h1')?.textContent?.trim() || document.title;
        const url = window.location.href;
        try {
          if (navigator.share) {
            await navigator.share({ title, url });
            return;
          }
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url);
            showToast('Link copied.', 'success');
            return;
          }
        } catch {}
        showToast('Copy the page link from your browser address bar.', 'info');
      });
    });
    document.querySelectorAll('[data-track="apply-click"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigator.sendBeacon?.('/api/analytics', JSON.stringify({ event_type: 'APPLY_CLICK', entity_type: 'JOB', entity_id: btn.dataset.jobId || '', path: window.location.pathname }));
      });
    });
    const sessionPromise = getSessionState();
    const bookmarkBtn = document.querySelector('[data-bookmark-job]');
    if (bookmarkBtn) {
      bookmarkBtn.addEventListener('click', async () => {
        const s = await sessionPromise.catch(() => ({ authenticated: false }));
        if (!s.authenticated) {
          window.location.href = '/login?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
          return;
        }
        const jobId = bookmarkBtn.dataset.bookmarkJob;
        if (!jobId) return;
        const isSaved = bookmarkBtn.getAttribute('aria-pressed') === 'true';
        bookmarkBtn.disabled = true;
        try {
          if (isSaved) {
            await apiRequest(`/api/saved/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
            setBookmarkButtonState(bookmarkBtn, false);
            showToast('Bookmark removed.');
          } else {
            const savedRes = await apiRequest('/api/saved', { method: 'POST', body: JSON.stringify({ job_id: jobId }) });
            setBookmarkButtonState(bookmarkBtn, true);
            const added = Array.isArray(savedRes?.data?.added_preferences) ? savedRes.data.added_preferences : [];
            showToast(added.length ? `Saved · Added ${added.join(', ')} to your preferences.` : 'Saved.', 'success');
          }
        } catch (err) {
          showToast(err.message || 'Could not update saved jobs.', 'error');
        } finally {
          bookmarkBtn.disabled = false;
        }
      });
    }
    if (document.querySelector('[data-job-reminder]')) {
      import('./job-reminder.js?v=20261231a').then((m) => m.initJobReminders(document)).catch(() => {});
    }
    sessionPromise.then(async (s) => {
      mountPublicShell({ activePath, user: s.user });
      if (s.authenticated && bookmarkBtn?.dataset.bookmarkJob) {
        try {
          const savedRes = await apiRequest('/api/saved');
          const isSaved = (savedRes.data || []).some((item) => item.job_id === bookmarkBtn.dataset.bookmarkJob);
          setBookmarkButtonState(bookmarkBtn, isSaved);
        } catch {}
      }
      const eligBox = document.getElementById('ssr-job-eligibility-box');
      if (s.authenticated && eligBox?.dataset.jobId) {
        const userId = s.user?.user_id || '';
        const jobId = eligBox.dataset.jobId;
        const { mountChecklist, readLocalAnalysis } = await import('./checklist.js?v=20261231i');
        const cached = readLocalAnalysis(userId, jobId);
        if (cached?.evaluation?.overall_status) {
          mountChecklist(eligBox, cached.evaluation, document, { userId, jobId });
        }
        let handledLocally = false;
        const rulesEl = document.getElementById('gm-job-rules');
        if (rulesEl?.textContent) {
          try {
            const jobRules = JSON.parse(rulesEl.textContent);
            const { readLocalProfileBundle, writeLocalProfileBundle } = await import('./profile-cache.js?v=20261231a');
            let bundle = readLocalProfileBundle(userId);
            if (!bundle) {
              const profRes = await apiRequest('/api/user/profile');
              if (profRes?.data) {
                bundle = profRes.data;
                writeLocalProfileBundle(userId, bundle);
              }
            }
            if (bundle && jobRules?.job_id) {
              const { evaluateCandidateForJob } = await import('./eligibility-engine.min.js?v=20261231a');
              const isPremium = Boolean(s.user?.is_premium || bundle?.subscription?.is_active);
              const ev = evaluateCandidateForJob({
                userId,
                profile: bundle.profile || {},
                qualifications: bundle.qualifications || [],
                experience: bundle.experience || [],
                certifications: bundle.certifications || [],
                job: jobRules,
                eligibilityRules: jobRules.eligibility_rules || [],
                ageRelaxations: jobRules.age_relaxations || [],
              });
              if (ev?.overall_status) {
                const payload = isPremium ? ev : {
                  job_id: jobRules.job_id,
                  overall_status: ev.overall_status,
                  stream_matches: ev.stream_matches,
                  unlock_questions: ev.unlock_questions || [],
                  stage2_relevance_score: ev.stage2_relevance_score || 0,
                  posts: ev.posts,
                  selected_post: ev.selected_post,
                  preview_only: true,
                };
                mountChecklist(eligBox, payload, document, { userId, jobId, jobRules, isPremium });
                handledLocally = true;
              }
            }
          } catch {}
        }
        if (!handledLocally) {
          try {
            const res = await apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/eligibility${document.querySelector('[data-sibling]') ? '?siblings=1' : ''}`);
            const ev = res.data;
            if (ev?.overall_status) {
              mountChecklist(eligBox, ev, document, { userId, jobId });
            }
          } catch {}
        }
      }
    }).catch(() => {});
  } else {
    mountPublicShell({ user: getCachedUserHint() });
    getSessionState().then((s) => { mountPublicShell({ user: s.user }); }).catch(() => {});
  }
}

const PROTECTED_PAGES = new Set([
  'dashboard', 'eligible-jobs', 'onboarding', 'profile', 'saved-jobs',
  'applications', 'preferences', 'membership', 'payments',
  'payment-success', 'payment-failed', 'my-exam-scores', 'admin',
]);

window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  const isProtected = PROTECTED_PAGES.has(page) || Boolean(document.getElementById('app-topbar') && page !== 'updates');
  if (!isProtected) return;
  getSessionState().then((s) => {
    if (!s.authenticated && !s.unavailable) location.replace('/login');
  }).catch(() => {});
});

boot().catch(() => {
  const main = document.querySelector('main');
  if (!main) return;
  main.innerHTML = '<div class="alert alert--error" role="alert">This page couldn’t load. <button type="button" class="btn btn--secondary">Retry</button></div>';
  main.querySelector('button').onclick = () => location.reload();
});
