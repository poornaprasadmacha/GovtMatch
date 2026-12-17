import { renderToolsDirectorySsrPage } from '../_shared/ssr.js';
import { cachedHtmlResponse, checkCanonicalUrlRedirect } from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env }) {
  const redir = checkCanonicalUrlRedirect(request, env);
  if (redir) return redir;
  return cachedHtmlResponse(renderToolsDirectorySsrPage({ env }), 300, true);
}
