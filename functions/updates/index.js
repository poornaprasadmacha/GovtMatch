import { executeDbAction, isDatabaseConfigured } from '../_shared/database.js';
import { directoryFallback } from '../_shared/staticHtml.js';
import { renderUpdatesDirectorySsrPage } from '../_shared/ssr.js';
import {
  cachedHtmlResponse,
  checkCanonicalUrlRedirect,
  serveCachedSsr,
  temporaryDbUnavailableResponse,
} from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const redir = checkCanonicalUrlRedirect(request, env);
  if (redir) return redir;

  return serveCachedSsr(request, 'updates/index', 120, waitUntil, async () => {
    let updates = [];
    if (isDatabaseConfigured(env)) {
      try {
        updates = (await executeDbAction(env, 'listUpdates', {})).data || [];
      } catch (err) {
        if (err.code !== 'BACKEND_UNCONFIGURED') return await directoryFallback(env,'/updates') || temporaryDbUnavailableResponse(env);
      }
    }
    return cachedHtmlResponse(renderUpdatesDirectorySsrPage({ updates, env }), 120, true);
  });
}
