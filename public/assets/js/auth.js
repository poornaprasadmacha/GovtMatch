/**
 * GovtMatch by CEERAS - Authentication & Google Identity Services Helper
 */

import { apiRequest, getConfig } from './api.js';
import { showToast } from './utils.js';

export async function getSessionState() {
  try {
    const res = await apiRequest('/api/auth/session');
    return res.data;
  } catch {
    return { authenticated: false, user: null, demo_mode: false };
  }
}

export async function logoutUser(redirectTo = '/login.html') {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } catch {}
  window.location.href = redirectTo;
}

export async function requireUserSession() {
  const session = await getSessionState();
  if (!session.authenticated || !session.user) {
    window.location.href = `/login.html?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    return null;
  }
  return session;
}

export async function requireAdminSession() {
  const session = await getSessionState();
  if (!session.authenticated || !session.user || !session.user.admin_role) {
    window.location.href = '/admin/login.html';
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
          const next = new URLSearchParams(window.location.search).get('next');
          window.location.href = next || res.data.redirect_to || '/dashboard.html';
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
