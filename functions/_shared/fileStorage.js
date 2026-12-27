import { sqlQuery, sqlOne, sqlTransaction } from './databaseClient.js';
import { sha256Hex, hmacSha256Hex, timingSafeEqual } from './security.js';
import { appOrigin, quotas, quotaPeriods } from './notificationPolicy.js';
const getSettings=env=>sqlOne(env,"SELECT quota_config_json FROM notification_settings WHERE id='main'");

const MAX_BYTES=10*1024*1024;
export function validateFile(bytes,filename) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length>MAX_BYTES) throw new Error('File must be between 1 byte and 10 MB.');
  const starts=(a)=>a.every((v,i)=>bytes[i]===v);
  if (/\.pdf$/i.test(filename) && starts([0x25,0x50,0x44,0x46,0x2d])) return {type:'application/pdf',ext:'pdf'};
  if (/\.png$/i.test(filename) && starts([137,80,78,71,13,10,26,10])) return {type:'image/png',ext:'png'};
  if (/\.jpe?g$/i.test(filename) && starts([255,216,255])) return {type:'image/jpeg',ext:'jpg'};
  throw new Error('Only valid PDF, PNG and JPEG files are allowed.');
}
async function reserveOperation(c,kind,limits) {
  const month=quotaPeriods().month, key=kind==='A'?'r2_class_a':'r2_class_b';
  const r=await c.query("INSERT INTO notification_usage (provider,period_key,amount) VALUES ($1,$2,1) ON CONFLICT (provider,period_key) DO UPDATE SET amount=notification_usage.amount+1 WHERE notification_usage.amount<$3 RETURNING amount",
    ['R2_'+kind,'month:'+month,limits[key]]);
  if (!r.rows.length) throw new Error('R2 free operation limit reached.');
}
export async function storeFile(env,bytes,filename,visibility,owner) {
  if (!env.FILES) throw new Error('R2 storage is not configured.');
  if (!['PUBLIC','PRIVATE'].includes(visibility) || (visibility==='PRIVATE' && !owner)) throw new Error('Invalid file visibility.');
  if (visibility==='PRIVATE') signingSecret(env);
  const {type,ext}=validateFile(bytes,filename);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const ownerHash=visibility==='PRIVATE'?await sha256Hex(owner):'';
  const id=await sha256Hex(visibility+':'+ownerHash+':'+digest);
  const key=visibility==='PUBLIC'?'public/'+digest+'.'+ext:'private/'+ownerHash+'/'+digest+'.'+ext;
  const limits=quotas((await getSettings(env)).quota_config_json);
  const reserved=await sqlTransaction(env,async c=>{
    const old=await c.query('SELECT * FROM stored_files WHERE file_id=$1',[id]);
    if (old.rows[0]?.state==='READY') return false;
    if (old.rows[0]?.state==='CLEANING') throw new Error('File cleanup is in progress.');
    const total=await c.query("SELECT COALESCE(sum(size_bytes),0) AS bytes FROM stored_files WHERE state IN ('READY','RESERVED','FAILED','CLEANING')");
    const add=old.rows[0]?.state==='RESERVED'?0:bytes.length;
    if (Number(total.rows[0].bytes)+add>limits.r2_gib*1000000000) throw new Error('R2 free storage limit reached.');
    await reserveOperation(c,'A',limits);
    await c.query("INSERT INTO stored_files (file_id,object_key,sha256,content_type,size_bytes,visibility,owner_id,state) VALUES ($1,$2,$3,$4,$5,$6,$7,'RESERVED') ON CONFLICT (file_id) DO UPDATE SET state='RESERVED'",
      [id,key,digest,type,bytes.length,visibility,visibility==='PRIVATE'?owner:'']);
    return true;
  });
  if (reserved) {
    try {
      await env.FILES.put(key,bytes,{httpMetadata:{contentType:type},customMetadata:{sha256:digest}});
      await sqlQuery(env,"UPDATE stored_files SET state='READY' WHERE file_id=$1",[id]);
    } catch(e) {
      await sqlQuery(env,"UPDATE stored_files SET state='FAILED' WHERE file_id=$1 AND state='RESERVED'",[id]).catch(()=>{});
      throw e;
    }
  }
  return {file_id:id,url:visibility==='PRIVATE'?await signedFileUrl(env,id,owner):appOrigin(env)+'/api/files/'+id,duplicate:!reserved};
}
function signingSecret(env) {
  const s=String(env.FILE_SIGNING_SECRET || ''); if (s.length<32) throw new Error('Private file signing is not configured.'); return s;
}
export async function signedFileUrl(env,id,owner,seconds=300) {
  const exp=Math.floor(Date.now()/1000)+Math.min(900,Math.max(30,seconds));
  const sig=await hmacSha256Hex(signingSecret(env),id+':'+owner+':'+exp);
  return appOrigin(env)+'/api/files/'+id+'?owner='+encodeURIComponent(owner)+'&exp='+exp+'&sig='+sig;
}
export async function verifyFileUrl(env,url,id,owner) {
  const exp=Number(url.searchParams.get('exp')), sig=url.searchParams.get('sig') || '';
  if (!Number.isInteger(exp) || exp<Math.floor(Date.now()/1000) || exp>Math.floor(Date.now()/1000)+900 || url.searchParams.get('owner')!==owner) return false;
  try { return timingSafeEqual(sig,await hmacSha256Hex(signingSecret(env),id+':'+owner+':'+exp)); } catch { return false; }
}
export async function readStoredFile(env,id) {
  if (!env.FILES) throw new Error('R2 storage is not configured.');
  const f=await sqlOne(env,"SELECT * FROM stored_files WHERE file_id=$1 AND state='READY'",[id]);
  if (!f) return null;
  const limits=quotas((await getSettings(env)).quota_config_json);
  await sqlTransaction(env,c=>reserveOperation(c,'B',limits));
  const object=await env.FILES.get(f.object_key);
  return object?{file:f,object}:null;
}

export async function cleanupAbandonedFiles(env) {
  if (!env.FILES) return 0;
  const settings=await sqlOne(env,"SELECT quota_config_json FROM notification_settings WHERE id='main'");
  const limits=quotas(settings?.quota_config_json);
  const claimed=await sqlTransaction(env,async c=>{
    const r=await c.query("UPDATE stored_files SET state='CLEANING',cleanup_until=now()+INTERVAL '10 minutes' WHERE file_id=(SELECT file_id FROM stored_files WHERE (state IN ('RESERVED','FAILED') AND created_at < now()-INTERVAL '7 days') OR (state='CLEANING' AND cleanup_until<now()) ORDER BY created_at LIMIT 1) RETURNING file_id,object_key");
    if (!r.rows.length) return null;
    await reserveOperation(c,'A',limits);
    return r.rows[0];
  });
  if (!claimed) return 0;
  await env.FILES.delete(claimed.object_key);
  await sqlQuery(env,"UPDATE stored_files SET state='CLEANED' WHERE file_id=$1 AND state='CLEANING'",[claimed.file_id]);
  return 1;
}

