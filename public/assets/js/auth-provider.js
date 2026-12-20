/**
 * GovtMatch - External Auth UI & SDK Abstraction Layer
 * Isolates third-party identity SDKs (Clerk UI / Google GIS) behind GovtMatch theme tokens,
 * light input & 6-digit OTP borders, flat zero-shadow OAuth controls, and script preloading.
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
    script.onerror = () => reject(new Error('Unable to load secure sign-in. Please try again.'));
    document.head.appendChild(script);
  });
}

/**
 * Load and initialize the external identity SDK once, reusing in-flight promises across boot/logout.
 */
export async function loadAuthProvider(publishableKey, fapiHost) {
  if (!publishableKey) return null;
  if (providerPromise) return providerPromise;
  providerPromise = (async () => {
    const host = fapiHost || parseClerkFrontendApiHost(publishableKey);
    if (!/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('Invalid authentication domain.');
    await Promise.all([
      window.__internal_ClerkUICtor || loadScriptTag('https://' + host + '/npm/@clerk/ui@1/dist/ui.browser.js'),
      window.Clerk || loadScriptTag('https://' + host + '/npm/@clerk/clerk-js@6/dist/clerk.browser.js', publishableKey),
    ]);
    if (!window.Clerk) throw new Error('Unable to initialize authentication SDK.');
    const client = typeof window.Clerk === 'function' ? new window.Clerk(publishableKey) : window.Clerk;
    if (typeof client.load === 'function') {
      await client.load({ publishableKey, ui: { ClerkUI: window.__internal_ClerkUICtor } });
    }
    return client;
  })().catch((err) => {
    providerPromise = null;
    throw err;
  });
  return providerPromise;
}

/**
 * Warm external auth scripts while backend session verification finishes in parallel.
 */
export function prefetchAuthProvider(config) {
  if (typeof document === 'undefined' || !config?.clerk_publishable_key) return;
  loadAuthProvider(config.clerk_publishable_key, config.clerk_frontend_api).catch(() => {});
}

/**
 * Flat zero-shadow GovtMatch appearance rules for inputs, 6-digit OTP boxes, and Google Sign-In.
 */
export function buildAuthAppearance(adminLogin = false) {
  const flatBorderInput = {
    boxShadow: 'none',
    border: '1px solid #CBD5E1',
    borderRadius: '10px',
    backgroundColor: '#FFFFFF',
    color: '#102A43',
    '&:hover': { borderColor: '#94A3B8', boxShadow: 'none' },
    '&:focus': { borderColor: '#027F81', boxShadow: 'none' },
  };

  return {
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
      rootBox: { width: '100%', boxShadow: 'none' },
      cardBox: { width: '100%', boxShadow: 'none', border: 'none' },
      card: { width: '100%', boxShadow: 'none', border: 'none', padding: 0, backgroundColor: 'transparent' },
      header: { alignItems: 'flex-start' },
      headerTitle: { color: '#102A43', fontSize: '1.5rem', fontWeight: 700, textAlign: 'left' },
      headerSubtitle: { color: '#64748B', textAlign: 'left' },
      socialButtonsBlockButton: {
        boxShadow: 'none',
        border: '1px solid #CBD5E1',
        borderRadius: '10px',
        backgroundColor: '#FFFFFF',
        '&:hover': { boxShadow: 'none', backgroundColor: '#F8FAFC', borderColor: '#94A3B8' },
        '&:focus': { boxShadow: 'none', borderColor: '#027F81' },
        '&:active': { boxShadow: 'none' },
      },
      socialButtonsBlockButtonText: { color: '#102A43', fontWeight: 600 },
      formFieldLabel: { fontWeight: 600 },
      formFieldInput: flatBorderInput,
      otpCodeField: { boxShadow: 'none' },
      otpCodeFieldInputs: { gap: '8px' },
      otpCodeFieldInput: { ...flatBorderInput, fontWeight: 600, textAlign: 'center' },
      alternativeMethodsBlockButton: {
        boxShadow: 'none',
        border: '1px solid #CBD5E1',
        borderRadius: '10px',
        '&:hover': { boxShadow: 'none', backgroundColor: '#F8FAFC' },
      },
      formButtonPrimary: {
        boxShadow: 'none',
        '&:hover': { boxShadow: 'none' },
        '&:focus': { boxShadow: 'none' },
      },
      ...(adminLogin ? { footerAction: { display: 'none' } } : {}),
    },
  };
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
