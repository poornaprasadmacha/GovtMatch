import { generateSitemapIndex } from './_shared/sitemaps.js';

export async function onRequestGet({ env }) {
  return generateSitemapIndex(env);
}
