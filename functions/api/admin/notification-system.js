import { requireAuth } from '../../_shared/authMiddleware.js';
import { requireNotificationDatabase, readSmallJson, privateJson } from '../../_shared/notificationApi.js';
import { notificationOverview, adminNotificationAction, deliveryHistory } from '../../_shared/notificationAdmin.js';
async function authorize(request,env) {
  const auth=await requireAuth(request,env,{requireAdmin:true,rateLimit:60});
  return auth.errorResponse?auth:{...auth,errorResponse:requireNotificationDatabase(env)};
}
export async function onRequestGet({request,env}) {
  const auth=await authorize(request,env); if (auth.errorResponse) return auth.errorResponse;
  const url=new URL(request.url), offset=Math.max(0,Math.min(1000000,Number.parseInt(url.searchParams.get('offset') || '0',10)||0));
  try {
    const data=url.searchParams.get('history')==='1'?await deliveryHistory(env,offset):await notificationOverview(env,offset);
    return privateJson({data});
  } catch { return privateJson({error:'UNAVAILABLE',message:'Notification infrastructure is unavailable.'},503); }
}
export async function onRequestPost({request,env}) {
  const auth=await authorize(request,env); if (auth.errorResponse) return auth.errorResponse;
  try { return privateJson({data:await adminNotificationAction(env,auth.actor,await readSmallJson(request,65536))}); }
  catch(e) { return privateJson({error:'ACTION_FAILED',message: String(e.message || '').match(/^(Select one|A Mailrelay|Digest is|Monthly Mailrelay|Mailrelay review-day|Invalid schedule|Check the provider|Enable push|Provide 1|Unknown action)/) ? e.message : 'The notification action could not be completed.'},400); }
}
