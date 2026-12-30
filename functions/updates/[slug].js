import { isDatabaseConfigured } from '../_shared/database.js';
import { sqlOne } from '../_shared/databaseClient.js';
import { publicUpdates } from '../_shared/publicUpdates.js';
import { currentPage, makeSnapshot, saveSnapshot, snapshotResponse } from '../_shared/staticHtml.js';
import { renderUpdateDetailSsrPage } from '../_shared/ssr.js';
import { checkCanonicalUrlRedirect,notFoundResponse,temporaryDbUnavailableResponse } from '../_shared/ssrRouteHelper.js';

export async function onRequestGet({request,env,params,waitUntil}) {
  const redir=checkCanonicalUrlRedirect(request,env);
  if(redir) return redir;
  const slug=String(params.slug||'').trim().toLowerCase();
  if(!slug || !isDatabaseConfigured(env)) return notFoundResponse(env,'Recruitment Update Not Found');
  const path='/updates/'+slug;
  try {
    const result=await currentPage(env,path,undefined,{trustKv:Boolean(env.PUBLIC_HTML)});
    if(result.response) return result.response;
    if(!result.row) {
      const old=await sqlOne(env,publicUpdates+' AND lower(u.update_id)=$1',[slug]);
      if(old?.slug && old.slug!==slug) return Response.redirect(new URL('/updates/'+old.slug,request.url).href,301);
      return notFoundResponse(env,'Recruitment Update Not Found');
    }
    const update=result.row;
    const relatedJob=update.job_slug?{slug:update.job_slug,job_title:update.job_title}:null;
    const page=makeSnapshot(env,path,result.revision,renderUpdateDetailSsrPage({update,relatedJob,env}),update.indexable!==false);
    if(waitUntil) waitUntil(saveSnapshot(env,page)); else await saveSnapshot(env,page);
    return snapshotResponse(page,'generated');
  } catch {
    return temporaryDbUnavailableResponse(env);
  }
}
