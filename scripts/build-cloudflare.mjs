import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const local = path.resolve('.local');
mkdirSync(path.join(local,'wrangler-logs'),{recursive:true});
const cli = path.resolve('node_modules/wrangler/bin/wrangler.js');
const env = { ...process.env, WRANGLER_LOG_PATH:path.join(local,'wrangler-logs'), WRANGLER_SEND_METRICS:'false', WRANGLER_HIDE_BANNER:'true' };
const steps = process.argv[2]==='worker'
  ? [['deploy','--dry-run','--config','workers/notification-scheduler/wrangler.toml','--outdir','.local/worker-build']]
  : [['pages','functions','build','functions','--outdir','.local/pages-build','--compatibility-date','2026-01-01','--compatibility-flag','nodejs_compat','--minify']];
for (const args of steps) {
  const result=spawnSync(process.execPath,[cli,...args],{env,stdio:'inherit'});
  if (result.error) throw result.error;
  if (result.status!==0) process.exit(result.status || 1);
}
