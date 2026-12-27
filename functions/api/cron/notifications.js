import { timingSafeEqual } from '../../_shared/security.js';
import { requireNotificationDatabase, privateJson } from '../../_shared/notificationApi.js';
import { runNotificationTick } from '../../_shared/notificationEngine.js';
export async function onRequestPost({request,env}) {
  const expected=String(env.CRON_SECRET || '');
  const auth=request.headers.get('Authorization') || '';
  if (expected.length<32 || !auth.startsWith('Bearer ') || !timingSafeEqual(auth.slice(7),expected)) return privateJson({error:'UNAUTHORIZED'},401);
  const unavailable=requireNotificationDatabase(env); if (unavailable) return unavailable;
  const phase=new URL(request.url).searchParams.get('phase') || '';
  if (!['discover','fanout','digest','deliver','cleanup'].includes(phase)) return privateJson({error:'INVALID_PHASE'},400);
  try { return privateJson({data:await runNotificationTick(env,phase)}); }
  catch { return privateJson({error:'TICK_FAILED',message:'Notification processing failed.'},503); }
}
