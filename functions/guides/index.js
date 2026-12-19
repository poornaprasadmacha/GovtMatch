import { executeDbAction, isDatabaseConfigured } from '../_shared/database.js';
import { GUIDES_CATALOG } from '../_shared/seoCatalog.js';
import { renderGuidesDirectorySsrPage } from '../_shared/ssr.js';
import { cachedHtmlResponse, checkCanonicalUrlRedirect, temporaryDbUnavailableResponse } from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env }) {
  const redir = checkCanonicalUrlRedirect(request, env);
  if (redir) return redir;

  const merged = new Map(Object.entries(GUIDES_CATALOG));
  if (isDatabaseConfigured(env)) {
    try {
      const dbGuides = (await executeDbAction(env, 'listGuideRecordsForRouting', {})).data || [];
      for (const g of dbGuides) {
        if (g.indexable === false) merged.delete(g.slug);
        else merged.set(g.slug, { ...merged.get(g.slug), ...g });
      }
    } catch { return temporaryDbUnavailableResponse(env); }
  }
  return cachedHtmlResponse(renderGuidesDirectorySsrPage({ guides: Array.from(merged.values()), env }), 300, true);
}
