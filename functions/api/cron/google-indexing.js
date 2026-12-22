import { timingSafeEqual } from '../../_shared/security.js';
import { privateJson } from '../../_shared/notificationApi.js';
import { isGoogleIndexingConfigured, runGoogleIndexing } from '../../_shared/indexingApi.js';
import { getCanonicalBase } from '../../_shared/seoCatalog.js';

export async function onRequestPost({request,env}) {
  const expected=String(env.CRON_SECRET||'');
  const auth=request.headers.get('Authorization')||'';
  if(expected.length<32 || !auth.startsWith('Bearer ') || !timingSafeEqual(auth.slice(7),expected))
    return privateJson({error:'UNAUTHORIZED'},401);
  if(env.GOOGLE_INDEXING_AUTO !== 'true' || !isGoogleIndexingConfigured(env)) return privateJson({data:{configured:false}});
  if(new URL(request.url).origin!==getCanonicalBase(env)) return privateJson({error:'WRONG_HOST'},403);
  try { return privateJson({data:await runGoogleIndexing(env)}); }
  catch { return privateJson({error:'GOOGLE_INDEXING_UNAVAILABLE'},503); }
}
