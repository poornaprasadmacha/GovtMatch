import { requireAuth } from '../../_shared/authMiddleware.js';
import { sqlOne } from '../../_shared/databaseClient.js';
import { signedFileUrl } from '../../_shared/fileStorage.js';
import { requireNotificationDatabase, readSmallJson, privateJson } from '../../_shared/notificationApi.js';
export async function onRequestPost({request,env}) {
  const auth=await requireAuth(request,env,{requireAdmin:true}); if (auth.errorResponse) return auth.errorResponse;
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  try {
    const id=String((await readSmallJson(request,1024)).id || '');
    const f=await sqlOne(env,"SELECT owner_id FROM stored_files WHERE file_id=$1 AND visibility='PRIVATE' AND state='READY'",[id]);
    if (!f) return privateJson({error:'NOT_FOUND'},404);
    return privateJson({data:{url:await signedFileUrl(env,id,f.owner_id)}});
  } catch { return privateJson({error:'SIGNING_UNAVAILABLE'},503); }
}
