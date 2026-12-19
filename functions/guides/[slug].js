import { executeDbAction, isDatabaseConfigured } from '../_shared/database.js';
import { GUIDES_CATALOG } from '../_shared/seoCatalog.js';
import { renderGuideSsrPage } from '../_shared/ssr.js';
import { cachedHtmlResponse, checkCanonicalUrlRedirect, notFoundResponse, temporaryDbUnavailableResponse } from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env, params }) {
  const redir = checkCanonicalUrlRedirect(request, env);
  if (redir) return redir;

  const slug = String(params.slug || '').trim().toLowerCase();
  let guide = GUIDES_CATALOG[slug] || null;

  if (isDatabaseConfigured(env)) {
    try {
      const dbGuides = (await executeDbAction(env, 'listGuideRecordsForRouting', {})).data || [];
      const found = dbGuides.find((g) => g.slug === slug);
      if (found?.indexable === false) return notFoundResponse(env, 'Guide Not Found');
      if (found) guide = { ...guide, ...found };
    } catch { return temporaryDbUnavailableResponse(env); }
  }

  if (!guide) return notFoundResponse(env, 'Guide Not Found');
  return cachedHtmlResponse(renderGuideSsrPage({ guide, env }), 300, guide.indexable !== false);
}
