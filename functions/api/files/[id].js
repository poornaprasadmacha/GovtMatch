import { sqlOne } from '../../_shared/databaseClient.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { readStoredFile, verifyFileUrl } from '../../_shared/fileStorage.js';
import { requireNotificationDatabase, privateJson } from '../../_shared/notificationApi.js';
export async function onRequestGet({request,env,params,waitUntil}) {
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  if (!/^[a-f0-9]{64}$/.test(params.id)) return privateJson({error:'NOT_FOUND'},404);
  const url=new URL(request.url);
  const cache=typeof caches!=='undefined'?caches.default:null;
  if (cache && !url.search) { const hit=await cache.match(request); if (hit) return hit; }
  const meta=await sqlOne(env,"SELECT visibility,owner_id FROM stored_files WHERE file_id=$1 AND state='READY'",[params.id]);
  if (!meta) return privateJson({error:'NOT_FOUND'},404);
  if (meta.visibility==='PRIVATE') {
    if (!await verifyFileUrl(env,url,params.id,meta.owner_id)) return privateJson({error:'FORBIDDEN'},403);
    const auth=await requireAuth(request,env); if (auth.errorResponse) return auth.errorResponse;
    if (auth.actor.user_id!==meta.owner_id && !['ADMIN','SUPER_ADMIN'].includes(auth.actor.admin_role)) return privateJson({error:'FORBIDDEN'},403);
  }
  try {
    const result=await readStoredFile(env,params.id);
    if (!result) return privateJson({error:'NOT_FOUND'},404);
    const response=new Response(result.object.body,{headers:{
      'Content-Type':result.file.content_type,'X-Content-Type-Options':'nosniff',
      'Cache-Control':meta.visibility==='PUBLIC'?'public, max-age=31536000, immutable':'private, no-store',
      'Content-Security-Policy':"default-src 'none'; sandbox",
      'Content-Disposition':meta.visibility==='PRIVATE'?'attachment':'inline'
    }});
    if (cache && !url.search && meta.visibility==='PUBLIC' && waitUntil) waitUntil(cache.put(request,response.clone()).catch(()=>{}));
    return response;
  } catch { return privateJson({error:'STORAGE_UNAVAILABLE'},503); }
}
