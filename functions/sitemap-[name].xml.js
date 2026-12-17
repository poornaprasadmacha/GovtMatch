import { generateSubSitemap } from './_shared/sitemaps.js';

export async function onRequestGet({ env, params }) {
  const name = String(params.name || '').toLowerCase();
  const res = await generateSubSitemap(name, env);
  if (!res) {
    return new Response('Sitemap not found.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  return res;
}
