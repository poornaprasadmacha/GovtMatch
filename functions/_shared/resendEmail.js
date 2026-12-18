/**
 * GovtMatch - Transactional & Alert Emails via Resend REST API
 * Strict branding rule: Uses GovtMatch only (never "by CEERAS") in all emails.
 */

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isResendConfigured(env) {
  const key = String(env?.RESEND_API_KEY || env?.EMAIL_PROVIDER_API_KEY || '').trim();
  return Boolean(key && !key.includes('replace_me') && key.startsWith('re_'));
}

export function buildBrandedEmailHtml({ preheader = '', heading, bodyHtml, ctaText, ctaUrl, appUrl = 'https://govtmatch.ceeras.in', unsubscribeUrl = '' }) {
  const safeApp = escHtml(appUrl);
  const safeUnsub = unsubscribeUrl ? escHtml(unsubscribeUrl) : `${safeApp}/preferences`;
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#F5F8FA;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#102A43;">
  ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;">${escHtml(preheader)}</div>` : ''}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F5F8FA;padding:16px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background-color:#102A43;padding:14px 18px;border-bottom:3px solid #027F81;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td valign="middle" style="padding-right:8px;">
                    <img src="${safeApp}/assets/images/shield-email.png" width="28" height="31" alt="GovtMatch" style="display:block;border:0;width:28px;height:31px;">
                  </td>
                  <td valign="middle">
                    <span style="font-size:18px;font-weight:700;color:#FFFFFF;letter-spacing:-0.02em;">Govt<span style="color:#4FD1C5;">Match</span></span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px;font-size:14px;line-height:1.5;color:#102A43;">
              <h1 style="margin:0 0 10px 0;font-size:17px;font-weight:700;color:#102A43;line-height:1.3;">${escHtml(heading)}</h1>
              ${bodyHtml}
              ${ctaText && ctaUrl ? `
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:16px;">
                  <tr>
                    <td style="background-color:#027F81;border-radius:6px;">
                      <a href="${escHtml(ctaUrl)}" style="display:inline-block;padding:10px 18px;color:#FFFFFF;font-size:14px;font-weight:600;text-decoration:none;">${escHtml(ctaText)}</a>
                    </td>
                  </tr>
                </table>
              ` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:12px 18px;background-color:#F5F8FA;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;line-height:1.5;">
              <div>GovtMatch &middot; Verify details on the official recruitment notification before applying.</div>
              <div style="margin-top:6px;">
                <a href="${safeApp}/dashboard" style="color:#027F81;text-decoration:none;">View in GovtMatch</a> &middot;
                <a href="${safeApp}/preferences" style="color:#027F81;text-decoration:none;">Preferences</a> &middot;
                <a href="${safeUnsub}" style="color:#64748B;text-decoration:underline;">Unsubscribe</a>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderEmailTemplate({ emailType, user, jobs = [], appUrl = 'https://govtmatch.ceeras.in' }) {
  const name = escHtml(user?.full_name || 'Candidate');
  if (emailType === 'EXAM_ANSWER_KEY_UPDATE') {
    const exam = jobs[0] || {};
    const examPath = typeof exam.exam_url === 'string' && exam.exam_url.startsWith('/') ? exam.exam_url : '/marks-calculator/';
    return {
      subject: `Answer key update: ${exam.exam_name || 'Your exam'}`,
      html: buildBrandedEmailHtml({
        appUrl,
        preheader: `A ${String(exam.key_status || 'provisional').toLowerCase()} answer key was published for ${exam.exam_name || 'your exam'}.`,
        heading: 'Answer key updated',
        bodyHtml: `<p style="margin:0 0 8px;">Hello ${name},</p><p style="margin:0;">A ${escHtml(String(exam.key_status || 'provisional').toLowerCase())} answer key (${escHtml(exam.version_label || 'new version')}) is available for <strong>${escHtml(exam.exam_name || 'your exam')}</strong>${exam.recruitment_year ? `, ${escHtml(exam.recruitment_year)}` : ''}${exam.stage ? `, ${escHtml(exam.stage)}` : ''}. Scores from different answer-key versions are compared separately.</p>`,
        ctaText: 'Open Score & Rank Analyzer',
        ctaUrl: `${appUrl}${examPath}`,
        unsubscribeUrl: `${appUrl}/my-exam-scores`,
      }),
    };
  }
  if (emailType === 'WELCOME') {
    return {
      subject: 'Welcome to GovtMatch',
      html: buildBrandedEmailHtml({
        appUrl,
        preheader: 'Complete your profile to see matching government jobs.',
        heading: `Welcome, ${name}`,
        bodyHtml: `<p style="margin:0;">Complete your education, age, and category details in GovtMatch to see matching government notifications.</p>`,
        ctaText: 'View in GovtMatch',
        ctaUrl: `${appUrl}/onboarding`,
      }),
    };
  }

  if (emailType === 'PAYMENT_CONFIRMATION') {
    return {
      subject: 'Your GovtMatch Premium is active',
      html: buildBrandedEmailHtml({
        appUrl,
        preheader: 'Annual GovtMatch Premium (₹49/year) is now active.',
        heading: 'GovtMatch Premium active',
        bodyHtml: `<p style="margin:0;">Your ₹49 annual membership is confirmed. Full eligibility explanations, email alerts, and deadline reminders are active.</p>`,
        ctaText: 'View Eligible Jobs',
        ctaUrl: `${appUrl}/eligible-jobs`,
      }),
    };
  }

  if (emailType === 'DEADLINE_REMINDER') {
    const rowsHtml = jobs.map((j) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;">
          <strong style="color:#102A43;">${escHtml(j.job_title)}</strong>
          <div style="font-size:12px;color:#64748B;margin-top:2px;">${escHtml(j.organisation_name || '')} &middot; ${escHtml(j.qualification_summary || 'See PDF')}</div>
          <div style="font-size:12px;color:#B45309;margin-top:2px;">Deadline: <strong>${escHtml(j.application_end_date || 'Check PDF')}</strong></div>
        </td>
        <td align="right" style="padding:10px 12px;border-bottom:1px solid #E2E8F0;white-space:nowrap;">
          ${j.application_url ? `<a href="${escHtml(j.application_url)}" style="color:#64748B;font-size:12px;text-decoration:underline;margin-right:8px;">Official link</a>` : ''}
          <a href="${escHtml(appUrl)}/job?id=${encodeURIComponent(j.job_id)}" style="color:#027F81;font-weight:600;text-decoration:none;font-size:13px;">View in GovtMatch</a>
        </td>
      </tr>
    `).join('');
    return {
      subject: jobs.length === 1 ? 'Application closes soon' : `${jobs.length} saved applications closing soon`,
      html: buildBrandedEmailHtml({
        appUrl,
        heading: 'Application deadline approaching',
        bodyHtml: `
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #E2E8F0;border-radius:6px;">
            ${rowsHtml || '<tr><td style="padding:10px;">Check saved jobs in GovtMatch for closing dates.</td></tr>'}
          </table>
        `,
        ctaText: 'View in GovtMatch',
        ctaUrl: `${appUrl}/applications`,
      }),
    };
  }

  const jobsHtml = jobs.slice(0, 10).map((j) => `
    <div style="padding:10px 12px;border:1px solid #E2E8F0;border-radius:6px;margin-bottom:8px;">
      <div style="font-size:12px;color:#64748B;">${escHtml(j.organisation_name || 'Government Organisation')}</div>
      <div style="font-size:14px;font-weight:700;color:#102A43;margin-top:2px;">${escHtml(j.job_title)}</div>
      <div style="font-size:12px;color:#102A43;margin-top:4px;">${esc(j.qualification_summary || 'See official PDF')} &middot; Deadline: ${escHtml(j.application_end_date || 'See PDF')}</div>
      <div style="margin-top:6px;font-size:12px;">
        <a href="${escHtml(appUrl)}/job?id=${encodeURIComponent(j.job_id)}" style="color:#027F81;font-weight:600;text-decoration:none;margin-right:12px;">View in GovtMatch</a>
        ${j.official_source_url || j.application_url ? `<a href="${escHtml(j.application_url || j.official_source_url)}" style="color:#64748B;text-decoration:underline;">Official link</a>` : ''}
      </div>
    </div>
  `).join('');

  return {
    subject: emailType === 'JOB_UPDATE'
      ? 'Recruitment update in GovtMatch'
      : `${jobs.length || 'New'} new jobs matching your profile`,
    html: buildBrandedEmailHtml({
      appUrl,
      heading: emailType === 'JOB_UPDATE' ? 'Recruitment update' : 'Jobs matching your profile',
      bodyHtml: jobsHtml || '<p style="margin:0;">Open GovtMatch to view matched opportunities.</p>',
      ctaText: 'View in GovtMatch',
      ctaUrl: `${appUrl}/eligible-jobs`,
    }),
  };
}

function esc(s) { return escHtml(s); }

export async function sendResendEmail(env, { to, subject, html }) {
  const apiKey = String(env?.RESEND_API_KEY || env?.EMAIL_PROVIDER_API_KEY || '').trim();
  if (!apiKey || apiKey.includes('replace_me')) {
    return { sent: false, skipped: true, reason: 'RESEND_API_KEY not configured' };
  }
  const fromEmail = String(env?.SENDER_EMAIL || 'support@ceeras.in').trim();
  const rawEmail = fromEmail.includes('<') ? fromEmail.replace(/^.*<([^>]+)>.*$/, '$1') : fromEmail;
  const fromHeader = `GovtMatch <${rawEmail}>`;

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromHeader,
      to: [to],
      subject,
      html,
    }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.message || data.name || `Resend HTTP ${resp.status}`);
  }
  return { sent: true, id: data.id || '' };
}
