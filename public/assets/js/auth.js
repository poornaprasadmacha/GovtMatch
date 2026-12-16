/**
 * GovtMatch by CEERAS - Authentication & Google Identity Services Helper
 */

import { apiRequest, getConfig, readSwrCache, writeSwrCache, removeSwrCache } from './api.js';
import { showToast } from './utils.js';

const USER_HINT_KEY = 'gm_user_hint_v1';
const USER_HINT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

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

export async function logoutUser(redirectTo = '/login') {
  removeSwrCache(USER_HINT_KEY);
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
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

export async function initGoogleSignIn({ buttonContainerId, statusContainerId, adminLogin = false }) {
  const btnContainer = document.getElementById(buttonContainerId);
  const statusEl = document.getElementById(statusContainerId);
  const config = await getConfig();

  if (!config.google_client_id) {
    if (statusEl) {
      statusEl.innerHTML = '<div class="alert alert--info"><span>Configure <code>GOOGLE_CLIENT_ID</code> in environment variables to enable Google Sign-In.</span></div>';
    }
    return;
  }

  const renderGsi = () => {
    if (!window.google || !window.google.accounts || !window.google.accounts.id) return false;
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
          const next = new URLSearchParams(window.location.search).get('next');
          window.location.href = next || res.data.redirect_to || '/dashboard';
        } catch (err) {
          if (statusEl) statusEl.innerHTML = `<div class="alert alert--error">${err.message}</div>`;
        }
      },
    });
    window.google.accounts.id.renderButton(btnContainer, {
      theme: 'outline',
      size: 'large',
      width: 320,
      text: 'continue_with',
    });
    return true;
  };

  if (!renderGsi()) {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = renderGsi;
    script.onerror = () => {
      if (statusEl) statusEl.innerHTML = '<div class="alert alert--error">Unable to load Google Identity Services. Check network connectivity.</div>';
    };
    document.head.appendChild(script);
  }
}
