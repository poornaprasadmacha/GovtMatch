/**
 * GovtMatch by CEERAS - Transactional & Digest Email Client via Resend REST API
 * Zero external dependencies (uses native fetch in Cloudflare Workers & Node >=20).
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
<body style="margin:0;padding:0;background-color:#F5F8FA;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#172B3A;">
  ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;">${escHtml(preheader)}</div>` : ''}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F5F8FA;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background-color:#102A43;padding:20px 24px;border-bottom:3px solid #027F81;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td>
                    <span style="font-size:20px;font-weight:700;color:#FFFFFF;letter-spacing:-0.02em;">Govt<span style="color:#4FD1C5;">Match</span></span>
                    <div style="font-size:11px;letter-spacing:0.14em;color:#CBD5E1;margin-top:2px;text-transform:uppercase;">by CEERAS</div>
                  </td>
                  <td align="right" style="font-size:12px;color:#CBD5E1;">Right Jobs. Right Eligibility.</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 24px;font-size:14px;line-height:1.6;color:#172B3A;">
              <h1 style="margin:0 0 12px 0;font-size:19px;font-weight:700;color:#102A43;line-height:1.3;">${escHtml(heading)}</h1>
              ${bodyHtml}
              ${ctaText && ctaUrl ? `
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:20px;">
                  <tr>
                    <td style="background-color:#027F81;border-radius:6px;">
                      <a href="${escHtml(ctaUrl)}" style="display:inline-block;padding:11px 20px;color:#FFFFFF;font-size:14px;font-weight:600;text-decoration:none;">${escHtml(ctaText)}</a>
                    </td>
                  </tr>
                </table>
              ` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;line-height:1.5;">
              <div>GovtMatch by CEERAS — Independent Government Recruitment &amp; Eligibility Platform. Always verify details against the official PDF before applying.</div>
              <div style="margin-top:8px;">
                <a href="${safeApp}/dashboard" style="color:#027F81;text-decoration:none;">Open Dashboard</a> &nbsp;&middot;&nbsp;
                <a href="${safeApp}/preferences" style="color:#027F81;text-decoration:none;">Manage Email Preferences</a> &nbsp;&middot;&nbsp;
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
  const name = escHtml(user?.full_name || 'Aspirant');
  if (emailType === 'WELCOME') {
    return {
      subject: 'Welcome to GovtMatch by CEERAS — Complete Your Eligibility Profile',
      html: buildBrandedEmailHtml({
        appUrl,
        preheader: 'Set up your education, age, and category profile to unlock exact eligibility matching.',
        heading: `Welcome, ${name}`,
        bodyHtml: `
          <p style="margin:0 0 10px 0;">Your GovtMatch account is ready. Complete your multi-step eligibility profile so GovtMatch can match Central, State, and PSU notifications strictly against your qualifications, exact age on cut-off dates, and category rules.</p>
          <p style="margin:0;">We never charge for government application forms — GovtMatch exists solely to keep you informed and save your research time.</p>
        `,
        ctaText: 'Complete My Profile',
        ctaUrl: `${appUrl}/onboarding`,
      }),
    };
  }

  if (emailType === 'PAYMENT_CONFIRMATION') {
    return {
      subject: 'GovtMatch Premium Membership Activated (INR 49/year)',
      html: buildBrandedEmailHtml({
        appUrl,
        preheader: 'Your annual GovtMatch Premium membership is now active.',
        heading: 'Membership Payment Confirmed',
        bodyHtml: `
          <p style="margin:0 0 10px 0;">Thank you, ${name}. Your payment of <strong>INR 49</strong> has been verified and your <strong>GovtMatch Premium</strong> annual membership is active.</p>
          <p style="margin:0;">You now have full access to rule-by-rule eligibility breakdowns, saved job tracking, personal recruitment calendar exports, and personalised notification alerts.</p>
        `,
        ctaText: 'View Membership & Eligible Jobs',
        ctaUrl: `${appUrl}/eligible-jobs`,
      }),
    };
  }

  if (emailType === 'DEADLINE_REMINDER') {
    const rowsHtml = jobs.map((j) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;">
          <strong style="color:#102A43;">${escHtml(j.job_title)}</strong>
          <div style="font-size:12px;color:#64748B;margin-top:2px;">${escHtml(j.organisation_name || '')} &middot; Closes: <strong>${escHtml(j.application_end_date || 'Check PDF')}</strong></div>
        </td>
        <td align="right" style="padding:10px 12px;border-bottom:1px solid #E2E8F0;">
          <a href="${escHtml(appUrl)}/job?id=${encodeURIComponent(j.job_id)}" style="color:#027F81;font-weight:600;text-decoration:none;font-size:13px;">View</a>
        </td>
      </tr>
    `).join('');
    return {
      subject: `Deadline Reminder: ${jobs.length || 1} Government Job Application Closing Soon`,
      html: buildBrandedEmailHtml({
        appUrl,
        heading: 'Application Deadline Approaching',
        bodyHtml: `
          <p style="margin:0 0 12px 0;">Hello ${name}, the following tracked/saved recruitment deadlines are approaching:</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #E2E8F0;border-radius:6px;">
            ${rowsHtml || '<tr><td style="padding:12px;">Check your saved jobs dashboard for closing dates.</td></tr>'}
          </table>
        `,
        ctaText: 'Open Application Tracker',
        ctaUrl: `${appUrl}/applications`,
      }),
    };
  }

  // JOB_ALERT / DAILY_DIGEST / WEEKLY_DIGEST / JOB_UPDATE
  const jobsHtml = jobs.slice(0, 10).map((j) => `
    <div style="padding:12px;border:1px solid #E2E8F0;border-radius:6px;margin-bottom:10px;">
      <div style="font-size:12px;color:#64748B;">${escHtml(j.organisation_name || j.recruitment_category || 'Government Recruitment')}</div>
      <div style="font-size:15px;font-weight:600;color:#102A43;margin-top:2px;">${escHtml(j.job_title)}</div>
      <div style="font-size:12px;color:#172B3A;margin-top:4px;">Closes: ${escHtml(j.application_end_date || 'See PDF')} &middot; Vacancies: ${escHtml(j.total_vacancies ?? 'See PDF')}</div>
      <div style="margin-top:8px;">
        <a href="${escHtml(appUrl)}/job?id=${encodeURIComponent(j.job_id)}" style="color:#027F81;font-weight:600;text-decoration:none;font-size:13px;">Check Eligibility &rarr;</a>
      </div>
    </div>
  `).join('');

  return {
    subject: emailType === 'JOB_UPDATE'
      ? 'Official Recruitment Update — GovtMatch by CEERAS'
      : `GovtMatch Alert: ${jobs.length || 'New'} Matching Recruitment Notification(s)`,
    html: buildBrandedEmailHtml({
      appUrl,
      heading: emailType === 'JOB_UPDATE' ? 'Recruitment Update Notice' : 'Matching Government Opportunities',
      bodyHtml: `
        <p style="margin:0 0 12px 0;">Hello ${name}, here are the latest recruitment updates matched to your preferences:</p>
        ${jobsHtml || '<p>Log into your dashboard to view newly updated eligibility matches.</p>'}
      `,
      ctaText: 'View Eligible Jobs',
      ctaUrl: `${appUrl}/eligible-jobs`,
    }),
  };
}

export async function sendResendEmail(env, { to, subject, html }) {
  const apiKey = String(env?.RESEND_API_KEY || env?.EMAIL_PROVIDER_API_KEY || '').trim();
  if (!apiKey || apiKey.includes('replace_me')) {
    return { sent: false, skipped: true, reason: 'RESEND_API_KEY not configured' };
  }
  const fromEmail = String(env?.SENDER_EMAIL || 'support@ceeras.in').trim();
  const fromHeader = fromEmail.includes('<') ? fromEmail : `GovtMatch by CEERAS <${fromEmail}>`;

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
