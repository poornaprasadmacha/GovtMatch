import { executeDbAction, isDatabaseConfigured } from './_shared/database.js';
import { buildJobSlug, getCanonicalBase } from './_shared/seoCatalog.js';
import {
  checkCanonicalUrlRedirect,
  notFoundResponse,
  temporaryDbUnavailableResponse,
} from './_shared/ssrRouteHelper.js';

/**
 * Legacy /job?id=... handler: permanently 301-redirects to /jobs/{slug} whenever a record exists.
 */
export async function onRequestGet({ request, env }) {
  const redir = checkCanonicalUrlRedirect(request, env, { preserveQuery: true });
  if (redir) return redir;

  const url = new URL(request.url);
  const jobId = (url.searchParams.get('id') || url.searchParams.get('slug') || '').trim();
  const base = getCanonicalBase(env);

  if (!jobId) {
    return Response.redirect(`${base}/jobs`, 301);
  }

  if (!isDatabaseConfigured(env)) {
    return temporaryDbUnavailableResponse(env);
  }

  try {
    const res = await executeDbAction(env, 'getJobBySlugOrId', { job_id: jobId, slug: jobId });
    const job = res.data;
    if (!job) return notFoundResponse(env, 'Job Notification Not Found');
    const slug = buildJobSlug(job);
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    return Response.redirect(`${isLocal ? url.origin : base}/jobs/${slug}`, 301);
  } catch (err) {
    if (err.code === 'BACKEND_UNCONFIGURED' || err.status >= 500) {
      return temporaryDbUnavailableResponse(env);
    }
    return notFoundResponse(env, 'Job Notification Not Found', 'The requested government job notification could not be found.');
  }
}
