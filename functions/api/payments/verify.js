import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';
import { verifyRazorpayPaymentSignature, fetchRazorpayPayment } from '../../_shared/razorpay.js';
import { invalidateUserEdgeCaches } from '../../_shared/dataCache.js';

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => ({}));
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return jsonResponse({ error: 'BAD_REQUEST', message: 'Missing Razorpay payment verification parameters.' }, 400);
  }

  const sigValid = await verifyRazorpayPaymentSignature(
    String(env.RAZORPAY_KEY_SECRET || '').trim(),
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature
  );
  if (!sigValid) {
    return jsonResponse({ error: 'INVALID_SIGNATURE', message: 'Payment signature verification failed.' }, 400);
  }

  // Verify actual payment status directly with Razorpay API
  let payment;
  try {
    payment = await fetchRazorpayPayment(env, razorpay_payment_id);
  } catch (err) {
    return jsonResponse({ error: 'RAZORPAY_FETCH_FAILED', message: err.message }, 502);
  }

  if (payment.status !== 'captured') {
    return jsonResponse({
      error: 'PAYMENT_NOT_CAPTURED',
      message: `Payment status is "${payment.status}". Membership is activated only after captured payment.`,
    }, 402);
  }

  if (payment.order_id !== razorpay_order_id || payment.currency !== 'INR') {
    return jsonResponse({ error: 'PAYMENT_MISMATCH', message: 'Payment order or currency mismatch.' }, 400);
  }

  const activationRes = await callAppsScript(env, 'activatePaymentAndSubscription', {
    user_id: auth.actor.user_id,
    razorpay_order_id,
    razorpay_payment_id,
    amount_paise: payment.amount,
  }, auth.actor);
  await invalidateUserEdgeCaches(request.url, auth.actor.user_id);

  return jsonResponse({
    data: activationRes.data,
    message: 'Payment verified and GovtMatch Premium membership activated.',
  });
}
