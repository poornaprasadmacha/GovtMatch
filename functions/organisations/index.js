import { executeDbAction, isDatabaseConfigured } from '../_shared/database.js';
import { PRIORITY_ORGANISATIONS, buildOrgSlug, getOrganisationLogoPath } from '../_shared/seoCatalog.js';
import { renderOrganisationsDirectorySsrPage } from '../_shared/ssr.js';
import {
  cachedHtmlResponse,
  checkCanonicalUrlRedirect,
  loadAllPublicJobsSafe,
  serveCachedSsr,
  temporaryDbUnavailableResponse,
} from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const redir = checkCanonicalUrlRedirect(request, env);
  if (redir) return redir;

  return serveCachedSsr(request, 'orgs/index', 180, waitUntil, async () => {
    const { jobs, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    if (dbError) return temporaryDbUnavailableResponse(env);

    let dbOrgs = [];
    if (isDatabaseConfigured(env)) {
      try {
        dbOrgs = (await executeDbAction(env, 'listPublicOrganisations', {})).data || [];
      } catch {}
    }

    const activeJobs = jobs.filter((j) => !['CLOSED', 'CANCELLED', 'ARCHIVED'].includes(j.computed_application_status));
    const map = new Map();
    for (const o of PRIORITY_ORGANISATIONS) {
      map.set(o.slug, { ...o, activeCount: 0 });
    }
    for (const o of dbOrgs) {
      const s = buildOrgSlug(o);
      const existing = map.get(s);
      const cat = o.recruitment_category || existing?.category || 'Government';
      const sectors = existing?.sectors || [String(cat).toLowerCase()];
      map.set(s, {
        slug: s,
        abbr: o.abbreviation || existing?.abbr || '',
        name: o.organisation_name || existing?.name || s,
        category: cat,
        sectors,
        website: o.official_website || existing?.website || '',
        logo: existing?.logo || getOrganisationLogoPath(s) || getOrganisationLogoPath(o.abbreviation),
        activeCount: existing?.activeCount || 0,
      });
    }
    for (const j of activeJobs) {
      const s = j.organisation_slug;
      if (s && map.has(s)) {
        map.get(s).activeCount += 1;
      }
    }

    const html = renderOrganisationsDirectorySsrPage({ orgs: Array.from(map.values()), env });
    return cachedHtmlResponse(html, 180, true);
  });
}
