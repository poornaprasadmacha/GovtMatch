/**
 * GovtMatch - First-Party Authentication & Session Facade
 * Abstracts identity-provider handshakes behind GovtMatch HttpOnly sessions so
 * third-party tokens and cookie lifecycles stay encapsulated away from UI views.
 */

import { apiRequest, getConfig, readSwrCache, writeSwrCache, removeSwrCache } from './api.js?v=20261231a';
import { renderAppSplash } from './loading.js?v=20261231c';
import {
  loadAuthProvider,
  prefetchAuthProvider,
  mountFirstPartyAuthForm,
  mountLegacyGoogleButton,
} from './auth-provider.js?v=20261231a';

const USER_HINT_KEY = 'gm_user_hint_v1';
const USER_HINT_MAX_AGE_MS = 5 * 60 * 1000;

export { prefetchAuthProvider };

export function getCachedUserHint() {
  const hint = readSwrCache(USER_HINT_KEY, USER_HINT_MAX_AGE_MS);
  return hint ? { ...hint, admin_role: null } : null;
}

export function setCachedUserHint(user) {
  if (!user) {
    removeSwrCache(USER_HINT_KEY);
    return;
  }
  // Store strictly non-sensitive display metadata for 0ms header paint; auth stays in HttpOnly cookie.
  writeSwrCache(USER_HINT_KEY, {
    avatar: user.avatar || 'tiger',
    is_premium: Boolean(user.is_premium),
  });
}

export async function getSessionState(signal = AbortSignal.timeout?.(15000)) {
  try {
    const res = await apiRequest('/api/auth/session', { signal, cache: 'no-store' });
    if (typeof res.data?.authenticated !== 'boolean') throw new Error('Invalid session response.');
    if (res.data && res.data.authenticated && res.data.user) {
      setCachedUserHint(res.data.user);
    } else {
      removeSwrCache(USER_HINT_KEY);
      try { (await import('./checklist.js?v=20261231i')).clearAllLocalAnalyses(); } catch {}
      try { (await import('./profile-cache.js?v=20261231a')).clearLocalProfileCache(); } catch {}
    }
    return res.data;
  } catch {
    if (!signal?.aborted) removeSwrCache(USER_HINT_KEY);
    return { authenticated: false, user: null, unavailable: true };
  }
}

export async function logoutUser(redirectTo = '/login') {
  try {
    if (localStorage.getItem('gm_push_device_v1') === '1') {
      await (await import('./push-notifications.js?v=20261231a')).forgetLocalDevice();
    }
  } catch {}
  removeSwrCache(USER_HINT_KEY);
  try { (await import('./checklist.js?v=20261231i')).clearAllLocalAnalyses(); } catch {}
  try { (await import('./profile-cache.js?v=20261231a')).clearLocalProfileCache(); } catch {}
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } catch {
    const { showToast } = await import('./utils.js?v=20261231a');
    showToast('Couldn\u2019t sign out. Check your connection and try again.', 'error');
    return;
  }
  try {
    const cfg = await getConfig().catch(() => ({}));
    if (cfg.clerk_publishable_key) {
      const client = await Promise.race([
        loadAuthProvider(cfg.clerk_publishable_key, cfg.clerk_frontend_api),
        new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 2500)),
      ]);
      if (client && client.user) {
        await Promise.race([client.signOut(), new Promise((r) => setTimeout(r, 2000))]);
      }
    }
  } catch {}
  location.replace(redirectTo);
}

export function showSessionProblem() {
  const main = document.querySelector('main');
  if (main) {
    main.innerHTML = '<div class="alert alert--error" role="alert">We couldn\u2019t check your account. <button class="btn btn--secondary btn--sm" type="button">Retry</button></div>';
  }
  main?.querySelector('button')?.addEventListener('click', () => location.reload());
  return null;
}

export async function requireUserSession(returnTo = location.pathname + location.search + location.hash) {
  const session = await getSessionState();
  if (session.unavailable) return showSessionProblem();
  if (!session.authenticated || !session.user) {
    location.replace(`/login?next=${encodeURIComponent(returnTo)}`);
    return null;
  }
  return session;
}

export async function requireAdminSession() {
  const session = await getSessionState();
  if (session.unavailable) return showSessionProblem();
  if (!session.authenticated || !session.user || !session.user.admin_role) {
    location.replace('/admin/login');
    return null;
  }
  return session;
}

export function safeNext(value) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || Array.from(value).some((c) => c.charCodeAt(0) < 32)) return '';
  try {
    const url = new URL(value, location.origin);
    if (url.origin !== location.origin || /^\/(?:\/|(?:login|signup|admin\/login)(?:\.html)?\/?$)/i.test(url.pathname)) return '';
    return url.pathname + url.search + url.hash;
  } catch {
    return '';
  }
}

function showAuthError(el, message) {
  if (!el) return;
  el.innerHTML = '<div role="alert" class="alert alert--error"></div><button type="button" class="btn btn--secondary">Try again</button>';
  const friendly = {
    FORBIDDEN: 'This account doesn\u2019t have administrator access.',
    RATE_LIMITED: 'Too many attempts. Please try again in a minute.',
    INVALID_CLERK_TOKEN: 'Your sign-in expired. Please try again.',
    CLERK_PROFILE_ERROR: 'We couldn\u2019t confirm your account. Please sign in again.',
  };
  el.firstElementChild.textContent = friendly[message?.code] || message?.message || 'We couldn\u2019t sign you in. Please try again.';
  el.querySelector('button').onclick = () => location.reload();
}

let exchangePromise = null;
async function exchangeClerkSession(client, statusEl, adminLogin, next, sessionOverride = null) {
  if (exchangePromise) return exchangePromise;
  exchangePromise = (async () => {
    let timeout;
    const controller = new AbortController();
    const authPanel = statusEl?.closest?.('.auth-panel') || null;
    try {
      if (statusEl) {
        const hint = getCachedUserHint();
        const isReturning = Boolean(hint && hint.user_id && hint.onboarding_completed !== false);
        authPanel?.classList.add('is-auth-redirecting');
        statusEl.innerHTML = renderAppSplash({ ariaLabel: isReturning ? 'Loading your dashboard' : 'Loading onboarding' });
      }
      const activeSession = sessionOverride || client?.session;
      if (!activeSession || typeof activeSession.getToken !== 'function') {
        throw new Error('Session unavailable. Please sign in again.');
      }
      const finish = async () => {
        const token = await activeSession.getToken({ skipCache: true });
        if (!token || controller.signal.aborted) throw new Error('Session unavailable. Please sign in again.');
        return apiRequest('/api/auth/clerk', {
          method: 'POST',
          signal: controller.signal,
          body: JSON.stringify({ token, admin_login: adminLogin }),
        });
      };
      const res = await Promise.race([finish(), new Promise((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort();
          reject(new Error('Sign-in took too long. Please try again.'));
        }, 25000);
      })]);
      if (!res.data?.user) throw new Error('Unable to open your account. Please try again.');
      setCachedUserHint(res.data.user);
      if (typeof document === 'undefined' || !document.cookie.includes('gm_csrf=')) {
        const current = await getSessionState(controller.signal);
        if (!current.authenticated || current.user?.user_id !== res.data.user.user_id) {
          throw new Error('We couldn\u2019t open your dashboard. Please try again.');
        }
      }
      location.replace(adminLogin ? '/admin' : (res.data.is_new ? '/dashboard' : next || '/dashboard'));
    } catch (err) {
      exchangePromise = null;
      authPanel?.classList.remove('is-auth-redirecting');
      showAuthError(statusEl, err);
      if (statusEl && typeof client?.signOut === 'function') {
        const change = document.createElement('button');
        change.className = 'btn btn--ghost';
        change.textContent = 'Use another account';
        change.onclick = () => client.signOut({ redirectUrl: adminLogin ? '/admin/login' : '/login' });
        statusEl.append(change);
      }
    } finally {
      clearTimeout(timeout);
    }
  })();
  return exchangePromise;
}

export async function initClerkSignIn({ buttonContainerId, statusContainerId, adminLogin = false, signUp = false, config: preloadedConfig = null }) {
  const container = document.getElementById(buttonContainerId);
  const statusEl = document.getElementById(statusContainerId);
  const config = preloadedConfig || await getConfig().catch(() => null);
  if (!config) return showAuthError(statusEl);

  if (config.clerk_publishable_key) {
    const next = safeNext(new URLSearchParams(window.location?.search || '').get('next'));
    const suffix = next ? '?next=' + encodeURIComponent(next) : '';
    const returnPath = adminLogin ? '/admin/login' : '/login';
    const callback = returnPath + '?complete=1' + (next ? '&next=' + encodeURIComponent(next) : '');
    const ready = (session) => session && (!session.status || session.status === 'active');

    const loadClient = async () => {
      let timeout;
      return Promise.race([
        loadAuthProvider(config.clerk_publishable_key, config.clerk_frontend_api),
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Sign-in took too long to load.')), 20000);
        }),
      ]).finally(() => clearTimeout(timeout));
    };

    const isOAuthCallback = new URLSearchParams(window.location?.search || '').has('complete')
      || String(window.location?.hash || '').includes('sso-callback');

    if (isOAuthCallback && statusEl) {
      statusEl.innerHTML = '<div class="alert alert--info" role="status">Completing sign-in\u2026</div>';
    } else if (container && !isOAuthCallback) {
      // Paint clean first-party GovtMatch UI immediately at 0ms before SDK network finish.
      mountFirstPartyAuthForm({
        container,
        statusEl,
        getClient: loadClient,
        signUp,
        adminLogin,
        callback,
        suffix,
        onAuthenticated: (client) => exchangeClerkSession(client, statusEl, adminLogin, next, client?.session),
      });
    }

    try {
      const client = await loadClient();
      if (isOAuthCallback && typeof client.handleRedirectCallback === 'function' && !ready(client.session)) {
        await client.handleRedirectCallback({ afterSignInUrl: callback, afterSignUpUrl: callback }).catch(() => {});
      }

      if (ready(client.session)) {
        container?.replaceChildren();
        await exchangeClerkSession(client, statusEl, adminLogin, next, client.session);
        return;
      }

      if (isOAuthCallback && container) {
        if (statusEl) statusEl.replaceChildren();
        mountFirstPartyAuthForm({
          container,
          statusEl,
          getClient: async () => client,
          signUp,
          adminLogin,
          callback,
          suffix,
          onAuthenticated: (c) => exchangeClerkSession(c, statusEl, adminLogin, next, c?.session),
        });
      }

      if (typeof client.addListener === 'function') {
        let completing = false;
        client.addListener(({ session }) => {
          if (!completing && !exchangePromise && ready(session)) {
            completing = true;
            exchangeClerkSession(client, statusEl, adminLogin, next, session);
          }
        });
      }
      return;
    } catch (err) {
      if (isOAuthCallback && container) container.innerHTML = '';
      showAuthError(statusEl, err);
      return;
    }
  }

  if (config.google_client_id) {
    await mountLegacyGoogleButton({
      container,
      clientId: config.google_client_id,
      onCredential: async (response) => {
        try {
          if (statusEl) statusEl.innerHTML = '<div class="alert alert--info" role="status">Signing you in\u2026</div>';
          const res = await apiRequest('/api/auth/google', {
            method: 'POST',
            body: JSON.stringify({ credential: response.credential, admin_login: adminLogin }),
          });
          if (res.data && res.data.user) setCachedUserHint(res.data.user);
          const next = safeNext(new URLSearchParams(window.location.search).get('next'));
          location.replace(adminLogin ? '/admin' : (res.data.is_new ? '/dashboard' : next || '/dashboard'));
        } catch (err) {
          showAuthError(statusEl, err);
        }
      },
      onError: () => {
        if (container) container.innerHTML = '';
        if (statusEl) statusEl.innerHTML = '<div class="alert alert--error">Unable to load sign-in SDK.</div>';
      },
    });
    return;
  }

  if (container) container.innerHTML = '';
  if (statusEl) {
    statusEl.innerHTML = adminLogin
      ? '<div class="alert alert--info">Administrator sign-in is temporarily unavailable. Please try again.</div>'
      : '<div class="alert alert--info" style="flex-direction:column;gap:10px;"><span>Sign-in is temporarily unavailable. You can still browse all public job notifications.</span><a href="/jobs" class="btn btn--secondary btn--sm" style="align-self:flex-start;">Browse Government Jobs</a></div>';
  }
}

export const initGoogleSignIn = initClerkSignIn;
