import { requireAuth } from '../../_shared/authMiddleware.js';
import { privateJson, requireNotificationDatabase } from '../../_shared/notificationApi.js';
import { storeFile } from '../../_shared/fileStorage.js';
import { boundedBody } from './files.js';
export async function onRequestPost({request,env}) {
  const auth=await requireAuth(request,env,{requireAdmin:true,rateLimit:20}); if (auth.errorResponse) return auth.errorResponse;
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  try {
    const body=JSON.parse(new TextDecoder().decode(await boundedBody(request,14*1024*1024)));
    if (!/\.pdf$/i.test(body.filename || '') || typeof body.base64!=='string') throw new Error();
    const bytes=Uint8Array.from(atob(body.base64),c=>c.charCodeAt(0));
    const data=await storeFile(env,bytes,body.filename,'PUBLIC',auth.actor.user_id);
    return privateJson({data,message:'PDF stored in R2.'},201);
  } catch { return privateJson({error:'UPLOAD_FAILED',message:'PDF upload failed. Check the file and R2 configuration.'},400); }
}
