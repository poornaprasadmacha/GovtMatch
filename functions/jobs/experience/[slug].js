import { EXPERIENCE_LANDINGS } from '../../_shared/seoCatalog.js';
import { filterJobsByExperience, todayIstDateStr } from '../../_shared/jobMatcher.js';
import { renderJobsDirectorySsrPage } from '../../_shared/ssr.js';
import {
  cachedHtmlResponse,
  checkCanonicalUrlRedirect,
  loadAllPublicJobsSafe,
  notFoundResponse,
  serveCachedSsr,
  temporaryDbUnavailableResponse,
} from '../../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env, params, waitUntil }) {
  const redir = checkCanonicalUrlRedirect(request, env, { preserveQuery: false });
  if (redir) return redir;

  const slug = String(params.slug || '').trim().toLowerCase();
  const expCfg = EXPERIENCE_LANDINGS[slug];
  if (!expCfg) return notFoundResponse(env, 'Experience Recruitment Page Not Found');

  return serveCachedSsr(request, `exp/${slug}`, 180, waitUntil, async () => {
    const { jobs, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    if (dbError) return temporaryDbUnavailableResponse(env);

    const matched = filterJobsByExperience(jobs, slug, todayIstDateStr());
    const relatedLinksHtml = `<h2 style="font-size:0.95rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Other Experience &amp; Qualification Filters</h2>
      <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
        ${Object.values(EXPERIENCE_LANDINGS)
          .filter((item) => item.slug !== slug)
          .map((item) => `<a href="/jobs/experience/${item.slug}" class="filter-chip">${item.label}</a>`)
          .join('')}
        <a href="/jobs/qualification/btech" class="filter-chip">B.Tech Jobs</a>
        <a href="/jobs/qualification/diploma" class="filter-chip">Diploma Jobs</a>
      </div>`;

    const isIndexable = matched.length > 0;
    const html = renderJobsDirectorySsrPage({
      env,
      jobs: matched,
      title: `${expCfg.title} | GovtMatch`,
      h1: expCfg.h1,
      description: expCfg.description,
      canonicalPath: `/jobs/experience/${slug}`,
      breadcrumbs: [
        { name: 'Home', url: '/' },
        { name: 'Jobs', url: '/jobs' },
        { name: expCfg.label, url: `/jobs/experience/${slug}` },
      ],
      emptyTitle: expCfg.emptyTitle,
      emptyDesc: 'Verified government notifications matching these exact experience rules will appear here once published.',
      relatedLinksHtml,
      indexable: isIndexable,
    });
    return cachedHtmlResponse(html, 180, isIndexable);
  });
}
