import { htmlResponse } from './ssr.js';
import { getCanonicalBase } from './seoCatalog.js';
import { sqlOne } from './databaseClient.js';
import { publicUpdates } from './publicUpdates.js';
import { getEdgeCachedResponse, deleteEdgeCachedResponse } from './edgeCache.js';

const version='html-v10';
const day=86400000;
const safePath=/^\/(jobs|updates)\/[a-z0-9-]+$/;
export function snapshotKey(env,path) {
  return new URL('/__edge_cache/'+version+path,getCanonicalBase(env)).href;
}

export function makeSnapshot(env,path,revision,html,indexable,job=null,now=Date.now()) {
  // Re-evaluate status at the next IST date change and exactly at the closing time.
  const offset=19800000;
  const midnight=(Math.floor((now+offset)/day)+1)*day-offset;
  const end=job?.application_end_date;
  const cutoff=end && /^\d\d:\d\d$/.test(job.application_end_time)
    ? Date.parse(end+'T'+job.application_end_time+':00+05:30') : NaN;
  const expires=job ? Math.min(midnight,cutoff>now?cutoff:Infinity) : now+day;
  return {key:snapshotKey(env,path),revision,html,indexable,expires};
}

export function snapshotResponse(page,source) {
  return htmlResponse(page.html,200,{
    'Cache-Control':'public, max-age=0, must-revalidate',
    'X-GovtMatch-Page':source,
    ...(!page.indexable?{'X-Robots-Tag':'noindex, follow'}:{})
  });
}

export async function saveSnapshot(env,page) {
  const ttl=Math.floor((page.expires-Date.now())/1000);
  if(ttl<=0) return;
  const value=JSON.stringify(page);
  const tasks=[];
  if(globalThis.caches?.default) tasks.push(caches.default.put(new Request(page.key),new Response(value,{
    headers:{'Cache-Control':'public, max-age='+ttl}
  })));
  if(env.PUBLIC_HTML && ttl>=60) tasks.push(env.PUBLIC_HTML.put(page.key,value,{expirationTtl:ttl}));
  await Promise.allSettled(tasks);
}

async function readSnapshot(env,path) {
  const key=snapshotKey(env,path);
  const valid=p=>p?.key===key && p.expires>Date.now() && typeof p.html==='string';
  try {
    const cached=await getEdgeCachedResponse(key);
    const page=cached && await cached.json();
    if(page?.withdrawn) return null;
    if(valid(page)) return page;
  } catch {}
  if(env.PUBLIC_HTML) try {
    const page=await env.PUBLIC_HTML.get(key,'json');
    if(page?.withdrawn) return null;
    if(valid(page)) return page;
  } catch {}
  if(env.ASSETS) try {
    const response=await env.ASSETS.fetch(new URL('/_snapshots'+path+'/',key).href);
    if(response.ok) {
      const body=await response.text();
      const marker=body.indexOf('\n');
      if(!body.startsWith('<!--gm ') || marker<0) return null;
      const page={...JSON.parse(decodeURIComponent(body.slice(7,marker-3))),html:body.slice(marker+1)};
      if(valid(page)) return page;
    }
  } catch {}
  return null;
}

export const jobRevisionSql=`SELECT j.slug,j.job_id,j.updated_at,n.updated_at AS parent_updated,
  (SELECT max(s.updated_at) FROM job_posts s WHERE s.notification_id=j.notification_id) AS posts_updated,
  (SELECT count(*) FROM job_updates u WHERE u.job_id=j.job_id) AS updates_count
  FROM job_posts j JOIN notifications n ON n.notification_id=j.notification_id
  WHERE j.publication_status='PUBLISHED' AND n.publication_status='PUBLISHED'`;

export function revisionOf(row) {
  return row.update_id ? JSON.stringify([row.update_id,row.published_at,row.job_updated,row.job_slug,row.indexable,
    row.update_title,row.update_type,row.effective_date,row.description,row.official_url,row.seo_title,row.meta_description])
    : JSON.stringify([row.job_id,row.updated_at,row.parent_updated,row.posts_updated,String(row.updates_count)]);
}

// A withdrawal marker also masks a copy in the last Pages build.
export async function withdrawSnapshot(env,path) {
  if(!safePath.test(path) && !['/jobs','/updates'].includes(path)) return;
  const key=snapshotKey(env,path);
  await deleteEdgeCachedResponse(key);
  await saveSnapshot(env,{key,withdrawn:true,expires:Date.now()+day});
}

export async function currentPage(env,path,lookup=sqlOne) {
  if(!safePath.test(path)) return {};
  const [ ,type,slug]=path.split('/');
  const saved=readSnapshot(env,path);
  let row;
  try {
    row=await lookup(env,type==='jobs'? jobRevisionSql+' AND j.slug=$1'
      : publicUpdates+' AND u.slug=$1',[slug]);
  } catch(error) {
    const page=await saved;
    if(page && page.expires>Date.now() && (error.status>=500 || error.code==='DATABASE_UNAVAILABLE'))
      return {response:snapshotResponse(page,'offline')};
    throw error;
  }
  const page=await saved;
  if(!row) {
    if(page) await withdrawSnapshot(env,path);
    return {missing:true};
  }
  const revision=revisionOf(row);
  if(page && page.revision===revision && page.expires>Date.now())
    return {response:snapshotResponse(page,'static')};
  return {revision,row};
}

export async function directoryFallback(env,path) {
  if(!['/jobs','/updates'].includes(path)) return null;
  const saved=await readSnapshot(env,path);
  return saved ? snapshotResponse(saved,'offline') : null;
}
