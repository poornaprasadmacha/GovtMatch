import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const browser=[process.env.BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(x=>x && existsSync(x));
if (!browser) throw new Error('Set BROWSER_PATH to a Chrome or Edge executable.');
const local=path.resolve('.local'), publicRoot=path.resolve('public');
mkdirSync(local,{recursive:true});
const profile=mkdtempSync(path.join(local,'notification-browser-'));
const state={preferences:{push_enabled:false,email_enabled:false,all_notifications:false,categories_json:'[]',departments_json:'[]',scopes_json:'[]'},
  profile_preferences:{},push_available:true};
const admin={settings:{paused:true,digest_hour:7,digest_minute:0,max_attempts:5,mailrelay_cycle_day:1,mailrelay_review_mode:true,enabled_categories_json:'[]'},
  counts:{subscribers:0,email_subscribers:0,active_devices:0},delivery_counts:[],usage:[],storage:{bytes:0,files:0},
  limits:{sendpulse_hour:50,sendpulse_day:400,sendpulse_month:12000,mailrelay_month:80000,mailrelay_unique:20000,r2_gib:10,r2_class_a:1000000,r2_class_b:10000000},
  max_limits:{sendpulse_hour:50,sendpulse_day:400,sendpulse_month:12000,mailrelay_month:80000,mailrelay_unique:20000,r2_gib:10,r2_class_a:1000000,r2_class_b:10000000},
  mailrelay_reserved:0,mailrelay_unique:0,review:[{digest_id:'d1',user_id:'test',window_end:'2026-01-04T01:30:00Z'}],next_digest:'2026-01-04T01:30:00Z'};
const actions=[];
const fixture='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/css/app.min.css"></head><body><main style="max-width:1000px;margin:auto;padding:16px"><div id="prefs"></div><div id="admin"></div></main><script type="module">'+
  'window.permissionRequests=0;Object.defineProperty(window,"Notification",{configurable:true,value:class {static permission="denied";static requestPermission(){window.permissionRequests++;return Promise.resolve("denied")}}});'+
  'const p=await import("/assets/js/notification-preferences.js");const a=await import("/assets/js/notification-admin.js");'+
  'window.ready=await p.mountNotificationPreferences(document.querySelector("#prefs"),{masters:{recruitment_categories:["SSC"],locations:[{name:"Karnataka"}]}}) && await a.mountNotificationAdmin(document.querySelector("#admin"));'+
  '</script></body></html>';
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const json=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
  if (url.pathname==='/fixture') {res.writeHead(200,{'Content-Type':'text/html'});res.end(fixture);return;}
  if (url.pathname==='/api/auth/session') return json({data:{}});
  if (url.pathname.startsWith('/api/')) {
    let body='';for await (const chunk of req) body+=chunk;
    const data=body?JSON.parse(body):{};
    if (url.pathname==='/api/user/notification-preferences') {
      if (req.method==='PUT') {actions.push(data);return json({data});}
      return json({data:state});
    }
    if (url.pathname==='/api/admin/notification-system') {
      if (req.method==='POST') {
        actions.push(data);
        if (data.action==='PREVIEW') return json({data:{html:'<p>Preview</p>'}});
        if (data.action==='SUPPRESS') return json({data:{suppressed:1}});
        return json({data:{}});
      }
      return json({data:url.searchParams.has('history')?[]:admin});
    }
    return json({},404);
  }
  const file=path.resolve(publicRoot,'.'+decodeURIComponent(url.pathname));
  if (!file.startsWith(publicRoot+path.sep) || !existsSync(file)) {res.writeHead(404);res.end();return;}
  const ext=path.extname(file);
  res.writeHead(200,{'Content-Type':{'.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'}[ext] || 'application/octet-stream'});
  res.end(readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--disable-background-networking','--disable-extensions','--no-proxy-server','--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0','--user-data-dir='+profile,origin+'/fixture'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
let socket;
try {
  const endpoint=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Browser startup timed out.')),15000);
    child.on('error',reject);child.on('exit',code=>reject(new Error('Browser exited '+code)));
    child.stderr.on('data',chunk=>{const m=chunk.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);if (m) {clearTimeout(timer);resolve(m[1]);}});
  });
  const debug=endpoint.replace(/^ws:/,'http:').split('/devtools/')[0];
  let target;
  for (let i=0;i<150 && !target;i++) {
    target=(await (await fetch(debug+'/json/list')).json()).find(p=>p.type==='page' && p.url===origin+'/fixture');
    if (!target) await new Promise(r=>setTimeout(r,100));
  }
  if (!target) throw new Error('Fixture page did not open.');
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;const pending=new Map(), errors=[];
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const n=++id,t=setTimeout(()=>{pending.delete(n);reject(new Error('Timed out '+method));},15000);
    pending.set(n,{resolve:v=>{clearTimeout(t);resolve(v);},reject:e=>{clearTimeout(t);reject(e);}});
    socket.send(JSON.stringify({id:n,method,params}));
  });
  socket.onmessage=({data})=>{
    const msg=JSON.parse(data);
    if (msg.id) {const p=pending.get(msg.id);if (!p) return;pending.delete(msg.id);msg.error?p.reject(new Error(msg.error.message)):p.resolve(msg.result);}
    if (msg.method==='Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
  };
  const evaluate=async expression=>{
    const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const until=async expression=>{
    for (let i=0;i<100;i++) {try {if (await evaluate(expression)) return;} catch {} await new Promise(r=>setTimeout(r,100));}
    throw new Error('Timed out waiting for '+expression);
  };
  await send('Runtime.enable');await send('Network.enable');
  await send('Network.setBlockedURLs',{urls:['https://*']});
  await until('window.ready===true');
  for (const width of [320,390,1440]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<500});
    assert.equal(await evaluate('document.documentElement.scrollWidth<=window.innerWidth'),true,'overflow '+width);
    assert.equal(await evaluate('window.permissionRequests'),0);
    assert.equal(await evaluate('!!document.querySelector("#notification-preferences-form") && !!document.querySelector("#na-settings")'),true);
  }
  await evaluate('document.querySelector("[name=np-type][value=NEW_JOB]").checked=true;document.querySelector("#np-email").checked=true;document.querySelector("#notification-preferences-form").requestSubmit();true');
  await new Promise(r=>setTimeout(r,300));
  assert.ok(actions.some(x=>x.email && x.categories.includes('NEW_JOB')));
  await evaluate('document.querySelector("#np-device").click();true');
  await new Promise(r=>setTimeout(r,200));
  assert.equal(await evaluate('window.permissionRequests'),0);
  await evaluate('document.querySelector("[data-preview]").click();true');
  await until('!!document.querySelector("dialog[open]")');
  await evaluate('document.querySelector("dialog button").click();document.querySelector("#na-suppressions").value="test@example.invalid";document.querySelector("#na-suppress").click();true');
  await new Promise(r=>setTimeout(r,300));
  assert.ok(actions.some(x=>x.action==='SUPPRESS' && x.emails[0]==='test@example.invalid'));
  assert.deepEqual(errors,[]);
  console.log('Notification UI passed at 320, 390 and 1440 px with mocked APIs and denied permission.');
  await send('Browser.close').catch(()=>{});
} finally {
  socket?.close();if (child.exitCode===null) child.kill();
  server.closeAllConnections();server.close();
  const target=path.resolve(profile);
  if (target.startsWith(local+path.sep+'notification-browser-')) {
    try {rmSync(target,{recursive:true,force:true,maxRetries:5,retryDelay:200});} catch {}
  }
}
