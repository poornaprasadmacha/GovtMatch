import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAppServer } from '../scripts/dev-server.mjs';
import { ANSWER_KEY_EXAMS, calculatorPath, findCalculator, formatPenalty, isCompatibleCalculator, matchCalculator } from '../public/assets/js/answer-key-catalog.js';
import { isDigiAlmSheetUrl } from '../public/assets/js/response-sheet-providers.js';
import { onRequestPost as previewSheet } from '../functions/api/exam-analysis/sheet-preview.js';
import { handleAnswerKeyPage } from '../functions/_shared/answerKeyPages.js';

test('static pages reference the versioned site stylesheet and bootstrap', async () => {
  for (const path of ['../public/index.html', '../public/about.html', '../public/privacy.html']) {
    const html = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.match(html, /href="\/assets\/css\/app\.min\.css\?v=[a-z0-9]+"/, path);
    assert.match(html, /src="\/assets\/js\/boot\.js\?v=[a-z0-9]+"/, path);
  }
});

test('catalog matches exam, year and stage without confusing graduate and undergraduate', () => {
  assert.equal(matchCalculator({ exam_name: 'SSC CGL 2026 Tier 1' })?.path, 'ssc/cgl/tier-1');
  assert.equal(matchCalculator({ exam_name: 'SSC CGL 2026 Tier 2 Paper 1' })?.path, 'ssc/cgl/tier-2');
  assert.equal(matchCalculator({ exam_name: 'RRB NTPC Undergraduate 2024 CBT 1' })?.path, 'rrb/ntpc/undergraduate/cbt-1');
  assert.equal(matchCalculator({ exam_name: 'RRB NTPC Graduate 2024 CBT 2' })?.path, 'rrb/ntpc/graduate/cbt-2');
  assert.equal(matchCalculator({ exam_name: 'CIL MT 2026' })?.path, 'cil/management-trainee');
  assert.equal(matchCalculator({ exam_name: 'SSC CGL 2025 Tier 1' }), null);
  assert.equal(matchCalculator({ exam_name: 'SSC CGL Tier 1' }), null);
  assert.equal(formatPenalty(1 / 3), '1/3');
  assert.equal(isCompatibleCalculator(ANSWER_KEY_EXAMS[0], { exam_name: 'SSC CHSL 2026 Tier 1' }), false);
  assert.equal(isCompatibleCalculator(ANSWER_KEY_EXAMS[0], { exam_name: 'SSC CGL 2026 Tier 2' }), false);
  assert.equal(isCompatibleCalculator(ANSWER_KEY_EXAMS[4], { exam_name: 'RRB NTPC Undergraduate 2024 CBT 1' }), false);
  assert.equal(isCompatibleCalculator(ANSWER_KEY_EXAMS[4], { exam_name: 'RRB NTPC Graduate 2025 CBT 1' }), true);
  assert.equal(isCompatibleCalculator(ANSWER_KEY_EXAMS[4], { exam_name: 'RRB NTPC Graduate CEN 06/2024 CBT 1' }), false);
  assert.equal(new Set(ANSWER_KEY_EXAMS.map(calculatorPath)).size, ANSWER_KEY_EXAMS.length);
  for (const exam of ANSWER_KEY_EXAMS) {
    assert.equal(findCalculator(exam.path), exam);
    assert.equal(new URL(exam.source).protocol, 'https:');
  }
});

test('only exact approved DigiAlm hosts and response paths are accepted', () => {
  const path = '//per/g01/pub/123/touchstone/AssessmentQPHTMLMode1/test.html';
  for (const host of ['cdn.digialm.com', 'ssc.digialm.com', 'rrb.digialm.com']) {
    assert.equal(isDigiAlmSheetUrl(new URL('https://' + host + path)), true);
  }
  for (const url of ['http://cdn.digialm.com' + path, 'https://cdn.digialm.com.evil.test' + path,
    'https://user@cdn.digialm.com' + path, 'https://rrb.digialm.com/EForms/configuredHtml/login.html']) {
    assert.equal(isDigiAlmSheetUrl(new URL(url)), false);
  }
});

test('calculator pages, metadata, schema, redirects and sitemaps work without a database', async (t) => {
  const server = createAppServer({ DATABASE_URL: '', APP_URL: 'https://govtmatch.ceeras.in' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const local = 'http://127.0.0.1:' + server.address().port;
  const paths = ['/answer-key-calculator', ...ANSWER_KEY_EXAMS.map(calculatorPath)];
  const titles = new Set();
  const descriptions = new Set();
  for (const path of paths) {
    const response = await fetch(local + path, { redirect: 'manual' });
    assert.equal(response.status, 200, path);
    const html = await response.text();
    const title = html.match(/<title>(.*?)<\/title>/)?.[1];
    const description = html.match(/<meta name="description" content="([^"]+)">/)?.[1];
    assert.ok(title && description, path);
    titles.add(title);
    descriptions.add(description);
    assert.ok(html.includes('<link rel="canonical" href="https://govtmatch.ceeras.in' + path + '">'), path);
    assert.ok(html.includes('name="robots" content="index, follow"'), path);
    assert.ok(html.includes('property="og:image"'), path);
    assert.ok(html.includes('name="twitter:image"'), path);
    assert.equal((html.match(/<h1>/g) || []).length, 1, path);
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
    for (const type of ['Organization', 'WebPage', 'WebApplication', 'BreadcrumbList']) {
      assert.ok(schemas.some((schema) => schema['@type'] === type), path + ' ' + type);
    }
    const form = html.match(/<form id="cbt-form"[\s\S]*?<\/form>/)?.[0];
    assert.ok(form);
    assert.equal((form.match(/<input\b|<select\b/g) || []).length, 2);
    assert.equal((form.match(/\brequired\b/g) || []).length, 1);
  }
  assert.equal(titles.size, paths.length);
  assert.equal(descriptions.size, paths.length);
  for (const url of ['/answer-key-calculator/', '/answer-key-calculator?sheet=private', '/marks-calculator/']) {
    const response = await fetch(local + url, { redirect: 'manual' });
    assert.equal(response.status, 301, url);
    assert.equal(response.headers.get('location'), '/answer-key-calculator');
  }
  const missing = await fetch(local + '/answer-key-calculator/unsupported');
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /noindex/);
  const alias = handleAnswerKeyPage({ request: new Request('https://preview.pages.dev/answer-key-calculator/ssc/cgl/tier-1'), env: {} });
  assert.equal(alias.status, 301);
  assert.equal(alias.headers.get('location'), 'https://govtmatch.ceeras.in/answer-key-calculator/ssc/cgl/tier-1');
  const head = await fetch(local + '/answer-key-calculator', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const index = await (await fetch(local + '/sitemap.xml')).text();
  assert.match(index, /sitemap-answer-keys.xml/);
  assert.doesNotMatch(index, /sitemap-exams.xml/);
  const sitemap = await (await fetch(local + '/sitemap-answer-keys.xml')).text();
  for (const exam of ANSWER_KEY_EXAMS) assert.ok(sitemap.includes('https://govtmatch.ceeras.in' + calculatorPath(exam)));
  const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.match(robots, /Sitemap: https:\/\/govtmatch\.ceeras\.in\/sitemap\.xml/);
  assert.match(robots, /Disallow: \/api\//);
  for (const path of ['/jobs', '/updates', '/organisations/ssc', '/organisations/rrb', '/organisations/coal-india', '/about', '/privacy', '/terms', '/refund', '/help', '/contact', '/disclaimer', '/pricing', '/login', '/admin/login']) {
    const response = await fetch(local + path, { redirect: 'manual' });
    assert.ok(response.status === 200 || response.status === 301, path + ' ' + response.status);
  }
});

test('preview rejects non-allowlisted URLs and unsafe redirects without a database', async () => {
  const request = (url) => new Request('https://govtmatch.ceeras.in/api/exam-analysis/sheet-preview', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ response_sheet_url: url }),
  });
  const bad = await previewSheet({ request: request('https://127.0.0.1/per/g01/pub/123/'), env: {} });
  assert.equal(bad.status, 400);
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/private' } });
    };
    const result = await previewSheet({ request: request('https://cdn.digialm.com//per/g01/pub/123/touchstone/AssessmentQPHTMLMode1/test.html'), env: {} });
    assert.equal(result.status, 403);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
