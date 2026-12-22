import { executeDbAction } from './database.js';
import { sqlQuery } from './databaseClient.js';
import { enrichJobForSeo } from './jobMatcher.js';
import { filterJobListings } from './jobFilters.js';
import { getCanonicalBase } from './seoCatalog.js';
import { renderListing, renderUpdatesDirectorySsrPage, renderJobDetailSsrPage,renderUpdateDetailSsrPage } from './ssr.js';
import { withdrawSnapshot, jobRevisionSql, makeSnapshot, revisionOf, saveSnapshot } from './staticHtml.js';

export function relatedJobsFor(job,jobs) {
  return jobs.filter(j=>j.job_id!==job.job_id && ['OPEN','CLOSING_SOON'].includes(j.computed_application_status))
    .filter(j=>(j.organisation_id && j.organisation_id===job.organisation_id) ||
      (j.recruitment_category && j.recruitment_category===job.recruitment_category))
    .sort((a,b)=>Number(b.organisation_id===job.organisation_id)-Number(a.organisation_id===job.organisation_id))
    .slice(0,4);
}

// Both builds and admin publication use the public renderers, never an authenticated request.
export async function generatePages(env,write,filter=null) {
  const versions=new Map((await sqlQuery(env,jobRevisionSql,[])).rows.map(row=>[row.job_id,row]));
  const [jobList,updateList]=await Promise.all([
    executeDbAction(env,'listPublicJobs'),executeDbAction(env,'listUpdates')
  ]);
  const jobs=jobList.data.filter(j=>versions.has(j.job_id) && j.slug).map(j=>enrichJobForSeo(j,env));
  const updates=updateList.data;
  const url=new URL('/jobs',getCanonicalBase(env));
  const active=filterJobListings(jobs,url.searchParams);
  const listing=makeSnapshot(env,'/jobs','directory',renderListing(env,active,url),true,{});
  for(const job of active) {
    listing.expires=Math.min(listing.expires,makeSnapshot(env,'/jobs','','',true,job).expires);
  }
  await write('/jobs',listing);
  await write('/updates',makeSnapshot(env,'/updates','directory',renderUpdatesDirectorySsrPage({updates,env}),true));
  const byJob=new Map();
  for(const u of updates) {
    if(!byJob.has(u.job_id)) byJob.set(u.job_id,[]);
    byJob.get(u.job_id).push(u);
  }
  for(const job of jobs) {
    if(filter && !filter(job)) continue;
    const version=versions.get(job.job_id);
    if(version.slug!==job.slug || version.updated_at!==job.updated_at) continue;
    const path='/jobs/'+job.slug;
    const html=renderJobDetailSsrPage({job,noticeJobs:jobs,relatedJobs:relatedJobsFor(job,jobs),relatedUpdates:byJob.get(job.job_id)||[],env});
    const indexable=job.indexable!==false && !['UPDATE','CLOSED','CANCELLED','ARCHIVED'].includes(job.computed_application_status);
    await write(path,makeSnapshot(env,path,revisionOf(version),html,indexable,job));
  }
  for(const update of updates) {
    if(filter && !filter(update)) continue;
    const path='/updates/'+update.slug;
    const relatedJob=update.job_slug?{slug:update.job_slug,job_title:update.job_title}:null;
    const html=renderUpdateDetailSsrPage({update,relatedJob,env});
    await write(path,makeSnapshot(env,path,revisionOf(update),html,update.indexable!==false));
  }
}

export async function refreshPublished(env,waitUntil,filter) {
  if(!env.PUBLIC_HTML && !globalThis.caches?.default) return;
  const task=generatePages(env,(_,page)=>saveSnapshot(env,page),filter)
    .catch(()=>console.warn('Public HTML refresh failed. Regeneration will retry on demand.'));
  if(waitUntil) waitUntil(task);
  else await task;
}

export async function withdrawNotice(env,id) {
  if(!env.PUBLIC_HTML && !globalThis.caches?.default) return;
  try {
    const paths=await sqlQuery(env,
      "SELECT '/jobs/'||slug AS path FROM job_posts WHERE notification_id=$1 "+
      "UNION SELECT '/updates/'||slug AS path FROM job_updates WHERE notification_id=$1 "+
      "OR job_id IN (SELECT job_id FROM job_posts WHERE notification_id=$1)",[id]);
    await Promise.all(['/jobs','/updates',...paths.rows.map(row=>row.path)].map(path=>withdrawSnapshot(env,path)));
  } catch { console.warn('Could not expire all stored public pages.'); }
}
