import { requireAuth } from '../../_shared/authMiddleware.js';
import { sqlQuery } from '../../_shared/databaseClient.js';
import { requireNotificationDatabase, readSmallJson, privateJson } from '../../_shared/notificationApi.js';
export async function onRequestPost({request,env}) {
  const auth=await requireAuth(request,env,{rateLimit:60}); if (auth.errorResponse) return auth.errorResponse;
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  let id; try { id=String((await readSmallJson(request,1024)).delivery_id || ''); } catch {}
  if (!/^[a-f0-9-]{36}$/.test(id || '')) return privateJson({error:'BAD_REQUEST'},400);
  await sqlQuery(env,"UPDATE notification_jobs SET clicked_at=COALESCE(clicked_at,now()) WHERE delivery_id=$1 AND user_id=$2 AND kind='PUSH'",[id,auth.actor.user_id]);
  return privateJson({data:{tracked:true}});
}
