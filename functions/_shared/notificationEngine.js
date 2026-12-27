import { cleanupAbandonedFiles } from './fileStorage.js';
import { sqlQuery, sqlOne, sqlTransaction } from './databaseClient.js';
import { cleanCategories, updateCategory, safePath, digestBoundary, quotas, renderDigest, unsubscribeToken, appOrigin } from './notificationPolicy.js';
import { targetContext, targetUserSelect, visibleEvents } from './notificationTargeting.js';
import { processDeliveries } from './notificationQueue.js';

export async function getSettings(env) {
  const settings=await sqlOne(env,"SELECT * FROM notification_settings WHERE id='main'");
  if (!settings) throw new Error('Initialize notification schema first.');
  return settings;
}
async function insertEvents(env, events) {
  if (!events.length) return;
  const data=events.map(e=>({event_id:e.id,category:e.category,job_id:e.job || '',exam_instance_id:e.exam || '',notification_id:e.notification || '',
    title:String(e.title || '').slice(0,180),organisation:String(e.org || '').slice(0,140),
    path:safePath(e.path),relevant_date:String(e.date || '').slice(0,40),vacancies:Number(e.vacancies)||0,published_at:e.time}));
  await sqlQuery(env, 'INSERT INTO notification_events (event_id,category,job_id,exam_instance_id,notification_id,title,organisation,path,relevant_date,vacancies,published_at) SELECT event_id,category,job_id,exam_instance_id,notification_id,title,organisation,path,relevant_date,vacancies,published_at FROM jsonb_to_recordset($1::jsonb) AS x(event_id text,category text,job_id text,exam_instance_id text,notification_id text,title text,organisation text,path text,relevant_date text,vacancies int,published_at timestamptz) ON CONFLICT (event_id) DO NOTHING',[JSON.stringify(data)]);
}
export async function discoverEvents(env, settings, now=new Date()) {
  if (!settings.activated_at || settings.paused) return 0;
  const since=new Date(settings.activated_at).toISOString();
  const jobs=await sqlQuery(env,
    "WITH candidates AS (SELECT j.job_id,j.job_title,j.slug,j.published_at,j.application_end_date,j.total_vacancies,o.organisation_name, 'job:' || CASE WHEN COALESCE(n.advertisement_number,'')<>'' THEN md5(lower(trim(j.organisation_id || ':' || n.recruitment_year || ':' || n.advertisement_number || ':' || j.job_title))) WHEN j.official_source_url<>'' THEN md5(lower(trim(j.official_source_url || ':' || j.job_title))) ELSE j.job_id END AS event_id FROM job_posts j LEFT JOIN notifications n ON n.notification_id=j.notification_id LEFT JOIN organisations o ON o.organisation_id=j.organisation_id WHERE j.publication_status='PUBLISHED' AND j.slug<>'' AND j.published_at >= $1) SELECT * FROM candidates c WHERE NOT EXISTS (SELECT 1 FROM notification_events e WHERE e.event_id=c.event_id) ORDER BY c.published_at,c.job_id LIMIT 50",[since]);
  await insertEvents(env,jobs.rows.map(j=>({id:j.event_id,category:'NEW_JOB',job:j.job_id,title:j.job_title,org:j.organisation_name,
    path:'/jobs/'+j.slug,date:j.application_end_date,vacancies:j.total_vacancies,time:j.published_at})));
  const updates=await sqlQuery(env,
    "WITH candidates AS (SELECT x.*,j.slug AS job_slug,o.organisation_name, 'update:' || CASE WHEN x.official_url<>'' THEN md5(lower(trim(x.official_url || ':' || x.update_title))) ELSE x.update_id END AS event_id FROM job_updates x LEFT JOIN job_posts j ON j.job_id=x.job_id LEFT JOIN notifications n ON n.notification_id=x.notification_id LEFT JOIN organisations o ON o.organisation_id=COALESCE(j.organisation_id,n.organisation_id) WHERE x.slug<>'' AND x.published_at >= $1 AND ((x.job_id<>'' AND j.publication_status='PUBLISHED') OR (x.job_id='' AND n.publication_status='PUBLISHED'))) SELECT * FROM candidates c WHERE NOT EXISTS (SELECT 1 FROM notification_events e WHERE e.event_id=c.event_id) ORDER BY c.published_at,c.update_id LIMIT 50",[since]);
  await insertEvents(env,updates.rows.map(x=>({id:x.event_id,category:updateCategory(x.update_type),job:x.job_id,notification:x.notification_id,
    title:x.update_title,org:x.organisation_name,path:'/updates/'+x.slug,date:x.effective_date,time:x.published_at})));
  const keys=await sqlQuery(env,
    "SELECT k.answer_key_version_id,k.exam_instance_id,k.status,GREATEST(k.published_at,COALESCE(k.release_date::timestamp AT TIME ZONE 'Asia/Kolkata',k.published_at)) AS published_at,k.release_date,e.exam_name,e.slug FROM exam_answer_key_versions k JOIN exam_instances i ON i.exam_instance_id=k.exam_instance_id JOIN exams e ON e.exam_id=i.exam_id WHERE e.publication_status='PUBLISHED' AND k.published_at IS NOT NULL AND (k.release_date IS NULL OR k.release_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date) AND GREATEST(k.published_at,COALESCE(k.release_date::timestamp AT TIME ZONE 'Asia/Kolkata',k.published_at)) >= $1 AND NOT EXISTS (SELECT 1 FROM notification_events n WHERE n.event_id='key:'||k.answer_key_version_id||':'||k.status) ORDER BY published_at LIMIT 50",[since]);
  await insertEvents(env,keys.rows.map(k=>({id:'key:'+k.answer_key_version_id+':'+k.status,category:'ANSWER_KEY',exam:k.exam_instance_id,
    title:k.exam_name+' answer key',org:k.exam_name,path:'/marks-calculator/'+k.slug,date:k.release_date,time:k.published_at})));
  const istToday=new Date(now.getTime()+330*60000).toISOString().slice(0,10);
  const istSoon=new Date(now.getTime()+330*60000+3*86400000).toISOString().slice(0,10);
  const deadlines=await sqlQuery(env,
    "SELECT j.job_id,j.job_title,j.slug,j.application_end_date,j.published_at,o.organisation_name FROM job_posts j LEFT JOIN organisations o ON o.organisation_id=j.organisation_id WHERE j.publication_status='PUBLISHED' AND j.slug<>'' AND j.application_end_date BETWEEN $1 AND $2 AND NOT EXISTS (SELECT 1 FROM notification_events e WHERE e.event_id='deadline:'||j.job_id||':'||j.application_end_date) ORDER BY j.application_end_date,j.job_id LIMIT 50",[istToday,istSoon]);
  await insertEvents(env,deadlines.rows.map(j=>({id:'deadline:'+j.job_id+':'+j.application_end_date,category:'DEADLINE',job:j.job_id,
    title:j.job_title+' application deadline',org:j.organisation_name,path:'/jobs/'+j.slug,date:j.application_end_date,time:new Date(Math.max(new Date(settings.activated_at).getTime(),new Date(j.published_at || settings.activated_at).getTime(),new Date(j.application_end_date+'T00:00:00+05:30').getTime()-3*86400000)).toISOString()})));
  return jobs.rows.length+updates.rows.length+keys.rows.length+deadlines.rows.length;
}
export async function fanoutPage(env, settings) {
  const event=await sqlOne(env,'SELECT * FROM notification_events WHERE fanout_done=FALSE ORDER BY published_at,event_id LIMIT 1');
  if (!event) return false;
  const enabled=cleanCategories(settings.enabled_categories_json);
  if (!enabled.includes(event.category) || Date.now()-new Date(event.published_at).getTime()>3*86400000) {
    await sqlQuery(env,'UPDATE notification_events SET fanout_done=TRUE WHERE event_id=$1',[event.event_id]); return true;
  }
  const users=(await sqlQuery(env,targetUserSelect+" WHERE u.account_status='ACTIVE' AND p.push_enabled=TRUE AND p.push_consent_at IS NOT NULL AND u.user_id>$1 ORDER BY u.user_id LIMIT 20",[event.fanout_cursor])).rows;
  if (!users.length) {
    await sqlQuery(env,'UPDATE notification_events SET fanout_done=TRUE WHERE event_id=$1 AND fanout_cursor=$2',[event.event_id,event.fanout_cursor]); return true;
  }
  const matches=await targetContext(env,users,[event]);
  const ids=users.filter(u=>matches(u,event)).map(u=>u.user_id);
  const devices=ids.length?(await sqlQuery(env,'SELECT user_id,token_hash FROM push_devices WHERE active=TRUE AND user_id=ANY($1::text[])',[ids])).rows:[];
  await sqlTransaction(env,async c=>{
    const deliveries=devices.map(d=>({delivery_id:crypto.randomUUID(),dedupe_key:event.event_id+':'+d.token_hash,
      user_id:d.user_id,token_hash:d.token_hash,payload_json:JSON.stringify({event_id:event.event_id})}));
    if (deliveries.length) await c.query("INSERT INTO notification_jobs (delivery_id,dedupe_key,user_id,token_hash,kind,payload_json) SELECT delivery_id,dedupe_key,user_id,token_hash,'PUSH',payload_json FROM jsonb_to_recordset($1::jsonb) AS x(delivery_id text,dedupe_key text,user_id text,token_hash text,payload_json text) ON CONFLICT (dedupe_key) DO NOTHING",[JSON.stringify(deliveries)]);
    await c.query('UPDATE notification_events SET fanout_cursor=$1 WHERE event_id=$2 AND fanout_cursor=$3',
      [users[users.length-1].user_id,event.event_id,event.fanout_cursor]);
  });
  return true;
}
export async function digestPage(env, settings, now=new Date()) {
  const boundary=digestBoundary(now,Number(settings.digest_hour),Number(settings.digest_minute));
  if (!settings.activated_at || boundary <= new Date(settings.activated_at)) return false;
  const iso=boundary.toISOString();
  await sqlQuery(env,"UPDATE notification_settings SET digest_boundary=$1,digest_cursor='',digest_complete=FALSE WHERE id='main' AND (digest_boundary IS NULL OR digest_boundary<$1)",[iso]);
  const current=await getSettings(env);
  if (current.digest_complete || new Date(current.digest_boundary)>boundary) return false;
  const users=(await sqlQuery(env,targetUserSelect+" WHERE u.account_status='ACTIVE' AND p.email_enabled=TRUE AND p.email_consent_at IS NOT NULL AND u.user_id>$1 ORDER BY u.user_id LIMIT 10",[current.digest_cursor])).rows;
  if (!users.length) {
    await sqlQuery(env,"UPDATE notification_settings SET digest_complete=TRUE WHERE id='main' AND digest_boundary=$1",[iso]); return false;
  }
  const enabled=cleanCategories(settings.enabled_categories_json);
  const ids=users.map(u=>u.user_id);
  const prior=(await sqlQuery(env,"SELECT user_id,max(window_end) FILTER (WHERE status='CONFIRMED') AS last_end,count(*) FILTER (WHERE status='REVIEW') AS pending FROM notification_digests WHERE user_id=ANY($1::text[]) AND status IN ('CONFIRMED','REVIEW') GROUP BY user_id",[ids])).rows;
  const priorMap=new Map(prior.map(x=>[x.user_id,x]));
  const starts=new Map();
  for (const user of users) {
    const p=priorMap.get(user.user_id);
    if (Number(p?.pending || 0)>0) continue;
    const start=Math.max(new Date(settings.activated_at).getTime(),new Date(user.email_consent_at).getTime(),
      p?.last_end?new Date(p.last_end).getTime():0,user.digest_checked_at?new Date(user.digest_checked_at).getTime():0);
    if (start<boundary.getTime()) starts.set(user.user_id,start);
  }
  if (starts.size) {
    const earliest=new Date(Math.min(...starts.values())).toISOString();
    const candidates=(await sqlQuery(env,'SELECT * FROM notification_events WHERE published_at >= $1 AND published_at < $2 AND category=ANY($3::text[]) ORDER BY published_at,event_id LIMIT 1001',[earliest,iso,enabled])).rows;
    if (candidates.length>1000) throw new Error('Digest window exceeds 1000 events.');
    const events=await visibleEvents(env,candidates);
    const matches=await targetContext(env,users,events), empty=[];
    const records=[];
    for (const user of users) {
      const start=starts.get(user.user_id); if (start===undefined) continue;
      const selected=events.filter(e=>new Date(e.published_at).getTime()>=start && matches(user,e)).map(e=>e.event_id);
      if (selected.length) records.push([crypto.randomUUID(),user.user_id,new Date(start).toISOString(),iso,JSON.stringify(selected)]);
      else empty.push(user.user_id);
    }
    await sqlTransaction(env,async c=>{
      for (const r of records) await c.query("INSERT INTO notification_digests (digest_id,user_id,window_start,window_end,event_ids_json) SELECT $1,$2,$3,$4,$5 WHERE EXISTS (SELECT 1 FROM notification_preferences WHERE user_id=$2 AND email_enabled=TRUE) ON CONFLICT DO NOTHING",r);
      if (empty.length) await c.query('UPDATE notification_preferences SET digest_checked_at=GREATEST(COALESCE(digest_checked_at,$1::timestamptz),$1::timestamptz) WHERE user_id=ANY($2::text[])',[iso,empty]);
    });
  }
  await sqlQuery(env,"UPDATE notification_settings SET digest_cursor=$1 WHERE id='main' AND digest_boundary=$2 AND digest_cursor=$3",[users[users.length-1].user_id,iso,current.digest_cursor]);
  return true;
}
export async function runNotificationTick(env,phase) {
  if (!['discover','fanout','digest','deliver','cleanup'].includes(phase)) throw new Error('Invalid scheduler phase.');
  const settings=await getSettings(env);
  /** @type {Record<string, any>} */
  const result={paused:Boolean(settings.paused)};
  let failed=false;
  try {
    // Separate invocations keep each phase within the Pages free request limits.
    if (phase==='deliver') Object.assign(result,await processDeliveries(env,settings,2));
    if (phase==='discover') result.discovered=settings.paused?0:await discoverEvents(env,settings);
    if (phase==='fanout') result.fanout=settings.paused?false:await fanoutPage(env,settings);
    if (phase==='digest') result.digests=settings.paused?false:await digestPage(env,settings);
    if (phase==='cleanup') result.cleaned=env.FILES?await cleanupAbandonedFiles(env):0;
  } catch { failed=true; }
  await sqlTransaction(env,async c=>{
    const current=await c.query("SELECT phase_errors_json FROM notification_settings WHERE id='main'");
    let errors={};try {errors=JSON.parse(current.rows[0].phase_errors_json || '{}');} catch {}
    if (failed) errors[phase.toUpperCase()]=true; else delete errors[phase.toUpperCase()];
    await c.query("UPDATE notification_settings SET last_tick_at=now(),last_error=$1,phase_errors_json=$2 WHERE id='main'",
      [Object.keys(errors).join(','),JSON.stringify(errors)]);
  });
  if (failed) result.errors=[phase.toUpperCase()];
  return result;
}
export async function digestPreview(env, id) {
  const digest=await sqlOne(env,'SELECT d.*,u.full_name,u.email,p.email_enabled,u.account_status FROM notification_digests d JOIN users u ON u.user_id=d.user_id JOIN notification_preferences p ON p.user_id=d.user_id WHERE d.digest_id=$1',[id]);
  if (!digest || !digest.email_enabled || digest.account_status!=='ACTIVE') throw new Error('Digest is unavailable or consent was withdrawn.');
  let ids=[]; try { ids=JSON.parse(digest.event_ids_json); } catch {}
  const candidates=(await sqlQuery(env,'SELECT * FROM notification_events WHERE event_id=ANY($1::text[]) ORDER BY published_at,event_id',[ids])).rows;
  const visible=await visibleEvents(env,candidates);
  const user=await sqlOne(env,targetUserSelect+' WHERE u.user_id=$1',[digest.user_id]);
  const settings=await getSettings(env), enabled=cleanCategories(settings.enabled_categories_json);
  if (!user) throw new Error('Digest is unavailable.');
  const matches=await targetContext(env,[user],visible);
  const events=visible.filter(e=>enabled.includes(e.category) && matches(user,e));
  if (!events.length) throw new Error('Digest is no longer relevant. Cancel its review.');
  const token=await unsubscribeToken(env,digest.user_id);
  const html=renderDigest({name:digest.full_name,start:digest.window_start,end:digest.window_end,events,origin:appOrigin(env),token});
  return {digest_id:digest.digest_id,email:digest.email,name:digest.full_name,subject:'GovtMatch | Your Government Job Updates',html,status:digest.status};
}
export async function confirmDigest(env,id,reference) {
  if (!String(reference || '').trim() || String(reference).length>150) throw new Error('A Mailrelay campaign delivery reference is required.');
  const r=await sqlQuery(env,"UPDATE notification_digests SET status='CONFIRMED',provider_reference=$1,confirmed_at=now() WHERE digest_id=$2 AND status='REVIEW' AND exported_at IS NOT NULL RETURNING digest_id",[String(reference).trim(),id]);
  if (!r.rows.length) throw new Error('Digest is not awaiting confirmation.');
  return true;
}
export async function saveNotificationSettings(env,body) {
  const categories=cleanCategories(body.categories);
  const hour=Number(body.hour), minute=Number(body.minute), attempts=Number(body.max_attempts || 5);
  if (!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59||!Number.isInteger(attempts)||attempts<1||attempts>10) throw new Error('Invalid schedule or retry limit.');
  const cycle=Number(body.mailrelay_cycle_day || 1);
  if (!Number.isInteger(cycle)||cycle<1||cycle>31) throw new Error('Invalid schedule or retry limit.');
  return sqlOne(env,"UPDATE notification_settings SET paused=$1,activated_at=CASE WHEN $1=FALSE THEN COALESCE(activated_at,now()) ELSE activated_at END,digest_hour=$2,digest_minute=$3,max_attempts=$4,enabled_categories_json=$5,quota_config_json=$6,mailrelay_cycle_day=$7,mailrelay_review_mode=$8,updated_at=now() WHERE id='main' RETURNING *",
    [body.paused!==false,hour,minute,attempts,JSON.stringify(categories),JSON.stringify(quotas(body.quotas)),cycle,body.mailrelay_review_mode!==false]);
}
