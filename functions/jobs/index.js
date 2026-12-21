import { htmlResponse, renderJobsInteractiveSsrPage } from '../_shared/ssr.js';
import { CATEGORY_LANDINGS } from '../_shared/seoCatalog.js';
import { filterJobListings } from '../_shared/jobFilters.js';
import {
  cachedHtmlResponse,
  checkCanonicalUrlRedirect,
  loadAllPublicJobsSafe,
  serveCachedSsr,
  temporaryDbUnavailableResponse,
} from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const redir = checkCanonicalUrlRedirect(request, env, { preserveQuery: true });
  if (redir) return redir;

  const url = new URL(request.url);
  const hasFilters = Boolean(url.search);
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page'), 10) || 1);

  const producer = async () => {
    const { jobs, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    if (dbError) return temporaryDbUnavailableResponse(env);

    const active = filterJobListings(jobs, url.searchParams);

    const relatedLinksHtml = `<h2 style="font-size:0.95rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Browse by category</h2>
      <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
        ${Object.values(CATEGORY_LANDINGS).map((c) => `<a href="/jobs/${c.slug}" class="filter-chip">${c.h1}</a>`).join('')}
        <a href="/jobs/qualification/10th-pass" class="filter-chip">10th Pass</a>
        <a href="/jobs/qualification/12th-pass" class="filter-chip">12th Pass</a>
        <a href="/jobs/qualification/diploma" class="filter-chip">Diploma</a>
        <a href="/jobs/qualification/btech" class="filter-chip">B.Tech</a>
        <a href="/jobs/branch/computer-science" class="filter-chip">CSE &amp; IT</a>
      </div>`;

    const html = renderJobsInteractiveSsrPage({
      env,
      jobs: active,
      page: Math.min(page, Math.ceil(active.length / 12) || 1),
      query: url.searchParams.get('q') || '',
      title: hasFilters ? 'Government Job Search | GovtMatch' : 'Government Jobs in India | GovtMatch',
      h1: 'Government jobs',
      description: 'Search and explore verified Central, State, PSU, Banking, and Railway government recruitment notifications matched to your eligibility.',
      breadcrumbs: [
        { name: 'Home', url: '/' },
        { name: 'Government Jobs', url: '/jobs' },
      ],
      relatedLinksHtml,
      indexable: !hasFilters,
      hasSearchQuery: hasFilters,
    });
    return hasFilters
      ? htmlResponse(html, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, follow' })
      : cachedHtmlResponse(html, 120);
  };

  if (!hasFilters) {
    return serveCachedSsr(request, 'jobs', 120, waitUntil, producer);
  }
  return producer();
}
