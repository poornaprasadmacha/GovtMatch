import { executeDbAction, isDatabaseConfigured } from '../_shared/database.js';
import { PRIORITY_ORGANISATIONS, buildOrgSlug, getOrganisationLogoPath } from '../_shared/seoCatalog.js';
import { filterJobsByOrganisation, todayIstDateStr } from '../_shared/jobMatcher.js';
import { renderOrganisationSsrPage } from '../_shared/ssr.js';
import {
  cachedHtmlResponse,
  checkCanonicalUrlRedirect,
  loadAllPublicJobsSafe,
  notFoundResponse,
  serveCachedSsr,
  temporaryDbUnavailableResponse,
} from '../_shared/ssrRouteHelper.js';

const recruitmentPortals = {
  ssc: 'https://ssc.gov.in/',
  upsc: 'https://www.upsc.gov.in/exam-notification/',
  rrb: 'https://rrb.indianrailways.gov.in/',
  'coal-india': 'https://www.coalindia.in/career-cil/jobs-coal-india/',
};

export async function onRequestGet({ request, env, params, waitUntil }) {
  const redir = checkCanonicalUrlRedirect(request, env);
  if (redir) return redir;

  const slug = String(params.slug || '').trim().toLowerCase();
  if (!slug) return notFoundResponse(env);

  return serveCachedSsr(request, `orgs/${slug}`, 180, waitUntil, async () => {
    const { jobs, dbError } = await loadAllPublicJobsSafe(env, request.url, waitUntil);
    if (dbError) return temporaryDbUnavailableResponse(env);

    let dbOrgs = [];
    let updates = [];
    if (isDatabaseConfigured(env)) {
      try {
        const [oRes, uRes] = await Promise.all([
          executeDbAction(env, 'listPublicOrganisations', {}),
          executeDbAction(env, 'listUpdates', {}),
        ]);
        dbOrgs = oRes.data || [];
        updates = uRes.data || [];
      } catch {
        return temporaryDbUnavailableResponse(env);
      }
    }

    const dbOrg = dbOrgs.find((o) => buildOrgSlug(o) === slug);
    const seedOrg = PRIORITY_ORGANISATIONS.find((o) => o.slug === slug);
    if (!dbOrg && !seedOrg) return notFoundResponse(env, 'Recruiting Organisation Not Found');

    const resolvedLogo = seedOrg?.logo || getOrganisationLogoPath(slug) || getOrganisationLogoPath(dbOrg?.abbreviation);
    const org = dbOrg
      ? {
          ...seedOrg,
          ...dbOrg,
          slug: buildOrgSlug(dbOrg),
          logo: resolvedLogo,
          official_recruitment_url: dbOrg.recruitment_page_url || dbOrg.official_recruitment_url || dbOrg.recruitment_portal || recruitmentPortals[slug],
        }
      : {
          slug: seedOrg.slug,
          organisation_name: seedOrg.name,
          abbreviation: seedOrg.abbr,
          recruitment_category: seedOrg.category,
          official_website: seedOrg.website,
          official_recruitment_url: recruitmentPortals[slug],
          logo: resolvedLogo,
        };

    const orgJobs = filterJobsByOrganisation(jobs, slug, dbOrg || null, todayIstDateStr());
    const activeJobs = orgJobs.filter((j) => !['CLOSED', 'CANCELLED', 'ARCHIVED'].includes(j.computed_application_status));
    const closedJobs = orgJobs.filter((j) => ['CLOSED', 'ARCHIVED'].includes(j.computed_application_status));
    const orgJobIds = new Set(orgJobs.map((j) => j.job_id));
    const orgUpdates = updates.filter((u) => orgJobIds.has(u.job_id));

    const html = renderOrganisationSsrPage({ org, activeJobs, closedJobs, updates: orgUpdates, env });
    return cachedHtmlResponse(html, 180, org.indexable !== false);
  });
}
