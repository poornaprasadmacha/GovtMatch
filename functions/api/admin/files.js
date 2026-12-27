import { requireAuth } from '../../_shared/authMiddleware.js';
import { privateJson, requireNotificationDatabase } from '../../_shared/notificationApi.js';
import { storeFile } from '../../_shared/fileStorage.js';

export async function boundedBody(request,max) {
  if (Number(request.headers.get('Content-Length') || 0)>max) throw new Error('File too large.');
  const reader=request.body?.getReader(); if (!reader) throw new Error('Missing body.');
  const parts=[]; let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read(); if (done) break;
      size+=value.length; if (size>max) { await reader.cancel(); throw new Error('File too large.'); }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  const result=new Uint8Array(size); let at=0; for (const p of parts) { result.set(p,at); at+=p.length; }
  return result;
}
export async function onRequestPost({request,env}) {
  const auth=await requireAuth(request,env,{requireAdmin:true,rateLimit:20}); if (auth.errorResponse) return auth.errorResponse;
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  try {
    const bytes=await boundedBody(request,10*1024*1024+65536);
    const form=await new Response(bytes,{headers:{'Content-Type':request.headers.get('Content-Type') || ''}}).formData();
    const f=form.get('file'), visibility=String(form.get('visibility') || 'PUBLIC');
    if (!f || typeof f.arrayBuffer!=='function') throw new Error('Select a file.');
    const result=await storeFile(env,new Uint8Array(await f.arrayBuffer()),f.name,visibility,auth.actor.user_id);
    return privateJson({data:result},201);
  } catch { return privateJson({error:'UPLOAD_FAILED',message:'Upload failed. Check the file type, size and R2 configuration.'},400); }
}
