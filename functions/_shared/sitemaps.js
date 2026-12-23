/**
 * GovtMatch — Dynamic XML Sitemap Index & Sub-Sitemap Generator
 */

import { executeDbAction, isDatabaseConfigured } from './database.js';
import { ANSWER_KEY_EXAMS, calculatorPath } from '../../public/assets/js/answer-key-catalog.js';
import {
  BRANCH_LANDINGS,
  CATEGORY_LANDINGS,
  EXPERIENCE_LANDINGS,
  GUIDES_CATALOG,
  PRIORITY_ORGANISATIONS,
  QUALIFICATION_LANDINGS,
  STATE_LANDINGS,
  TOOLS_CATALOG,
  buildOrgSlug,
  getCanonicalBase,
} from './seoCatalog.js';
import {
  enrichJobForSeo,
  filterJobsByBranch,
  filterJobsByCategory,
  filterJobsByExperience,
  filterJobsByQualification,
  filterJobsByState,
  todayIstDateStr,
} from './jobMatcher.js';

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isoDateOnly(ts) {
  if (!ts) return '';
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(ts));
  return m ? m[1] : '';
}

function renderUrlset(entries) {
  const urls = entries
    .slice(0, 49000)
    .map(
      (e) =>
        `  <url>\n    <loc>${escapeXml(e.loc)}</loc>${e.lastmod ? `\n    <lastmod>${escapeXml(e.lastmod)}</lastmod>` : ''}${e.changefreq ? `\n    <changefreq>${escapeXml(e.changefreq)}</changefreq>` : ''}${e.priority ? `\n    <priority>${escapeXml(e.priority)}</priority>` : ''}\n  </url>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
}

function renderSitemapIndex(sitemaps, base) {
  const items = sitemaps
    .map((s) => `  <sitemap>\n    <loc>${escapeXml(`${base}/${s.file}`)}</loc>${s.lastmod ? `\n    <lastmod>${escapeXml(s.lastmod)}</lastmod>` : ''}\n  </sitemap>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</sitemapindex>`;
}

export function xmlResponse(xml, maxAge = 1800) {
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}, stale-while-revalidate=${maxAge * 2}`,
    },
  });
}

export function sitemapUnavailableResponse() {
  return new Response('Sitemap temporarily unavailable due to database maintenance.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '300', 'Cache-Control': 'no-store' },
  });
}

export async function generateSitemapIndex(env) {
  const base = getCanonicalBase(env);
  const dbReady = isDatabaseConfigured(env);
  if (dbReady) {
    try {
      await executeDbAction(env, 'listPublicJobs', {});
    } catch {
      return sitemapUnavailableResponse();
    }
  }
  const files = [
    { file: 'sitemap-pages.xml' },
    ...(dbReady ? [
      { file: 'sitemap-jobs.xml' },
      { file: 'sitemap-qualifications.xml' },
      { file: 'sitemap-experience.xml' },
      { file: 'sitemap-states.xml' },
      { file: 'sitemap-updates.xml' },
    ] : []),
    { file: 'sitemap-organisations.xml' },
    { file: 'sitemap-tools.xml' },
    { file: 'sitemap-guides.xml' },
    { file: 'sitemap-answer-keys.xml' },
  ];
  return xmlResponse(renderSitemapIndex(files, base), 1800);
}

export async function generateSubSitemap(name, env) {
  const base = getCanonicalBase(env);
  const today = todayIstDateStr();
  const dbReady = isDatabaseConfigured(env);

  let jobs = [];
  if (dbReady && ['jobs', 'qualifications', 'experience', 'states', 'pages'].includes(name)) {
    try {
      const res = await executeDbAction(env, 'listPublicJobs', {});
      jobs = (res.data || []).map((j) => enrichJobForSeo(j, env, today));
    } catch {
      if (name !== 'pages') return sitemapUnavailableResponse();
    }
  }

  if (name === 'pages') {
    const staticRoutes = [
      { path: '/', changefreq: 'daily', priority: '1.0' },
      { path: '/jobs', changefreq: 'daily', priority: '0.9' },
      { path: '/updates', changefreq: 'daily', priority: '0.8' },
      { path: '/organisations', changefreq: 'weekly', priority: '0.8' },
      { path: '/tools', changefreq: 'weekly', priority: '0.8' },
      { path: '/answer-key-calculator', changefreq: 'weekly', priority: '0.8' },
      { path: '/guides', changefreq: 'weekly', priority: '0.8' },
      { path: '/pricing', changefreq: 'monthly', priority: '0.7' },
      { path: '/about', changefreq: 'monthly', priority: '0.5' },
      { path: '/contact', changefreq: 'monthly', priority: '0.5' },
      { path: '/privacy', changefreq: 'monthly', priority: '0.4' },
      { path: '/terms', changefreq: 'monthly', priority: '0.4' },
      { path: '/refund', changefreq: 'monthly', priority: '0.4' },
      { path: '/disclaimer', changefreq: 'monthly', priority: '0.4' },
      { path: '/help', changefreq: 'monthly', priority: '0.5' },
    ];
    const categoryEntries = Object.values(CATEGORY_LANDINGS)
      .filter((c) => filterJobsByCategory(jobs, c.slug, today).length > 0)
      .map((c) => ({ loc: `${base}/jobs/${c.slug}`, changefreq: 'daily', priority: '0.8' }));

    return xmlResponse(
      renderUrlset([
        ...staticRoutes.map((r) => ({ loc: `${base}${r.path}`, changefreq: r.changefreq, priority: r.priority })),
        ...categoryEntries,
      ])
    );
  }

  if (name === 'answer-keys') {
    return xmlResponse(renderUrlset(ANSWER_KEY_EXAMS.map((exam) => ({ loc: base + calculatorPath(exam) }))));
  }

  if (name === 'jobs') {
    const indexableJobs = jobs
      .filter((j) => j.publication_status === 'PUBLISHED' && j.indexable !== false && j.slug)
      .filter((j) => !['UPDATE', 'CLOSED', 'CANCELLED', 'ARCHIVED'].includes(j.computed_application_status))
      .map((j) => ({
        loc: `${base}/jobs/${j.slug}`,
        lastmod: isoDateOnly(j.content_updated_at || j.updated_at || j.published_at || j.created_at),
        changefreq: 'daily',
        priority: '0.9',
      }));
    return xmlResponse(renderUrlset(indexableJobs), 900);
  }

  if (name === 'experience') {
    const entries = Object.values(EXPERIENCE_LANDINGS)
      .filter((e) => filterJobsByExperience(jobs, e.slug, today).length > 0)
      .map((e) => ({ loc: `${base}/jobs/experience/${e.slug}`, changefreq: 'daily', priority: '0.8' }));
    return xmlResponse(renderUrlset(entries));
  }

  if (name === 'qualifications') {
    const entries = [];
    for (const q of Object.values(QUALIFICATION_LANDINGS)) {
      if (filterJobsByQualification(jobs, q.slug, today).length > 0) {
        entries.push({ loc: `${base}/jobs/qualification/${q.slug}`, changefreq: 'daily', priority: '0.8' });
      }
    }
    for (const b of Object.values(BRANCH_LANDINGS)) {
      if (filterJobsByBranch(jobs, b.slug, today).length > 0) {
        entries.push({ loc: `${base}/jobs/branch/${b.slug}`, changefreq: 'daily', priority: '0.8' });
      }
    }
    return xmlResponse(renderUrlset(entries));
  }

  if (name === 'states') {
    const entries = Object.values(STATE_LANDINGS)
      .filter((s) => {
        const m = filterJobsByState(jobs, s.slug, today);
        return m.stateJobs.length > 0 || m.centralPostedHere.length > 0;
      })
      .map((s) => ({ loc: `${base}/jobs/state/${s.slug}`, changefreq: 'daily', priority: s.priority ? '0.8' : '0.6' }));
    return xmlResponse(renderUrlset(entries));
  }

  if (name === 'organisations') {
    const slugMap = new Map();
    for (const o of PRIORITY_ORGANISATIONS) {
      slugMap.set(o.slug, { loc: `${base}/organisations/${o.slug}`, changefreq: 'weekly', priority: '0.7' });
    }
    if (dbReady) {
      try {
        const dbOrgs = (await executeDbAction(env, 'listPublicOrganisations', {})).data || [];
        for (const o of dbOrgs) {
          const s = buildOrgSlug(o);
          if (o.indexable === false) {
            slugMap.delete(s);
            continue;
          }
          slugMap.set(s, {
            loc: `${base}/organisations/${s}`,
            lastmod: isoDateOnly(o.updated_at),
            changefreq: 'weekly',
            priority: '0.7',
          });
        }
      } catch {
        return sitemapUnavailableResponse();
      }
    }
    return xmlResponse(renderUrlset(Array.from(slugMap.values())));
  }

  if (name === 'updates') {
    let entries = [];
    if (dbReady) {
      try {
        const list = (await executeDbAction(env, 'listUpdates', {})).data || [];
        entries = list
          .filter((u) => u.indexable !== false && u.slug)
          .map((u) => ({
            loc: `${base}/updates/${u.slug}`,
            lastmod: isoDateOnly(u.updated_at || u.published_at),
            changefreq: 'daily',
            priority: '0.7',
          }));
      } catch {
        return sitemapUnavailableResponse();
      }
    }
    return xmlResponse(renderUrlset(entries));
  }

  if (name === 'tools') {
    const entries = [
      ...Object.values(TOOLS_CATALOG).map((t) => ({
        loc: `${base}/tools/${t.slug}`,
        changefreq: 'weekly',
        priority: '0.8',
      })),
    ];
    return xmlResponse(renderUrlset(entries));
  }

  if (name === 'exams') {
    return xmlResponse(renderUrlset([]));
  }

  if (name === 'guides') {
    const map = new Map(
      Object.values(GUIDES_CATALOG).map((g) => [
        g.slug,
        { loc: `${base}/guides/${g.slug}`, lastmod: isoDateOnly(g.updated_at), changefreq: 'weekly', priority: '0.7' },
      ])
    );
    if (dbReady) {
      try {
        const dbGuides = (await executeDbAction(env, 'listGuideRecordsForRouting', {})).data || [];
        for (const g of dbGuides) {
          if (g.indexable === false) {
            map.delete(g.slug);
            continue;
          }
          map.set(g.slug, {
            loc: `${base}/guides/${g.slug}`,
            lastmod: isoDateOnly(g.updated_at || g.published_at),
            changefreq: 'weekly',
            priority: '0.7',
          });
        }
      } catch { return sitemapUnavailableResponse(); }
    }
  return xmlResponse(renderUrlset(Array.from(map.values())));
  }

  return null;
}
