import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { sqlOne, sqlQuery } from '../../../_shared/databaseClient.js';
import { safeFetchPublicResource } from '../../../_shared/automation/security.js';
import { extractListingEntries, crawlSingleSource } from '../../../_shared/automation/lifecycleMonitor.js';
import {
  seedDefaultSources,
  listRecruitmentSources,
  upsertRecruitmentSource,
  recordSourceRunAndRelease,
  listSourceRuns,
} from '../../../_shared/automation/sourceRegistry.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(request.url);
  const existingCount = await sqlOne(env, 'SELECT COUNT(*)::int AS cnt FROM recruitment_sources');
  if (!Number(existingCount?.cnt || 0)) {
    await seedDefaultSources(env);
  }

  const [sources, runs] = await Promise.all([
    listRecruitmentSources(env, {
      scope: url.searchParams.get('scope') || '',
      priority: url.searchParams.get('priority') || '',
    }),
    listSourceRuns(env, url.searchParams.get('source_id') || '', 40),
  ]);
  return jsonResponse({ data: { sources, runs } });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();

  if (body.action === 'seed') {
    const count = await seedDefaultSources(env);
    return jsonResponse({ data: { seeded: count }, message: `Seeded ${count} official recruitment sources.` });
  }

  if (body.action === 'toggleActive') {
    const sourceId = String(body.source_id || '');
    const row = await sqlOne(
      env,
      'UPDATE recruitment_sources SET active = NOT active, updated_at = now() WHERE source_id = $1 RETURNING *',
      [sourceId]
    );
    if (!row) return jsonResponse({ error: 'NOT_FOUND', message: 'Source not found.' }, 404);
    return jsonResponse({ data: row, message: `Source ${row.active ? 'enabled' : 'disabled'}.` });
  }

  if (body.action === 'testUrl') {
    const target = String(body.url || '').trim();
    const res = await safeFetchPublicResource(target, {
      includeDiscoveryBoards: Boolean(body.allow_discovery),
      maxBytes: 2 * 1024 * 1024,
      timeoutMs: 12000,
    });
    const html = new TextDecoder().decode(res.bytes);
    const entries = extractListingEntries(html, res.url, { source_kind: body.allow_discovery ? 'discovery' : 'official' }, 15);
    return jsonResponse({
      data: { url: res.url, status: res.status, links_found: entries.length, sample_entries: entries.slice(0, 8) },
      message: `URL reachable (HTTP ${res.status}); discovered ${entries.length} candidate notice links.`,
    });
  }

  if (body.action === 'scanNow') {
    const source = await sqlOne(env, 'SELECT * FROM recruitment_sources WHERE source_id = $1 LIMIT 1', [String(body.source_id || '')]);
    if (!source) return jsonResponse({ error: 'NOT_FOUND', message: 'Source not found.' }, 404);
    const outcome = await crawlSingleSource(env, source, { triggerType: 'ADMIN' });
    const runId = await recordSourceRunAndRelease(env, source, outcome);
    return jsonResponse({ data: { run_id: runId, ...outcome }, message: `Scan complete: ${outcome.new_documents} new, ${outcome.changed_documents} changed.` });
  }

  const saved = await upsertRecruitmentSource(env, body);
  await sqlQuery(env, "INSERT INTO audit_logs (audit_id, actor_user_id, actor_role, action_type, target_type, target_id, metadata_json, created_at) VALUES ($1,$2,$3,'UPSERT_SOURCE','SOURCE',$4,$5,$6)", [
    'AUD_' + crypto.randomUUID().replace(/-/g, '').slice(0, 14),
    auth.actor.email || auth.actor.user_id,
    auth.actor.admin_role,
    saved.source_id,
    JSON.stringify({ url: saved.recruitment_page_url, priority: saved.priority }),
    new Date().toISOString(),
  ]).catch(() => {});

  return jsonResponse({ data: saved, message: 'Recruitment source saved.' }, 201);
}

export async function onRequestPut({ request, env }) {
  const auth = await requireAuth(request, env, { requireAdmin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const body = await request.json();
  const saved = await upsertRecruitmentSource(env, body);
  return jsonResponse({ data: saved, message: 'Recruitment source updated.' });
}
