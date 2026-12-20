/**
 * GovtMatch - First-Party Auth UI & Provider Abstraction Layer
 * Renders zero-delay GovtMatch Sign-In / Sign-Up forms (flat zero-shadow Google OAuth,
 * light-bordered email/password inputs, and 6-digit OTP boxes) while encapsulating
 * headless Clerk SDK calls and direct session activation.
 */

let providerPromise = null;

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
    script.onerror = () => reject(new Error('Unable to load authentication service. Please try again.'));
    document.head.appendChild(script);
  });
}

function escapeText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function providerErrorMessage(err, fallback = 'We couldn\u2019t complete that request. Please try again.') {
  const first = err?.errors?.[0];
  return first?.longMessage || first?.message || err?.message || fallback;
}

/**
 * Load and initialize headless Clerk JS SDK (omits external @clerk/ui bundle for speed & UI abstraction).
 */
export async function loadAuthProvider(publishableKey, fapiHost) {
  if (!publishableKey) return null;
  if (providerPromise) return providerPromise;
  providerPromise = (async () => {
    const host = fapiHost || parseClerkFrontendApiHost(publishableKey);
    if (!/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('Invalid authentication domain.');
    if (!window.Clerk) {
      await loadScriptTag(`https://${host}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`, publishableKey);
    }
    if (!window.Clerk) throw new Error('Unable to initialize authentication SDK.');
    const client = typeof window.Clerk === 'function' ? new window.Clerk(publishableKey) : window.Clerk;
    if (typeof client.load === 'function') {
      await client.load({ publishableKey });
    }
    return client;
  })().catch((err) => {
    providerPromise = null;
    throw err;
  });
  return providerPromise;
}

/**
 * Warm headless auth script concurrently while checking backend session state.
 */
export function prefetchAuthProvider(config) {
  if (typeof document === 'undefined' || !config?.clerk_publishable_key) return;
  loadAuthProvider(config.clerk_publishable_key, config.clerk_frontend_api).catch(() => {});
}

const GOOGLE_MARK_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
  <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.31h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.65Z"/>
  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"/>
  <path fill="#FBBC05" d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1Z"/>
  <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.69 1.28 6.61l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"/>
</svg>`;

function bindSixDigitOtpInputs(container, onComplete) {
  const inputs = Array.from(container.querySelectorAll('.auth-otp-input'));
  const readCode = () => inputs.map((el) => el.value.trim()).join('');

  const fillFromString = (startIndex, raw) => {
    const digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return;
    let cursor = startIndex;
    for (const digit of digits) {
      if (cursor >= inputs.length) break;
      inputs[cursor].value = digit;
      cursor++;
    }
    const focusIdx = Math.min(cursor, inputs.length - 1);
    inputs[focusIdx]?.focus();
    const code = readCode();
    if (code.length === 6) onComplete?.(code);
  };

  inputs.forEach((input, idx) => {
    input.addEventListener('input', (event) => {
      const cleaned = input.value.replace(/\D/g, '');
      if (cleaned.length > 1) {
        input.value = '';
        fillFromString(idx, cleaned);
        return;
      }
      input.value = cleaned;
      if (cleaned && idx < inputs.length - 1) {
        inputs[idx + 1].focus();
      }
      if (event.inputType !== 'deleteContentBackward' && readCode().length === 6) {
        onComplete?.(readCode());
      }
    });

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Backspace' && !input.value && idx > 0) {
        inputs[idx - 1].value = '';
        inputs[idx - 1].focus();
      } else if (event.key === 'ArrowLeft' && idx > 0) {
        event.preventDefault();
        inputs[idx - 1].focus();
      } else if (event.key === 'ArrowRight' && idx < inputs.length - 1) {
        event.preventDefault();
        inputs[idx + 1].focus();
      }
    });

    input.addEventListener('paste', (event) => {
      const text = event.clipboardData?.getData('text') || '';
      const digits = text.replace(/\D/g, '');
      if (!digits) return;
      event.preventDefault();
      fillFromString(digits.length === 6 ? 0 : idx, digits);
    });
  });

  return { readCode, focusFirst: () => inputs[0]?.focus() };
}

/**
 * Render GovtMatch-owned first-party Sign-In / Sign-Up UI backed by headless Clerk auth.
 */
export function mountFirstPartyAuthForm({
  container,
  statusEl,
  getClient,
  signUp = false,
  adminLogin = false,
  callback = '/login?complete=1',
  suffix = '',
  onAuthenticated,
}) {
  if (!container) return;
  if (statusEl) statusEl.replaceChildren();

  let mode = signUp ? 'signup' : 'signin-password'; // 'signup' | 'signin-password' | 'signin-otp' | 'otp-verify' | 'reset-request' | 'reset-verify'
  let emailValue = '';
  let pendingResource = null;
  let resendTimer = null;
  let resendCooldown = 0;

  const stopTimer = () => {
    if (resendTimer) {
      clearInterval(resendTimer);
      resendTimer = null;
    }
  };

  const setError = (msg) => {
    const box = container.querySelector('.auth-inline-alert');
    if (!box) return;
    if (!msg) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    box.hidden = false;
    box.textContent = msg;
  };

  const setBusy = (btn, busy, idleLabel, busyLabel) => {
    if (!btn) return;
    btn.disabled = busy;
    btn.textContent = busy ? busyLabel : idleLabel;
  };

  const finishActiveSession = async (client, sessionId, btn) => {
    setBusy(btn, true, '', 'Opening dashboard\u2026');
    if (sessionId && typeof client.setActive === 'function') {
      await client.setActive({ session: sessionId });
    }
    await onAuthenticated(client);
  };

  const startGoogleOAuth = async (btn) => {
    setError('');
    setBusy(btn, true, 'Continue with Google', 'Connecting Google\u2026');
    try {
      const client = await getClient();
      const target = signUp ? client?.client?.signUp : client?.client?.signIn;
      if (typeof target?.authenticateWithRedirect === 'function') {
        const originUrl = new URL(callback, window.location.origin).toString();
        await target.authenticateWithRedirect({
          strategy: 'oauth_google',
          redirectUrl: originUrl,
          redirectUrlComplete: originUrl,
        });
        return;
      }
      throw new Error('Google sign-in is unavailable right now.');
    } catch (err) {
      setBusy(btn, false, 'Continue with Google', '');
      setError(providerErrorMessage(err));
    }
  };

  const renderForm = () => {
    stopTimer();
    const oauthButtonHtml = `
      <button type="button" id="auth-google-btn" class="auth-oauth-btn">
        ${GOOGLE_MARK_SVG}
        <span>Continue with Google</span>
      </button>
      <div class="auth-divider" aria-hidden="true"><span>or</span></div>
    `;

    if (mode === 'otp-verify' || mode === 'reset-verify') {
      const isReset = mode === 'reset-verify';
      container.innerHTML = `
        <div class="auth-form-head">
          <h1 class="auth-form-title">${isReset ? 'Reset your password' : 'Verify your email'}</h1>
          <p class="auth-form-sub">Enter the 6-digit code sent to <strong>${escapeText(emailValue)}</strong>.</p>
        </div>
        <div class="auth-inline-alert alert alert--error" role="alert" hidden></div>
        <form id="auth-otp-form" class="auth-form" novalidate>
          <div class="form-group">
            <label class="form-label" id="otp-group-label">6-digit verification code</label>
            <div class="auth-otp-grid" role="group" aria-labelledby="otp-group-label">
              ${[1, 2, 3, 4, 5, 6].map((n) => `
                <input
                  type="text"
                  inputmode="numeric"
                  pattern="[0-9]*"
                  maxlength="1"
                  class="auth-otp-input"
                  aria-label="Digit ${n} of 6"
                  ${n === 1 ? 'autocomplete="one-time-code"' : 'autocomplete="off"'}
                  required
                >
              `).join('')}
            </div>
          </div>
          ${isReset ? `
            <div class="form-group">
              <label class="form-label" for="auth-new-password">New password</label>
              <input id="auth-new-password" type="password" class="form-control auth-input" minlength="8" autocomplete="new-password" placeholder="At least 8 characters" required>
            </div>
          ` : ''}
          <button type="submit" id="auth-submit-btn" class="btn btn--primary btn--block">
            ${isReset ? 'Update password & sign in' : 'Verify & continue'}
          </button>
          <div class="auth-mode-row">
            <button type="button" id="auth-resend-btn" class="auth-text-btn">Resend code</button>
            <button type="button" id="auth-back-btn" class="auth-text-btn">Use different email</button>
          </div>
        </form>
      `;

      const form = container.querySelector('#auth-otp-form');
      const submitBtn = container.querySelector('#auth-submit-btn');
      const resendBtn = container.querySelector('#auth-resend-btn');
      const backBtn = container.querySelector('#auth-back-btn');
      let submitting = false;

      const submitOtp = async (forcedCode = '') => {
        if (submitting) return;
        const code = (forcedCode || otpCtrl.readCode()).trim();
        if (!/^\d{6}$/.test(code)) {
          setError('Enter all 6 digits from your verification email.');
          otpCtrl.focusFirst();
          return;
        }
        const idleText = isReset ? 'Update password & sign in' : 'Verify & continue';
        submitting = true;
        setError('');
        setBusy(submitBtn, true, idleText, 'Verifying\u2026');
        try {
          const client = await getClient();
          let result;
          if (isReset) {
            const newPassword = container.querySelector('#auth-new-password')?.value || '';
            if (newPassword.length < 8) throw new Error('Enter a new password of at least 8 characters.');
            result = await pendingResource.attemptFirstFactor({
              strategy: 'reset_password_email_code',
              code,
              password: newPassword,
            });
          } else if (signUp) {
            result = await pendingResource.attemptEmailAddressVerification({ code });
          } else {
            result = await pendingResource.attemptFirstFactor({ strategy: 'email_code', code });
          }

          if (result?.status === 'complete' && result?.createdSessionId) {
            await finishActiveSession(client, result.createdSessionId, submitBtn);
            return;
          }
          throw new Error('Verification is incomplete. Please try requesting a new code.');
        } catch (err) {
          submitting = false;
          setBusy(submitBtn, false, idleText, '');
          setError(providerErrorMessage(err, 'Invalid or expired verification code.'));
        }
      };

      const otpCtrl = bindSixDigitOtpInputs(container, (completedCode) => {
        if (!isReset) submitOtp(completedCode);
      });
      otpCtrl.focusFirst();

      form?.addEventListener('submit', (e) => {
        e.preventDefault();
        return submitOtp();
      });

      const startResendCooldown = () => {
        resendCooldown = 30;
        const update = () => {
          if (!resendBtn.isConnected) return stopTimer();
          if (resendCooldown <= 0) {
            resendBtn.disabled = false;
            resendBtn.textContent = 'Resend code';
            stopTimer();
          } else {
            resendBtn.disabled = true;
            resendBtn.textContent = `Resend in ${resendCooldown}s`;
            resendCooldown--;
          }
        };
        update();
        resendTimer = setInterval(update, 1000);
      };
      startResendCooldown();

      resendBtn?.addEventListener('click', async () => {
        setError('');
        try {
          if (isReset) {
            await pendingResource.prepareFirstFactor({
              strategy: 'reset_password_email_code',
              emailAddressId: pendingResource.emailAddressIdRef,
            });
          } else if (signUp) {
            await pendingResource.prepareEmailAddressVerification({ strategy: 'email_code' });
          } else {
            await pendingResource.prepareFirstFactor({
              strategy: 'email_code',
              emailAddressId: pendingResource.emailAddressIdRef,
            });
          }
          startResendCooldown();
        } catch (err) {
          setError(providerErrorMessage(err, 'Could not resend verification code.'));
        }
      });

      backBtn?.addEventListener('click', () => {
        mode = signUp ? 'signup' : 'signin-password';
        renderForm();
      });
      return;
    }

    if (mode === 'reset-request') {
      container.innerHTML = `
        <div class="auth-form-head">
          <h1 class="auth-form-title">Reset password</h1>
          <p class="auth-form-sub">Enter your email address to receive a 6-digit reset code.</p>
        </div>
        <div class="auth-inline-alert alert alert--error" role="alert" hidden></div>
        <form id="auth-reset-form" class="auth-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="auth-email">Email address</label>
            <input id="auth-email" type="email" class="form-control auth-input" value="${escapeText(emailValue)}" autocomplete="email" placeholder="you@example.com" required>
          </div>
          <button type="submit" id="auth-submit-btn" class="btn btn--primary btn--block">Send reset code</button>
          <div class="auth-mode-row">
            <button type="button" id="auth-back-signin" class="auth-text-btn">Back to sign in</button>
          </div>
        </form>
      `;
      const submitBtn = container.querySelector('#auth-submit-btn');
      container.querySelector('#auth-back-signin')?.addEventListener('click', () => {
        mode = 'signin-password';
        renderForm();
      });
      container.querySelector('#auth-reset-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        emailValue = (container.querySelector('#auth-email')?.value || '').trim();
        if (!emailValue) return setError('Enter your email address.');
        setError('');
        setBusy(submitBtn, true, 'Send reset code', 'Sending code\u2026');
        try {
          const client = await getClient();
          const res = await client.client.signIn.create({ identifier: emailValue });
          const factor = (res.supportedFirstFactors || []).find((f) => f.strategy === 'reset_password_email_code');
          if (!factor?.emailAddressId) throw new Error('Password reset is unavailable for this account.');
          await res.prepareFirstFactor({ strategy: 'reset_password_email_code', emailAddressId: factor.emailAddressId });
          res.emailAddressIdRef = factor.emailAddressId;
          pendingResource = res;
          mode = 'reset-verify';
          renderForm();
        } catch (err) {
          setBusy(submitBtn, false, 'Send reset code', '');
          setError(providerErrorMessage(err));
        }
      });
      return;
    }

    const isSignup = mode === 'signup';
    const isOtpSignIn = mode === 'signin-otp';
    const heading = adminLogin
      ? 'Administrator sign in'
      : isSignup ? 'Create your account' : 'Sign in to GovtMatch';
    const subtitle = adminLogin
      ? ''
      : isSignup
        ? 'Get personalised eligibility matches, alerts and scorecards.'
        : 'Continue to your personalised government job dashboard.';
    const submitIdle = isSignup ? 'Create account' : isOtpSignIn ? 'Send 6-digit code' : 'Sign in';

    container.innerHTML = `
      <div class="auth-form-head">
        <h1 class="auth-form-title">${heading}</h1>
        ${subtitle ? `<p class="auth-form-sub">${subtitle}</p>` : ''}
      </div>
      ${oauthButtonHtml}
      <div class="auth-inline-alert alert alert--error" role="alert" hidden></div>
      <form id="auth-main-form" class="auth-form" novalidate>
        ${isSignup ? `
          <div class="form-group">
            <label class="form-label" for="auth-name">Full name <span class="auth-optional">(optional)</span></label>
            <input id="auth-name" type="text" class="form-control auth-input" autocomplete="name" placeholder="e.g., Aarav Sharma">
          </div>
        ` : ''}
        <div class="form-group">
          <label class="form-label" for="auth-email">Email address</label>
          <input id="auth-email" type="email" class="form-control auth-input" value="${escapeText(emailValue)}" autocomplete="email" placeholder="you@example.com" required>
        </div>
        ${!isOtpSignIn ? `
          <div class="form-group">
            <div class="auth-label-row">
              <label class="form-label" for="auth-password">Password</label>
              ${!isSignup ? '<button type="button" id="auth-forgot-btn" class="auth-text-btn">Forgot password?</button>' : ''}
            </div>
            <div class="auth-pw-wrap">
              <input id="auth-password" type="password" class="form-control auth-input" ${isSignup ? 'minlength="8"' : ''} autocomplete="${isSignup ? 'new-password' : 'current-password'}" placeholder="${isSignup ? 'At least 8 characters' : 'Enter your password'}" required>
              <button type="button" id="auth-pw-toggle" class="auth-pw-toggle" aria-label="Show password">Show</button>
            </div>
          </div>
        ` : ''}
        <div id="clerk-captcha"></div>
        <button type="submit" id="auth-submit-btn" class="btn btn--primary btn--block">${submitIdle}</button>
        ${!isSignup ? `
          <div class="auth-mode-row">
            <button type="button" id="auth-toggle-otp" class="auth-text-btn">
              ${isOtpSignIn ? 'Sign in with password instead' : 'Sign in with 6-digit email code'}
            </button>
          </div>
        ` : ''}
      </form>
      ${!adminLogin ? `
        <div class="auth-switch-footer">
          ${isSignup
            ? `<span>Already have an account?</span> <a href="/login${escapeText(suffix)}">Sign in</a>`
            : `<span>New to GovtMatch?</span> <a href="/signup${escapeText(suffix)}">Create account</a>`}
        </div>
      ` : ''}
    `;

    container.querySelector('#auth-google-btn')?.addEventListener('click', (e) => startGoogleOAuth(e.currentTarget));
    container.querySelector('#auth-forgot-btn')?.addEventListener('click', () => {
      emailValue = (container.querySelector('#auth-email')?.value || '').trim();
      mode = 'reset-request';
      renderForm();
    });
    container.querySelector('#auth-toggle-otp')?.addEventListener('click', () => {
      emailValue = (container.querySelector('#auth-email')?.value || '').trim();
      mode = isOtpSignIn ? 'signin-password' : 'signin-otp';
      renderForm();
    });

    const pwInput = container.querySelector('#auth-password');
    const pwToggle = container.querySelector('#auth-pw-toggle');
    pwToggle?.addEventListener('click', () => {
      if (!pwInput) return;
      const show = pwInput.type === 'password';
      pwInput.type = show ? 'text' : 'password';
      pwToggle.textContent = show ? 'Hide' : 'Show';
      pwToggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });

    const submitBtn = container.querySelector('#auth-submit-btn');
    container.querySelector('#auth-main-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      emailValue = (container.querySelector('#auth-email')?.value || '').trim();
      if (!emailValue) {
        setError('Enter your email address.');
        container.querySelector('#auth-email')?.focus();
        return;
      }

      const password = pwInput?.value || '';
      if (!isOtpSignIn && !password) {
        setError('Enter your password.');
        pwInput?.focus();
        return;
      }
      if (isSignup && password.length < 8) {
        setError('Password must be at least 8 characters.');
        pwInput?.focus();
        return;
      }

      setError('');
      setBusy(submitBtn, true, submitIdle, isSignup ? 'Creating account\u2026' : isOtpSignIn ? 'Sending code\u2026' : 'Signing in\u2026');
      try {
        const client = await getClient();
        if (isSignup) {
          const fullName = (container.querySelector('#auth-name')?.value || '').trim();
          const parts = fullName ? fullName.split(/\s+/) : [];
          const firstName = parts[0] || '';
          const lastName = parts.slice(1).join(' ');
          const res = await client.client.signUp.create({
            emailAddress: emailValue,
            password,
            ...(firstName ? { firstName } : {}),
            ...(lastName ? { lastName } : {}),
          });
          if (res?.status === 'complete' && res?.createdSessionId) {
            await finishActiveSession(client, res.createdSessionId, submitBtn);
            return;
          }
          await res.prepareEmailAddressVerification({ strategy: 'email_code' });
          pendingResource = res;
          mode = 'otp-verify';
          renderForm();
          return;
        }

        if (isOtpSignIn) {
          const res = await client.client.signIn.create({ identifier: emailValue });
          const factor = (res.supportedFirstFactors || []).find((f) => f.strategy === 'email_code');
          if (!factor?.emailAddressId) {
            throw new Error('Email code sign-in is unavailable for this account. Try password or Google.');
          }
          await res.prepareFirstFactor({ strategy: 'email_code', emailAddressId: factor.emailAddressId });
          res.emailAddressIdRef = factor.emailAddressId;
          pendingResource = res;
          mode = 'otp-verify';
          renderForm();
          return;
        }

        const res = await client.client.signIn.create({ identifier: emailValue, password });
        if (res?.status === 'complete' && res?.createdSessionId) {
          await finishActiveSession(client, res.createdSessionId, submitBtn);
          return;
        }
        throw new Error('Additional verification required. Try signing in with Google or an email code.');
      } catch (err) {
        setBusy(submitBtn, false, submitIdle, '');
        setError(providerErrorMessage(err));
      }
    });
  };

  renderForm();
}

/**
 * Fallback Google Identity Services renderer when Clerk is unconfigured.
 */
export function mountLegacyGoogleButton({ container, clientId, onCredential, onError }) {
  const renderGsi = () => {
    if (!window.google?.accounts?.id) return false;
    if (container) container.innerHTML = '';
    window.google.accounts.id.initialize({ client_id: clientId, callback: onCredential });
    window.google.accounts.id.renderButton(container, { theme: 'outline', size: 'large', width: 320, text: 'continue_with' });
    return true;
  };
  if (renderGsi()) return Promise.resolve();
  return loadScriptTag('https://accounts.google.com/gsi/client').then(() => {
    if (!renderGsi()) throw new Error('Unable to load sign-in SDK.');
  }).catch(onError);
}
