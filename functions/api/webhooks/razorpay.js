import { jsonResponse, sha256Hex } from '../../_shared/security.js';
import { callAppsScript } from '../../_shared/appsScriptClient.js';
import { verifyRazorpayWebhookSignature } from '../../_shared/razorpay.js';

/**
 * Razorpay Webhook Handler
 * Verifies X-Razorpay-Signature against exact raw request body.
 */
export async function onRequestPost({ request, env }) {
  const rawBody = await request.text();
  const signature = request.headers.get('X-Razorpay-Signature') || '';
  const webhookSecret = String(env.RAZORPAY_WEBHOOK_SECRET || '').trim();

  if (!webhookSecret) {
    return jsonResponse({ error: 'WEBHOOK_UNCONFIGURED', message: 'RAZORPAY_WEBHOOK_SECRET missing.' }, 503);
  }

  const valid = await verifyRazorpayWebhookSignature(webhookSecret, rawBody, signature);
  if (!valid) {
    return jsonResponse({ error: 'INVALID_WEBHOOK_SIGNATURE', message: 'Webhook signature invalid.' }, 401);
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: 'BAD_JSON', message: 'Malformed webhook payload.' }, 400);
  }

  const eventType = event.event || '';
  const paymentEntity = event.payload?.payment?.entity || {};
  const refundEntity = event.payload?.refund?.entity || {};
  const payloadHash = await sha256Hex(rawBody);

  // Deduplicate webhook delivery
  const evtRes = await callAppsScript(env, 'recordPaymentEvent', {
    event_type: eventType,
    provider_payment_id: paymentEntity.id || refundEntity.payment_id || '',
    provider_order_id: paymentEntity.order_id || '',
    payload_hash: payloadHash,
  });

  if (evtRes.data?.duplicate) {
    return jsonResponse({ data: { duplicate: true }, message: 'Webhook already processed.' });
  }

  if (eventType === 'payment.captured' || eventType === 'order.paid') {
    if (paymentEntity.order_id && paymentEntity.id && paymentEntity.status === 'captured') {
      await callAppsScript(env, 'activatePaymentAndSubscription', {
        razorpay_order_id: paymentEntity.order_id,
        razorpay_payment_id: paymentEntity.id,
        amount_paise: paymentEntity.amount,
      });
    }
  } else if (eventType === 'refund.processed' || eventType === 'refund.created') {
    const pid = refundEntity.payment_id || paymentEntity.id;
    if (pid) {
      await callAppsScript(env, 'updatePaymentRefund', {
        razorpay_payment_id: pid,
        refund_status: 'REFUNDED',
      });
    }
  }

  return jsonResponse({ data: { processed: true, event: eventType } });
}
