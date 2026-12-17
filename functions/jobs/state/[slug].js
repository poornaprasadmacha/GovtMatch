import { STATE_LANDINGS } from '../../_shared/seoCatalog.js';
import { filterJobsByState, todayIstDateStr } from '../../_shared/jobMatcher.js';
import { renderStateSsrPage } from '../../_shared/ssr.js';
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
  const stateCfg = STATE_LANDINGS[slug];
  if (!stateCfg) return notFoundResponse(env, 'State Page Not Found');

  return serveCachedSsr(request, `state/${slug}`, 180, waitUntil, async () => {
    const { jobs, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    if (dbError) return temporaryDbUnavailableResponse(env);

    const { stateJobs, centralPostedHere } = filterJobsByState(jobs, slug, todayIstDateStr());
    const html = renderStateSsrPage({ stateCfg, stateJobs, centralPostedHere, env });
    const isIndexable = stateJobs.length > 0 || centralPostedHere.length > 0 || stateCfg.priority;
    return cachedHtmlResponse(html, 180, isIndexable);
  });
}
