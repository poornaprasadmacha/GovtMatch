import { QUALIFICATION_LANDINGS } from '../../_shared/seoCatalog.js';
import { filterJobsByQualification, todayIstDateStr } from '../../_shared/jobMatcher.js';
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
  const qCfg = QUALIFICATION_LANDINGS[slug];
  if (!qCfg) return notFoundResponse(env, 'Qualification Page Not Found');

  return serveCachedSsr(request, `qual/${slug}`, 180, waitUntil, async () => {
    const { jobs, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    if (dbError) return temporaryDbUnavailableResponse(env);

    const matched = filterJobsByQualification(jobs, slug, todayIstDateStr());
    const relatedLinksHtml = `<h2 style="font-size:0.95rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Other Qualification Categories</h2>
      <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
        ${Object.values(QUALIFICATION_LANDINGS)
          .filter((item) => item.slug !== slug)
          .map((item) => `<a href="/jobs/qualification/${item.slug}" class="filter-chip">${item.label}</a>`)
          .join('')}
      </div>`;

    const isIndexable = matched.length > 0;
    const html = renderJobsDirectorySsrPage({
      env,
      jobs: matched,
      title: `${qCfg.title} | GovtMatch`,
      h1: qCfg.h1,
      description: qCfg.description,
      canonicalPath: `/jobs/qualification/${slug}`,
      breadcrumbs: [
        { name: 'Home', url: '/' },
        { name: 'Jobs', url: '/jobs' },
        { name: `${qCfg.label} Jobs`, url: `/jobs/qualification/${slug}` },
      ],
      emptyTitle: `No active ${qCfg.label} government notifications published yet`,
      emptyDesc: `GovtMatch only lists verified notifications explicitly accepting ${qCfg.label} qualifications.`,
      relatedLinksHtml,
      indexable: isIndexable,
    });
    return cachedHtmlResponse(html, 180, isIndexable);
  });
}
