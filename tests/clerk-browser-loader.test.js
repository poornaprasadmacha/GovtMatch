import test from 'node:test';
import assert from 'node:assert/strict';
import { initClerkSignIn } from '../public/assets/js/auth.js';

test('Clerk browser SDK receives its publishable key before loading', async () => {
  const original = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch };
  const key = 'pk_test_example';
  const scripts = [];
  const elements = { signIn: { innerHTML: '' }, status: { innerHTML: '' } };
  let mounted = false;
  globalThis.window = { __internal_ClerkUICtor: {} };
  globalThis.document = {
    getElementById: id => elements[id],
    createElement: () => ({ dataset: {} }),
    head: {
      appendChild(script) {
        scripts.push(script);
        globalThis.window.Clerk = {
          load: async () => {},
          addListener: () => {},
          mountSignIn: () => { mounted = true; },
        };
        queueMicrotask(() => script.onload());
      },
    },
  };
  globalThis.fetch = async () => new Response(JSON.stringify({
    data: { clerk_publishable_key: key, clerk_frontend_api: 'example.clerk.accounts.dev' },
  }));
  try {
    await initClerkSignIn({ buttonContainerId: 'signIn', statusContainerId: 'status' });
    assert.equal(scripts.length, 1);
    assert.match(scripts[0].src, /\/clerk\.browser\.js$/);
    assert.equal(scripts[0].dataset.clerkPublishableKey, key);
    assert.equal(mounted, true);
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});
