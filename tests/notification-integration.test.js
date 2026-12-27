import { processDeliveries } from '../functions/_shared/notificationQueue.js';
import { notificationOverview, reserveDigestExport } from '../functions/_shared/notificationAdmin.js';
import { confirmDigest } from '../functions/_shared/notificationEngine.js';
import { unsubscribeToken } from '../functions/_shared/notificationPolicy.js';
import { onRequestGet as unsubscribeGet, onRequestPost as unsubscribePost } from '../functions/api/notifications/unsubscribe.js';
import { storeFile, readStoredFile, cleanupAbandonedFiles } from '../functions/_shared/fileStorage.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqlQuery, sqlOne } from '../functions/_shared/databaseClient.js';
import { getSettings, discoverEvents, fanoutPage, digestPage, digestPreview, runNotificationTick } from '../functions/_shared/notificationEngine.js';
import { reserveSendPulse } from '../functions/_shared/notificationQueue.js';
import { digestBoundary, DEFAULT_QUOTAS } from '../functions/_shared/notificationPolicy.js';
import { targetContext, visibleEvents } from '../functions/_shared/notificationTargeting.js';
import { applyClerkEvent } from '../functions/_shared/clerkWebhook.js';
import { executeRelationalAction } from '../functions/_shared/relationalStore.js';

// Deliberately restricted to the isolated, pre-initialized local test database.
const url=process.env.TEST_COCKROACH_URL || '';
let allowed=false;
try { const u=new URL(url); allowed=['127.0.0.1','localhost'].includes(u.hostname) && u.pathname==='/gm_notification_test'; } catch {}
test('local Cockroach publication, fanout, digest and quota integration',{skip:!allowed},async()=>{
  const env={DATABASE_PROVIDER:'cockroach',COCKROACH_DATABASE_URL:url,COCKROACH_ALLOW_LOCAL_INSECURE:'true',
    NOTIFICATION_LINK_SECRET:'x'.repeat(40),APP_URL:'https://example.in'};
  const suffix=crypto.randomUUID().replace(/-/g,''), user='TEST_'+suffix, job='JOB_'+suffix, token='TOKEN_'+suffix;
  const notice='NOT_'+suffix, update='UPD_'+suffix;
  const clerkUser='user_'+suffix, clerkSession='sess_'+suffix;
  const now=new Date(), boundary=digestBoundary(now), activated=new Date(boundary.getTime()-2*86400000), published=new Date(boundary.getTime()-3600000);
  try {
    await sqlQuery(env,"UPDATE notification_settings SET paused=FALSE,activated_at=$1,enabled_categories_json=$2,digest_boundary=NULL,digest_cursor='',digest_complete=FALSE WHERE id='main'",[activated.toISOString(),'["NEW_JOB","DEADLINE","RESULT"]']);
    await sqlQuery(env,"INSERT INTO users (user_id,email,full_name,created_at,updated_at,last_login_at) VALUES ($1,$2,'Test Candidate',$3,$3,$3)",[user,user+'@example.invalid',now.toISOString()]);
    await sqlQuery(env,"INSERT INTO notification_preferences (user_id,push_enabled,email_enabled,all_notifications,categories_json,consent_at,push_consent_at,email_consent_at) VALUES ($1,TRUE,TRUE,TRUE,$2,$3,$3,$3)",[user,'["NEW_JOB","DEADLINE","RESULT"]',activated.toISOString()]);
    await sqlQuery(env,"INSERT INTO push_devices (token_hash,user_id,token_ciphertext) VALUES ($1,$2,'test-only')",[token,user]);
    await sqlQuery(env,"INSERT INTO notifications (notification_id,notification_title,publication_status,created_at,updated_at) VALUES ($1,'Test notice','PUBLISHED',$2,$2)",[notice,published.toISOString()]);
    await sqlQuery(env,"INSERT INTO job_posts (job_id,notification_id,job_title,slug,publication_status,published_at,application_end_date,created_at,updated_at) VALUES ($1,$2,'Test recruitment',$3,'PUBLISHED',$4,$5,$4,$4)",[job,notice,'test-'+suffix,published.toISOString(),new Date(now.getTime()+86400000).toISOString().slice(0,10)]);
    await sqlQuery(env,"INSERT INTO job_updates (update_id,notification_id,update_type,update_title,slug,published_at) VALUES ($1,$2,'Result','Test result',$3,$4)",[update,notice,'test-result-'+suffix,published.toISOString()]);
    const settings=await getSettings(env);
    assert.ok(await discoverEvents(env,settings,now)>=1);
    assert.equal(await discoverEvents(env,settings,now),0);
    const result=await sqlOne(env,"SELECT * FROM notification_events WHERE notification_id=$1 AND category='RESULT'",[notice]);
    assert.ok(result);
    const matches=await targetContext(env,[{user_id:user,categories_json:'["RESULT"]',all_notifications:false}],[result]);
    assert.equal(matches({user_id:user,categories_json:'["RESULT"]',all_notifications:false},result),false);
    assert.equal((await visibleEvents(env,[result])).length,1);
    for(let i=0;i<10;i++) if (!await fanoutPage(env,settings)) break;
    const jobs=await sqlOne(env,'SELECT count(*)::int AS n FROM notification_jobs WHERE user_id=$1',[user]);
    assert.ok(jobs.n>=1);
    for(let i=0;i<5;i++) if (!await digestPage(env,settings,now)) break;
    const digest=await sqlOne(env,"SELECT digest_id FROM notification_digests WHERE user_id=$1 AND status='REVIEW'",[user]);
    assert.ok(digest);
    const preview=await digestPreview(env,digest.digest_id);
    assert.ok(preview.html.includes('Test recruitment'));assert.ok(preview.html.includes('Test result'));assert.ok(preview.html.includes('Unsubscribe'));
    await sqlQuery(env,"UPDATE notifications SET publication_status='ARCHIVED' WHERE notification_id=$1",[notice]);
    assert.equal((await visibleEvents(env,[result])).length,0);
    assert.ok(!(await digestPreview(env,digest.digest_id)).html.includes('Test result'));
    await sqlQuery(env,"UPDATE notifications SET publication_status='PUBLISHED' WHERE notification_id=$1",[notice]);
    const overview=await notificationOverview(env);
    assert.ok(Number(overview.counts.subscribers)>=1);
    assert.ok(overview.digest_counts.some(x=>x.status==='REVIEW' && x.count>=1));
    await reserveDigestExport(env,digest.digest_id);
    await confirmDigest(env,digest.digest_id,'synthetic-campaign');
    const link=await unsubscribeToken(env,user);
    const req=new Request('https://example.in/api/notifications/unsubscribe?token='+encodeURIComponent(link));
    assert.equal((await unsubscribeGet({request:req,env})).status,200);
    assert.equal((await unsubscribePost({request:req,env})).status,200);
    assert.equal((await sqlOne(env,'SELECT email_enabled FROM notification_preferences WHERE user_id=$1',[user])).email_enabled,false);
    const priorFetch=globalThis.fetch;
    try {
      globalThis.fetch=async url=>{
        if (String(url).includes('/oauth/access_token')) return Response.json({access_token:'test-token',expires_in:3000});
        throw new Error('simulated network failure');
      };
      Object.assign(env,{SENDPULSE_CLIENT_ID:'test-'+suffix,SENDPULSE_CLIENT_SECRET:'test',SENDPULSE_FROM_EMAIL:'test@example.invalid'});
      const delivery=crypto.randomUUID();
      await sqlQuery(env,"INSERT INTO notification_jobs (delivery_id,dedupe_key,user_id,kind,payload_json) VALUES ($1,$2,$3,'TRANSACTIONAL',$4)",[delivery,delivery,user,JSON.stringify({type:'TEST'})]);
      await processDeliveries(env,settings,5);
      assert.equal((await sqlOne(env,'SELECT status FROM notification_jobs WHERE delivery_id=$1',[delivery])).status,'UNKNOWN');
    } finally { globalThis.fetch=priorFetch; }
    const deferred=crypto.randomUUID();
    await sqlQuery(env,"INSERT INTO notification_jobs (delivery_id,dedupe_key,user_id,kind,payload_json) VALUES ($1,$1,$2,'TRANSACTIONAL',$3)",[deferred,user,JSON.stringify({type:'TEST'})]);
    await processDeliveries({...env,SENDPULSE_CLIENT_ID:''},{...settings,paused:true},1);
    const deferredJob=await sqlOne(env,'SELECT status,attempts FROM notification_jobs WHERE delivery_id=$1',[deferred]);
    assert.equal(deferredJob.status,'PENDING');assert.equal(Number(deferredJob.attempts),0);
    const objects=new Map();
    env.FILE_SIGNING_SECRET='f'.repeat(40);
    env.FILES={put:async(k,v)=>objects.set(k,v),get:async k=>objects.has(k)?{body:objects.get(k)}:null,delete:async k=>objects.delete(k)};
    const bytes=new TextEncoder().encode('%PDF-1.7 synthetic '+suffix);
    const file=await storeFile(env,bytes,'test.pdf','PRIVATE',user);
    assert.ok(file.url.includes('sig='));
    assert.equal((await storeFile(env,bytes,'test.pdf','PRIVATE',user)).duplicate,true);
    assert.ok(await readStoredFile(env,file.file_id));
    await sqlQuery(env,'DELETE FROM stored_files WHERE file_id=$1',[file.file_id]);
    const abandoned='abandoned_'+suffix;
    await sqlQuery(env,"INSERT INTO stored_files (file_id,object_key,sha256,content_type,size_bytes,visibility,state,created_at) VALUES ($1,$1,$1,'application/pdf',1,'PRIVATE','FAILED',now()-INTERVAL '8 days')",[abandoned]);
    assert.equal(await cleanupAbandonedFiles(env),1);
    await sqlQuery(env,'DELETE FROM stored_files WHERE file_id=$1',[abandoned]);
    await sqlQuery(env,"DELETE FROM notification_usage WHERE provider='SENDPULSE'");
    const limits={...DEFAULT_QUOTAS,sendpulse_hour:1};
    const first=await reserveSendPulse(env,limits,now);
    assert.equal(first,true);assert.equal(await reserveSendPulse(env,limits,now),false);
    await sqlQuery(env,'UPDATE users SET clerk_user_id=$1 WHERE user_id=$2',[clerkUser,user]);
    await executeRelationalAction(env,'createSession',{session_id_hash:'HASH_'+suffix,user_id:user,
      expires_at:new Date(now.getTime()+86400000).toISOString(),clerk_session_id:clerkSession});
    await applyClerkEvent(env,{type:'session.revoked',data:{id:clerkSession,user_id:clerkUser}});
    await applyClerkEvent(env,{type:'session.revoked',data:{id:clerkSession,user_id:clerkUser}});
    assert.ok((await sqlOne(env,'SELECT revoked_at FROM sessions WHERE session_id_hash=$1',['HASH_'+suffix])).revoked_at);
    await assert.rejects(()=>executeRelationalAction(env,'createSession',{session_id_hash:'NEW_'+suffix,user_id:user,
      expires_at:new Date(now.getTime()+86400000).toISOString(),clerk_session_id:clerkSession}));
    await applyClerkEvent(env,{type:'user.banned',data:{id:clerkUser}});
    assert.equal((await sqlOne(env,'SELECT account_status FROM users WHERE user_id=$1',[user])).account_status,'CLERK_BLOCKED');
    await sqlQuery(env,"UPDATE notification_settings SET paused=TRUE WHERE id='main'");
    const tick=await runNotificationTick(env,'discover');
    assert.equal(tick.discovered,0);assert.equal(tick.paused,true);
    await assert.rejects(()=>runNotificationTick(env,'invalid'));
  } finally {
    await sqlQuery(env,'DELETE FROM sessions WHERE user_id=$1',[user]).catch(()=>{});
    await sqlQuery(env,'DELETE FROM clerk_session_revocations WHERE clerk_session_id=$1',[clerkSession]).catch(()=>{});
    await sqlQuery(env,'DELETE FROM users WHERE user_id=$1',[user]).catch(()=>{});
    await sqlQuery(env,'DELETE FROM notification_events WHERE notification_id=$1',[notice]).catch(()=>{});
    await sqlQuery(env,'DELETE FROM job_updates WHERE update_id=$1',[update]).catch(()=>{});
    await sqlQuery(env,"DELETE FROM notification_events WHERE job_id=$1",[job]).catch(()=>{});
    await sqlQuery(env,'DELETE FROM job_posts WHERE job_id=$1',[job]).catch(()=>{});
    await sqlQuery(env,'DELETE FROM notifications WHERE notification_id=$1',[notice]).catch(()=>{});
    await sqlQuery(env,"UPDATE notification_settings SET paused=TRUE WHERE id='main'").catch(()=>{});
    await sqlQuery(env,"DELETE FROM notification_usage WHERE provider IN ('SENDPULSE','MAILRELAY','R2_A','R2_B')").catch(()=>{});
  }
});
