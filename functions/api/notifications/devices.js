import { requireAuth } from '../../_shared/authMiddleware.js';
import { sqlQuery, sqlTransaction } from '../../_shared/databaseClient.js';
import { sha256Hex } from '../../_shared/security.js';
import { encryptPushToken, publicFirebaseConfig } from '../../_shared/notificationProviders.js';
import { requireNotificationDatabase, readSmallJson, privateJson } from '../../_shared/notificationApi.js';
export async function onRequestPost({request,env}) {
  const auth=await requireAuth(request,env,{rateLimit:20}); if (auth.errorResponse) return auth.errorResponse;
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  if (!publicFirebaseConfig(env)) return privateJson({error:'PUSH_UNAVAILABLE'},503);
  let token, firstOptIn=false;
  try {
    const body=await readSmallJson(request,8192);
    token=String(body.token || '');
    firstOptIn=body.enableMatchingAlerts===true;
  } catch {}
  if (!token || token.length<40 || token.length>4096 || !/^[a-zA-Z0-9_:.%-]+$/.test(token)) return privateJson({error:'INVALID_TOKEN',message:'Invalid device token.'},400);
  const hash=await sha256Hex(token), cipher=await encryptPushToken(env,token);
  const registered=await sqlTransaction(env,async c=>{
    const user=auth.actor.user_id;
    const pref=(await c.query('SELECT push_enabled FROM notification_preferences WHERE user_id=$1 FOR UPDATE',[user])).rows[0];
    if (!pref?.push_enabled && (pref || !firstOptIn)) return 'consent';
    const existing=await c.query('SELECT 1 FROM push_devices WHERE token_hash=$1 AND user_id=$2 AND active=TRUE',[hash,auth.actor.user_id]);
    const count=await c.query('SELECT count(*)::int AS n FROM push_devices WHERE user_id=$1 AND active=TRUE',[auth.actor.user_id]);
    if (!existing.rows.length && Number(count.rows[0].n)>=10) return false;
    if (!pref) {
      const added=await c.query('INSERT INTO notification_preferences (user_id,push_enabled,categories_json,consent_at,push_consent_at) VALUES ($1,TRUE,$2,now(),now()) ON CONFLICT (user_id) DO NOTHING RETURNING user_id',[user,JSON.stringify(['NEW_JOB','DEADLINE'])]);
      if (!added.rows.length) return 'consent';
    }
    await c.query('INSERT INTO push_devices (token_hash,user_id,token_ciphertext,active) VALUES ($1,$2,$3,TRUE) ON CONFLICT (token_hash) DO UPDATE SET user_id=excluded.user_id,token_ciphertext=excluded.token_ciphertext,active=TRUE,updated_at=now()',[hash,auth.actor.user_id,cipher]);
    return true;
  });
  if (registered==='consent') return privateJson({error:'CONSENT_REQUIRED',message:'Enable push in your preferences first.'},403);
  if (!registered) return privateJson({error:'DEVICE_LIMIT',message:'This account has reached the limit of 10 push devices.'},409);
  return privateJson({data:{registered:true}});
}
export async function onRequestDelete({request,env}) {
  const auth=await requireAuth(request,env); if (auth.errorResponse) return auth.errorResponse;
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  let token; try { token=String((await readSmallJson(request,8192)).token || ''); } catch {}
  if (!token || token.length>4096) return privateJson({error:'INVALID_TOKEN'},400);
  await sqlQuery(env,'DELETE FROM push_devices WHERE token_hash=$1 AND user_id=$2',[await sha256Hex(token),auth.actor.user_id]);
  return privateJson({data:{registered:false}});
}
