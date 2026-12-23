import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { initializeEmptyDatabase } from '../functions/_shared/neonSchemaInit.js';
import { runGoogleIndexing, googleAction, triggerAutoIndexing } from '../functions/_shared/indexingApi.js';
import { scheduleGoogle } from '../workers/notification-scheduler/src/index.js';
import { onRequestPost } from '../functions/api/cron/google-indexing.js';

const base='https://example.in';
const env={APP_URL:base,GOOGLE_INDEXING_SERVICE_ACCOUNT_EMAIL:'mock@example.in',
  GOOGLE_INDEXING_PRIVATE_KEY:'mock PRIVATE KEY',CRON_SECRET:'x'.repeat(40)};

test('Google scheduled processing requires a secret, canonical host and explicit opt-in',async()=>{
  assert.equal((await onRequestPost({request:new Request(base),env})).status,401);
  await scheduleGoogle({...env,GOVTMATCH_URL:base},async(url,opts)=>{
    assert.equal(url,base+'/api/cron/google-indexing');
    return onRequestPost({request:new Request(url,opts),env});
  });
  const request=new Request('https://preview.example.in/api/cron/google-indexing',{headers:{Authorization:'Bearer '+env.CRON_SECRET}});
  assert.equal((await onRequestPost({request,env:{...env,GOOGLE_INDEXING_AUTO:'true'}})).status,403);
  for(const address of [base+'/jobs/psu',base+'/jobs/test?user=1',base+'/updates/result','https://other.in/jobs/test']){
    assert.equal(googleAction({address,previous:'URL_UPDATED'},env),'');
  }
  assert.equal(googleAction({address:base+'/jobs/old',previous:'URL_UPDATED',target_path:'/jobs/new'},env),'');
});

test('Google discovers eligible jobs, handles edits, quota, retries and removals',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await initializeEmptyDatabase(db);
  const query=(_,sql,args)=>db.query(sql,args);
  await db.exec(`INSERT INTO organisations (organisation_id,organisation_name,created_at,updated_at)
    VALUES ('o','Sample Board','1','1');
    INSERT INTO notifications (notification_id,notification_title,publication_status,created_at,updated_at,
      application_url,official_source_url,source_verified_at,notification_date)
    VALUES ('n','Test recruitment','PUBLISHED','1','1','https://example.gov.in/apply','https://example.gov.in/job','2025-01-01','2025-01-01');
    INSERT INTO job_posts (job_id,job_title,slug,publication_status,created_at,updated_at,job_description)
    VALUES ('a','Nurse','nurse','PUBLISHED','1','1','Care for patients'),
    ('b','Private','draft','DRAFT','1','1','Private'),
    ('c','Incomplete','incomplete','PUBLISHED','1','1','');
    UPDATE job_posts SET application_end_date='2099-01-01',notification_id='n',organisation_id='o',
      locations_json='["Delhi"]';
    UPDATE settings SET setting_value='1' WHERE setting_key='GOOGLE_INDEXING_DAILY_QUOTA'`);
  const calls=[];
  const tick=(status=200)=>runGoogleIndexing(env,5,query,async()=>'mock',async(_,url,action)=>{
    calls.push([url,action]);return {ok:status===200,status};
  });
  await Promise.all([tick(),tick()]);
  assert.deepEqual(calls,[[base+'/jobs/nurse','URL_UPDATED']]);
  assert.equal((await tick()).processed,0);
  await db.exec("UPDATE job_posts SET updated_at='2' WHERE job_id='a'");
  assert.equal((await tick()).deferred,1);
  await db.exec("UPDATE settings SET setting_value='10' WHERE setting_key='GOOGLE_INDEXING_DAILY_QUOTA'; UPDATE indexing_events SET next_retry_at='' WHERE status='PENDING'");
  assert.equal((await tick(429)).failed,1);
  assert.equal((await tick()).processed,0);
  await db.exec("UPDATE indexing_events SET next_retry_at='' WHERE status='PENDING'");
  assert.equal((await tick()).submitted,1);
  await db.exec("UPDATE job_posts SET application_end_date='2020-01-01' WHERE job_id='a'");
  assert.equal((await tick()).submitted,1);
  assert.deepEqual(calls.at(-1),[base+'/jobs/nurse','URL_DELETED']);
  assert.equal((await tick()).processed,0);
});

test('triggerAutoIndexing ignores preview origins and disabled configs safely', async () => {
  assert.equal(triggerAutoIndexing({ APP_URL: base, INDEXNOW_KEY: 'testkey123456' }, 'https://preview.pages.dev/api/admin/jobs'), null);
  assert.equal(triggerAutoIndexing({ APP_URL: base }, base + '/api/admin/jobs'), null);
});
