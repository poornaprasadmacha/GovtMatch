import fs from 'node:fs';
import path from 'node:path';

const CONTENT_DIR = path.resolve('content/jobs');
const PUBLIC_JOBS_DIR = path.resolve('public/jobs');
const MANIFEST_PATH = path.resolve('public/meta/expiry-manifest.json');

const STATUTORY_NON_FRESHER_RE = /\b(retired|superannuated|pensioner|deputation|absorption|ldce|gdce|departmental|in-service|lateral\s+entry|minimum\s+\d+\s+years?\s+experience|post[- ]qualification\s+experience)\b/i;

export function lintCanonicalJob(job) {
  const errors = [];
  if (!job?.job_id || !/^[a-z0-9-]+$/.test(job.job_id)) {
    errors.push('Invalid or missing job_id slug.');
  }
  if (!job?.post_title) errors.push('Missing post_title.');
  if (!job?.organization_name) errors.push('Missing organization_name.');
  if (!job?.apply_last_date || Number.isNaN(Date.parse(job.apply_last_date))) {
    errors.push('Missing or invalid apply_last_date.');
  }
  if (!Array.isArray(job?.posts) || job.posts.length === 0) {
    errors.push('At least one post in posts[] is required.');
  }
  const textBlob = `${job?.post_title || ''} ${job?.overview_text || ''} ${(job?.posts || []).map((p) => p.post_name).join(' ')}`;
  for (const post of job?.posts || []) {
    const expYrs = Number(post.experience_required_years ?? 0);
    const gate = String(post.eligibility_gate_type || (expYrs === 0 ? 'FRESHERS_ELIGIBLE' : 'EXPERIENCE_MANDATORY')).toUpperCase();
    if (gate === 'FRESHERS_ELIGIBLE' && STATUTORY_NON_FRESHER_RE.test(textBlob) && !job.linter_override_reason) {
      errors.push(`Post "${post.post_name}" is marked FRESHERS_ELIGIBLE despite non-fresher statutory keywords.`);
    }
  }
  return errors;
}

export function buildExpiryManifest(jobs) {
  const manifest = {};
  for (const job of jobs) {
    const closesAtMs = Date.parse(job.apply_last_date);
    manifest[`/jobs/${job.job_id}`] = {
      slug: job.job_id,
      db_job_id: job.db_job_id || '',
      title: job.post_title,
      org: job.organization_short || job.organization_name,
      apply_last_date: job.apply_last_date,
      closes_at_utc_ms: Number.isFinite(closesAtMs) ? closesAtMs : null,
      status: job.status || 'Open',
    };
  }
  return manifest;
}

export function runBuildJobs() {
  if (!fs.existsSync(CONTENT_DIR)) {
    fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
    fs.writeFileSync(MANIFEST_PATH, '{}\n');
    console.log('Built expiry-manifest.json (0 content/jobs/*.json files)');
    return { count: 0, manifest: {} };
  }

  const files = fs.readdirSync(CONTENT_DIR).filter((f) => f.endsWith('.json')).sort();
  const jobs = [];
  for (const file of files) {
    const raw = fs.readFileSync(path.join(CONTENT_DIR, file), 'utf8');
    const job = JSON.parse(raw);
    const errors = lintCanonicalJob(job);
    if (errors.length) {
      throw new Error(`Canonical job lint failed in ${file}: ${errors.join(' ')}`);
    }
    const htmlPath = path.join(PUBLIC_JOBS_DIR, job.job_id, 'index.html');
    if (!fs.existsSync(htmlPath)) {
      throw new Error(`Missing static HTML for ${job.job_id} at ${htmlPath}`);
    }
    jobs.push(job);
  }

  const manifest = buildExpiryManifest(jobs);
  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Validated ${jobs.length} canonical job(s) and wrote public/meta/expiry-manifest.json`);
  return { count: jobs.length, manifest };
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('build-jobs.mjs')) {
  runBuildJobs();
}
