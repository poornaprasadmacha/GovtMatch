import { htmlResponse, escapeHtml } from '../_shared/ssr.js';
import { neonQuery } from '../_shared/neonClient.js';
import { getCanonicalBase } from '../_shared/seoCatalog.js';
import { ANSWER_KEY_EXAMS, calculatorPath } from '../../public/assets/js/answer-key-catalog.js';

function calculatorForm(exam) {
  return `<main id="main-content" class="cbt-calculator">
    <h1>${escapeHtml(exam.exam_name)} CBT Marks Calculator</h1>
    <section class="cbt-calculator__card">
      <form id="cbt-form" class="cbt-calculator__form">
        <div class="form-group"><label class="form-label" for="cbt-url">Response sheet link</label><input id="cbt-url" class="form-control" type="url" placeholder="Paste response sheet link" required></div>
        <div class="form-group"><label class="form-label" for="cbt-category">Category</label><select id="cbt-category" class="form-control"><option value="">Select category (optional)</option><option>UR</option><option>OBC-NCL</option><option>SC</option><option>ST</option><option>EWS</option><option>Other</option></select></div>
        <button id="cbt-submit" class="btn btn--primary btn--block" type="submit">Analyze</button><p id="cbt-status" class="cbt-calculator__status" role="status" aria-live="polite"></p>
      </form>
    </section>
    <section id="cbt-result" class="cbt-calculator__card" hidden><h2>Your score</h2><div id="cbt-metrics" class="cbt-calculator__metrics"></div></section>
  </main>`;
}

export async function onRequestGet({ request, env, params }) {
  const replacement = ANSWER_KEY_EXAMS.find((exam) => exam.path.replaceAll('/', '-') === params.slug);
  if (replacement) return new Response(null, { status: 301, headers: { Location: calculatorPath(replacement) } });
  let row;
  try {
    const result = await neonQuery(env,
      `SELECT e.exam_id,e.slug,e.exam_name,e.organisation_name,e.description,e.seo_title,e.meta_description,e.publication_status,
         i.exam_instance_id,i.recruitment_year,i.stage,i.expected_question_count,i.maximum_marks
       FROM exams e JOIN exam_instances i ON i.exam_id=e.exam_id
       WHERE e.slug=$1 AND e.publication_status='PUBLISHED' AND i.status='ACTIVE'
         AND EXISTS (SELECT 1 FROM exam_marking_schemes m WHERE m.exam_instance_id=i.exam_instance_id AND m.status='ACTIVE')
         AND EXISTS (SELECT 1 FROM exam_answer_key_versions k WHERE k.exam_instance_id=i.exam_instance_id AND (k.release_date IS NULL OR k.release_date<=CURRENT_DATE))
         AND EXISTS (SELECT 1 FROM exam_parser_configs p WHERE p.exam_id=e.exam_id AND p.parser_key=e.parser_key AND p.enabled=TRUE AND p.usage_review_status='APPROVED')
       ORDER BY i.recruitment_year DESC LIMIT 1`, [params.slug]);
    row = result.rows?.[0];
  } catch {
    return new Response(null, { status: 302, headers: { Location: new URL('/marks-calculator/', request.url).toString(), 'Cache-Control': 'no-store' } });
  }
  if (!row) return htmlResponse('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Exam calculator unavailable | GovtMatch</title><main><h1>This exam calculator is not available</h1><p>This exam does not yet have a published, supported answer key and response-sheet parser.</p><a href="/marks-calculator/">Open Score &amp; Rank Analyzer</a></main></html>', 404, { 'Cache-Control': 'no-store' });
  const baseTitle = row.seo_title || `${row.exam_name} CBT Marks Calculator & Rank Predictor | GovtMatch`;
  const description = row.meta_description || `Calculate ${row.exam_name} CBT marks from a supported response sheet. Review answer accuracy, section scores and anonymous participant rank samples.`;
  const canonical = `${getCanonicalBase(env).replace(/\/$/, '')}/marks-calculator/${encodeURIComponent(row.slug)}/`;
  const applicationJsonLd = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'WebApplication',
    name: `${row.exam_name} CBT Marks Calculator`, url: canonical,
    applicationCategory: 'EducationalApplication', operatingSystem: 'Any',
    description, offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
  }).replace(/</g, '\\u003c');
  const breadcrumbJsonLd = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: getCanonicalBase(env) },
      { '@type': 'ListItem', position: 2, name: 'Score & Rank Analyzer', item: `${getCanonicalBase(env).replace(/\/$/, '')}/marks-calculator/` },
      { '@type': 'ListItem', position: 3, name: row.exam_name, item: canonical },
    ],
  }).replace(/</g, '\\u003c');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(baseTitle)}</title><meta name="description" content="${escapeHtml(description)}"><meta name="robots" content="noindex,follow"><link rel="canonical" href="${escapeHtml(canonical)}"><meta property="og:type" content="website"><meta property="og:site_name" content="GovtMatch"><meta property="og:title" content="${escapeHtml(baseTitle)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${escapeHtml(canonical)}"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="${escapeHtml(baseTitle)}"><meta name="twitter:description" content="${escapeHtml(description)}"><script type="application/ld+json">${applicationJsonLd}</script><script type="application/ld+json">${breadcrumbJsonLd}</script><meta name="theme-color" content="#027F81"><link rel="manifest" href="/manifest.webmanifest?v=20261217h"><link rel="icon" href="/favicon.ico"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Aboreto&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet"><link rel="stylesheet" href="/assets/css/app.min.css?v=20261222a"></head><body data-exam-slug="${escapeHtml(row.slug)}"><a href="#main-content" class="skip-link">Skip to main content</a><header id="site-header"></header>${calculatorForm(row)}<footer id="site-footer"></footer><script type="module" src="/assets/js/boot.js?v=20261223a" data-page="score-analyzer"></script></body></html>`;
  return htmlResponse(html, 200, { 'Cache-Control': 'public, max-age=600, stale-while-revalidate=1800' });
}
