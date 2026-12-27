import { sqlQuery, sqlOne, sqlTransaction } from './databaseClient.js';
import { getSettings, digestPreview, confirmDigest, saveNotificationSettings } from './notificationEngine.js';
import { quotas, quotaPeriods, nextDigest, DEFAULT_QUOTAS, mailrelayCycleKey, mailrelayCredits } from './notificationPolicy.js';

export async function notificationOverview(env, offset=0) {
  const settings=await getSettings(env);
  const month=quotaPeriods().month, cycle=mailrelayCycleKey(new Date(),settings.mailrelay_cycle_day);
  const [counts,status,usage,history] = await Promise.all([
    sqlOne(env,"SELECT count(*) FILTER (WHERE push_enabled OR email_enabled)::int AS subscribers,count(*) FILTER (WHERE email_enabled)::int AS email_subscribers FROM notification_preferences"),
    sqlOne(env,"SELECT count(*) FILTER (WHERE active)::int AS active_devices FROM push_devices"),
    sqlQuery(env,"SELECT provider,period_key,amount FROM notification_usage WHERE period_key=ANY($1::text[])",[['month:'+month,'cycle:'+cycle,'review-day:'+new Date().toISOString().slice(0,10),'day:'+new Date().toISOString().slice(0,10),'hour:'+new Date().toISOString().slice(0,13),'day:'+new Date().toISOString().slice(0,10)]]),
    sqlQuery(env,"SELECT kind,status,count(*)::int AS count FROM notification_jobs GROUP BY kind,status")
  ]);
  const [digests,last,storage,digestCounts] = await Promise.all([
    sqlQuery(env,"SELECT digest_id,user_id,window_start,window_end,status,exported_at,confirmed_at FROM notification_digests WHERE status='REVIEW' ORDER BY window_end,digest_id LIMIT 50 OFFSET $1",[offset]),
    sqlOne(env,"SELECT max(confirmed_at) AS last_completed FROM notification_digests WHERE status='CONFIRMED'"),
    sqlOne(env,"SELECT COALESCE(sum(size_bytes),0) AS bytes,count(*) FILTER (WHERE state='READY') AS files FROM stored_files WHERE state IN ('READY','RESERVED','FAILED','CLEANING')"),
    sqlQuery(env,"SELECT status,count(*)::int AS count FROM notification_digests GROUP BY status")
  ]);
  const limits=quotas(settings.quota_config_json);
  const used=usage.rows;
  const reserved=used.find(x=>x.provider==='MAILRELAY' && x.period_key==='cycle:'+cycle)?.amount || 0;
  const unique=await sqlOne(env,'SELECT count(*)::int AS count FROM mailrelay_recipients WHERE month_key=$1',[cycle]);
  const stored=await sqlOne(env,'SELECT count(DISTINCT user_id)::int AS count FROM mailrelay_recipients');
  return {settings,counts:{...counts,...status},delivery_counts:history.rows,digest_counts:digestCounts.rows,usage:used,limits,max_limits:DEFAULT_QUOTAS,
    mailrelay_unique:Number(unique?.count || 0),mailrelay_stored:Number(stored?.count || 0),mailrelay_reserved:Number(reserved),storage,mailrelay_cycle:cycle,
    next_digest:nextDigest(new Date(),Number(settings.digest_hour),Number(settings.digest_minute)).toISOString(),
    last_completed:last?.last_completed || null,review:digests.rows,offset};
}
export async function reserveDigestExport(env,id,html=null) {
  if (html===null) html=(await digestPreview(env,id)).html;
  const credits=mailrelayCredits(html);
  const settings=await getSettings(env), limits=quotas(settings.quota_config_json), month=mailrelayCycleKey(new Date(),settings.mailrelay_cycle_day);
  if (credits>limits.mailrelay_month) throw new Error('Monthly Mailrelay allowance reached.');
  return sqlTransaction(env,async c=>{
    const r=await c.query("SELECT d.*,p.email_enabled,u.account_status FROM notification_digests d JOIN notification_preferences p ON p.user_id=d.user_id JOIN users u ON u.user_id=d.user_id WHERE d.digest_id=$1",[id]);
    const d=r.rows[0];
    if (!d || d.status!=='REVIEW' || !d.email_enabled || d.account_status!=='ACTIVE') throw new Error('Digest is not eligible for export.');
    const sameCycle=d.exported_at && mailrelayCycleKey(new Date(d.exported_at),settings.mailrelay_cycle_day)===month;
    const extra=sameCycle?Math.max(0,credits-Number(d.export_credits || 1)):credits;
    if (!extra) return;
    if (!sameCycle && settings.mailrelay_review_mode) {
      const daily=await c.query("INSERT INTO notification_usage (provider,period_key,amount) VALUES ('MAILRELAY',$1,1) ON CONFLICT (provider,period_key) DO UPDATE SET amount=notification_usage.amount+1 WHERE notification_usage.amount<500 RETURNING amount",['review-day:'+quotaPeriods().day]);
      if (!daily.rows.length) throw new Error('Mailrelay review-day allowance reached.');
    }
    const used=await c.query("INSERT INTO notification_usage (provider,period_key,amount) VALUES ('MAILRELAY',$1,$2) ON CONFLICT (provider,period_key) DO UPDATE SET amount=notification_usage.amount+excluded.amount WHERE notification_usage.amount+excluded.amount<=$3 RETURNING amount",['cycle:'+month,extra,limits.mailrelay_month]);
    if (!used.rows.length) throw new Error('Monthly Mailrelay allowance reached.');
    const existing=await c.query('SELECT 1 FROM mailrelay_recipients WHERE month_key=$1 AND user_id=$2',[month,d.user_id]);
    if (!existing.rows.length) {
      const count=await c.query('SELECT count(*)::int AS n FROM mailrelay_recipients WHERE month_key=$1',[month]);
      if (Number(count.rows[0].n)>=limits.mailrelay_unique) throw new Error('Monthly Mailrelay recipient allowance reached.');
      const stored=await c.query('SELECT 1 FROM mailrelay_recipients WHERE user_id=$1 LIMIT 1',[d.user_id]);
      const total=await c.query('SELECT count(DISTINCT user_id)::int AS n FROM mailrelay_recipients');
      if (!stored.rows.length && Number(total.rows[0].n)>=limits.mailrelay_unique) throw new Error('Monthly Mailrelay recipient allowance reached.');
      await c.query('INSERT INTO mailrelay_recipients (month_key,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[month,d.user_id]);
    }
    await c.query('UPDATE notification_digests SET exported_at=now(),export_credits=$2 WHERE digest_id=$1',[id,sameCycle?Math.max(credits,Number(d.export_credits || 1)):credits]);
  });
}
export async function adminNotificationAction(env,actor,body) {
  switch (body.action) {
    case 'SETTINGS': return saveNotificationSettings(env,body);
    case 'PREVIEW': return digestPreview(env,String(body.id || ''));
    case 'EXPORT': {
      const ids=Array.isArray(body.ids)?[...new Set(body.ids.map(String))]:[];
      if (ids.length!==1) throw new Error('Select one digest per request.');
      const output=[];
      for (const id of ids) {
        const preview=await digestPreview(env,id);
        await reserveDigestExport(env,id,preview.html); output.push(preview);
      }
      return output;
    }
    case 'CONFIRM': return confirmDigest(env,String(body.id || ''),body.reference);
    case 'CANCEL': {
      const r=await sqlQuery(env,"UPDATE notification_digests SET status='CANCELLED' WHERE digest_id=$1 AND status='REVIEW' RETURNING digest_id",[String(body.id || '')]);
      return {changed:r.rowCount};
    }
    case 'RETRY': {
      if (body.providerChecked!==true) throw new Error('Check the provider delivery log before retrying.');
      const r=await sqlQuery(env,"UPDATE notification_jobs SET status='PENDING',attempts=0,next_at=now(),error_code='',lease_owner=NULL,lease_until=NULL WHERE delivery_id=$1 AND status IN ('FAILED','UNKNOWN') RETURNING delivery_id",[String(body.id || '')]);
      return {changed:r.rowCount};
    }
    case 'TEST': {
      const kind=body.kind==='PUSH'?'PUSH_TEST':'TRANSACTIONAL';
      const key='test:'+kind+':'+actor.user_id+':'+Math.floor(Date.now()/600000);
      let tokenHash=null;
      if (kind==='PUSH_TEST') {
        const d=await sqlOne(env,'SELECT token_hash FROM push_devices WHERE user_id=$1 AND active=TRUE ORDER BY updated_at DESC LIMIT 1',[actor.user_id]);
        if (!d) throw new Error('Enable push on an administrator device first.');
        tokenHash=d.token_hash;
      }
      const r=await sqlQuery(env,'INSERT INTO notification_jobs (delivery_id,dedupe_key,user_id,token_hash,kind,payload_json) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (dedupe_key) DO NOTHING RETURNING delivery_id',
        [crypto.randomUUID(),key,actor.user_id,tokenHash,kind,JSON.stringify({type:'TEST'})]);
      return {queued:r.rowCount};
    }
    case 'SUPPRESS': {
      const emails=Array.isArray(body.emails)?[...new Set(body.emails.map(x=>String(x).trim().toLowerCase()).filter(x=>x.includes('@')))]:[];
      if (!emails.length || emails.length>1000) throw new Error('Provide 1 to 1000 unsubscribed addresses.');
      return sqlTransaction(env,async c=>{
        const r=await c.query('UPDATE notification_preferences SET email_enabled=FALSE,email_consent_at=NULL,updated_at=now() WHERE user_id IN (SELECT user_id FROM users WHERE lower(email)=ANY($1::text[])) RETURNING user_id',[emails]);
        await c.query("UPDATE notification_digests SET status='CANCELLED' WHERE status='REVIEW' AND user_id IN (SELECT user_id FROM users WHERE lower(email)=ANY($1::text[]))",[emails]);
        return {suppressed:r.rowCount};
      });
    }
    default: throw new Error('Unknown action.');
  }
}
export async function deliveryHistory(env,offset=0) {
  return (await sqlQuery(env,'SELECT delivery_id,kind,status,attempts,error_code,created_at,sent_at,clicked_at FROM notification_jobs ORDER BY created_at DESC,delivery_id LIMIT 50 OFFSET $1',[offset])).rows;
}
