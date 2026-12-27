import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanCategories, updateCategory, safePath, quotas, retryDelay, digestBoundary, nextDigest, quotaPeriods, renderDigest, unsubscribeToken, verifyUnsubscribeToken } from '../functions/_shared/notificationPolicy.js';
import { encryptPushToken, decryptPushToken, publicFirebaseConfig } from '../functions/_shared/notificationProviders.js';
import { validateFile, signedFileUrl, verifyFileUrl } from '../functions/_shared/fileStorage.js';
import { retryTransaction, cockroachConnectionOptions } from '../functions/_shared/databaseClient.js';
import { runScheduled } from '../workers/notification-scheduler/src/index.js';
import { mailrelayCredits, mailrelayCycleKey } from '../functions/_shared/notificationPolicy.js';

test('Mailrelay estimates credit blocks and renewal dates conservatively',()=>{
  assert.equal(mailrelayCredits('small'),1);
  assert.ok(mailrelayCredits('x'.repeat(100000))>=2);
  assert.equal(mailrelayCycleKey(new Date('2026-02-20T00:00:00Z'),31),'2026-01-31');
  assert.equal(mailrelayCycleKey(new Date('2026-02-28T00:00:00Z'),31),'2026-02-28');
});

test('notification categories, URLs, retries and free limits are conservative',()=>{
  assert.deepEqual(cleanCategories('["RESULT","RESULT","INVALID"]'),['RESULT']);
  for (const [label,kind] of [['Corrigendum','CORRECTION'],['Admit Card','ADMIT_CARD'],['Result','RESULT'],['Document Verification','DOCUMENT_VERIFICATION'],['Answer Key','ANSWER_KEY']]) assert.equal(updateCategory(label),kind);
  for (const p of ['https://evil.test','//evil.test','/jobs/../admin','/jobs/foo?next=evil']) assert.equal(safePath(p),'/updates');
  assert.equal(safePath('/jobs/ssc-cgl'),'/jobs/ssc-cgl');
  assert.equal(quotas({sendpulse_hour:999,mailrelay_month:10}).sendpulse_hour,50);
  assert.equal(quotas({mailrelay_month:10}).mailrelay_month,10);
  assert.equal(retryDelay(4),240); assert.equal(retryDelay(9,5000),5000);
});
test('three-day boundaries use 07:00 India time and do not drift',()=>{
  const d=new Date('2026-01-04T01:30:00Z');
  assert.equal(digestBoundary(d).toISOString(),d.toISOString());
  assert.equal(nextDigest(d).toISOString(),'2026-01-07T01:30:00.000Z');
  assert.equal(digestBoundary(new Date('2026-01-04T01:29:59Z')).toISOString(),'2026-01-01T01:30:00.000Z');
  assert.equal(quotaPeriods(d).day,'2026-01-04');
});
test('unsubscribe links reject tampering and digest escapes untrusted text',async()=>{
  const env={NOTIFICATION_LINK_SECRET:'a'.repeat(40)};
  const token=await unsubscribeToken(env,'USR_123');
  assert.equal(await verifyUnsubscribeToken(env,token),'USR_123');
  assert.equal(await verifyUnsubscribeToken(env,token.replace('123','124')),null);
  const html=renderDigest({name:'<script>',start:'2026-01-01T00:00:00Z',end:'2026-01-04T00:00:00Z',origin:'https://example.in',token,
    events:[{category:'RESULT',title:'<img onerror=alert(1)>',path:'//evil.test',organisation:'A&B'}]});
  assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('A&amp;B'));assert.ok(!html.includes('href="https://example.in//'));
});
test('push tokens are encrypted and authenticated',async()=>{
  const env={PUSH_TOKEN_ENCRYPTION_KEY:'ab'.repeat(32)}, token='a'.repeat(100);
  const cipher=await encryptPushToken(env,token);
  assert.ok(!cipher.includes(token));assert.equal(await decryptPushToken(env,cipher),token);
  await assert.rejects(()=>decryptPushToken({PUSH_TOKEN_ENCRYPTION_KEY:'cd'.repeat(32)},cipher));
  assert.equal(publicFirebaseConfig({}),null);
});
test('file validation and private signed URLs',async()=>{
  assert.equal(validateFile(new TextEncoder().encode('%PDF-1.7'), 'notice.pdf').type,'application/pdf');
  assert.throws(()=>validateFile(new TextEncoder().encode('<svg>'), 'image.svg'));
  assert.throws(()=>validateFile(new TextEncoder().encode('not a pdf'), 'notice.pdf'));
  const env={APP_URL:'https://example.in',FILE_SIGNING_SECRET:'z'.repeat(40)};
  const url=new URL(await signedFileUrl(env,'a'.repeat(64),'USR_1'));
  assert.equal(await verifyFileUrl(env,url,'a'.repeat(64),'USR_1'),true);
  assert.equal(await verifyFileUrl(env,url,'a'.repeat(64),'USR_2'),false);
  url.searchParams.set('exp','1');assert.equal(await verifyFileUrl(env,url,'a'.repeat(64),'USR_1'),false);
});
test('serialization retries are bounded and TLS is enforced',async()=>{
  let calls=0;
  const result=await retryTransaction(async()=>{if (++calls<3) throw Object.assign(new Error(),{code:'40001'});return 'ok';},{sleep:async()=>{}});
  assert.equal(result,'ok');assert.equal(calls,3);
  await assert.rejects(()=>retryTransaction(async()=>{throw Object.assign(new Error('bad'),{code:'23505'});},{sleep:async()=>{}}),/bad/);
  assert.equal(cockroachConnectionOptions({COCKROACH_DATABASE_URL:'postgresql://u:p@db.example:26257/db?sslmode=disable'}).ssl.rejectUnauthorized,true);
  assert.equal(cockroachConnectionOptions({COCKROACH_DATABASE_URL:'postgresql://root@127.0.0.1:26379/db',COCKROACH_ALLOW_LOCAL_INSECURE:'true'}).ssl,false);
});
test('scheduler authenticates a fixed HTTPS endpoint and bounds work',async()=>{
  const calls=[];
  const r=await runScheduled({GOVTMATCH_URL:'https://example.in',CRON_SECRET:'x'.repeat(40)},async(url,options)=>{
    calls.push({url,options});return Response.json({data:{processed:1,attempted:1}});
  });
  assert.ok(r.length<=20);assert.equal(calls[0].url,'https://example.in/api/cron/notifications?phase=deliver');
  assert.ok(calls.some(c=>c.url.endsWith('phase=discover')));
  assert.equal(calls[0].options.headers.Authorization,'Bearer '+'x'.repeat(40));
  assert.equal(calls[0].options.redirect,'manual');
  await assert.rejects(()=>runScheduled({GOVTMATCH_URL:'http://example.in',CRON_SECRET:'x'.repeat(40)},async()=>{}));
  const paused=[];
  await runScheduled({GOVTMATCH_URL:'https://example.in',CRON_SECRET:'x'.repeat(40)},async url=>{
    paused.push(url);return Response.json({data:{paused:true,attempted:0}});
  });
  assert.ok(paused.every(url=>url.endsWith('phase=deliver') || url.endsWith('phase=cleanup')));
});
