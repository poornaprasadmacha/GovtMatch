import { executeDbAction, isDatabaseConfigured } from '../_shared/database.js';
import { enrichJobForSeo } from '../_shared/jobMatcher.js';
import { renderUpdateDetailSsrPage } from '../_shared/ssr.js';
import {
  cachedHtmlResponse,
  checkCanonicalUrlRedirect,
  notFoundResponse,
  temporaryDbUnavailableResponse,
} from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env, params }) {
  const redir = checkCanonicalUrlRedirect(request, env);
  if (redir) return redir;

  const slug = String(params.slug || '').trim().toLowerCase();
  if (!slug) return notFoundResponse(env);
  if (!isDatabaseConfigured(env)) return notFoundResponse(env, 'Recruitment Update Not Found');

  try {
    const updates = (await executeDbAction(env, 'listUpdates', {})).data || [];
    const found = updates.find((u) => (u.slug || '').toLowerCase() === slug || (u.update_id || '').toLowerCase() === slug);
    if (!found) return notFoundResponse(env, 'Recruitment Update Not Found');

    let relatedJob = null;
    if (found.job_id) {
      try {
        const jRes = await executeDbAction(env, 'getJobBySlugOrId', { job_id: found.job_id });
        if (jRes.data) relatedJob = enrichJobForSeo(jRes.data, env);
      } catch {}
    }

    return cachedHtmlResponse(renderUpdateDetailSsrPage({ update: found, relatedJob, env }), 180, found.indexable !== false);
  } catch (err) {
    if (err.code === 'BACKEND_UNCONFIGURED' || err.status >= 500) {
      return temporaryDbUnavailableResponse(env);
    }
    return notFoundResponse(env, 'Recruitment Update Not Found');
  }
}
