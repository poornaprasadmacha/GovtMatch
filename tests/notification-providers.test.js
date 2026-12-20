import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sendPush, sendTransactional, ProviderError } from '../functions/_shared/notificationProviders.js';
import { readSmallJson } from '../functions/_shared/notificationApi.js';
import { onRequestGet as adminGet } from '../functions/api/admin/notification-system.js';
import { onRequestPost as cronPost } from '../functions/api/cron/notifications.js';
import { signSessionToken } from '../functions/_shared/security.js';
import { readFileSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import { verifyClerkWebhook } from '../functions/_shared/clerkWebhook.js';
import { verifyClerkSession } from '../functions/_shared/clerkAuth.js';

test('FCM signs an OAuth assertion and sends data with bounded provider errors',async()=>{
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,
    publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const key=Buffer.from(await crypto.subtle.exportKey('pkcs8',pair.privateKey)).toString('base64');
  const env={FCM_PROJECT_ID:'test-project',FCM_CLIENT_EMAIL:'test@example.invalid',
    FCM_PRIVATE_KEY:'-----BEGIN PRIVATE KEY-----\n'+key+'\n-----END PRIVATE KEY-----'};
  const old=globalThis.fetch;let assertion, sent;
  try {
    globalThis.fetch=async(url,options)=>{
      if (String(url).includes('oauth2.googleapis.com')) {
        assertion=options.body.get('assertion');
        return Response.json({access_token:'synthetic-oauth',expires_in:3600});
      }
      sent={url,options};return Response.json({name:'projects/test-project/messages/1'});
    };
    assert.equal(await sendPush(env,'synthetic-token',{title:'Test',path:'/updates/test'}),'projects/test-project/messages/1');
    const [header,payload,signature]=assertion.split('.');
    assert.ok(await crypto.subtle.verify('RSASSA-PKCS1-v1_5',pair.publicKey,Buffer.from(signature,'base64url'),Buffer.from(header+'.'+payload)));
    assert.equal(JSON.parse(Buffer.from(payload,'base64url')).aud,'https://oauth2.googleapis.com/token');
    assert.equal(sent.options.headers.Authorization,'Bearer synthetic-oauth');
    assert.equal(JSON.parse(sent.options.body).message.data.path,'/updates/test');
    globalThis.fetch=async()=>Response.json({error:{details:[{errorCode:'UNREGISTERED'}]}},{status:404});
    await assert.rejects(()=>sendPush(env,'synthetic-token',{title:'Test'}),e=>e instanceof ProviderError && e.code==='UNREGISTERED');
    globalThis.fetch=async()=>Response.json({error:'rate limit'},{status:429,headers:{'Retry-After':'15'}});
    await assert.rejects(()=>sendPush(env,'synthetic-token',{title:'Test'}),e=>e.status===429 && e.retryAfter===15);
  } finally {globalThis.fetch=old;}
});

test('transactional provider treats a lost sending response as ambiguous',async()=>{
  const old=globalThis.fetch;
  try {
    globalThis.fetch=async url=>{
      if (String(url).includes('/oauth/access_token')) return Response.json({access_token:'test',expires_in:3000});
      throw new Error('simulated disconnect');
    };
    await assert.rejects(()=>sendTransactional({SENDPULSE_CLIENT_ID:'test-ambiguous',SENDPULSE_CLIENT_SECRET:'test',
      SENDPULSE_FROM_EMAIL:'test@example.invalid'},{to:'recipient@example.invalid',subject:'Test',html:'<p>Test</p>'}),
      e=>e instanceof ProviderError && e.ambiguous===true);
  } finally {globalThis.fetch=old;}
});

test('notification worker displays background data and opens only safe internal paths',async()=>{
  const handlers={}, shown=[], opened=[];let onMessage;
  const config=Buffer.from(JSON.stringify({projectId:'test-project'})).toString('base64');
  const context={URL,atob,self:{location:{href:'https://example.in/firebase-messaging-sw.js?config='+encodeURIComponent(config),origin:'https://example.in'},
    addEventListener:(name,fn)=>{handlers[name]=fn;},registration:{showNotification:async(...args)=>shown.push(args)}},
    importScripts:()=>{},firebase:{initializeApp:()=>{},messaging:()=>({onBackgroundMessage:fn=>{onMessage=fn;}})},
    clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}};
  vm.runInNewContext(readFileSync(new URL('../public/firebase-messaging-sw.js',import.meta.url),'utf8'),context);
  await onMessage({data:{title:'Result',body:'Published',path:'/updates/result',delivery_id:'12345678-1234-1234-1234-123456789abc'}});
  assert.equal(shown[0][0],'Result');assert.equal(shown[0][1].tag,'12345678-1234-1234-1234-123456789abc');
  let work;
  handlers.notificationclick({notification:{close(){},data:{path:'//evil.example',delivery_id:'12345678-1234-1234-1234-123456789abc'}},waitUntil:p=>{work=p;}});
  await work;
  assert.ok(opened[0].startsWith('https://example.in/updates?gm_delivery='));
});

test('bounded JSON, admin authorization and cron secret reject unsafe requests',async()=>{
  await assert.rejects(()=>readSmallJson(new Request('https://example.in',{method:'POST',body:'{"x":"'+'é'.repeat(20)+'"}'}),20));
  await assert.rejects(()=>readSmallJson(new Request('https://example.in',{method:'POST',body:'[]'})));
  const secret='test-signing-secret';
  const token=await signSessionToken({user_id:'u',role:'USER',exp:Date.now()+60000},secret);
  const request=new Request('https://example.in/api/admin/notification-system',{headers:{Cookie:'gm_session='+token}});
  assert.equal((await adminGet({request,env:{SESSION_SIGNING_SECRET:secret}})).status,403);
  assert.equal((await cronPost({request:new Request('https://example.in/api/cron/notifications',{method:'POST'}),
    env:{CRON_SECRET:'x'.repeat(40)}})).status,401);
});

test('Clerk webhook verifies the exact body and rejects stale or tampered signatures',async()=>{
  const key=randomBytes(32), secret='whsec_'+key.toString('base64'), id='msg_test123';
  const timestamp=String(Math.floor(Date.now()/1000)), body=JSON.stringify({type:'session.revoked',data:{id:'sess_test',user_id:'user_test'}});
  const signature=createHmac('sha256',key).update(id+'.'+timestamp+'.'+body).digest('base64');
  const request=(value,ts=timestamp)=>new Request('https://example.in/api/webhooks/clerk',{method:'POST',
    headers:{'svix-id':id,'svix-timestamp':ts,'svix-signature':'v1,'+signature},body:value});
  assert.equal((await verifyClerkWebhook(request(body),secret)).type,'session.revoked');
  assert.equal(await verifyClerkWebhook(request(body+' '),secret),null);
  assert.equal(await verifyClerkWebhook(request(body),secret,Date.now()+600000),null);
  assert.equal(await verifyClerkWebhook(request(body),'whsec_invalid'),null);
});

test('Clerk sign-in checks the active session and its owner',async()=>{
  const old=globalThis.fetch;
  try {
    globalThis.fetch=async()=>Response.json({id:'sess_test',user_id:'user_test',status:'active'});
    await verifyClerkSession('sess_test','user_test',{CLERK_SECRET_KEY:'test'});
    await assert.rejects(()=>verifyClerkSession('sess_test','user_other',{CLERK_SECRET_KEY:'test'}));
    globalThis.fetch=async()=>Response.json({id:'sess_test',user_id:'user_test',status:'revoked'});
    await assert.rejects(()=>verifyClerkSession('sess_test','user_test',{CLERK_SECRET_KEY:'test'}));
  } finally {globalThis.fetch=old;}
});
