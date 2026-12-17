import { BRANCH_LANDINGS } from '../../_shared/seoCatalog.js';
import { filterJobsByBranch, todayIstDateStr } from '../../_shared/jobMatcher.js';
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
  const bCfg = BRANCH_LANDINGS[slug];
  if (!bCfg) return notFoundResponse(env, 'Branch Page Not Found');

  return serveCachedSsr(request, `branch/${slug}`, 180, waitUntil, async () => {
    const { jobs, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    if (dbError) return temporaryDbUnavailableResponse(env);

    const matched = filterJobsByBranch(jobs, slug, todayIstDateStr());
    const relatedLinksHtml = `<h2 style="font-size:0.95rem;font-weight:700;color:var(--navy);margin-bottom:8px;">Other Engineering &amp; Discipline Pages</h2>
      <div class="chip-bar" style="flex-wrap:wrap;gap:8px;">
        ${Object.values(BRANCH_LANDINGS)
          .filter((item) => item.slug !== slug)
          .map((item) => `<a href="/jobs/branch/${item.slug}" class="filter-chip">${item.label}</a>`)
          .join('')}
      </div>`;

    const isIndexable = matched.length > 0;
    const html = renderJobsDirectorySsrPage({
      env,
      jobs: matched,
      title: `${bCfg.title} | GovtMatch`,
      h1: bCfg.h1,
      description: bCfg.description,
      canonicalPath: `/jobs/branch/${slug}`,
      breadcrumbs: [
        { name: 'Home', url: '/' },
        { name: 'Jobs', url: '/jobs' },
        { name: bCfg.label, url: `/jobs/branch/${slug}` },
      ],
      emptyTitle: `No active ${bCfg.label} notifications published yet`,
      emptyDesc: 'Verified engineering and specialist notifications for this branch will appear here automatically.',
      relatedLinksHtml,
      indexable: isIndexable,
    });
    return cachedHtmlResponse(html, 180, isIndexable);
  });
}
