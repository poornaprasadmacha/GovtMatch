import { hasPremium, renderMembershipBadge, renderAvatar } from './account.js?v=20261230c';
/**
 * GovtMatch - Pricing, Razorpay Checkout & Membership Status
 */

import { apiRequest, getConfig } from './api.js?v=20261230c';
import { getSessionState, requireUserSession, logoutUser, getCachedUserHint } from './auth.js?v=20261230c';
import { mountPublicShell, mountUserShell } from './components.js?v=20261230c';
import { esc, formatDate, showToast } from './utils.js?v=20261230c';

function loadRazorpaySdk() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(window.Razorpay);
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    const timer = setTimeout(() => reject(new Error('Checkout took too long. Try again.')), 20000);
    s.onload = () => { clearTimeout(timer); resolve(window.Razorpay); };
    s.onerror = () => { clearTimeout(timer); reject(new Error('Checkout is unavailable. Try again.')); };
    document.head.appendChild(s);
  });
}

function bindCheckout(button) {
  if (!button) return;
  button.disabled = false;
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    const label = button.textContent;
    button.setAttribute('aria-busy', 'true');
    await startRazorpayCheckout('PLAN_ANNUAL_49', () => {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = label;
    });
  };
}

export async function startRazorpayCheckout(planId = 'PLAN_ANNUAL_49', reset = () => {}) {
  try {
    const session = await getSessionState();
    if (session.unavailable) throw new Error('Could not check membership. Please try again.');
    if (!session.authenticated) return location.assign('/login?next=%2Fpricing');
    if (hasPremium(session.user)) return location.replace('/membership');
    const config = await getConfig();
    if (!config.razorpay_key_id) throw new Error('Checkout is unavailable. Please try again later.');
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
          await getSessionState();
          location.replace('/payment-success');
        } catch (err) {
          location.replace('/membership?check=payment');
        }
      },
      modal: {
        ondismiss: () => { reset(); showToast('Checkout closed.'); },
      },
    });
    rzp.on('payment.failed', (resp) => {
      window.location.href = `/payment-failed?reason=${encodeURIComponent(resp.error?.description || 'Payment failed')}`;
    });
    rzp.open();
  } catch (err) {
    if (err.code === 'ALREADY_ACTIVE') return location.replace('/membership');
    reset();
    showToast(err.message, 'error');
  }
}

export async function initPricingPage() {
  const hint = getCachedUserHint();
  if (hasPremium(hint)) return location.replace('/membership');
  mountPublicShell({ activePath: '/pricing', user: hint });
  const [, session] = await Promise.all([
    getConfig().catch(() => ({})),
    getSessionState(),
  ]);
  if (hasPremium(session.user)) return location.replace('/membership');
  mountPublicShell({ activePath: '/pricing', user: session.user });
  const button = document.getElementById('buy-premium-btn');
  if (session.unavailable) {
    button.textContent = 'Retry membership check';
    button.disabled = false;
    button.onclick = () => location.reload();
    return;
  }
  button.textContent = session.authenticated ? 'Upgrade for ₹49' : 'Sign in to upgrade';
  bindCheckout(button);
}

export async function initMembershipPage({ session, read = apiRequest } = {}) {
  session ||= await requireUserSession();
  if (!session) return;
  mountUserShell({ activePage: 'membership', user: session.user, onLogout: () => logoutUser(), demoMode: session.demo_mode });

  const root = document.getElementById('membership-root');
  try {
    const [subRes, payRes] = await Promise.allSettled([read('/api/subscription'), read('/api/payments/history')]);
    const sub = subRes.value?.data;
    const payments = payRes.value?.data || [];
    const active = Boolean(sub?.is_active || hasPremium(session.user));
    const member = { ...session.user, is_premium: active };
    const checking = new URLSearchParams(location.search).has('check');
    const unconfirmed = subRes.status === 'rejected' || checking;
    root.innerHTML = `
      <section class="profile-intro ${active ? 'profile-intro--gold' : ''}">
        ${renderAvatar(member)}
        <div class="profile-identity">
          ${renderMembershipBadge(member)}
          <h2>${active ? 'Your Premium access is active' : 'Your free account'}</h2>
          ${active
            ? `<p>${sub?.is_active ? 'Valid until ' + esc(formatDate(sub.expiry_date)) + '. Renew manually after expiry.' : member.admin_role ? 'Included with your administrator account.' : 'Membership details are being refreshed.'}</p>
               <a href="/eligible-jobs">Explore matches</a>`
            : unconfirmed
              ? '<p>We couldn’t confirm your membership. If you paid, check your payment history before trying again.</p><a href="/membership">Refresh status</a>'
              : `<p>${sub?.expiry_date ? 'Previous plan ended ' + esc(formatDate(sub.expiry_date)) + '. ' : ''}See all matches and eligibility explanations for ₹49 a year.</p>
                <button type="button" id="renew-premium-btn" class="btn btn--primary btn--sm">Upgrade for ₹49</button>`}
        </div>
      </section>

      <div id="history" class="card">
        <h3 class="card__title" style="margin-bottom:8px;">Payment History</h3>
        ${payRes.status === 'rejected' ? '<p>Payment history unavailable. <a href="/membership#history">Retry</a></p>' : payments.length === 0
          ? '<p style="font-size:0.8125rem;color:var(--text-secondary);">No payments yet.</p>'
          : `<table class="data-table data-table--mobile-cards">
              <thead><tr><th>Date</th><th>Payment ID</th><th>Amount</th><th>Status</th></tr></thead>
              <tbody>
                ${payments.map((p) => `
                  <tr>
                    <td data-label="Date">${esc(formatDate(p.created_at))}</td>
                    <td data-label="Payment ID"><code>${esc(p.razorpay_payment_id || p.razorpay_order_id)}</code></td>
                    <td data-label="Amount">&#8377;${esc(Math.round(Number(p.amount_paise || 0) / 100))}</td>
                    <td data-label="Status"><span class="badge ${p.payment_status === 'CAPTURED' ? 'badge--success' : 'badge--warning'}">${esc(p.payment_status)}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>`}
      </div>
    `;
    bindCheckout(document.getElementById('renew-premium-btn'));
    if (location.hash === '#history') document.getElementById('history')?.scrollIntoView();
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
  }
}
