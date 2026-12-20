import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initClerkSignIn, safeNext } from '../public/assets/js/auth.js';

test('Headless Clerk auth abstraction loads publishable key and completes signup OTP directly to dashboard', async () => {
  const original = {
    window: globalThis.window,
    document: globalThis.document,
    fetch: globalThis.fetch,
    location: globalThis.location,
  };
  const key = 'pk_test_example';
  const scripts = [];
  const formHtml = [];
  const statusEl = { innerHTML: '', children: [], replaceChildren() { this.innerHTML = ''; this.children = []; }, append(n) { this.children.push(n); } };
  const containerEl = {
    _html: '',
    listeners: {},
    set innerHTML(val) { this._html = val; formHtml.push(val); },
    get innerHTML() { return this._html; },
    replaceChildren() { this._html = ''; },
    querySelector(sel) {
      if (sel === '#auth-google-btn') return { addEventListener: () => {} };
      if (sel === '#auth-forgot-btn') return null;
      if (sel === '#auth-toggle-otp') return null;
      if (sel === '#auth-password') return { type: 'password', value: 'StrongPass123!' };
      if (sel === '#auth-name') return { value: 'Aarav Sharma' };
      if (sel === '#auth-email') return { value: 'aarav@example.in' };
      if (sel === '#auth-submit-btn') return { disabled: false, textContent: '' };
      if (sel === '#auth-resend-btn') return { isConnected: false, disabled: false, textContent: '', addEventListener: () => {} };
      if (sel === '#auth-back-btn') return { addEventListener: () => {} };
      if (sel === '.auth-inline-alert') return { hidden: true, textContent: '' };
      if (sel === '#auth-main-form') return { addEventListener: (ev, fn) => { this.listeners.main = fn; } };
      if (sel === '#auth-otp-form') return { addEventListener: (ev, fn) => { this.listeners.otp = fn; } };
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '.auth-otp-input') return ['1', '2', '3', '4', '5', '6'].map((d) => ({ value: d, addEventListener: () => {}, focus: () => {} }));
      return [];
    },
  };
  const elements = { signIn: containerEl, status: statusEl };
  let exchanged = false;
  let replacedTo = '';
  let setActiveId = '';
  const signUpDraft = {
    async prepareEmailAddressVerification() {},
    async attemptEmailAddressVerification({ code }) {
      assert.equal(code, '123456');
      return { status: 'complete', createdSessionId: 'sess_new_1' };
    },
  };

  globalThis.window = { location: { origin: 'https://govtmatch.ceeras.in', search: '' } };
  globalThis.location = {
    origin: 'https://govtmatch.ceeras.in',
    search: '',
    hash: '',
    replace(dest) { replacedTo = dest; },
  };
  globalThis.document = {
    cookie: 'gm_csrf=csrf123',
    getElementById: (id) => elements[id],
    createElement: () => ({ dataset: {} }),
    head: {
      appendChild(script) {
        scripts.push(script);
        globalThis.window.Clerk = {
          load: async () => {},
          addListener: () => {},
          session: null,
          async setActive({ session }) {
            setActiveId = session;
            this.session = { status: 'active', getToken: async () => 'jwt_clerk_test' };
          },
          client: {
            signIn: { async create() { return { status: 'complete', createdSessionId: 'sess_in_1' }; } },
            signUp: { async create() { return signUpDraft; } },
          },
        };
        queueMicrotask(() => script.onload());
      },
    },
  };
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/auth/clerk')) {
      exchanged = true;
      return new Response(JSON.stringify({
        success: true,
        data: { user: { user_id: 'USR_1', email: 'aarav@example.in', role: 'USER', is_premium: false }, is_new: true },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      data: { clerk_publishable_key: key, clerk_frontend_api: 'example.clerk.accounts.dev' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    await initClerkSignIn({ buttonContainerId: 'signIn', statusContainerId: 'status', signUp: true });
    assert.equal(scripts.length, 1);
    assert.match(scripts[0].src, /\/clerk\.browser\.js$/);
    assert.equal(scripts[0].dataset.clerkPublishableKey, key);
    assert.ok(formHtml[0].includes('auth-oauth-btn'));
    assert.ok(formHtml[0].includes('Continue with Google'));
    await containerEl.listeners.main({ preventDefault: () => {} });
    assert.ok(containerEl._html.includes('auth-otp-input'));
    await containerEl.listeners.otp({ preventDefault: () => {} });
    assert.equal(setActiveId, 'sess_new_1');
    assert.equal(exchanged, true);
    assert.equal(replacedTo, '/dashboard');

    // Verify CSS rules include light borders for inputs/OTP boxes and zero shadows.
    const layoutCss = fs.readFileSync('public/assets/css/layout.css', 'utf8');
    assert.match(layoutCss, /\.auth-oauth-btn\s*\{[^}]*border:\s*1px solid var\(--border-strong\)/);
    assert.match(layoutCss, /\.auth-otp-input\s*\{[^}]*border:\s*1px solid var\(--border-strong\)/);
    assert.ok(!/box-shadow\s*:/i.test(layoutCss));
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Sign-in retains local deep links and rejects unsafe or looping return destinations', () => {
  const previous = globalThis.location;
  try {
    globalThis.location = new URL('https://govtmatch.ceeras.in/login');
    assert.equal(safeNext('/jobs?q=clerk#results'), '/jobs?q=clerk#results');
    for (const path of ['//other.example', '/a/..//other.example', '/login', '/signup', '/admin/login', '/\\other.example', 'https://other.example']) {
      assert.equal(safeNext(path), '');
    }
  } finally {
    if (previous) globalThis.location = previous;
    else delete globalThis.location;
  }
});
