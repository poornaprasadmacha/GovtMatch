import { apiRequest, getConfig } from './api.js?v=20261231a';
import { getCachedUserHint, getSessionState, logoutUser, showSessionProblem } from './auth.js?v=20261231a';
import { mountUserShell } from './components.js?v=20261231a';

const dashboard = () => import('./dashboard.js?v=20261231a');
const profile = () => import('./profile.js?v=20261231c');
const membership = () => import('./payments.js?v=20261231a');
const pages = new Map([
  ['/dashboard', { key: 'dashboard', load: dashboard, init: 'initDashboard', data: ['/api/dashboard'] }],
  ['/eligible-jobs', { key: 'eligible', load: dashboard, init: 'initEligibleJobsPage', data: ['/api/jobs/eligible'] }],
  ['/profile', { key: 'profile', load: profile, init: 'initProfilePage', data: ['/api/user/profile'] }],
  ['/saved-jobs', { key: 'saved', load: profile, init: 'initSavedJobsPage', data: ['/api/saved'] }],
  ['/applications', { key: 'applications', load: profile, init: 'initApplicationsPage', data: ['/api/applications'], config: true }],
  ['/calendar', { key: 'calendar', load: () => import('./calendar.js?v=20261231a'), init: 'initCalendarPage', data: ['/api/dashboard'] }],
  ['/membership', { key: 'membership', load: membership, init: 'initMembershipPage', data: ['/api/subscription', '/api/payments/history'] }],
  ['/onboarding', { key: 'profile', load: () => import('./onboarding.js?v=20261231c'), init: 'initOnboarding', data: ['/api/user/profile'], config: true }],
  ['/preferences', { key: 'preferences', load: profile, init: 'initPreferencesPage', data: ['/api/user/notification-preferences'], config: true }],
  ['/my-exam-scores', { key: 'exam-scores', load: () => import('./score-analyzer.js?v=20261231a'), init: 'initMyExamScores', data: ['/api/user/exam-analysis', '/api/exam-analysis/subscriptions'] }],
]);
pages.set('/payments', pages.get('/membership'));
const entry = url => pages.get(url.pathname.replace(/(?:\.html|\/)$/, ''));
const templateCache = new Map();
let pending;

async function getTemplate(url, signal) {
  const key = url.pathname.replace(/(?:\.html|\/)$/, '');
  const cached = templateCache.get(key);
  if (cached) return { main: cached.main.cloneNode(true), title: cached.title };
  const response = await fetch(url.pathname, { signal, cache: 'default', credentials: 'same-origin' });
  if (!response.ok || response.redirected) throw new Error('Page unavailable');
  const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
  const main = doc.querySelector('main.app-content');
  if (!main || !doc.getElementById('app-topbar') || main.querySelector('script')) throw new Error('Unexpected page');
  templateCache.set(key, { main: main.cloneNode(true), title: doc.title });
  return { main, title: doc.title };
}

function prefetchRoute(link) {
  try {
    const next = new URL(link.href);
    if (next.origin !== location.origin) return;
    const page = entry(next);
    if (!page) return;
    page.load().catch(() => {});
    if (page.key === 'preferences') import('./notification-preferences.js?v=20261231a').catch(() => {});
    getTemplate(next).catch(() => {});
  } catch {}
}

async function openPage(url, mode) {
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  const { signal } = controller;
  const page = entry(url);
  const initial = mode === 'initial';
  const current = document.querySelector('main.app-content');
  current.setAttribute('aria-busy', 'true');
  const timeout = setTimeout(() => controller.abort('timeout'), 20000);
  try {
    // Each visit gets fresh, independently authorised reads. Never persist personal responses.
    const sessionPromise = getSessionState(signal);
    const requests = page.data.map(path => apiRequest(path, { signal }));
    const [module, session, template, responses] = await Promise.all([
      page.load(), sessionPromise, initial ? null : getTemplate(url, signal),
      Promise.allSettled(requests),
      page.config ? getConfig().catch(() => ({})) : null,
      page.key === 'preferences' ? import('./notification-preferences.js?v=20261231a') : null,
    ]);
    if (signal.aborted || controller !== pending) return;
    if (session.unavailable) return showSessionProblem();
    if (!session.authenticated || !session.user) {
      location.replace('/login?next=' + encodeURIComponent(url.pathname + url.search + url.hash));
      return;
    }

    // Each prepared response is consumed once. Later edits must read current data.
    const results = new Map(page.data.map((path, i) => [path, responses[i]]));
    const read = async path => {
      const result = results.get(path);
      if (!result) return apiRequest(path);
      results.delete(path);
      if (result.status === 'rejected') throw result.reason;
      return result.value;
    };
    if (!initial) {
      if (mode === 'push') history.pushState({ account: true }, '', url);
      document.title = template.title;
      current.replaceWith(template.main);
    }
    await module[page.init]({ session, read });
    if (controller !== pending || initial) return;
    const main = document.querySelector('main.app-content');
    main.tabIndex = -1;
    main.focus({ preventScroll: true });
    if (!url.hash) window.scrollTo({ top: 0, behavior: 'instant' });
  } catch (error) {
    if (controller !== pending) return;
    if (initial) throw error;
    if (!signal.aborted) location.assign(url);
  } finally {
    clearTimeout(timeout);
    if (pending === controller) {
      current.removeAttribute('aria-busy');
      if (signal.reason === 'timeout') showSessionProblem();
    }
  }
}

export function initAccountNavigation() {
  const url = new URL(location.href);
  const page = entry(url);
  if (!page) throw new Error('Unknown account page.');
  const hint = getCachedUserHint();
  if (hint) mountUserShell({ activePage: page.key, user: hint, onLogout: () => logoutUser() });
  const initialMain = document.querySelector('main.app-content');
  if (initialMain) templateCache.set(url.pathname.replace(/(?:\.html|\/)$/, ''), { main: initialMain.cloneNode(true), title: document.title });
  const warm = (event) => {
    const link = event.target?.closest?.('a[href]');
    if (link) prefetchRoute(link);
  };
  document.addEventListener('pointerenter', warm, true);
  document.addEventListener('focusin', warm);
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.target || link.hasAttribute('download')) return;
    const next = new URL(link.href);
    if (next.origin !== location.origin || !entry(next)) return;
    if (next.pathname === location.pathname && next.search === location.search && next.hash) return;
    event.preventDefault();
    openPage(next, next.href === location.href ? 'refresh' : 'push');
  });
  window.addEventListener('popstate', () => {
    const next = new URL(location.href);
    if (entry(next)) openPage(next, 'pop');
  });
  return openPage(url, 'initial');
}
