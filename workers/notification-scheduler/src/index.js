// Pages Functions have no cron trigger. This Worker invokes the protected Pages endpoint.
export async function runScheduled(env, fetcher=fetch) {
  let origin;
  try {
    const u=new URL(env.GOVTMATCH_URL);
    if (u.protocol!=='https:' || u.username || u.password || u.pathname!=='/' || u.search || u.hash) throw new Error();
    origin=u.origin;
  } catch { throw new Error('Configure a public HTTPS GovtMatch origin.'); }
  if (String(env.CRON_SECRET || '').length<32) throw new Error('Configure CRON_SECRET.');
  const results=[], started=Date.now();
  /** @type {[string,string,number][]} */
  const phases=[['deliver','attempted',4],['discover','discovered',3],['fanout','fanout',4],
    ['digest','digests',3],['deliver','attempted',4],['cleanup','cleaned',1]];
  let failed=false, pausedIdle=false;
  // Each phase has its own Pages invocation and a bounded share of the budget.
  for (const [phase,key,limit] of phases) {
    if (pausedIdle && phase!=='cleanup') continue;
    for (let i=0;i<limit && results.length<20 && Date.now()-started<90000;i++) {
      const response=await fetcher(origin+'/api/cron/notifications?phase='+phase,{
        method:'POST',headers:{Authorization:'Bearer '+env.CRON_SECRET},redirect:'manual',
        signal:AbortSignal.timeout(60000)
      });
      if (!response.ok) throw new Error('Notification endpoint returned '+response.status);
      const data=(await response.json()).data || {};
      results.push(data);
      if (data.errors?.length) {failed=true;break;}
      if (phase==='deliver' && data.paused && !data.attempted) {
        // Avoid repeated database work while paused. Keep hourly file cleanup.
        if (new Date().getUTCMinutes()>=5) return results;
        pausedIdle=true;break;
      }
      if (!data[key]) break;
    }
  }
  if (failed) throw new Error('One or more notification phases failed.');
  return results;
}
// Search discovery must run even if candidate alerts are paused.
export const scheduleIndexNow=(env,fetcher=fetch)=>scheduleSearch(env,'indexnow',fetcher);
export const scheduleGoogle=(env,fetcher=fetch)=>scheduleSearch(env,'google-indexing',fetcher);
export const scheduleAutomation = async (env, fetcher = fetch) => {
  // Split discovery and extraction into dedicated Pages invocations so each gets its own 50-subrequest budget.
  await scheduleSearch(env, 'automation?phase=discover', fetcher);
  await scheduleSearch(env, 'automation?phase=extract', fetcher);
  if (new Date().getUTCMinutes() < 5) {
    await scheduleSearch(env, 'automation?phase=audit', fetcher).catch(() => {});
  }
};
async function scheduleSearch(env,provider,fetcher) {
  const base=new URL(env.GOVTMATCH_URL);
  if(base.protocol!=='https:' || base.username || base.password || base.pathname!=='/' || base.search ||
     base.hash || String(env.CRON_SECRET||'').length<32) throw new Error('Invalid scheduler settings');
  const response=await fetcher(base.origin+'/api/cron/'+provider,{
    method:'POST',headers:{Authorization:'Bearer '+env.CRON_SECRET},redirect:'manual',signal:AbortSignal.timeout(30000)
  });
  const payload=await response.json().catch(()=>({}));
  if(!response.ok || payload.data?.failed) throw new Error(provider+' submission failed');
}
export default {
  async scheduled(_event,env,ctx) {
    ctx.waitUntil(scheduleAutomation(env).catch(()=>{ console.error('GovtMatch automation pipeline tick failed.'); }));
    ctx.waitUntil(scheduleGoogle(env).catch(()=>{ console.error('GovtMatch Google indexing tick failed.'); }));
    ctx.waitUntil(scheduleIndexNow(env).catch(()=>{ console.error('GovtMatch IndexNow tick failed.'); }));
    ctx.waitUntil(runScheduled(env).catch(()=>{ console.error('GovtMatch notification scheduler failed.'); }));
  },
  async queue(batch, env) {
    // Optional Cloudflare Queue batch consumer forwards extraction work to the protected endpoint.
    const base=new URL(env.GOVTMATCH_URL);
    if(String(env.CRON_SECRET||'').length<32) return;
    await fetch(base.origin+'/api/cron/automation?phase=extract',{
      method:'POST',headers:{Authorization:'Bearer '+env.CRON_SECRET,'Content-Type':'application/json'},
      body:JSON.stringify({items:(batch?.messages||[]).length}),redirect:'manual',signal:AbortSignal.timeout(30000)
    }).catch(()=>{});
  },
  async fetch() { return new Response('Not found',{status:404}); }
};
