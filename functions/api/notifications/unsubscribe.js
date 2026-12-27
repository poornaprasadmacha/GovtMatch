import { verifyUnsubscribeToken } from '../../_shared/notificationPolicy.js';
import { sqlTransaction } from '../../_shared/databaseClient.js';
import { requireNotificationDatabase } from '../../_shared/notificationApi.js';
const page=(text,status=200)=>new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width"><title>GovtMatch alerts</title><body style="font-family:Arial,sans-serif;color:#102a43;max-width:520px;margin:60px auto;padding:20px">'+text+'</body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",'X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'}});
async function token(request,env) {
  try { return await verifyUnsubscribeToken(env,new URL(request.url).searchParams.get('token')); } catch { return null; }
}
export async function onRequestGet({request,env}) {
  if (requireNotificationDatabase(env) || !await token(request,env)) return page('<p>This unsubscribe link is invalid.</p>',400);
  return page('<h1>Email alerts</h1><p>Confirm to stop GovtMatch job digest emails.</p><form method="post"><button type="submit">Unsubscribe</button></form>');
}
export async function onRequestPost({request,env}) {
  if (requireNotificationDatabase(env)) return page('<p>Service unavailable.</p>',503);
  const id=await token(request,env); if (!id) return page('<p>This unsubscribe link is invalid.</p>',400);
  await sqlTransaction(env,async c=>{
    await c.query('UPDATE notification_preferences SET email_enabled=FALSE,email_consent_at=NULL,updated_at=now() WHERE user_id=$1',[id]);
    await c.query("UPDATE notification_digests SET status='CANCELLED' WHERE user_id=$1 AND status='REVIEW'",[id]);
  });
  return page('<h1>Unsubscribed</h1><p>Your GovtMatch job digest emails have been stopped.</p>');
}
