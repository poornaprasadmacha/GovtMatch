/**
 * GovtMatch by CEERAS - Pricing, Razorpay Checkout & Membership History
 */

import { apiRequest, getConfig } from './api.js';
import { getSessionState, requireUserSession, logoutUser } from './auth.js';
import { mountPublicShell, mountUserShell } from './components.js';
import { esc, formatDate, showToast } from './utils.js';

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
    window.location.href = `/login.html?next=${encodeURIComponent('/pricing.html')}`;
    return;
  }
  const config = await getConfig();
  if (!config.razorpay_key_id) {
    showToast('Razorpay payment keys are not configured yet on the server.', 'error');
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
      name: 'GovtMatch by CEERAS',
      description: `${order.plan_name} (Annual Membership)`,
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
          window.location.href = `/payment-success.html?payment_id=${encodeURIComponent(response.razorpay_payment_id)}`;
        } catch (err) {
          window.location.href = `/payment-failed.html?reason=${encodeURIComponent(err.message)}`;
        }
      },
      modal: {
        ondismiss: () => {
          showToast('Payment window closed. Membership was not charged.');
        },
      },
    });
    rzp.on('payment.failed', (resp) => {
      window.location.href = `/payment-failed.html?reason=${encodeURIComponent(resp.error?.description || 'Payment failed')}`;
    });
    rzp.open();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

export async function initPricingPage() {
  mountPublicShell({ activePath: '/pricing.html' });
  const [, session] = await Promise.all([
    getConfig().catch(() => ({})),
    getSessionState(),
  ]);
  if (session.user) {
    mountPublicShell({ activePath: '/pricing.html', user: session.user });
  }

  const buyBtn = document.getElementById('buy-premium-btn');
  buyBtn?.addEventListener('click', () => startRazorpayCheckout('PLAN_ANNUAL_49'));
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
      <div class="card" style="margin-bottom:20px;">
        <div class="card__header">
          <div>
            <h2 class="card__title">GovtMatch Membership Status</h2>
            <p class="card__subtitle">One-time annual payment of INR 49/year. Manual renewal only (no automatic charges).</p>
          </div>
          <span class="badge ${sub.is_active ? 'badge--success' : 'badge--navy'}">${sub.is_active ? 'ACTIVE PREMIUM' : esc(sub.status || 'FREE PLAN')}</span>
        </div>
        ${sub.is_active
          ? `<p>Active from <strong>${esc(formatDate(sub.start_date))}</strong> until <strong>${esc(formatDate(sub.expiry_date))}</strong>. Renewing early extends your existing expiry date by one full year.</p>`
          : `<p>Upgrade to GovtMatch Premium for INR 49/year to unlock full eligibility explanations, automated email digests, and deadline reminders.</p>`}
        <button type="button" id="renew-premium-btn" class="btn btn--primary" style="margin-top:12px;">
          ${sub.is_active ? 'Extend Membership (+1 Year for INR 49)' : 'Activate Premium (INR 49/year)'}
        </button>
      </div>

      <div class="card">
        <h3 class="card__title" style="margin-bottom:12px;">Payment History</h3>
        ${payments.length === 0
          ? '<p style="color:var(--text-secondary);">No payments recorded yet.</p>'
          : `<div class="table-wrap"><table class="data-table">
              <thead><tr><th>Date</th><th>Order ID</th><th>Payment ID</th><th>Amount</th><th>Status</th><th>Verification</th></tr></thead>
              <tbody>
                ${payments.map((p) => `
                  <tr>
                    <td>${esc(formatDate(p.created_at))}</td>
                    <td><code>${esc(p.razorpay_order_id)}</code></td>
                    <td><code>${esc(p.razorpay_payment_id || '-')}</code></td>
                    <td>INR ${esc(Math.round(Number(p.amount_paise || 0) / 100))}</td>
                    <td><span class="badge ${p.payment_status === 'CAPTURED' ? 'badge--success' : 'badge--warning'}">${esc(p.payment_status)}</span></td>
                    <td>${esc(p.verification_status)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table></div>`}
      </div>
    `;
    document.getElementById('renew-premium-btn')?.addEventListener('click', () => startRazorpayCheckout('PLAN_ANNUAL_49'));
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}
