/**
 * GovtMatch - Pricing, Razorpay Checkout & Membership Status
 */

import { apiRequest, getConfig } from './api.js?v=20261217h';
import { getSessionState, requireUserSession, logoutUser, getCachedUserHint } from './auth.js?v=20261217h';
import { mountPublicShell, mountUserShell } from './components.js?v=20261226e';
import { esc, formatDate, showToast } from './utils.js?v=20261217h';

function loadRazorpaySdk() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(window.Razorpay);
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(window.Razorpay);
    s.onerror = () => reject(new Error('Failed to load Razorpay Checkout SDK.'));
    document.head.appendChild(s);
  });
}

export async function startRazorpayCheckout(planId = 'PLAN_ANNUAL_49') {
  const session = await getSessionState();
  if (!session.authenticated) {
    window.location.href = `/login?next=${encodeURIComponent('/pricing')}`;
    return;
  }
  const config = await getConfig();
  if (!config.razorpay_key_id) {
    showToast('Razorpay keys are not configured yet.', 'error');
    return;
  }

  try {
    const orderRes = await apiRequest('/api/payments/create-order', {
      method: 'POST',
      body: JSON.stringify({ plan_id: planId }),
    });
    const order = orderRes.data;
    const Razorpay = await loadRazorpaySdk();

    const rzp = new Razorpay({
      key: order.key_id,
      amount: order.amount_paise,
      currency: order.currency,
      name: 'GovtMatch',
      description: 'GovtMatch Premium (1 Year)',
      order_id: order.order_id,
      prefill: order.prefill,
      theme: { color: '#027F81' },
      handler: async (response) => {
        try {
          await apiRequest('/api/payments/verify', {
            method: 'POST',
            body: JSON.stringify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            }),
          });
          window.location.href = `/payment-success?payment_id=${encodeURIComponent(response.razorpay_payment_id)}`;
        } catch (err) {
          window.location.href = `/payment-failed?reason=${encodeURIComponent(err.message)}`;
        }
      },
      modal: {
        ondismiss: () => showToast('Payment cancelled.'),
      },
    });
    rzp.on('payment.failed', (resp) => {
      window.location.href = `/payment-failed?reason=${encodeURIComponent(resp.error?.description || 'Payment failed')}`;
    });
    rzp.open();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

export async function initPricingPage() {
  mountPublicShell({ activePath: '/pricing', user: getCachedUserHint() });
  const [, session] = await Promise.all([
    getConfig().catch(() => ({})),
    getSessionState(),
  ]);
  mountPublicShell({ activePath: '/pricing', user: session.user });

  document.getElementById('buy-premium-btn')?.addEventListener('click', () => startRazorpayCheckout('PLAN_ANNUAL_49'));
}

export async function initMembershipPage() {
  const session = await requireUserSession();
  if (!session) return;
  const config = await getConfig();
  mountUserShell({ activePage: 'membership', user: session.user, onLogout: () => logoutUser(), demoMode: config.demo_mode });

  const root = document.getElementById('membership-root');
  try {
    const [subRes, payRes] = await Promise.all([apiRequest('/api/subscription'), apiRequest('/api/payments/history')]);
    const sub = subRes.data || {};
    const payments = payRes.data || [];

    root.innerHTML = `
      <div class="card card--premium-gradient" style="margin-bottom:12px;">
        <div class="card__header" style="margin-bottom:8px;">
          <div>
            <h2 class="card__title" style="color:#FFFFFF;">GovtMatch Premium</h2>
            <p class="card__subtitle" style="color:#CBD5E1;">&#8377;49/year &middot; Manual renewal</p>
          </div>
          <span class="badge" style="background:#FFFFFF;color:#102A43;">${sub.is_active ? 'Premium active' : 'Free'}</span>
        </div>
        ${sub.is_active
          ? `<p style="font-size:0.875rem;color:#E2E8F0;margin-bottom:10px;">Active until <strong>${esc(formatDate(sub.expiry_date))}</strong>.</p>`
          : `<p style="font-size:0.875rem;color:#E2E8F0;margin-bottom:12px;">Personalised job alerts. Never miss an opportunity.</p>`}
        <button type="button" id="renew-premium-btn" class="btn btn--white btn--sm">
          ${sub.is_active ? 'Renew membership' : 'Upgrade for ₹49'}
        </button>
      </div>

      <div id="history" class="card">
        <h3 class="card__title" style="margin-bottom:8px;">Payment History</h3>
        ${payments.length === 0
          ? '<p style="font-size:0.8125rem;color:var(--text-secondary);">No payments yet.</p>'
          : `<table class="data-table data-table--mobile-cards">
              <thead><tr><th>Date</th><th>Payment ID</th><th>Amount</th><th>Status</th></tr></thead>
              <tbody>
                ${payments.map((p) => `
                  <tr>
                    <td>${esc(formatDate(p.created_at))}</td>
                    <td><code>${esc(p.razorpay_payment_id || p.razorpay_order_id)}</code></td>
                    <td>&#8377;${esc(Math.round(Number(p.amount_paise || 0) / 100))}</td>
                    <td><span class="badge ${p.payment_status === 'CAPTURED' ? 'badge--success' : 'badge--warning'}">${esc(p.payment_status)}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>`}
      </div>
    `;
    document.getElementById('renew-premium-btn')?.addEventListener('click', () => startRazorpayCheckout('PLAN_ANNUAL_49'));
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}
