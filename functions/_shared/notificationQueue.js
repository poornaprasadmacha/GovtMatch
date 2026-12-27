import { sqlQuery, sqlOne, sqlTransaction, isSqlConfigured } from './databaseClient.js';
import { quotaPeriods, quotas, retryDelay } from './notificationPolicy.js';
import { decryptPushToken, firebaseConfigured, sendPush, sendPulseConfigured, sendTransactional } from './notificationProviders.js';
import { buildBrandedEmailHtml, renderEmailTemplate } from './resendEmail.js';
import { escapeHtml } from './notificationPolicy.js';
import { targetContext, targetUserSelect, visibleEvents } from './notificationTargeting.js';

export function notificationDatabaseReady(env) {
  return isSqlConfigured(env);
}
export async function enqueueTransactional(env, userId, type, reference) {
  if (!notificationDatabaseReady(env)) return false;
  if (!['WELCOME','PAYMENT_CONFIRMATION','SUBSCRIPTION_CONFIRMATION','ACCOUNT_NOTICE'].includes(type)) throw new Error('Unsupported transactional message.');
  const key = type+':'+reference;
  await sqlQuery(env, 'INSERT INTO notification_jobs (delivery_id,dedupe_key,user_id,kind,payload_json) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (dedupe_key) DO NOTHING',
    [crypto.randomUUID(),key,userId,'TRANSACTIONAL',JSON.stringify({type,reference})]);
  return true;
}
class QuotaReached extends Error {}
export async function reserveSendPulse(env, limits, now = new Date()) {
  const p = quotaPeriods(now);
  try {
    await sqlTransaction(env, async c => {
      for (const [unit, limit] of [['hour',limits.sendpulse_hour],['day',limits.sendpulse_day],['month',limits.sendpulse_month]]) {
        const r = await c.query('INSERT INTO notification_usage (provider,period_key,amount) VALUES ($1,$2,1) ON CONFLICT (provider,period_key) DO UPDATE SET amount=notification_usage.amount+1 WHERE notification_usage.amount < $3 RETURNING amount',
          ['SENDPULSE',unit+':'+p[unit],limit]);
        if (!r.rows.length) throw new QuotaReached();
      }
    });
    return true;
  } catch(e) { if (e instanceof QuotaReached) return false; throw e; }
}
export async function recordUsage(env, provider, period, amount=1) {
  await sqlQuery(env,'INSERT INTO notification_usage (provider,period_key,amount) VALUES ($1,$2,$3) ON CONFLICT (provider,period_key) DO UPDATE SET amount=notification_usage.amount+excluded.amount',[provider,period,amount]);
}
async function finish(env, job, status, code='', delay=0) {
  const deferred=status==='PENDING' && ['QUOTA','FCM_UNCONFIGURED','SENDPULSE_UNCONFIGURED'].includes(code);
  await sqlTransaction(env,async c=>{
    await c.query('UPDATE notification_jobs SET status=$1,error_code=$2,next_at=now()+($3::int * INTERVAL \'1 second\'),lease_until=NULL,lease_owner=NULL,attempts=GREATEST(0,attempts-CASE WHEN $6::bool THEN 1 ELSE 0 END),sent_at=CASE WHEN $1=\'SENT\' THEN now() ELSE sent_at END WHERE delivery_id=$4 AND lease_owner=$5',
      [status,code,Math.ceil(delay),job.delivery_id,job.lease_owner,deferred]);
    await c.query('INSERT INTO notification_attempts (attempt_id,delivery_id,status,error_code) VALUES ($1,$2,$3,$4)',
      [crypto.randomUUID(),job.delivery_id,status,code]);
  });
}
async function recover(env) {
  // A timed-out email may have been accepted. Never resend it automatically.
  await sqlQuery(env,"UPDATE notification_jobs SET status=CASE WHEN kind='TRANSACTIONAL' AND status='SENDING' THEN 'UNKNOWN' ELSE 'PENDING' END,error_code='LEASE_EXPIRED',lease_owner=NULL,lease_until=NULL WHERE delivery_id IN (SELECT delivery_id FROM notification_jobs WHERE status IN ('LEASED','SENDING') AND lease_until<now() ORDER BY lease_until LIMIT 100)");
}
async function claim(env, onlyTransactional=false) {
  const owner = crypto.randomUUID();
  const r = await sqlQuery(env, 'UPDATE notification_jobs SET status=\'LEASED\',lease_owner=$1,lease_until=now()+INTERVAL \'2 minutes\',attempts=attempts+1 WHERE delivery_id=(SELECT delivery_id FROM notification_jobs WHERE status=\'PENDING\' AND next_at<=now() AND ($2::bool=FALSE OR kind=\'TRANSACTIONAL\') ORDER BY CASE WHEN kind=\'TRANSACTIONAL\' THEN 0 ELSE 1 END,created_at,delivery_id LIMIT 1) AND status=\'PENDING\' RETURNING *',[owner,onlyTransactional]);
  return r.rows?.[0] || null;
}
export async function processDeliveries(env, settings, limit=10) {
  await recover(env);
  let processed=0, attempted=0;
  for (let i=0;i<Math.min(limit,25);i++) {
    const job=await claim(env,Boolean(settings.paused)); if (!job) break;
    attempted++;
    try {
      const payload=JSON.parse(job.payload_json || '{}');
      const user=await sqlOne(env,'SELECT user_id,email,full_name,account_status FROM users WHERE user_id=$1',[job.user_id]);
      if (!user || user.account_status!=='ACTIVE') { await finish(env,job,'SKIPPED','ACCOUNT_INACTIVE'); continue; }
      if (job.kind==='PUSH_TEST') {
        const device=await sqlOne(env,'SELECT token_ciphertext,active FROM push_devices WHERE token_hash=$1 AND user_id=$2',[job.token_hash,job.user_id]);
        if (!device?.active) { await finish(env,job,'SKIPPED','DEVICE_INACTIVE'); continue; }
        if (!firebaseConfigured(env)) { await finish(env,job,'PENDING','FCM_UNCONFIGURED',3600); continue; }
        await sendPush(env,await decryptPushToken(env,device.token_ciphertext),{title:'GovtMatch test',body:'Your push notifications are ready.',path:'/updates',delivery_id:job.delivery_id});
      } else if (job.kind==='PUSH') {
        const device=await sqlOne(env,'SELECT d.token_ciphertext,d.active,p.push_enabled,p.categories_json FROM push_devices d JOIN notification_preferences p ON p.user_id=d.user_id WHERE d.token_hash=$1 AND d.user_id=$2',[job.token_hash,job.user_id]);
        const event=await sqlOne(env,'SELECT * FROM notification_events WHERE event_id=$1',[payload.event_id]);
        let categories=[]; try { categories=JSON.parse(device?.categories_json || '[]'); } catch {}
        if (!device?.active || !device.push_enabled || !event || !categories.includes(event.category) || !JSON.parse(settings.enabled_categories_json || '[]').includes(event.category)) {
          await finish(env,job,'SKIPPED','CONSENT_OR_CATEGORY_DISABLED'); continue;
        }
        if (Date.now()-new Date(event.published_at).getTime()>3*86400000) { await finish(env,job,'SKIPPED','STALE'); continue; }
        if (!(await visibleEvents(env,[event])).length) { await finish(env,job,'SKIPPED','UNPUBLISHED_OR_EXPIRED'); continue; }
        const recipient=await sqlOne(env,targetUserSelect+' WHERE u.user_id=$1',[job.user_id]);
        if (!recipient || !(await targetContext(env,[recipient],[event]))(recipient,event)) {
          await finish(env,job,'SKIPPED','NO_LONGER_MATCHES'); continue;
        }
        if (!firebaseConfigured(env)) { await finish(env,job,'PENDING','FCM_UNCONFIGURED',3600); continue; }
        const token=await decryptPushToken(env,device.token_ciphertext);
        await sendPush(env,token,{title:event.title,body:'View the official update in GovtMatch.',path:event.path,delivery_id:job.delivery_id});
      } else if (job.kind==='TRANSACTIONAL') {
        if (!sendPulseConfigured(env)) { await finish(env,job,'PENDING','SENDPULSE_UNCONFIGURED',3600); continue; }
        if (!await reserveSendPulse(env,quotas(settings.quota_config_json))) { await finish(env,job,'PENDING','QUOTA',3600); continue; }
        // Commit SENDING before the external call so crash recovery cannot duplicate mail.
        await sqlQuery(env,"UPDATE notification_jobs SET status='SENDING' WHERE delivery_id=$1 AND lease_owner=$2",[job.delivery_id,job.lease_owner]);
        let template;
        if (payload.type==='TEST') template={subject:'GovtMatch notification test',html:'<p>Your GovtMatch transactional email test was successful.</p>'};
        else if (payload.type==='WELCOME') template=renderEmailTemplate({emailType:'WELCOME',user,appUrl:env.APP_URL});
        else if (payload.type==='PAYMENT_CONFIRMATION') {
          const payment=await sqlOne(env,"SELECT razorpay_payment_id,amount_paise FROM payments WHERE user_id=$1 AND razorpay_payment_id=$2 AND verification_status='VERIFIED'",[job.user_id,payload.reference]);
          if (!payment) throw Object.assign(new Error('PAYMENT_NOT_VERIFIED'),{status:400,code:'PAYMENT_NOT_VERIFIED'});
          const amount=(Number(payment.amount_paise)/100).toFixed(2);
          template={subject:'GovtMatch payment confirmation',html:buildBrandedEmailHtml({
            appUrl:env.APP_URL || 'https://govtmatch.ceeras.in',heading:'Payment confirmed',
            bodyHtml:'<p>Hello '+escapeHtml(user.full_name || 'Candidate')+',</p><p>Your GovtMatch payment of ₹'+escapeHtml(amount)+' was confirmed.</p><p>Payment reference: '+escapeHtml(payment.razorpay_payment_id)+'</p>',
            ctaText:'View payments',ctaUrl:(env.APP_URL || 'https://govtmatch.ceeras.in')+'/payments'
          })};
        }
        else if (payload.type==='SUBSCRIPTION_CONFIRMATION' || payload.type==='ACCOUNT_NOTICE') {
          const heading=payload.type==='SUBSCRIPTION_CONFIRMATION'?'Subscription confirmed':'Account notice';
          template={subject:'GovtMatch '+heading.toLowerCase(),html:buildBrandedEmailHtml({
            appUrl:env.APP_URL || 'https://govtmatch.ceeras.in',heading,
            bodyHtml:'<p>Hello '+escapeHtml(user.full_name || 'Candidate')+',</p><p>Visit your GovtMatch account for details.</p>',
            ctaText:'Open account',ctaUrl:(env.APP_URL || 'https://govtmatch.ceeras.in')+'/dashboard'
          })};
        }
        else throw Object.assign(new Error('UNSUPPORTED_TEMPLATE'),{status:400});
        await sendTransactional(env,{to:user.email,...template});
      } else { await finish(env,job,'FAILED','UNKNOWN_KIND'); continue; }
      await finish(env,job,'SENT'); processed++;
    } catch(e) {
      const code=String(e.code || 'DELIVERY_ERROR').slice(0,80);
      if (code==='UNREGISTERED' && job.token_hash) {
        await sqlQuery(env,'DELETE FROM push_devices WHERE token_hash=$1',[job.token_hash]);
        await finish(env,job,'FAILED',code); continue;
      }
      if (job.kind==='TRANSACTIONAL' && e.ambiguous) { await finish(env,job,'UNKNOWN',code); continue; }
      const permanent=Number(e.status)>=400 && Number(e.status)<500 && Number(e.status)!==429;
      const exhausted=Number(job.attempts)>=Number(settings.max_attempts || 5);
      await finish(env,job,permanent || exhausted ? 'FAILED':'PENDING',code,retryDelay(job.attempts,e.retryAfter));
    }
  }
  return {processed,attempted};
}
