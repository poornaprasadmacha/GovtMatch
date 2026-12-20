/**
 * GovtMatch - Authentication & Clerk JS Helper (1-Year Persistent Edge Sessions)
 */

import { apiRequest, getConfig, readSwrCache, writeSwrCache, removeSwrCache } from './api.js?v=20261217h';

const USER_HINT_KEY = 'gm_user_hint_v1';
const USER_HINT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
let clerkInstancePromise = null;

export function getCachedUserHint() {
  return readSwrCache(USER_HINT_KEY, USER_HINT_MAX_AGE_MS);
}

export function setCachedUserHint(user) {
  if (!user) {
    removeSwrCache(USER_HINT_KEY);
    return;
  }
  // Store strictly non-sensitive display metadata for 0ms header paint; auth stays in HttpOnly cookie.
  writeSwrCache(USER_HINT_KEY, {
    user_id: user.user_id || '',
    full_name: user.full_name || '',
    role: user.role || 'user',
    admin_role: user.admin_role || '',
    is_premium: Boolean(user.is_premium),
    onboarding_completed: Boolean(user.onboarding_completed),
  });
}

export async function getSessionState() {
  try {
    const res = await apiRequest('/api/auth/session');
    if (res.data && res.data.authenticated && res.data.user) {
      setCachedUserHint(res.data.user);
    } else {
      removeSwrCache(USER_HINT_KEY);
    }
    return res.data;
  } catch {
    return { authenticated: false, user: null, demo_mode: false };
  }
}

function parseClerkFrontendApiHost(publishableKey) {
  const stripped = String(publishableKey || '').trim().replace(/^(pk_test_|pk_live_)/, '');
  if (!stripped) return '';
  try {
    let b64 = stripped.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    return atob(b64).replace(/\$$/, '').trim();
  } catch {
    return '';
  }
}

function loadScriptTag(src, publishableKey = '') {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.crossOrigin = 'anonymous';
    if (publishableKey) script.dataset.clerkPublishableKey = publishableKey;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Unable to load secure sign-in. Please try again.'));
    document.head.appendChild(script);
  });
}

async function getLoadedClerk(publishableKey, fapiHost) {
  if (clerkInstancePromise) return clerkInstancePromise;
  clerkInstancePromise = (async () => {
    const host = fapiHost || parseClerkFrontendApiHost(publishableKey);
    if (!/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('Invalid Clerk frontend domain.');
    if (!window.__internal_ClerkUICtor) await loadScriptTag('https://'+host+'/npm/@clerk/ui@1/dist/ui.browser.js');
    if (!window.Clerk) await loadScriptTag('https://'+host+'/npm/@clerk/clerk-js@6/dist/clerk.browser.js', publishableKey);
    if (!window.Clerk) throw new Error('Unable to initialize authentication SDK.');
    const clerk = typeof window.Clerk === 'function' ? new window.Clerk(publishableKey) : window.Clerk;
    if (typeof clerk.load === 'function') await clerk.load({ publishableKey, ui: { ClerkUI: window.__internal_ClerkUICtor } });
    return clerk;
  })().catch((err) => {
    clerkInstancePromise = null;
    throw err;
  });
  return clerkInstancePromise;
}

export async function logoutUser(redirectTo = '/login') {
  removeSwrCache(USER_HINT_KEY);
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } catch {}
  try {
    const cfg = await getConfig().catch(() => ({}));
    if (cfg.clerk_publishable_key) {
      const clerk = await Promise.race([
        getLoadedClerk(cfg.clerk_publishable_key, cfg.clerk_frontend_api),
        new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 2500)),
      ]);
      if (clerk && clerk.user) {
        await Promise.race([
          clerk.signOut(),
          new Promise((r) => setTimeout(r, 2000)),
        ]);
      }
    }
  } catch {}
  window.location.href = redirectTo;
}

export async function requireUserSession() {
  const session = await getSessionState();
  if (!session.authenticated || !session.user) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    return null;
  }
  return session;
}

export async function requireAdminSession() {
  const session = await getSessionState();
  if (!session.authenticated || !session.user || !session.user.admin_role) {
    window.location.href = '/admin/login';
    return null;
  }
  return session;
}

function safeNext(value) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '';
  try { const url=new URL(value,location.origin); return url.origin===location.origin ? url.pathname+url.search+url.hash : ''; } catch { return ''; }
}

let exchangeInFlight = false;
async function exchangeClerkSession(clerk, statusEl, adminLogin) {
  if (exchangeInFlight) return;
  exchangeInFlight = true;
  try {
    if (statusEl) statusEl.innerHTML = '<div class="alert alert--info">Finalising your 1-year secure session...</div>';
    const token = await clerk.session.getToken();
    if (!token) throw new Error('Could not obtain Clerk session token.');
    const res = await apiRequest('/api/auth/clerk', {
      method: 'POST',
      body: JSON.stringify({ token, admin_login: adminLogin }),
    });
    if (res.data && res.data.user) setCachedUserHint(res.data.user);
    const next = safeNext(new URLSearchParams(window.location.search).get('next'));
    window.location.href = next || res.data.redirect_to || '/dashboard';
  } catch (err) {
    exchangeInFlight = false;
    if (statusEl) statusEl.innerHTML = `<div class="alert alert--error">${err.message}</div>`;
  }
}

export async function initClerkSignIn({ buttonContainerId, statusContainerId, adminLogin = false, signUp = false }) {
  const container = document.getElementById(buttonContainerId);
  const statusEl = document.getElementById(statusContainerId);
  const config = await getConfig().catch(() => ({}));

  if (config.clerk_publishable_key) {
    if (statusEl) statusEl.innerHTML = '<div class="alert alert--info">Loading secure sign-in...</div>';
    try {
      const clerk = await getLoadedClerk(config.clerk_publishable_key, config.clerk_frontend_api);
      if (statusEl) statusEl.innerHTML = '';

      if (clerk.user && clerk.session) {
        await exchangeClerkSession(clerk, statusEl, adminLogin);
        return;
      }

      clerk.addListener(({ user, session }) => {
        if (user && session) {
          exchangeClerkSession(clerk, statusEl, adminLogin);
        }
      });

      const mount = signUp ? clerk.mountSignUp : clerk.mountSignIn;
      if (container && typeof mount === 'function') {
        container.innerHTML = '';
        const next = safeNext(new URLSearchParams(window.location?.search || '').get('next'));
        const suffix = next ? '?next=' + encodeURIComponent(next) : '';
        mount.call(clerk, container, {
          routing: 'hash',
          ...(signUp ? { signInUrl: '/login' + suffix } : { signUpUrl: '/signup' + suffix }),
          appearance: {
            options: {
              elevation: 'flush',
              socialButtonsPlacement: 'top',
              socialButtonsVariant: 'blockButton',
              termsPageUrl: '/terms',
              privacyPageUrl: '/privacy',
              autoFocus: false,
            },
            variables: {
              colorPrimary: '#027F81',
              colorForeground: '#102A43',
              colorMutedForeground: '#64748B',
              colorBorder: '#CBD5E1',
              colorInput: '#FFFFFF',
              colorInputForeground: '#102A43',
              colorRing: '#027F81',
              borderRadius: '10px',
              fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',
            },
            elements: {
              rootBox: { width: '100%' },
              cardBox: { width: '100%' },
              header: { alignItems: 'flex-start' },
              headerTitle: { color: '#102A43', fontSize: '1.5rem', fontWeight: 700, textAlign: 'left' },
              headerSubtitle: { color: '#64748B', textAlign: 'left' },
              formFieldLabel: { fontWeight: 600 },
              formButtonPrimary: { boxShadow: 'none' },
              ...(adminLogin ? { footerAction: { display: 'none' } } : {}),
            },
          },
        });
      }
      return;
    } catch (err) {
      if (container) container.innerHTML = '';
      if (statusEl) statusEl.innerHTML = `<div class="alert alert--error">${err.message}</div>`;
      return;
    }
  }

  // Fallback to legacy Google Identity Services only if CLERK_PUBLISHABLE_KEY is unset and GOOGLE_CLIENT_ID is configured
  if (config.google_client_id) {
    const renderGsi = () => {
      if (!window.google?.accounts?.id) return false;
      if (container) container.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: config.google_client_id,
        callback: async (response) => {
          try {
            if (statusEl) statusEl.innerHTML = '<div class="alert alert--info">Verifying Google credential securely...</div>';
            const res = await apiRequest('/api/auth/google', {
              method: 'POST',
              body: JSON.stringify({ credential: response.credential, admin_login: adminLogin }),
            });
            if (res.data && res.data.user) setCachedUserHint(res.data.user);
            const next = safeNext(new URLSearchParams(window.location.search).get('next'));
            window.location.href = next || res.data.redirect_to || '/dashboard';
          } catch (err) {
            if (statusEl) statusEl.innerHTML = `<div class="alert alert--error">${err.message}</div>`;
          }
        },
      });
      window.google.accounts.id.renderButton(container, { theme: 'outline', size: 'large', width: 320, text: 'continue_with' });
      return true;
    };
    if (!renderGsi()) {
      loadScriptTag('https://accounts.google.com/gsi/client').then(renderGsi).catch(() => {
        if (container) container.innerHTML = '';
        if (statusEl) statusEl.innerHTML = '<div class="alert alert--error">Unable to load sign-in SDK.</div>';
      });
    }
    return;
  }

  if (container) container.innerHTML = '';
  if (statusEl) {
    statusEl.innerHTML = adminLogin
      ? '<div class="alert alert--info">Administrator sign-in provider is not configured on this environment yet.</div>'
      : '<div class="alert alert--info" style="flex-direction:column;gap:10px;"><span>Sign-in is temporarily unavailable. You can still browse all public job notifications.</span><a href="/jobs" class="btn btn--secondary btn--sm" style="align-self:flex-start;">Browse Government Jobs</a></div>';
  }
}

export const initGoogleSignIn = initClerkSignIn;
