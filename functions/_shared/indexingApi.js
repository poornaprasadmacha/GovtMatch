/**
 * GovtMatch — Google Indexing API v3 & IndexNow Queue Integration
 * Handles OAuth2 Service Account JWT signing using Web Crypto API (Cloudflare Workers compatible).
 * Google uses individual job URLs. IndexNow reconciles the public inventory separately.
 */

import { isIndexNowConfigured, runIndexNow } from './indexNow.js';
export { isIndexNowConfigured };
import { enrichJobForSeo } from './jobMatcher.js';
import { buildJobPostingSchema } from './structuredData.js';
import { sqlQuery, sqlOne } from './databaseClient.js';
import { getCanonicalBase } from './seoCatalog.js';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_INDEXING_URL = 'https://indexing.googleapis.com/v3/urlNotifications:publish';
const GOOGLE_INDEXING_SCOPE = 'https://www.googleapis.com/auth/indexing';

function genEventId(prefix = 'IDX') {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const normalized = String(pem || '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(normalized);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export function isGoogleIndexingConfigured(env) {
  const email = String(env?.GOOGLE_INDEXING_SERVICE_ACCOUNT_EMAIL || '').trim();
  const key = String(env?.GOOGLE_INDEXING_PRIVATE_KEY || '').trim();
  return Boolean(email && key && email.includes('@') && key.includes('PRIVATE KEY'));
}

export function isQualifyingJobUrl(url, env = {}) {
  try {
    const u = new URL(url, getCanonicalBase(env));
    if(u.origin!==getCanonicalBase(env) || u.username || u.password || u.search || u.hash) return false;
    // Strictly allow only individual job URLs /jobs/{slug} (never category, state, branch, qual, tools, guides)
    const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length !== 2 || parts[0] !== 'jobs') return false;
    const reserved = new Set([
      'latest', 'central-government', 'state-government', 'psu', 'banking',
      'railway', 'freshers', 'without-interview', 'without-gate', 'cbt-only', 'closing-soon',
      'qualification', 'branch', 'state',
    ]);
    return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(parts[1]) && !reserved.has(parts[1]) && url===u.origin+'/jobs/'+parts[1];
  } catch {
    return false;
  }
}

export async function createGoogleServiceAccountJwt(env) {
  const email = String(env.GOOGLE_INDEXING_SERVICE_ACCOUNT_EMAIL || '').trim();
  const privateKeyPem = String(env.GOOGLE_INDEXING_PRIVATE_KEY || '').trim();
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(JSON.stringify({
    iss: email,
    scope: GOOGLE_INDEXING_SCOPE,
    aud: GOOGLE_TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  }));
  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

async function fetchGoogleIndexingAccessToken(env) {
  const assertion = await createGoogleServiceAccountJwt(env);
  const resp = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `OAuth2 token request failed (${resp.status})`);
  }
  return data.access_token;
}

export async function submitGoogleIndexingRequest(env, url, actionType = 'URL_UPDATED', accessToken = null) {
  if (!isQualifyingJobUrl(url, env)) {
    throw new Error('Google Indexing API is restricted to qualifying individual job posting URLs.');
  }
  const token = accessToken || (await fetchGoogleIndexingAccessToken(env));
  const resp = await fetch(GOOGLE_INDEXING_URL, {
    method: 'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      url,
      type: actionType === 'URL_DELETED' ? 'URL_DELETED' : 'URL_UPDATED',
    }),
  });
  const text = await resp.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 300) }; }
  return { ok: resp.ok, status: resp.status, body: json };
}

export async function enqueueIndexingEvent(env, { url, entityType = 'JOB', entityId = '', actionType = 'URL_UPDATED', dedupWindowKey = '' }) {
  if (!isQualifyingJobUrl(url, env)) return { queued: false, reason: 'NON_QUALIFYING_URL' };
  const now = new Date().toISOString();
  const dateKey = now.slice(0, 13); // hourly dedup bucket unless explicit key supplied
  const dedupBase = dedupWindowKey || `${actionType}:${url}:${dateKey}`;
  const provider = 'google';
  const dedupKey = `${provider}:${dedupBase}`;
  const res = await sqlOne(
    env,
    `INSERT INTO indexing_events (
       event_id, url, entity_type, entity_id, action_type, provider, deduplication_key,
       status, retry_count, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',0,$8,$8)
     ON CONFLICT (deduplication_key) DO NOTHING
     RETURNING *`,
    [genEventId('IDX'), url, entityType, String(entityId || ''), actionType, provider, dedupKey, now]
  );
  return { queued:Boolean(res), events:res?[res]:[] };
}

// The scheduler and admin queue share the same public-page checks and quota.
const candidatesSql = `
  WITH latest AS (
    SELECT DISTINCT ON (url) url,event_id,status,next_retry_at,created_at,response_json
    FROM indexing_events WHERE provider='google' ORDER BY url,created_at DESC,event_id DESC
  ), submitted AS (
    SELECT DISTINCT ON (url) url,action_type FROM indexing_events
    WHERE provider='google' AND status='SUBMITTED' ORDER BY url,submitted_at DESC
  ), pages AS (
    SELECT $1||'/jobs/'||j.slug AS url,j.job_id,j.slug,j.job_title,j.job_description,
      j.publication_status,j.indexable,j.application_start_date,j.application_end_date,
      j.application_end_time,j.locations_json,j.recruitment_scope,j.published_at,n.notification_date,n.application_url,
      n.notification_pdf_url,o.organisation_name,o.abbreviation AS organisation_abbr,
      COALESCE(o.state,'') AS organisation_state,
      COALESCE(NULLIF(j.official_source_url,''),n.official_source_url) AS official_source_url,
      COALESCE(NULLIF(j.source_verified_at,''),n.source_verified_at) AS source_verified_at,
      concat_ws('|',j.job_id,j.updated_at,n.updated_at,o.updated_at,j.indexable::text,
        CASE WHEN j.application_start_date>$2 THEN 'future'
             WHEN j.application_end_date<>'' AND (j.application_end_date<$2 OR
               (j.application_end_date=$2 AND j.application_end_time<>'' AND j.application_end_time<=$3))
             THEN 'closed' ELSE 'current' END) AS version
    FROM job_posts j JOIN notifications n ON n.notification_id=j.notification_id
    LEFT JOIN organisations o ON o.organisation_id=j.organisation_id
    WHERE j.publication_status='PUBLISHED' AND n.publication_status='PUBLISHED' AND j.slug<>''
  )
  SELECT p.*,COALESCE(p.url,l.url) AS address,COALESCE(p.version,'removed') AS revision,
    l.event_id,l.status,l.response_json,s.action_type AS previous,r.target_path
  FROM pages p FULL OUTER JOIN latest l ON p.url=l.url
  LEFT JOIN submitted s ON s.url=COALESCE(p.url,l.url)
  LEFT JOIN url_redirects r ON r.source_path=substr(COALESCE(p.url,l.url),length($1)+1)
  WHERE (l.event_id IS NULL OR
    (l.status='PENDING' AND l.next_retry_at<=$4) OR
    (l.status<>'PENDING' AND l.response_json<>to_jsonb(COALESCE(p.version,'removed'))::text))
  ORDER BY CASE WHEN l.status='PENDING' THEN 0 ELSE 1 END,l.created_at,p.job_id LIMIT $5`;

export function googleAction(row,env) {
  if(!isQualifyingJobUrl(row.address,env)) return '';
  if(!row.job_id) return !row.target_path && row.previous==='URL_UPDATED'?'URL_DELETED':'';
  const job=enrichJobForSeo(row,env);
  if(job.canonical_url!==row.address) return '';
  if(buildJobPostingSchema(job,env)) return 'URL_UPDATED';
  const noindex=job.indexable===false || ['CLOSED','CANCELLED','ARCHIVED','UPDATE'].includes(job.computed_application_status);
  return noindex && row.previous==='URL_UPDATED'?'URL_DELETED':'';
}

// Reserve a publish attempt atomically, including failures, before any external send.
async function reserve(query,env,now) {
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(now);
  const result=await query(env,`
    WITH quota AS (SELECT COALESCE((SELECT setting_value::int FROM settings
      WHERE setting_key='GOOGLE_INDEXING_DAILY_QUOTA'),200) AS cap)
    INSERT INTO settings AS counter(setting_key,setting_value,description,updated_at)
    SELECT 'GOOGLE_INDEXING_USAGE','1','Google publish attempts', $2 FROM quota WHERE cap>0
    ON CONFLICT (setting_key) DO UPDATE SET
      setting_value=CASE WHEN substring(counter.updated_at,1,10)=$1 THEN (counter.setting_value::int+1)::text ELSE '1' END,
      updated_at=$2
    WHERE substring(counter.updated_at,1,10)<>$1 OR counter.setting_value::int<(SELECT cap FROM quota)
    RETURNING setting_value`,[day,day+'T00:00:00']);
  return result.rows.length>0;
}

export async function runGoogleIndexing(env,limit=5,query=sqlQuery,
  getToken=fetchGoogleIndexingAccessToken,publish=submitGoogleIndexingRequest) {
  const stats={processed:0,submitted:0,skipped:0,failed:0,deferred:0};
  if(!isGoogleIndexingConfigured(env)) return stats;
  const base=getCanonicalBase(env);
  if(!base.startsWith('https://') || new URL(base).origin!==base) throw new Error('Invalid indexing origin');
  const now=new Date();
  const ist=new Date(now.getTime()+19800000).toISOString();
  const {rows}=await query(env,candidatesSql,[base,ist.slice(0,10),ist.slice(11,19),now.toISOString(),
    Math.min(5,Math.max(1,Math.floor(Number(limit)||5)))]);
  let token;
  for(const row of rows) {
    const action=googleAction(row,env);
    const id=genEventId(), stamp=new Date().toISOString();
    const lease=new Date(Date.now()+120000).toISOString();
    const args=[action||'URL_UPDATED',JSON.stringify(row.revision),lease,stamp];
    const claimed=row.status==='PENDING'
      ? await query(env,`UPDATE indexing_events SET action_type=$1,response_json=$2,next_retry_at=$3,updated_at=$4
          WHERE event_id=$5 AND provider='google' AND status='PENDING' AND next_retry_at<=$4
          RETURNING event_id,retry_count`,[...args,row.event_id])
      : await query(env,`INSERT INTO indexing_events
         (action_type,response_json,next_retry_at,updated_at,event_id,url,entity_id,provider,deduplication_key,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'google',$8,$4)
         ON CONFLICT (deduplication_key) DO NOTHING RETURNING event_id,retry_count`,
         [...args,id,row.address,row.job_id||'','google:sync:'+row.address+':'+(row.event_id||'initial')]);
    const event=claimed.rows[0];
    if(!event) continue;
    stats.processed++;
    const attempts=Number(event.retry_count);
    let status='SKIPPED',message='No eligible JobPosting or removal',code=null,retry='',count=attempts;
    if(!action) stats.skipped++;
    else {
      try {
        token ||= await getToken(env);
        if(!await reserve(query,env,new Date())) {
          stats.deferred++;
          status='PENDING';message='Daily Google quota reached';
          retry=new Date(Date.now()+3600000).toISOString();
        } else {
          const result=await publish(env,row.address,action,token);
          code=result.status;
          if(!result.ok) throw new Error();
          status='SUBMITTED';message='';stats.submitted++;
        }
      } catch {
        stats.failed++;
        count++;
        status=count>=4 || [400,401,403,404].includes(code)?'FAILED':'PENDING';
        message=code?'Google HTTP '+code:token?'Google submission unavailable':'Google authentication failed';
        if(status==='PENDING') retry=new Date(Date.now()+[5,30,120][count-1]*60000).toISOString();
      }
    }
    await query(env,`UPDATE indexing_events SET status=$1,http_status=$2,error_message=$3,
      submitted_at=$4,next_retry_at=$5,retry_count=$6,updated_at=$7 WHERE event_id=$8 AND next_retry_at=$9`,
      [status,code,message,status==='SUBMITTED'?stamp:'',retry,count,stamp,event.event_id,lease]);
    if(stats.deferred || stats.failed) break;
  }
  return stats;
}

export async function processIndexingQueue(env,limit=25) {
  const indexNow=await runIndexNow(env,Math.max(200,Number(limit)||25));
  const google=await runGoogleIndexing(env,Math.min(5,Number(limit)||5));
  return {...google,processed:google.processed+indexNow.processed,submitted:google.submitted+indexNow.submitted,
    failed:google.failed+indexNow.failed,google_configured:isGoogleIndexingConfigured(env),
    indexnow_configured:isIndexNowConfigured(env)};
}

export function triggerAutoIndexing(env, requestUrl, waitUntil) {
  try {
    if (!requestUrl) return null;
    if (new URL(requestUrl).origin !== getCanonicalBase(env)) return null;
  } catch {
    return null;
  }
  const tasks = [];
  if (isIndexNowConfigured(env)) tasks.push(runIndexNow(env, 200));
  if (env?.GOOGLE_INDEXING_AUTO === 'true' && isGoogleIndexingConfigured(env)) tasks.push(runGoogleIndexing(env, 5));
  if (!tasks.length) return null;
  const run = Promise.allSettled(tasks).catch(() => {});
  if (waitUntil) waitUntil(run);
  return run;
}
