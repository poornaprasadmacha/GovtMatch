import { callAppsScript } from './_shared/appsScriptClient.js';

export async function onRequestGet({ env }) {
  const baseUrl = (env.APP_URL || 'https://govtmatch.ceeras.in').replace(/\/$/, '');
  const staticPaths = ['/', '/jobs', '/pricing', '/about', '/contact', '/privacy', '/terms', '/refund', '/disclaimer', '/help'];

  let jobUrls = '';
  try {
    const res = await callAppsScript(env, 'listPublicJobs', {});
    const today = new Date().toISOString().slice(0, 10);
    const activeJobs = (res.data || []).filter((j) => !j.application_end_date || j.application_end_date >= today);
    jobUrls = activeJobs
      .map((j) => `  <url><loc>${baseUrl}/job.html?id=${encodeURIComponent(j.job_id)}</loc><changefreq>daily</changefreq><priority>0.8</priority></url>`)
      .join('\n');
  } catch {}

  const staticXml = staticPaths
    .map((p) => `  <url><loc>${baseUrl}${p}</loc><changefreq>weekly</changefreq><priority>${p === '/' ? '1.0' : '0.7'}</priority></url>`)
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${staticXml}\n${jobUrls}\n</urlset>`;
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
