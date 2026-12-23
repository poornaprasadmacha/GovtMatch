import { sqlQuery } from './databaseClient.js';
import {
  BRANCH_LANDINGS,
  CATEGORY_LANDINGS,
  EXPERIENCE_LANDINGS,
  GUIDES_CATALOG,
  PRIORITY_ORGANISATIONS,
  QUALIFICATION_LANDINGS,
  STATE_LANDINGS,
  TOOLS_CATALOG,
  buildOrgSlug,
  getCanonicalBase,
} from './seoCatalog.js';
import { publicUpdates } from './publicUpdates.js';
import {
  computeApplicationStatus,
  enrichJobForSeo,
  filterJobsByBranch,
  filterJobsByCategory,
  filterJobsByExperience,
  filterJobsByQualification,
  filterJobsByState,
  todayIstDateStr,
} from './jobMatcher.js';
import { ANSWER_KEY_EXAMS, calculatorPath } from '../../public/assets/js/answer-key-catalog.js';

const STATIC_PUBLIC_PATHS = [
  '/',
  '/jobs',
  '/updates',
  '/organisations',
  '/tools',
  '/guides',
  '/answer-key-calculator',
  '/pricing',
  '/about',
  '/contact',
  '/help',
  '/privacy',
  '/terms',
  '/refund',
  '/disclaimer',
];

const NON_JOB_COLLECTION_RE = /^\/jobs\/(?:latest|central-government|state-government|psu|banking|railway|freshers|without-interview|without-gate|cbt-only|closing-soon|qualification|branch|state)(?:\/|$)/i;

export function isIndexNowConfigured(env) {
  return /^[a-zA-Z0-9-]{8,128}$/.test(String(env?.INDEXNOW_KEY || '').trim());
}

// Fetch the complete public inventory and previous state in one consistent read.
// A database error must never look like an empty inventory (mass removal).
const inventory = `
  SELECT 'JOB' AS kind,j.slug,j.job_id AS id,
    concat_ws('|',j.updated_at,n.updated_at,j.application_end_date,j.application_end_time,
      max(j.updated_at) OVER (PARTITION BY j.notification_id)) AS revision,
    j.job_title,j.application_start_date,j.application_end_date,j.application_end_time,
    json_build_object(
      'recruitment_scope',j.recruitment_scope,'recruitment_category',j.recruitment_category,
      'employment_type',j.employment_type,'locations_json',j.locations_json,
      'qualification_summary',j.qualification_summary,'experience_summary',j.experience_summary,
      'category_vacancies_json',j.category_vacancies_json,'slug',j.slug,'publication_status',j.publication_status
    )::text AS action,'' AS status,'' AS due,0 AS retries
    FROM job_posts j JOIN notifications n ON n.notification_id=j.notification_id
    WHERE j.publication_status='PUBLISHED' AND n.publication_status='PUBLISHED' AND j.indexable AND j.slug<>''
  UNION ALL
  SELECT 'UPDATE',slug,update_id,md5(concat_ws('|',update_title,description,official_url,
    effective_date,published_at,update_type,job_slug,job_title,seo_title,meta_description)),
    '','','','','','','',0 FROM (${publicUpdates}) AS visible WHERE indexable
  UNION ALL
  SELECT 'ORG',slug,organisation_id,concat_ws('|',organisation_name,abbreviation,updated_at,indexable::text),
    organisation_name,abbreviation,CASE WHEN indexable THEN '1' ELSE '0' END,'','','','',0
    FROM organisations
  UNION ALL
  SELECT 'GUIDE',slug,guide_id,concat_ws('|',updated_at,published_at,indexable::text),
    '','',CASE WHEN indexable THEN '1' ELSE '0' END,'','','','',0
    FROM seo_guides
  UNION ALL
  SELECT 'STATE',url,entity_id,response_json,'','','','',action_type,status,next_retry_at,retry_count
    FROM indexing_events WHERE provider='indexnow' AND deduplication_key LIKE 'indexnow:page:%'`;

function safeParseJson(value, fallback = {}) {
  try {
    return typeof value === 'string' ? JSON.parse(value) : (value || fallback);
  } catch {
    return fallback;
  }
}

function canDeleteTrackedUrl(base, url) {
  if (!url.startsWith(base + '/')) return false;
  const path = url.slice(base.length);
  if (NON_JOB_COLLECTION_RE.test(path)) return false;
  return /^\/(?:jobs|updates|organisations|guides)\/[a-z0-9_-]+$|^\/answer-key-calculator(?:\/[a-z0-9-]+)*$/i.test(path);
}

function changes(rows, base, now, env) {
  const live = new Map();
  const prior = new Map();
  const enrichedJobs = [];
  const dbGuides = new Map();
  const orgMap = new Map(
    PRIORITY_ORGANISATIONS.map((o) => [
      o.slug,
      { slug: o.slug, id: o.slug, revision: JSON.stringify([o.slug, o.name]) },
    ])
  );
  const today = todayIstDateStr();

  for (const row of rows) {
    if (row.kind === 'STATE') {
      prior.set(row.slug, row);
      continue;
    }
    if (row.kind === 'GUIDE') {
      if (row.slug) dbGuides.set(row.slug, row);
      continue;
    }
    if (row.kind === 'ORG') {
      const slug = buildOrgSlug({ slug: row.slug, abbreviation: row.application_start_date, organisation_name: row.job_title });
      if (!slug) continue;
      if (row.application_end_date === '0') {
        orgMap.delete(slug);
      } else {
        orgMap.set(slug, { slug, id: row.id || slug, revision: JSON.stringify([slug, row.revision]) });
      }
      continue;
    }
    if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(row.slug)) continue;
    const job = row.kind === 'JOB';
    if (job && /^(latest|central-government|state-government|psu|banking|railway|freshers|without-interview|without-gate|cbt-only|closing-soon|qualification|branch|state)$/i.test(row.slug)) continue;
    const status = job ? computeApplicationStatus(row) : '';
    if (['UPDATE', 'CLOSED', 'ARCHIVED', 'CANCELLED'].includes(status)) continue;
    const url = base + (job ? '/jobs/' : '/updates/') + row.slug;
    live.set(url, { ...row, revision: JSON.stringify([row.revision, status]) });
    if (job) {
      const meta = safeParseJson(row.action, {});
      enrichedJobs.push(enrichJobForSeo({ ...row, ...meta }, env, today));
    }
  }

  for (const path of STATIC_PUBLIC_PATHS) {
    const url = path === '/' ? base + '/' : base + path;
    live.set(url, { kind: 'PAGE', id: path, revision: JSON.stringify([path]) });
  }
  for (const tool of Object.values(TOOLS_CATALOG)) {
    live.set(`${base}/tools/${tool.slug}`, { kind: 'TOOL', id: tool.slug, revision: JSON.stringify([tool.slug]) });
  }
  for (const exam of ANSWER_KEY_EXAMS) {
    const path = calculatorPath(exam);
    live.set(base + path, { kind: 'CALCULATOR', id: path, revision: JSON.stringify([path]) });
  }
  for (const org of orgMap.values()) {
    live.set(`${base}/organisations/${org.slug}`, { kind: 'ORGANISATION', id: org.id, revision: org.revision });
  }
  for (const guide of Object.values(GUIDES_CATALOG)) {
    const dbRow = dbGuides.get(guide.slug);
    if (dbRow && dbRow.application_end_date === '0') continue;
    const rev = dbRow ? dbRow.revision : guide.updated_at || guide.slug;
    live.set(`${base}/guides/${guide.slug}`, { kind: 'GUIDE', id: guide.slug, revision: JSON.stringify([guide.slug, rev]) });
  }
  for (const [slug, dbRow] of dbGuides.entries()) {
    if (GUIDES_CATALOG[slug] || dbRow.application_end_date === '0') continue;
    live.set(`${base}/guides/${slug}`, { kind: 'GUIDE', id: dbRow.id || slug, revision: JSON.stringify([slug, dbRow.revision]) });
  }

  if (enrichedJobs.length) {
    for (const c of Object.values(CATEGORY_LANDINGS)) {
      if (filterJobsByCategory(enrichedJobs, c.slug, today).length > 0) {
        live.set(`${base}/jobs/${c.slug}`, { kind: 'COLLECTION', id: c.slug, revision: JSON.stringify([c.slug]) });
      }
    }
    for (const q of Object.values(QUALIFICATION_LANDINGS)) {
      if (filterJobsByQualification(enrichedJobs, q.slug, today).length > 0) {
        live.set(`${base}/jobs/qualification/${q.slug}`, { kind: 'COLLECTION', id: q.slug, revision: JSON.stringify([q.slug]) });
      }
    }
    for (const b of Object.values(BRANCH_LANDINGS)) {
      if (filterJobsByBranch(enrichedJobs, b.slug, today).length > 0) {
        live.set(`${base}/jobs/branch/${b.slug}`, { kind: 'COLLECTION', id: b.slug, revision: JSON.stringify([b.slug]) });
      }
    }
    for (const e of Object.values(EXPERIENCE_LANDINGS)) {
      if (filterJobsByExperience(enrichedJobs, e.slug, today).length > 0) {
        live.set(`${base}/jobs/experience/${e.slug}`, { kind: 'COLLECTION', id: e.slug, revision: JSON.stringify([e.slug]) });
      }
    }
    for (const s of Object.values(STATE_LANDINGS)) {
      const m = filterJobsByState(enrichedJobs, s.slug, today);
      if (m.stateJobs.length > 0 || m.centralPostedHere.length > 0) {
        live.set(`${base}/jobs/state/${s.slug}`, { kind: 'COLLECTION', id: s.slug, revision: JSON.stringify([s.slug]) });
      }
    }
  }

  const pending = [];
  for (const url of new Set([...prior.keys(), ...live.keys()])) {
    const old = prior.get(url);
    const page = live.get(url);
    if (!page && !canDeleteTrackedUrl(base, url)) continue;
    const action = page ? 'URL_UPDATED' : 'URL_DELETED';
    const revision = page?.revision || '[]';
    const same = old?.action === action && old.revision === revision;
    if (same && (old.status !== 'PENDING' || old.due > now)) continue;
    pending.push([url, page?.kind || 'REMOVAL', page?.id || old.id, action, revision, same ? old.retries : 0, old?.revision ?? null]);
  }
  return pending;
}

// One durable row per URL. The lease prevents simultaneous admin and cron runs
// from sending the same revision. A new version supersedes an older retry.
export async function runIndexNow(env, limit = 200, query = sqlQuery, send = fetch) {
  const empty = { processed: 0, submitted: 0, failed: 0 };
  if (!isIndexNowConfigured(env)) return empty;
  const base = getCanonicalBase(env);
  const origin = new URL(base);
  if (origin.origin !== base || origin.protocol !== 'https:') throw new Error('Invalid public origin');
  const now = new Date().toISOString();
  const rows = (await query(env, inventory, [])).rows;
  const batch = changes(rows, base, now, env).slice(0, Math.max(1, Math.min(1000, Number(limit) || 200)));
  if (!batch.length) return empty;
  const lease = new Date(Date.now() + 120000).toISOString();
  const args = [now, lease];
  const values = batch.map((record) => {
    const fields = [crypto.randomUUID(), ...record];
    return '(' + fields.map((v, i) => '$' + args.push(v) + (i === 6 ? '::int' : '::text')).join(',') + ')';
  });
  const claimed = await query(env, `
    WITH incoming(eid,link,kind,id,action,rev,tries,previous) AS (VALUES ${values.join(',')})
    INSERT INTO indexing_events AS e
      (event_id,url,entity_type,entity_id,action_type,response_json,retry_count,provider,deduplication_key,
       next_retry_at,created_at,updated_at)
    SELECT eid,link,kind,id,action,rev,tries,'indexnow','indexnow:page:'||link,$2,$1,$1 FROM incoming WHERE true
    ON CONFLICT (deduplication_key) DO UPDATE SET
      event_id=excluded.event_id,entity_type=excluded.entity_type,entity_id=excluded.entity_id,
      action_type=excluded.action_type,response_json=excluded.response_json,retry_count=excluded.retry_count,
      status='PENDING',next_retry_at=$2,updated_at=$1,submitted_at='',error_message='',http_status=NULL
    WHERE e.response_json=(SELECT previous FROM incoming WHERE link=e.url)
      AND (e.action_type<>excluded.action_type OR e.response_json<>excluded.response_json
        OR (e.status='PENDING' AND e.next_retry_at<=$1))
    RETURNING event_id,url`, args);
  if (!claimed.rows.length) return empty;
  let code = 0;
  try {
    const response = await send('https://api.indexnow.org/indexnow', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: origin.host,
        key: env.INDEXNOW_KEY.trim(),
        keyLocation: base + '/indexnow.txt',
        urlList: claimed.rows.map((r) => r.url),
      }),
    });
    code = response.status;
  } catch { /* Network errors are retried on a later tick. */ }
  const ok = code === 200 || code === 202;
  const retry = [0, 408, 429].includes(code) || code >= 500;
  const ids = claimed.rows.map((r) => r.event_id);
  const after = (minutes) => new Date(Date.now() + minutes * 60000).toISOString();
  await query(env, `UPDATE indexing_events SET
    status=CASE WHEN $1 THEN 'SUBMITTED' WHEN $2 AND retry_count<4 THEN 'PENDING' ELSE 'FAILED' END,
    retry_count=retry_count+CASE WHEN $1 THEN 0 ELSE 1 END,
    http_status=$3,error_message=$4,updated_at=$5,submitted_at=CASE WHEN $1 THEN $5 ELSE '' END,
    next_retry_at=CASE WHEN $1 OR NOT $2 OR retry_count>=4 THEN ''
      WHEN retry_count=0 THEN $6 WHEN retry_count=1 THEN $7 WHEN retry_count=2 THEN $8 ELSE $9 END
    WHERE event_id IN (${ids.map((_, i) => '$' + (i + 10)).join(',')})`,
  [ok, retry, code || null, ok ? '' : code ? 'IndexNow HTTP ' + code : 'IndexNow unreachable', now,
    after(5), after(15), after(60), after(240), ...ids]);
  return { processed: ids.length, submitted: ok ? ids.length : 0, failed: ok ? 0 : ids.length };
}
