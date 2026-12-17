import { TOOLS_CATALOG } from '../_shared/seoCatalog.js';
import { renderToolSsrPage } from '../_shared/ssr.js';
import {
  cachedHtmlResponse,
  checkCanonicalUrlRedirect,
  loadAllPublicJobsSafe,
  notFoundResponse,
} from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env, params, waitUntil }) {
  const redir = checkCanonicalUrlRedirect(request, env, { preserveQuery: true });
  if (redir) return redir;

  const slug = String(params.slug || '').trim().toLowerCase();
  const tool = TOOLS_CATALOG[slug];
  if (!tool) return notFoundResponse(env, 'Tool Not Found');

  let upcomingJobs = [];
  if (slug === 'exam-calendar') {
    const { jobs } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    upcomingJobs = jobs
      .filter((j) => !['CLOSED', 'CANCELLED', 'ARCHIVED'].includes(j.computed_application_status))
      .sort((a, b) => String(a.application_end_date || '9999').localeCompare(String(b.application_end_date || '9999')));
  }

  return cachedHtmlResponse(renderToolSsrPage({ tool, upcomingJobs, env }), 300, true);
}
