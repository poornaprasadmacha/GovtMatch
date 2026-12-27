import { notificationDatabaseReady } from './notificationQueue.js';
import { jsonResponse } from './security.js';
export function requireNotificationDatabase(env) {
  return notificationDatabaseReady(env) ? null : jsonResponse({error:'NOT_CONFIGURED',message:'Notification infrastructure is not enabled yet.'},503,{'Cache-Control':'no-store'});
}
export async function readSmallJson(request, limit=16384) {
  const length=Number(request.headers.get('Content-Length') || 0);
  if (length>limit) throw new Error('Request is too large.');
  if (!request.body) throw new Error('Request body is required.');
  const reader=request.body.getReader(), chunks=[];
  let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>limit) { await reader.cancel(); throw new Error('Request is too large.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes=new Uint8Array(size); let offset=0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.length; }
  const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if (!body || typeof body!=='object' || Array.isArray(body)) throw new Error('A JSON object is required.');
  return body;
}
export const privateJson = (body,status=200) => jsonResponse(body,status,{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'});
