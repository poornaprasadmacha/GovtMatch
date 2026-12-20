import { sqlTransaction } from './databaseClient.js';

const encoder=new TextEncoder();
function base64Bytes(value) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error('Invalid signature encoding.');
  return Uint8Array.from(atob(value),c=>c.charCodeAt(0));
}
export async function verifyClerkWebhook(request,secret,now=Date.now()) {
  const id=request.headers.get('svix-id') || '', timestamp=request.headers.get('svix-timestamp') || '';
  const signatures=request.headers.get('svix-signature') || '';
  if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret || '') || !/^[A-Za-z0-9_-]{1,200}$/.test(id) ||
      !/^\d{1,12}$/.test(timestamp) || Math.abs(now/1000-Number(timestamp))>300) return null;
  if (Number(request.headers.get('Content-Length') || 0)>65536 || !request.body) return null;
  const reader=request.body.getReader(), chunks=[];let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();if (done) break;
      size+=value.length;if (size>65536) {await reader.cancel();return null;}chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const prefix=encoder.encode(id+'.'+timestamp+'.'), message=new Uint8Array(prefix.length+size);
  message.set(prefix);let offset=prefix.length;
  for (const chunk of chunks) {message.set(chunk,offset);offset+=chunk.length;}
  try {
    const raw=base64Bytes(secret.slice(6));if (raw.length<16) return null;
    const key=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['verify']);
    let valid=false;
    for (const signature of signatures.split(/\s+/).slice(0,10)) {
      const [version,value]=signature.split(',');
      if (version==='v1' && value && await crypto.subtle.verify('HMAC',key,base64Bytes(value),message)) valid=true;
    }
    if (!valid) return null;
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(message.subarray(prefix.length)));
  } catch { return null; }
}
export async function applyClerkEvent(env,event) {
  const type=String(event?.type || ''), data=event?.data || {};
  const sessionEnd=['session.ended','session.removed','session.revoked','session.expired','session.replaced'].includes(type);
  const userBlocked=['user.deleted','user.banned','user.locked'].includes(type) ||
    (type==='user.updated' && (data.banned===true || data.locked===true));
  if (sessionEnd && /^sess_[a-zA-Z0-9]+$/.test(String(data.id || '')) && /^user_[a-zA-Z0-9]+$/.test(String(data.user_id || ''))) {
    return sqlTransaction(env,async c=>{
      await c.query('INSERT INTO clerk_session_revocations (clerk_session_id) VALUES ($1) ON CONFLICT DO NOTHING',[data.id]);
      await c.query("UPDATE sessions SET revoked_at=$1 WHERE revoked_at='' AND user_id IN (SELECT user_id FROM users WHERE clerk_user_id=$2) AND (clerk_session_id=$3 OR clerk_session_id='')",
        [new Date().toISOString(),data.user_id,data.id]);
      await c.query("DELETE FROM clerk_session_revocations WHERE clerk_session_id IN (SELECT clerk_session_id FROM clerk_session_revocations WHERE revoked_at<now()-INTERVAL '400 days' LIMIT 100)");
    });
  }
  if (userBlocked && /^user_[a-zA-Z0-9]+$/.test(String(data.id || ''))) {
    return sqlTransaction(env,async c=>{
      await c.query("UPDATE users SET account_status='CLERK_BLOCKED',updated_at=$1 WHERE clerk_user_id=$2 AND account_status='ACTIVE'",[new Date().toISOString(),data.id]);
      await c.query("UPDATE sessions SET revoked_at=$1 WHERE revoked_at='' AND user_id IN (SELECT user_id FROM users WHERE clerk_user_id=$2)",[new Date().toISOString(),data.id]);
    });
  }
}
