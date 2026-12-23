import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { initializeEmptyDatabase } from '../functions/_shared/neonSchemaInit.js';
import { onRequestGet } from '../functions/indexnow.txt.js';
import { onRequestPost } from '../functions/api/cron/indexnow.js';
import { runIndexNow } from '../functions/_shared/indexNow.js';
import { scheduleIndexNow } from '../workers/notification-scheduler/src/index.js';

const base='https://example.in';
const env={APP_URL:base,INDEXNOW_KEY:'testkey123456',CRON_SECRET:'x'.repeat(40)};
test('IndexNow key verification, scheduler authentication and off switch',async()=>{
  assert.equal((await onRequestGet({env})).status,200);
  assert.equal(await (await onRequestGet({env})).text(),env.INDEXNOW_KEY);
  for(const key of ['','short','a'.repeat(129),'bad_key_123']) {
    assert.equal((await onRequestGet({env:{INDEXNOW_KEY:key}})).status,404);
  }
  assert.equal((await onRequestPost({request:new Request(base),env})).status,401);
  await scheduleIndexNow({...env,GOVTMATCH_URL:base},async(url,opts)=>{
    assert.equal(url,base+'/api/cron/indexnow');
    assert.equal(opts.redirect,'manual');
    return onRequestPost({request:new Request(url,opts),env:{...env,INDEXNOW_KEY:''}});
  });
  const request=new Request('https://preview.example.in/api/cron/indexnow',{headers:{Authorization:'Bearer '+env.CRON_SECRET}});
  assert.equal((await onRequestPost({request,env})).status,403);
});

test('IndexNow submits public changes once, tracks removals and honours retries',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await initializeEmptyDatabase(db);
  const query=(_,sql,args)=>db.query(sql,args);
  await db.exec(`INSERT INTO notifications (notification_id,notification_title,publication_status,created_at,updated_at)
    VALUES ('n','Test recruitment','PUBLISHED','1','1');
    INSERT INTO job_posts (job_id,job_title,slug,publication_status,created_at,updated_at)
    VALUES ('a','Nurse','nurse','PUBLISHED','1','1'), ('b','Private','draft','DRAFT','1','1'),
    ('c','Unsafe','../profile?test','PUBLISHED','1','1'),
    ('d','Unpublished parent','unpublished','PUBLISHED','1','1');
    UPDATE job_posts SET notification_id='n' WHERE job_id<>'d';
    INSERT INTO job_updates (update_id,update_title,slug,published_at,indexable)
    VALUES ('u','Test','admit-card','1',true),('h','Hidden','hidden','1',false)`);
  const batches=[];
  const tick=(code=200)=>runIndexNow(env,100,query,async(url,options)=>{
    batches.push({url,...JSON.parse(options.body)});
    return new Response('',{status:code});
  });
  const first=await tick(202);
  assert.ok(first.submitted>2);
  const sent=batches[0];
  assert.equal(sent.url,'https://api.indexnow.org/indexnow');
  assert.equal(sent.keyLocation,base+'/indexnow.txt');
  assert.equal(sent.host,'example.in');
  assert.ok(sent.urlList.includes(base+'/jobs/nurse'));
  assert.ok(sent.urlList.includes(base+'/updates/admit-card'));
  assert.ok(sent.urlList.includes(base+'/'));
  assert.ok(sent.urlList.includes(base+'/jobs'));
  assert.ok(sent.urlList.some(url=>url.includes('/guides/')));
  assert.ok(sent.urlList.some(url=>url.includes('/tools/')));
  assert.ok(sent.urlList.some(url=>url.includes('/organisations/')));
  assert.ok(sent.urlList.some(url=>url.includes('/answer-key-calculator/')));
  assert.doesNotMatch(sent.urlList.join(','),/draft|hidden|profile|unpublished/);
  assert.equal((await tick()).processed,0);
  await db.exec("INSERT INTO seo_guides (guide_id,slug,title,indexable,created_at,updated_at) VALUES ('g1','government-jobs-after-btech','Guide',false,'1','2')");
  assert.equal((await tick()).submitted,1);
  assert.equal(batches.at(-1).urlList[0],base+'/guides/government-jobs-after-btech');
  await db.exec("UPDATE job_updates SET description='Changed' WHERE update_id='u'");
  assert.equal((await tick(429)).failed,1);
  assert.equal((await tick()).processed,0);
  await db.exec("UPDATE indexing_events SET next_retry_at=' ' WHERE status='PENDING'");
  assert.equal((await tick()).submitted,1);
  await db.exec("UPDATE job_posts SET application_end_date='2000-01-01' WHERE job_id='a'; DELETE FROM job_updates");
  assert.equal((await tick()).submitted,2);
  assert.equal((await db.query("SELECT * FROM indexing_events WHERE action_type='URL_DELETED'")).rows.length,3);
  assert.equal((await tick()).processed,0);
  await db.exec("UPDATE job_posts SET application_end_date='2099-01-01' WHERE job_id='a'");
  const runs=await Promise.all([tick(),tick()]);
  assert.equal(runs.reduce((sum,r)=>sum+r.submitted,0),1);
});
