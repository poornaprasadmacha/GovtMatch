import { htmlResponse, renderListing } from '../_shared/ssr.js';
import { directoryFallback } from '../_shared/staticHtml.js';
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
    if (dbError) return (!hasFilters && await directoryFallback(env,'/jobs')) || temporaryDbUnavailableResponse(env);

    const active = filterJobListings(jobs, url.searchParams);

    const html = renderListing(env,active,url,hasFilters,page);
    return hasFilters
      ? htmlResponse(html, 200, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, follow' })
      : cachedHtmlResponse(html, 120);
  };

  if (!hasFilters) {
    return serveCachedSsr(request, 'jobs', 120, waitUntil, producer);
  }
  return producer();
}
