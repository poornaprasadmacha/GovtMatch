import test from 'node:test';
import assert from 'node:assert/strict';
import { currentPage, makeSnapshot, revisionOf, saveSnapshot, withdrawSnapshot } from '../functions/_shared/staticHtml.js';
import { onRequestGet } from '../functions/updates/[slug].js';
import { createMockNeonServer } from './helpers/mockNeonServer.js';
import { installMockNeonTransport } from './helpers/mockNeonTransport.js';
import { generateSubSitemap } from '../functions/_shared/sitemaps.js';
import { onRequest } from '../functions/_middleware.js';

test.after(installMockNeonTransport());
function store() {
  const entries=new Map();
  return {get:async key=>JSON.parse(entries.get(key)||'null'),put:async (key,data)=>entries.set(key,data)};
}
const offline=async()=>{throw Object.assign(Error('offline'),{status:503});};
test('only a matching published revision uses a static copy, with bounded outage fallback',async()=>{
  const env={PUBLIC_HTML:store()};
  const path='/jobs/example';
  const row={job_id:'job',updated_at:'1',updates_count:0};
  const page=makeSnapshot(env,path,revisionOf(row),'<h1>Notice</h1>',false);
  await saveSnapshot(env,page);
  const {response}=await currentPage(env,path,async()=>row);
  assert.equal(response.headers.get('X-GovtMatch-Page'),'static');
  assert.equal(response.headers.get('X-Robots-Tag'),'noindex, follow');
  assert.equal((await currentPage(env,path,offline)).response.status,200);
  assert.equal((await currentPage(env,path,async()=>({...row,updated_at:'2'}))).response,undefined);
  assert.equal((await currentPage(env,path,async()=>null)).missing,true);
  await assert.rejects(currentPage(env,path,offline));
  assert.deepEqual(await currentPage(env,'/profile',offline),{});
});
test('build HTML is private to routing and expires at the IST cut-off',async()=>{
  const path='/jobs/role';
  const env={PUBLIC_HTML:store()};
  const row={job_id:'job'};
  const {html,...meta}=makeSnapshot(env,path,revisionOf(row),'<h1>Role</h1>',true);
  env.ASSETS={fetch:async()=>new Response('<!--gm '+encodeURIComponent(JSON.stringify(meta))+'-->\n'+html)};
  assert.equal(await (await currentPage(env,path,offline)).response.text(),html);
  await withdrawSnapshot(env,path);
  await assert.rejects(currentPage(env,path,offline));
  const blocked=await onRequest({request:new Request('https://example.org/_snapshots/jobs/role/')});
  assert.equal(blocked.status,404);
  const job={application_end_date:'2027-02-01',application_end_time:'17:00'};
  const exp=makeSnapshot(env,path,'','',true,job,Date.parse('2027-02-01T10:00:00Z'));
  assert.equal(exp.expires,Date.parse('2027-02-01T11:30:00Z'));
});
test('update types serve canonical HTML, safe official links, redirects and matching sitemaps',async t=>{
  const updates=['Admit Card','Answer Key','Result','Corrigendum','Exam Date'].map((name,i)=>({
    update_id:'UPD_'+i,slug:'exam-'+i,update_title:'Sample '+name,update_type:name,
    official_url:i?'https://example.org/notice':'javascript:alert(1)',published_at:'2026-12-20T08:00:00Z',
    indexable:i!==4,created_by:'editor@example.org'
  }));
  const {server}=createMockNeonServer({updates});
  await new Promise(resolve=>server.listen(0,resolve));
  t.after(()=>server.close());
  const env={DATABASE_URL:'postgres://test:pass@127.0.0.1:'+server.address().port+'/test',PUBLIC_HTML:store()};
  const get=slug=>onRequestGet({env,params:{slug},request:new Request('https://govtmatch.ceeras.in/updates/'+slug)});
  for(const item of updates) {
    const res=await get(item.slug);
    assert.equal(res.status,200);
    const html=await res.text();
    assert.ok(html.includes('rel="canonical" href="https://govtmatch.ceeras.in/updates/'+item.slug+'"'));
    assert.ok(html.includes(item.update_title));
    assert.doesNotMatch(html,/editor@example.org|javascript:alert/);
    assert.equal((await get(item.slug)).headers.get('X-GovtMatch-Page'),'static');
  }
  assert.equal((await get('upd_1')).status,301);
  assert.equal((await get('missing')).status,404);
  const xml=await (await generateSubSitemap('updates',env)).text();
  assert.match(xml,/updates\/exam-1/);
  assert.doesNotMatch(xml,/updates\/exam-4/);
});
