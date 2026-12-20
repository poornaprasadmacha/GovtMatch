import { verifyClerkWebhook, applyClerkEvent } from '../../_shared/clerkWebhook.js';
import { notificationDatabaseReady } from '../../_shared/notificationQueue.js';

export async function onRequestPost({request,env}) {
  if (!notificationDatabaseReady(env) || !env.CLERK_WEBHOOK_SIGNING_SECRET) return new Response('Unavailable',{status:503});
  const event=await verifyClerkWebhook(request,env.CLERK_WEBHOOK_SIGNING_SECRET);
  if (!event) return new Response('Invalid signature',{status:401});
  try {await applyClerkEvent(env,event);return new Response(null,{status:204});}
  catch {return new Response('Retry later',{status:503});}
}
