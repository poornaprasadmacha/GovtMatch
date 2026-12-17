import { isIndexNowConfigured } from './_shared/indexingApi.js';

export async function onRequestGet({ env }) {
  if (!isIndexNowConfigured(env)) {
    return new Response('IndexNow key not configured.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  return new Response(String(env.INDEXNOW_KEY).trim(), {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}
