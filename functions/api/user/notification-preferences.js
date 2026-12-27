import { ALL_LOCATIONS, RECRUITMENT_CATEGORIES } from '../../_shared/masters.js';
import { requireAuth } from '../../_shared/authMiddleware.js';
import { sqlOne, sqlTransaction } from '../../_shared/databaseClient.js';
import { requireNotificationDatabase, readSmallJson, privateJson } from '../../_shared/notificationApi.js';
import { normalizePreferences } from '../../_shared/notificationPolicy.js';
import { publicFirebaseConfig } from '../../_shared/notificationProviders.js';

export async function onRequestGet({request,env}) {
  const auth=await requireAuth(request,env); if (auth.errorResponse) return auth.errorResponse;
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  const row=await sqlOne(env,'SELECT * FROM notification_preferences WHERE user_id=$1',[auth.actor.user_id]);
  const profile=await sqlOne(env,'SELECT * FROM user_preferences WHERE user_id=$1',[auth.actor.user_id]);
  return privateJson({data:{preferences:row || null,profile_preferences:profile || null,push_available:Boolean(publicFirebaseConfig(env) && /^[a-f0-9]{64}$/i.test(env.PUSH_TOKEN_ENCRYPTION_KEY || ''))}});
}
export async function onRequestPut({request,env}) {
  const auth=await requireAuth(request,env,{rateLimit:30}); if (auth.errorResponse) return auth.errorResponse;
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  let p, body;
  try { body=await readSmallJson(request); p=normalizePreferences(body); } catch { return privateJson({error:'BAD_REQUEST',message:'Invalid preferences.'},400); }
  if ((p.push || p.email) && !p.categories.length) return privateJson({error:'BAD_REQUEST',message:'Select at least one alert type.'},400);
  if (p.push && !publicFirebaseConfig(env)) return privateJson({error:'PUSH_UNAVAILABLE',message:'Push notifications are not configured yet.'},503);
  await sqlTransaction(env,async c=>{
    await c.query("INSERT INTO notification_preferences (user_id,push_enabled,email_enabled,all_notifications,categories_json,departments_json,scopes_json,consent_at,push_consent_at,email_consent_at) VALUES ($1,$2,$3,$4,$5,$6,$7,now(),CASE WHEN $2 THEN now() END,CASE WHEN $3 THEN now() END) ON CONFLICT (user_id) DO UPDATE SET push_enabled=excluded.push_enabled,email_enabled=excluded.email_enabled,all_notifications=excluded.all_notifications,categories_json=excluded.categories_json,departments_json=excluded.departments_json,scopes_json=excluded.scopes_json,consent_at=now(),push_consent_at=CASE WHEN NOT excluded.push_enabled THEN NULL WHEN notification_preferences.push_enabled THEN notification_preferences.push_consent_at ELSE now() END,email_consent_at=CASE WHEN NOT excluded.email_enabled THEN NULL WHEN notification_preferences.email_enabled THEN notification_preferences.email_consent_at ELSE now() END,updated_at=now()",
      [auth.actor.user_id,p.push,p.email,p.all,JSON.stringify(p.categories),JSON.stringify(p.departments),JSON.stringify(p.scopes)]);
    const states=Array.isArray(body.preferred_states)?body.preferred_states.filter(x=>ALL_LOCATIONS.some(s=>s.name===x)):[];
    const sectors=Array.isArray(body.recruitment_categories)?body.recruitment_categories.filter(x=>RECRUITMENT_CATEGORIES.includes(x)):[];
    await c.query("INSERT INTO user_preferences (user_id,preferred_states_json,recruitment_categories_json,updated_at) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id) DO UPDATE SET preferred_states_json=excluded.preferred_states_json,recruitment_categories_json=excluded.recruitment_categories_json,updated_at=excluded.updated_at",
      [auth.actor.user_id,JSON.stringify(states),JSON.stringify(sectors),new Date().toISOString()]);
    if (!p.push) await c.query('DELETE FROM push_devices WHERE user_id=$1',[auth.actor.user_id]);
  });
  return privateJson({data:p,message:'Notification preferences saved.'});
}
