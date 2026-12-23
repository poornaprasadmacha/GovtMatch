import { isDatabaseConfigured } from '../../_shared/database.js';
import { executeDbAction } from '../../_shared/database.js';
import { enrichJobForSeo } from '../../_shared/jobMatcher.js';
import { jobDisplayTitle, jobDate, jobHighlights } from '../../../public/assets/js/job-display.js';

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text, maxChars = 34, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > maxChars && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines) break;
    } else {
      cur = next;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

/**
 * Deterministic templated SVG social sharing preview card (Section 21).
 * Uses zero external paid AI image APIs; renders lightweight cached SVG from verified DB fields.
 */
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const slug = String(url.searchParams.get('slug') || '').trim().toLowerCase();
  if (!slug || !isDatabaseConfigured(env)) {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  let rawJob;
  try {
    const res = await executeDbAction(env, 'getJobBySlugOrId', { slug, job_id: slug });
    rawJob = res.data;
  } catch {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!rawJob || rawJob.publication_status !== 'PUBLISHED') {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const job = enrichJobForSeo(rawJob, env);
  const org = job.organisation_name || job.organisation_abbr || 'GovtMatch Verified';
  const titleLines = wrapLines(job.h1_title || job.display_title || jobDisplayTitle(job), 32, 2);
  const highlights = jobHighlights(job);
  const statusLabel = job.computed_application_status === 'CLOSED'
    ? 'Closed'
    : job.computed_application_status === 'CLOSING_SOON'
      ? 'Closing Soon'
      : 'Verified Recruitment';
  const pillColor = job.computed_application_status === 'CLOSED' ? '#64748B' : '#027F81';
  const factLine = highlights.map(([, k, v]) => `${k}: ${v}`).join('   |   ') ||
    (job.application_end_date ? `Last date: ${jobDate(job.application_end_date)}` : 'Check eligibility on GovtMatch');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escapeXml(titleLines.join(' '))}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F5F8FA"/>
      <stop offset="100%" stop-color="#E6F5F3"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="48" y="48" width="1104" height="534" rx="22" fill="#FFFFFF" stroke="#D5E7E6" stroke-width="2"/>
  <rect x="48" y="48" width="1104" height="10" rx="5" fill="#027F81"/>
  <text x="96" y="132" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="28" font-weight="700" fill="#016567">${escapeXml(org.slice(0, 56))}</text>
  <rect x="860" y="98" width="244" height="44" rx="22" fill="${pillColor}"/>
  <text x="982" y="127" text-anchor="middle" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="20" font-weight="700" fill="#FFFFFF">${escapeXml(statusLabel)}</text>
  <text x="96" y="232" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="52" font-weight="700" fill="#102A43">${escapeXml(titleLines[0] || '')}</text>
  ${titleLines[1] ? `<text x="96" y="302" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="52" font-weight="700" fill="#102A43">${escapeXml(titleLines[1])}</text>` : ''}
  <rect x="96" y="368" width="1008" height="72" rx="12" fill="#F5F8FA" stroke="#E2E8F0"/>
  <text x="124" y="413" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="25" font-weight="600" fill="#102A43">${escapeXml(factLine.slice(0, 74))}</text>
  <text x="96" y="528" font-family="Georgia, serif" font-size="30" font-weight="700" fill="#102A43">Govt<tspan fill="#027F81">Match</tspan></text>
  <text x="275" y="528" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="22" fill="#64748B">by CEERAS  |  Verify exact age, education &amp; experience eligibility</text>
</svg>`;

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
