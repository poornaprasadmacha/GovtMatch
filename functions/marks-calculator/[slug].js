import { htmlResponse, escapeHtml } from '../_shared/ssr.js';
import { neonQuery } from '../_shared/neonClient.js';
import { getCanonicalBase } from '../_shared/seoCatalog.js';

function calculatorForm(exam) {
  return `<main id="main-content" class="analyzer-page">
    <nav class="seo-breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a><span>/</span></li><li><a href="/marks-calculator/">Score &amp; Rank Analyzer</a><span>/</span></li><li aria-current="page">${escapeHtml(exam.exam_name)}</li></ol></nav>
    <div class="analyzer-hero"><span class="analyzer-eyebrow">FREE CBT TOOL</span><h1 class="analyzer-heading">${escapeHtml(exam.seo_title || `${exam.exam_name} CBT Marks Calculator`)}</h1><p class="analyzer-lead">Add your response sheet and category to see your answer breakdown. Downloaded supported HTML sheets can be checked privately on this device.</p></div>
    <div class="analyzer-layout"><section class="analyzer-panel analyzer-input-panel">
      <div class="analyzer-step-heading"><span class="analyzer-step">01</span><div><h2>Your response sheet</h2><p>Paste its link or choose a downloaded HTML file.</p></div></div>
      <form id="analyzer-form" class="analyzer-form">
        <div class="analyzer-response-entry"><label class="form-label" for="response-url">Response sheet link</label><div class="analyzer-url-row"><input id="response-url" type="url" class="form-control" placeholder="Paste your response sheet link" autocomplete="url"><button id="paste-url-btn" class="btn btn--secondary btn--sm" type="button">Paste</button></div><div class="analyzer-file-picker"><input id="response-file" type="file" accept=".html,.htm,.xhtml,text/html,application/xhtml+xml" hidden><button id="choose-response-file" type="button" class="btn btn--ghost btn--sm">Or choose a downloaded HTML sheet</button><span id="response-file-name" class="analyzer-file-name">Private, on-device analysis</span></div><small class="form-hint">Links use approved exam settings. Downloaded DigiAlm HTML sheets can be checked without a database.</small></div>
        <div class="analyzer-category-entry"><span class="analyzer-step">02</span><div class="form-group"><label class="form-label" for="category-select">Your category</label><select id="category-select" class="form-control"><option value="">Choose a category</option><option value="UR">UR</option><option value="OBC-NCL">OBC-NCL</option><option value="SC">SC</option><option value="ST">ST</option><option value="EWS">EWS</option><option value="Other">Other</option></select><small class="form-hint">Used only when you opt in to category rank comparisons.</small></div></div><label class="checkbox-label analyzer-rank-consent"><input id="ranking-consent" type="checkbox"><span>Include my verified score anonymously in category rank comparisons <small>Optional. Your name and email are not shown.</small></span></label>
        <p id="analyzer-form-status" class="analyzer-form-status" role="status" aria-live="polite">Your response sheet is analyzed only after you submit it.</p><button id="calculate-score-btn" type="submit" class="btn btn--primary btn--block">Analyze response sheet</button>
      </form>
      <div class="analyzer-privacy-note"><span class="analyzer-privacy-icon" aria-hidden="true"></span><p><strong>Your category is optional.</strong> Local analysis keeps your file in this browser; it is not uploaded.</p></div>
    </section>
    <section id="analyzer-result" class="analyzer-result" hidden aria-live="polite"><div class="analyzer-panel"><div class="analyzer-result__header"><div><h2 id="result-title">Your score</h2><p id="result-meta" class="analyzer-result__meta"></p></div><div class="analyzer-actions"><button id="download-scorecard" type="button" class="btn btn--secondary btn--sm">Download PDF</button><button id="print-scorecard" type="button" class="btn btn--secondary btn--sm">Print</button><button id="share-scorecard" type="button" class="btn btn--secondary btn--sm">Share summary</button></div></div><div id="result-verification" class="analyzer-key-note" style="margin-top:10px"></div><nav class="analyzer-tabs" role="tablist" aria-label="Score analysis"><button class="analyzer-tab" type="button" role="tab" data-tab="overview" aria-selected="true">Overview</button><button class="analyzer-tab" type="button" role="tab" data-tab="sections" aria-selected="false">Sections</button><button class="analyzer-tab" type="button" role="tab" data-tab="rank" aria-selected="false">Rank</button><button class="analyzer-tab" type="button" role="tab" data-tab="analysis" aria-selected="false">Analysis</button></nav><div id="result-tab-panel" class="analyzer-tab-panel"></div><div class="analyzer-actions" style="margin-top:10px"><button id="save-score-btn" class="btn btn--secondary btn--sm" type="button" hidden>Save to My Exam Scores</button><button id="withdraw-rank-btn" class="btn btn--ghost btn--sm" type="button" hidden>Withdraw rank consent</button><button id="delete-score-btn" class="btn btn--ghost btn--sm" type="button" hidden>Delete result</button></div><p class="analyzer-disclaimer" style="margin-top:8px">Unofficial analysis. Verify answer keys and results with the examination authority.</p></div></section></div>
    <section class="section"><details class="accordion"><summary>How marks and rank are calculated</summary><div class="accordion__body"><p>Online marks use the administrator-configured scheme and answer key. Offline analysis reports answer counts; it does not guess marks or rank without the exam scheme and participant data.</p></div></details></section>
  </main>`;
}

export async function onRequestGet({ request, env, params }) {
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
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(baseTitle)}</title><meta name="description" content="${escapeHtml(description)}"><meta name="robots" content="index,follow"><link rel="canonical" href="${escapeHtml(canonical)}"><meta property="og:type" content="website"><meta property="og:site_name" content="GovtMatch"><meta property="og:title" content="${escapeHtml(baseTitle)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${escapeHtml(canonical)}"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="${escapeHtml(baseTitle)}"><meta name="twitter:description" content="${escapeHtml(description)}"><script type="application/ld+json">${applicationJsonLd}</script><script type="application/ld+json">${breadcrumbJsonLd}</script><meta name="theme-color" content="#027F81"><link rel="manifest" href="/manifest.webmanifest?v=20261217h"><link rel="icon" href="/favicon.ico"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Aboreto&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet"><link rel="stylesheet" href="/assets/css/app.min.css?v=20261218a"></head><body data-exam-slug="${escapeHtml(row.slug)}"><a href="#main-content" class="skip-link">Skip to main content</a><header id="site-header"></header>${calculatorForm(row)}<footer id="site-footer"></footer><script type="module" src="/assets/js/boot.js?v=20261218a" data-page="score-analyzer"></script></body></html>`;
  return htmlResponse(html, 200, { 'Cache-Control': 'public, max-age=600, stale-while-revalidate=1800' });
}
