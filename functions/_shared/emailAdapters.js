/**
 * GovtMatch — Dual Email Adapter Seam
 * Supports:
 * 1. Brevo Free Transactional API (300 emails/day free) for multi-job digests & instant alerts
 * 2. Mailrelay Free Campaign Custom-Field Sync (80,000 emails/mo) for high-volume cohort alerts
 * 3. SendPulse fallback (existing transactional provider)
 */

import { ProviderError, sendPulseConfigured, sendTransactional } from './notificationProviders.js';

export function brevoConfigured(env) {
  return Boolean(env.BREVO_API_KEY && (env.BREVO_FROM_EMAIL || env.SENDER_EMAIL));
}

export function mailrelayConfigured(env) {
  return Boolean(env.MAILRELAY_API_KEY && env.MAILRELAY_BASE_URL);
}

export async function sendBrevoEmail(env, { to, subject, html, unsubscribeUrl = 'https://govtmatch.ceeras.in/preferences' }) {
  if (!brevoConfigured(env)) throw new ProviderError('BREVO_UNCONFIGURED');
  const fromEmail = env.BREVO_FROM_EMAIL || env.SENDER_EMAIL;
  const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': env.BREVO_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { name: 'GovtMatch', email: fromEmail },
      to: [{ email: to }],
      subject: String(subject || '').replace(/[\r\n]/g, ' ').slice(0, 200),
      htmlContent: html,
      headers: {
        'List-Unsubscribe': `<${unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const retry = Number(resp.headers.get('Retry-After')) || 0;
    throw new ProviderError(`BREVO_HTTP_${resp.status}`, resp.status, retry, resp.status >= 500);
  }
  return String(body.messageId || 'accepted');
}

export async function syncMailrelaySubscriber(env, { email, name = '', customFields = {}, groupIds = [] }) {
  if (!mailrelayConfigured(env)) throw new ProviderError('MAILRELAY_UNCONFIGURED');
  const base = String(env.MAILRELAY_BASE_URL).replace(/\/$/, '');
  const resp = await fetch(`${base}/api/v1/subscribers/sync`, {
    method: 'POST',
    headers: {
      'X-Auth-Token': env.MAILRELAY_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      status: 'active',
      email,
      name,
      custom_fields: customFields,
      ...(Array.isArray(groupIds) && groupIds.length ? { group_ids: groupIds } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const retry = Number(resp.headers.get('Retry-After')) || 0;
    throw new ProviderError(`MAILRELAY_HTTP_${resp.status}`, resp.status, retry, resp.status >= 500);
  }
  return String(body.id || 'synced');
}

export async function sendAlertEmail(env, payload) {
  const preferred = String(env.ALERT_EMAIL_PROVIDER || env.EMAIL_PROVIDER || '').toLowerCase();
  if (preferred === 'brevo' || (!preferred && brevoConfigured(env))) {
    return sendBrevoEmail(env, payload);
  }
  if (sendPulseConfigured(env)) {
    return sendTransactional(env, payload);
  }
  if (brevoConfigured(env)) {
    return sendBrevoEmail(env, payload);
  }
  throw new ProviderError('EMAIL_PROVIDER_UNCONFIGURED');
}
