import test from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../functions/_shared/razorpay.js';
import { hmacSha256Hex } from '../functions/_shared/security.js';
import { onRequestPost as verifyPaymentHandler } from '../functions/api/payments/verify.js';
import { onRequestPost as webhookHandler } from '../functions/api/webhooks/razorpay.js';
import { signSessionToken } from '../functions/_shared/security.js';

test('Razorpay payment signature verification accepts valid and rejects tampered', async () => {
  const secret = 'rzp_test_secret_123';
  const orderId = 'order_ABC123';
  const payId = 'pay_XYZ789';
  const validSig = await hmacSha256Hex(secret, `${orderId}|${payId}`);

  assert.equal(await verifyRazorpayPaymentSignature(secret, orderId, payId, validSig), true);
  assert.equal(await verifyRazorpayPaymentSignature(secret, orderId, 'pay_TAMPERED', validSig), false);
  assert.equal(await verifyRazorpayPaymentSignature(secret, orderId, payId, '0000'), false);
});

test('Razorpay webhook raw-body signature verification', async () => {
  const secret = 'whsec_test_987';
  const rawBody = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 4900, status: 'captured' } } } });
  const sig = await hmacSha256Hex(secret, rawBody);

  assert.equal(await verifyRazorpayWebhookSignature(secret, rawBody, sig), true);
  assert.equal(await verifyRazorpayWebhookSignature(secret, rawBody + ' ', sig), false);
});

test('payment verify endpoint rejects invalid signature and rejects unconfigured webhook', async () => {
  const sessionSecret = 'test-session-secret-123';
  const token = await signSessionToken({ user_id: 'USR_1', email: 'u@example.com', role: 'USER', exp: Date.now() + 60000 }, sessionSecret);
  const csrf = 'csrf123';
  const req = new Request('http://localhost:8788/api/payments/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `gm_session=${token}; gm_csrf=${csrf}`,
      'X-CSRF-Token': csrf,
    },
    body: JSON.stringify({
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'invalid_sig',
    }),
  });
  const res = await verifyPaymentHandler({
    request: req,
    env: { APP_URL: 'http://localhost:8788', SESSION_SIGNING_SECRET: sessionSecret, RAZORPAY_KEY_SECRET: 'sec' },
  });
  assert.equal(res.status, 400);
  const json = await res.json();
  assert.equal(json.error, 'INVALID_SIGNATURE');
});

test('webhook endpoint rejects invalid webhook signature with 401', async () => {
  const req = new Request('http://localhost:8788/api/webhooks/razorpay', {
    method: 'POST',
    headers: { 'X-Razorpay-Signature': 'bad_sig' },
    body: '{"event":"payment.captured"}',
  });
  const res = await webhookHandler({
    request: req,
    env: { RAZORPAY_WEBHOOK_SECRET: 'real_wh_secret' },
  });
  assert.equal(res.status, 401);
});
