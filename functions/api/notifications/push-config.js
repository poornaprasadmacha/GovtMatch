import { publicFirebaseConfig } from '../../_shared/notificationProviders.js';
import { requireNotificationDatabase, privateJson } from '../../_shared/notificationApi.js';
export async function onRequestGet({env}) {
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  const config=publicFirebaseConfig(env);
  return config?privateJson({data:config}):privateJson({error:'PUSH_UNAVAILABLE',message:'Push is not configured.'},503);
}
