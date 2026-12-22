// Dry run by default. Apply only to addresses whose suffix matches the stored job ID.
import { randomUUID } from 'node:crypto';
import { loadCollectorEnv, redactDbError } from './job-collector/neon-upload.mjs';
import { sqlTransaction } from '../functions/_shared/databaseClient.js';
import { chooseJobSlug } from '../functions/_shared/jobSlugs.js';
import { slugify } from '../functions/_shared/seoCatalog.js';

const apply = process.argv.includes('--apply');
const env = loadCollectorEnv();
try {
  const changes = await sqlTransaction(env, async client => {
    const {rows} = await client.query(`SELECT j.job_id,j.slug,n.advertisement_number
      FROM job_posts j LEFT JOIN notifications n ON j.notification_id=n.notification_id
      WHERE j.slug<>'' ORDER BY j.created_at,j.job_id`);
    const redirects = await client.query("SELECT source_path FROM url_redirects WHERE source_path LIKE '/jobs/%'");
    const aliases = new Set(redirects.rows.map(r=>r.source_path.slice(6)));
    const taken = new Set([...aliases,...rows.map(r=>r.slug)]);
    const plan = [];
    for (const row of rows) {
      const {slug,job_id:id}=row;
      const hash=id.toLowerCase().replace(/^job_(col|imp)_/,'');
      if (!/^[a-f0-9]{16,}$/.test(hash) || !/^JOB_(COL|IMP)_/.test(id)) continue;
      const suffix=id.startsWith('JOB_IMP_') ? hash.slice(0,12) : hash.slice(-8);
      if (!slug.endsWith('-'+suffix)) continue;
      if (aliases.has(slug)) throw Error('Existing redirect overlaps a job URL');
      const stem=slug.slice(0,-suffix.length-1).replace(new RegExp('-'+hash.slice(-6)+'$'),'');
      const base=slugify(stem,77);
      if (!base) throw Error('Missing readable URL');
      const next=chooseJobSlug(base,row.advertisement_number,taken);
      taken.add(next);
      plan.push({id,slug,next,redirect:randomUUID()});
    }
    if (!apply || !plan.length) return plan;
    const params=[JSON.stringify(plan),new Date().toISOString()];
    const result=await client.query(`WITH plan AS (
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS p(id text,slug text,next text,redirect text)
    ), changed AS (
      UPDATE job_posts j SET slug=p.next FROM plan p WHERE j.job_id=p.id AND j.slug=p.slug RETURNING j.job_id
    )
    INSERT INTO url_redirects (redirect_id,source_path,target_path,status_code,reason,created_at,updated_at)
    SELECT p.redirect,'/jobs/'||p.slug,'/jobs/'||p.next,301,'CLEAN_JOB_URL',$2,$2
    FROM plan p JOIN changed c ON c.job_id=p.id RETURNING source_path`,params);
    if (result.rows.length!==plan.length) throw Error('Concurrent update. Retry after review.');
    return plan;
  });
  console.log(apply?'Migrated':'Proposed',changes.length,'URLs');
  for (const {slug,next} of changes) console.log(slug,'->',next);
} catch(error) {
  console.error(redactDbError(error));
  process.exitCode=1;
}
