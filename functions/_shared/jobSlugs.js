import { sqlQuery } from './databaseClient.js';
import { CATEGORY_LANDINGS, slugify } from './seoCatalog.js';

export function chooseJobSlug(base, advert, taken) {
  const available = s => !taken.has(s) && !Object.hasOwn(CATEGORY_LANDINGS,s) &&
    !['state','branch','qualification','constructor','prototype'].includes(s);
  if (available(base)) return base;
  const ref = slugify(advert, 20);
  const variant = ref ? base + '-advt-' + ref : base;
  if (ref && available(variant)) return variant;
  for (let n=2; ; n++) {
    const candidate = variant + '-post-' + n;
    if (available(candidate)) return candidate;
  }
}

// Never reuse a previous address, even when its job is no longer published.
export async function availableJobSlug(env, id, requested, advert='', keepExisting=false) {
  const base = slugify(requested,110) || 'recruitment';
  const prefix = base.slice(0,65).replace(/-+$/,'');
  const {rows} = await sqlQuery(env,
    `SELECT job_id, slug FROM job_posts WHERE job_id=$1 OR slug LIKE $2
     UNION ALL SELECT NULL AS job_id, substring(source_path FROM 7) AS slug
     FROM url_redirects WHERE source_path LIKE $3`, [id,prefix+'%','/jobs/'+prefix+'%']);
  const current = rows.find(row=>row.job_id===id)?.slug;
  if (current && (keepExisting || current===base)) return current;
  const taken = new Set(rows.map(row=>row.slug));
  if (base.length>82 && !taken.has(base)) return base;
  return chooseJobSlug(slugify(base,82),advert,taken);
}

// Preserve an existing update path when a collector revisits the same source.
export async function availableUpdateSlug(env,id,base) {
  const {rows}=await sqlQuery(env,'SELECT slug,update_id FROM job_updates WHERE update_id=$1 OR slug LIKE $2',[id,base+'%']);
  const current=rows.find(row=>row.update_id===id)?.slug;
  if(current) return current;
  const taken=new Set(rows.map(row=>row.slug));
  if(!taken.has(base)) return base;
  for(let i=2; ;i++) if(!taken.has(base+'-'+i)) return base+'-'+i;
}
