/**
 * GovtMatch by CEERAS - Razorpay Server-Side Payment & Webhook Verification
 */

import { hmacSha256Hex, timingSafeEqual } from './security.js';

/**
 * Create a Razorpay Order on the server (never trust client-supplied amounts).
 */
export async function createRazorpayOrder(env, { amountPaise, currency = 'INR', receipt, notes = {} }) {
  const keyId = String(env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(env.RAZORPAY_KEY_SECRET || '').trim();

  if (!keyId || !keySecret || keyId.includes('replace_me')) {
    const err = new Error('Razorpay credentials are not configured on the server.');
    err.status = 503;
    err.code = 'PAYMENT_UNCONFIGURED';
    throw err;
  }

  const authHeader = 'Basic ' + btoa(`${keyId}:${keySecret}`);
  const resp = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Number(amountPaise),
      currency,
      receipt,
      notes,
    }),
  });

  const data = await resp.json();
  if (!resp.ok) {
    const err = new Error(data.error?.description || 'Failed to create Razorpay order.');
    err.status = 502;
    err.code = 'RAZORPAY_ORDER_FAILED';
    throw err;
  }
  return data;
}

/**
 * Verify Razorpay Checkout signature: HMAC-SHA256(order_id + "|" + payment_id, secret).
 */
export async function verifyRazorpayPaymentSignature(secret, orderId, paymentId, signature) {
  if (!secret || !orderId || !paymentId || !signature) return false;
  const expected = await hmacSha256Hex(secret, `${orderId}|${paymentId}`);
  return timingSafeEqual(expected.toLowerCase(), String(signature).toLowerCase());
}

/**
 * Verify Razorpay Webhook signature against the exact raw request body.
 */
export async function verifyRazorpayWebhookSignature(webhookSecret, rawBody, headerSignature) {
  if (!webhookSecret || !rawBody || !headerSignature) return false;
  const expected = await hmacSha256Hex(webhookSecret, rawBody);
  return timingSafeEqual(expected.toLowerCase(), String(headerSignature).toLowerCase());
}

/**
 * Fetch payment status directly from Razorpay Payments API to confirm capture, amount, currency, and order_id.
 */
export async function fetchRazorpayPayment(env, paymentId) {
  const keyId = String(env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(env.RAZORPAY_KEY_SECRET || '').trim();
  const authHeader = 'Basic ' + btoa(`${keyId}:${keySecret}`);
  const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: authHeader },
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error?.description || 'Failed to verify payment with Razorpay.');
  }
  return data;
}
