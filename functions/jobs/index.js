import { htmlResponse, renderJobsInteractiveSsrPage } from '../_shared/ssr.js';
import { CATEGORY_LANDINGS } from '../_shared/seoCatalog.js';
import { matchesSearchTerms } from '../_shared/jobMatcher.js';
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
  const q = (url.searchParams.get('q') || '').trim();
  const scope = (url.searchParams.get('scope') || '').trim().toUpperCase();
  const category = (url.searchParams.get('category') || '').trim();
  const qualification = (url.searchParams.get('qualification') || '').trim().toLowerCase();
  const specialisation = (url.searchParams.get('specialisation') || '').trim().toLowerCase();
  const fresher = url.searchParams.get('fresher') === 'true';
  const cbtOnly = url.searchParams.get('cbt_only') === 'true';
  const sort = (url.searchParams.get('sort') || '').trim();
  const hasFilters = Boolean(q || scope || category || qualification || specialisation || fresher || cbtOnly || url.searchParams.toString());

  const producer = async () => {
    const { jobs, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    if (dbError) return temporaryDbUnavailableResponse(env);

    let active = jobs.filter((j) => !['CLOSED', 'CANCELLED', 'ARCHIVED'].includes(j.computed_application_status));
    if (hasFilters) {
      active = active.filter((j) => {
        if (q && !matchesSearchTerms(j, q)) return false;
        if (scope && j.recruitment_scope !== scope) return false;
        if (category && j.recruitment_category !== category) return false;
        if (qualification && !String(j.qualification_summary || '').toLowerCase().includes(qualification)) return false;
        if (specialisation && !String(j.qualification_summary || '').toLowerCase().includes(specialisation)) return false;
        if (fresher && !j.is_fresher_eligible) return false;
        if (cbtOnly && !j.is_cbt_only) return false;
        return true;
      });
      if (sort === 'closing_soon') {
        active.sort((a, b) => String(a.application_end_date || '9999-12-31').localeCompare(String(b.application_end_date || '9999-12-31')));
      }
    }

    const relatedLinksHtml = `<h2 style="font-size:0.95rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Browse Curated Categories &amp; Qualifications</h2>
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
      title: hasFilters ? 'Government Job Search | GovtMatch' : 'Government Jobs in India | GovtMatch',
      h1: q ? `Government Jobs matching "${q}"` : 'Government Jobs Directory',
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
