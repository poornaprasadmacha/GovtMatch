import { getAuthenticatedActor } from './_shared/authMiddleware.js';
import { renderHomeSsrPage } from './_shared/ssr.js';
import {
  cachedHtmlResponse,
  checkCanonicalUrlRedirect,
  loadAllPublicJobsSafe,
  serveCachedSsr,
  temporaryDbUnavailableResponse,
} from './_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const redir = checkCanonicalUrlRedirect(request, env, { preserveQuery: true });
  if (redir) return redir;

  if (request.headers.get('cookie')?.includes('gm_session=') && await getAuthenticatedActor(request, env)) {
    return new Response(null, { status: 302, headers: {
      Location: '/dashboard', 'Cache-Control': 'private, no-store', Vary: 'Cookie',
    } });
  }

  return serveCachedSsr(request, 'home', 120, waitUntil, async () => {
    const { jobs, stats, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil, true);
    if (dbError) return temporaryDbUnavailableResponse(env);
    const activeJobs = jobs.filter((j) => !['CLOSED', 'CANCELLED', 'ARCHIVED'].includes(j.computed_application_status));
    const html = renderHomeSsrPage({ jobs: activeJobs, stats, env });
    return cachedHtmlResponse(html, 120, true);
  });
}
