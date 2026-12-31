import { relatedJobsFor } from '../_shared/generatePages.js';
import { executeDbAction, isDatabaseConfigured } from '../_shared/database.js';
import { CATEGORY_LANDINGS, QUALIFICATION_LANDINGS, BRANCH_LANDINGS, getCanonicalBase } from '../_shared/seoCatalog.js';
import { enrichJobForSeo, filterJobsByCategory, todayIstDateStr } from '../_shared/jobMatcher.js';
import { currentPage, makeSnapshot, saveSnapshot, snapshotResponse } from '../_shared/staticHtml.js';
import { renderJobDetailSsrPage, renderJobsDirectorySsrPage } from '../_shared/ssr.js';
import { applyExactIstExpiry } from '../_shared/jobExpiryRewriter.js';
import {
  cachedHtmlResponse,
  checkCanonicalUrlRedirect,
  loadAllPublicJobsSafe,
  notFoundResponse,
  serveCachedSsr,
  temporaryDbUnavailableResponse,
} from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env, params, waitUntil }) {
  const redir = checkCanonicalUrlRedirect(request, env, { preserveQuery: false });
  if (redir) return redir;

  const slug = String(params.slug || '').trim().toLowerCase();
  if (!slug) return notFoundResponse(env);

  // 1. Check allowlisted SEO Category Landing Pages (/jobs/central-government, /jobs/psu, etc.)
  const categoryCfg = CATEGORY_LANDINGS[slug];
  if (categoryCfg) {
    return serveCachedSsr(request, `cat/${slug}`, 120, waitUntil, async () => {
      const { jobs, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
      if (dbError) return temporaryDbUnavailableResponse(env);

      const matched = filterJobsByCategory(jobs, slug, todayIstDateStr());
      const relatedLinksHtml = `<h2 style="font-size:0.95rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Popular Qualification &amp; Branch Pages</h2>
        <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
          ${Object.values(QUALIFICATION_LANDINGS).slice(0, 8).map((q) => `<a href="/jobs/qualification/${q.slug}" class="filter-chip">${q.label} Jobs</a>`).join('')}
          ${Object.values(BRANCH_LANDINGS).slice(0, 4).map((b) => `<a href="/jobs/branch/${b.slug}" class="filter-chip">${b.label}</a>`).join('')}
        </div>`;

      // Index category pages only when verified jobs exist (or 'latest' canonical anchor)
      const isIndexable = matched.length > 0;
      const html = renderJobsDirectorySsrPage({
        env,
        jobs: matched,
        title: `${categoryCfg.title} | GovtMatch`,
        h1: categoryCfg.h1,
        description: categoryCfg.description,
        canonicalPath: `/jobs/${slug}`,
        breadcrumbs: [
          { name: 'Home', url: '/' },
          { name: 'Jobs', url: '/jobs' },
          { name: categoryCfg.h1, url: `/jobs/${slug}` },
        ],
        emptyTitle: categoryCfg.emptyTitle,
        emptyDesc: 'Verified recruitment notifications matching this category will appear here automatically once published.',
        relatedLinksHtml,
        indexable: isIndexable,
      });
      return cachedHtmlResponse(html, 120, isIndexable);
    });
  }

  // 2. Static Git-built Job Pages (0 Neon reads, exact-second IST expiry via HTMLRewriter)
  if (env.ASSETS) {
    try {
      const staticUrl = new URL(`/jobs/${slug}/`, request.url);
      const staticRes = await env.ASSETS.fetch(new Request(staticUrl.href, { headers: request.headers }));
      if (staticRes.ok && (staticRes.headers.get('content-type') || '').includes('text/html')) {
        let manifestEntry = null;
        try {
          const mRes = await env.ASSETS.fetch(new URL('/meta/expiry-manifest.json', request.url).href);
          if (mRes.ok) {
            const manifest = await mRes.json();
            manifestEntry = manifest[`/jobs/${slug}`] || null;
          }
        } catch {}
        return applyExactIstExpiry(staticRes, manifestEntry);
      }
    } catch {}
  }

  // 3. Individual Job Detail Page (/jobs/{job-slug})
  if (!isDatabaseConfigured(env)) return notFoundResponse(env, 'Recruitment Notification Not Found');

  // Read the current vacancy on each request so closing and cancellation take effect immediately.
  {
    const url = new URL(request.url);
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    const base = getCanonicalBase(env);

    const path='/jobs/'+slug;
    let result;
    try {
      result=await currentPage(env,path,undefined,{trustKv:Boolean(env.PUBLIC_HTML)});
      if(result.response) return result.response;
    } catch { return temporaryDbUnavailableResponse(env); }
    // Redirects only apply when no published job owns this address.
    if(!result.row)
    try {
      const rdrRes = await executeDbAction(env, 'getRedirectForPath', { source_path: `/jobs/${slug}` });
      if (rdrRes.data?.target_path) {
        return Response.redirect(`${isLocal ? url.origin : base}${rdrRes.data.target_path}`, rdrRes.data.status_code || 301);
      }
    } catch {}

    if (!result.row && !slug.includes('_')) return notFoundResponse(env,'Recruitment Notification Not Found');
    let jobData;
    try {
      const res = await executeDbAction(env, 'getJobBySlugOrId', { slug, job_id: slug });
      jobData = res.data;
    } catch (err) {
      if (err.code === 'BACKEND_UNCONFIGURED' || err.status >= 500) {
        return temporaryDbUnavailableResponse(env);
      }
      return notFoundResponse(env, 'Recruitment Notification Not Found', 'The requested government job page was removed or does not exist.');
    }

    const enriched = enrichJobForSeo(jobData, env);
    if (enriched.publication_status !== 'PUBLISHED') {
      return notFoundResponse(env, 'Recruitment Notification Not Found');
    }

    // Redirect old job_id URL or non-canonical slug to canonical /jobs/{slug}
    if (slug !== enriched.slug) {
      return Response.redirect(`${isLocal ? url.origin : base}/jobs/${enriched.slug}`, 301);
    }

    const { jobs: allJobs } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    const relatedJobs = relatedJobsFor(enriched,allJobs);

    const html = renderJobDetailSsrPage({
      job: enriched,
      noticeJobs:allJobs,
      relatedJobs,
      relatedUpdates: enriched.updates || [],
      env,
    });
    const indexable = enriched.indexable !== false && !['UPDATE', 'CLOSED', 'CANCELLED', 'ARCHIVED'].includes(enriched.computed_application_status);
    const page=makeSnapshot(env,path,result.revision,html,indexable,enriched);
    if(result.row) {
      if(waitUntil) waitUntil(saveSnapshot(env,page)); else await saveSnapshot(env,page);
    }
    return snapshotResponse(page,'generated');
  }
}
