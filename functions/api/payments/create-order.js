import { jsonResponse } from '../../_shared/security.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { executeDbAction } from '../../_shared/database.js';
import { createRazorpayOrder } from '../../_shared/razorpay.js';

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  if (auth.actor.is_premium) {
    return jsonResponse({ error: 'ALREADY_ACTIVE', message: 'Your account already has Premium access.' }, 409);
  }

  const body = await request.json().catch(() => ({}));
  const planId = body.plan_id || 'PLAN_ANNUAL_49';

  // Fetch authoritative plan from database (never trust frontend price!)
  const plansRes = await executeDbAction(env, 'listPlans', {});
  const plan = (plansRes.data || []).find((p) => p.plan_id === planId && String(p.active) !== 'false');
  if (!plan) {
    return jsonResponse({ error: 'PLAN_NOT_FOUND', message: 'Selected membership plan is unavailable.' }, 404);
  }

  const amountPaise = Number(plan.price_paise);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    return jsonResponse({ error: 'INVALID_PLAN_PRICE', message: 'Invalid plan amount.' }, 500);
  }

  let order;
  try {
    order = await createRazorpayOrder(env, {
      amountPaise,
      currency: plan.currency || 'INR',
      receipt: `gm_${auth.actor.user_id.slice(-8)}_${Date.now()}`,
      notes: {
        user_id: auth.actor.user_id,
        plan_id: plan.plan_id,
        product: 'GovtMatch Premium Annual',
      },
    });
  } catch (err) {
    return jsonResponse({ error: err.code || 'PAYMENT_ORDER_ERROR', message: err.message }, err.status || 502);
  }

  // Persist the checkout against the authenticated account, never a client-supplied user ID.
  await executeDbAction(env, 'createPendingPayment', {
    user_id: auth.actor.user_id,
    plan_id: plan.plan_id,
    razorpay_order_id: order.id,
    amount_paise: amountPaise,
    currency: plan.currency || 'INR',
  }, auth.actor);

  return jsonResponse({
    data: {
      order_id: order.id,
      amount_paise: order.amount,
      currency: order.currency,
      key_id: env.RAZORPAY_KEY_ID,
      plan_name: plan.plan_name,
      prefill: {
        name: auth.actor.full_name || '',
        email: auth.actor.email || '',
      },
    },
  }, 201);
}
