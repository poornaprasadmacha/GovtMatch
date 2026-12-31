/**
 * GovtMatch — Stream/Branch-Filtered Personalized Email & Web Push Alerts
 * Zero AI PII, zero shadows, zero emojis, zero underlines.
 * Shows ONLY the posts/streams the candidate actually matches, with exact
 * category vacancies, fee, relaxed max age, match reason, and Read/Apply/PDF CTAs.
 */

import { evaluateCandidateForJob, OVERALL_STATUS } from './eligibility.js';
import { escapeHtml } from './notificationPolicy.js';
import { streamsOf } from '../../public/assets/js/streams.js';

function parseJsonSafe(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function formatFeeForCategory(feeObj, catKey) {
  if (!feeObj || typeof feeObj !== 'object') return 'See official PDF';
  const norm = String(catKey || 'UR').toUpperCase();
  const map = {
    UR: feeObj.general ?? feeObj.UR,
    EWS: feeObj.ews ?? feeObj.EWS ?? feeObj.general,
    OBC: feeObj.obc ?? feeObj.OBC_NCL ?? feeObj.OBC ?? feeObj.general,
    OBC_NCL: feeObj.obc ?? feeObj.OBC_NCL ?? feeObj.OBC ?? feeObj.general,
    SC: feeObj.sc ?? feeObj.SC,
    ST: feeObj.st ?? feeObj.ST,
    PWBD: feeObj.pwbd ?? feeObj.PWBD ?? 0,
  };
  const val = map[norm];
  if (val == null || val === '') return 'See official PDF';
  const n = Number(val);
  if (!Number.isFinite(n)) return String(val);
  return n === 0 ? 'NIL (Fee Exempt)' : `Rs. ${n.toLocaleString('en-IN')}`;
}

function formatSeatsForCategory(pool, catKey) {
  const cats = pool?.categories || pool?.vacancies || {};
  const total = pool?.seats ?? pool?.total;
  const norm = String(catKey || 'UR').toUpperCase();
  const catCount = cats[norm] ?? cats[`${norm}_NCL`] ?? cats[norm.replace('_NCL', '')];
  const urCount = cats.UR;
  const parts = [];
  if (catCount != null && norm !== 'UR') parts.push(`${norm === 'OBC' ? 'OBC-NCL' : norm.replace('_', '-')}: ${catCount}`);
  if (urCount != null) parts.push(`UR: ${urCount}`);
  if (total != null) parts.push(`Total: ${total}`);
  return parts.length ? parts.join(' | ') : (total != null ? `${total} posts` : 'See official notice');
}

function formatIstDeadline(endDate, endTime = '23:59') {
  if (!endDate) return 'Check official notice';
  const dStr = String(endDate).slice(0, 10);
  const [y, m, d] = dStr.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (!y || !m || !d) return dStr;
  return `${d} ${months[m - 1]} ${y}${endTime ? ` (${endTime} IST)` : ''}`;
}

export function buildPersonalizedMatchSummary(candidateBundle, job, baseUrl = 'https://govtmatch.ceeras.in') {
  const profile = candidateBundle?.profile || {};
  const qualifications = candidateBundle?.qualifications || [];
  const experience = candidateBundle?.experience || [];
  const certifications = candidateBundle?.certifications || [];

  const ev = evaluateCandidateForJob({
    userId: profile.user_id || '',
    profile,
    qualifications,
    experience,
    certifications,
    job,
    eligibilityRules: job.eligibility_rules || [],
    ageRelaxations: job.age_relaxations || [],
  });

  if (![OVERALL_STATUS.ELIGIBLE, OVERALL_STATUS.POTENTIALLY_ELIGIBLE].includes(ev.overall_status)) {
    return null;
  }

  const posts = Array.isArray(ev.posts) ? ev.posts : [];
  const matchedPosts = posts.filter((p) => [OVERALL_STATUS.ELIGIBLE, OVERALL_STATUS.POTENTIALLY_ELIGIBLE].includes(p.status));
  const primaryPost = matchedPosts[0] || posts[0] || null;
  const pools = streamsOf(job);
  const matchedPool = (primaryPost && pools.find((p) => p.name === primaryPost.name)) || pools[0] || null;

  const catRaw = String(profile.central_category || profile.category || 'UR').toUpperCase();
  const catKey = catRaw.replace(/-/g, '_');
  const feeObj = parseJsonSafe(job.application_fee_json, {});
  const ageCheck = (primaryPost?.checks || ev.rule_results || []).find((r) => r.criterion === 'Age');
  const eduCheck = (primaryPost?.checks || ev.rule_results || []).find((r) => /Qualification|Education|Course/i.test(r.criterion));

  const primaryQual = qualifications[0];
  const qualSummary = primaryQual
    ? `${primaryQual.degree_name || ''}${primaryQual.specialisation ? ` (${primaryQual.specialisation})` : ''}`.trim()
    : 'Your profile';

  const slug = job.slug || job.job_id || '';
  const readUrl = `${baseUrl.replace(/\/$/, '')}/jobs/${encodeURIComponent(slug)}`;
  const applyUrl = job.application_url || job.official_source_url || readUrl;
  const pdfUrl = job.notification_pdf_url || job.official_source_url || readUrl;

  return {
    job_id: job.job_id || slug,
    slug,
    org_name: job.organisation_name || job.organisation_abbr || 'Government of India',
    job_title: job.display_title || job.job_title || 'Recruitment Notification',
    profile_summary: `${qualSummary} · ${catRaw}${ageCheck?.calculation?.age_years != null ? ` · ${Math.floor(ageCheck.calculation.age_years)} yrs` : ''}`,
    matched_post_name: primaryPost?.name || matchedPool?.name || job.job_title || 'Eligible Post',
    matched_posts_count: matchedPosts.length || 1,
    category_vacancies: matchedPool ? formatSeatsForCategory(matchedPool, catKey) : (job.total_vacancies ? `${job.total_vacancies} posts` : 'See notice'),
    fee_label: formatFeeForCategory(feeObj, catKey),
    age_limit_label: ageCheck?.reason || (job.maximum_age ? `Up to ${job.maximum_age} years` : 'See official notice'),
    closing_ist: formatIstDeadline(job.application_end_date, job.application_end_time),
    match_reason: eduCheck?.reason || ev.applicable_qualification_pathway || `${qualSummary} matches notified criteria.`,
    read_url: readUrl,
    apply_url: applyUrl,
    pdf_url: pdfUrl,
    mailrelay_fields: {
      gm_profile_summary: `${qualSummary} | ${catRaw}`,
      gm_org_name: job.organisation_name || job.organisation_abbr || 'GovtMatch',
      gm_job_title: job.display_title || job.job_title || '',
      gm_post_row: primaryPost?.name || matchedPool?.name || job.job_title || '',
      gm_cat_vacancies: matchedPool ? formatSeatsForCategory(matchedPool, catKey) : `${job.total_vacancies || ''} posts`,
      gm_fee_inr: formatFeeForCategory(feeObj, catKey),
      gm_age_limit: ageCheck?.reason || `Up to ${job.maximum_age || '—'} yrs`,
      gm_closing_ist: formatIstDeadline(job.application_end_date, job.application_end_time),
      gm_match_reason: eduCheck?.reason || `${qualSummary} matches eligibility`,
      gm_read_url: readUrl,
      gm_apply_url: applyUrl,
      gm_pdf_url: pdfUrl,
    },
  };
}

export function renderMatchedJobEmailHtml(summary, { unsubscribeUrl = 'https://govtmatch.ceeras.in/preferences' } = {}) {
  const s = summary || {};
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#102A43;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;padding:16px 8px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border:1px solid #E2E8F0;">
          <tr>
            <td style="padding:16px 20px;border-bottom:2px solid #027F81;">
              <span style="font-size:18px;font-weight:700;color:#102A43;">GovtMatch</span>
              <span style="float:right;font-size:12px;color:#52606D;padding-top:3px;">Matched Job Alert</span>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 20px;background:#EEF8F8;border-bottom:1px solid #E2E8F0;font-size:13px;color:#026A6C;">
              <strong>Matched for your profile:</strong> ${escapeHtml(s.profile_summary)}
            </td>
          </tr>
          <tr>
            <td style="padding:20px;">
              <div style="font-size:12px;font-weight:600;color:#027F81;text-transform:uppercase;">${escapeHtml(s.org_name)}</div>
              <h1 style="margin:6px 0 12px 0;font-size:18px;line-height:1.35;color:#102A43;">${escapeHtml(s.job_title)}</h1>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-collapse:collapse;font-size:13px;">
                <tr>
                  <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;border-right:1px solid #E2E8F0;width:50%;">
                    <div style="color:#52606D;font-size:11px;">MATCHED POST / STREAM</div>
                    <div style="font-weight:700;color:#102A43;margin-top:2px;">${escapeHtml(s.matched_post_name)}</div>
                  </td>
                  <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;width:50%;">
                    <div style="color:#52606D;font-size:11px;">YOUR CATEGORY VACANCIES</div>
                    <div style="font-weight:700;color:#102A43;margin-top:2px;">${escapeHtml(s.category_vacancies)}</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;border-right:1px solid #E2E8F0;">
                    <div style="color:#52606D;font-size:11px;">YOUR APPLICATION FEE</div>
                    <div style="font-weight:700;color:#102A43;margin-top:2px;">${escapeHtml(s.fee_label)}</div>
                  </td>
                  <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;">
                    <div style="color:#52606D;font-size:11px;">YOUR AGE CHECK</div>
                    <div style="font-weight:700;color:#102A43;margin-top:2px;">${escapeHtml(s.age_limit_label)}</div>
                  </td>
                </tr>
                <tr>
                  <td colspan="2" style="padding:10px 12px;background:#F8FAFC;">
                    <div style="color:#52606D;font-size:11px;">CLOSING DEADLINE (IST)</div>
                    <div style="font-weight:700;color:#B91C1C;margin-top:2px;">${escapeHtml(s.closing_ist)}</div>
                  </td>
                </tr>
              </table>
              <p style="margin:14px 0 18px 0;padding:10px 12px;border-left:3px solid #027F81;background:#F8FAFC;font-size:13px;line-height:1.5;color:#102A43;">
                <strong>Why you match:</strong> ${escapeHtml(s.match_reason)}
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td style="padding:0 6px 8px 0;"><a href="${escapeHtml(s.read_url)}" style="display:inline-block;padding:11px 16px;background:#027F81;color:#FFFFFF;font-size:13px;font-weight:600;text-decoration:none;border:1px solid #027F81;">Read Post</a></td>
                  <td style="padding:0 6px 8px 0;"><a href="${escapeHtml(s.apply_url)}" style="display:inline-block;padding:11px 16px;background:#102A43;color:#FFFFFF;font-size:13px;font-weight:600;text-decoration:none;border:1px solid #102A43;">Apply Online</a></td>
                  <td style="padding:0 0 8px 0;"><a href="${escapeHtml(s.pdf_url)}" style="display:inline-block;padding:11px 14px;background:#FFFFFF;color:#102A43;font-size:13px;font-weight:600;text-decoration:none;border:1px solid #738699;">Official Notification PDF</a></td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 20px;border-top:1px solid #E2E8F0;background:#F8FAFC;font-size:11px;line-height:1.5;color:#52606D;">
              Verify all eligibility clauses against the official notification PDF before paying any non-refundable fee.<br>
              <a href="https://govtmatch.ceeras.in/preferences" style="color:#026A6C;text-decoration:none;">Manage alert preferences</a> &middot;
              <a href="${escapeHtml(unsubscribeUrl)}" style="color:#026A6C;text-decoration:none;">Unsubscribe</a> &middot; GovtMatch
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildMatchedWebPushPayload(summary) {
  const s = summary || {};
  return {
    title: `${s.job_title} — You Match`,
    body: `${s.matched_post_name} | Fee: ${s.fee_label} | Closes ${s.closing_ist}`,
    tag: `gm-job-${s.slug || s.job_id}`,
    renotify: false,
    data: {
      readUrl: `${s.read_url}?utm_source=push`,
      applyUrl: s.apply_url,
      pdfUrl: s.pdf_url,
    },
    actions: [
      { action: 'read', title: 'Read Post' },
      { action: 'apply', title: 'Apply Online' },
    ],
  };
}
