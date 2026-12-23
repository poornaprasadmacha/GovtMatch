import { ANSWER_KEY_EXAMS, calculatorPath, findCalculator, formatPenalty } from '../../public/assets/js/answer-key-catalog.js';
import { escapeHtml, htmlResponse, renderDocument } from './ssr.js';
import { getCanonicalBase } from './seoCatalog.js';
import { buildBreadcrumbSchema, buildOrganizationSchema, buildWebSiteSchema } from './structuredData.js';

const ROOT = '/answer-key-calculator';
const VERSION = '20261231a';
const esc = escapeHtml;
const authorities = {
  'Staff Selection Commission': { url: 'https://ssc.gov.in', slug: 'ssc' },
  'Railway Recruitment Boards': { url: 'https://www.rrbcdg.gov.in', slug: 'rrb' },
  'Coal India Limited': { url: 'https://www.coalindia.in', slug: 'coal-india' },
};

function examLinks(exams) {
  return '<ul class="answer-key-links">' + exams.map((exam) =>
    `<li><a href="${calculatorPath(exam)}">Calculate ${esc(exam.name)} marks</a></li>`).join('') + '</ul>';
}

function calculator(exam) {
  return `<section class="cbt-calculator__card" aria-label="Answer key calculator">
    <form id="cbt-form" class="cbt-calculator__form" data-exam="${esc(exam?.path || '')}">
      <div class="form-group"><label class="form-label" for="cbt-url">Answer Key URL</label>
        <p class="cbt-form-help">Paste your response sheet link to check your marks.</p>
        <div class="cbt-url-field"><input id="cbt-url" class="form-control" type="url" placeholder="Paste official response sheet link" required autocomplete="off" spellcheck="false">
        <button id="cbt-paste" type="button" class="cbt-url-field__paste" aria-label="Paste response sheet link" title="Paste response sheet link"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/><rect x="9" y="2" width="6" height="4" rx="1"/></svg></button></div></div>
      <div class="form-group"><label class="form-label" for="cbt-category">Category <span class="answer-key-optional">(optional)</span></label>
        <select id="cbt-category" class="form-control"><option value="">Select category</option>
        <option>UR</option><option>OBC-NCL</option><option>SC</option><option>ST</option><option>EWS</option><option>Other</option></select></div>
      <button id="cbt-submit" class="btn btn--primary btn--block" type="submit">Check my marks</button>
      <p id="cbt-status" class="cbt-calculator__status" role="status" aria-live="polite"></p>
    </form></section>
    <section id="cbt-result" class="cbt-calculator__card" hidden></section>`;
}

function guide(exam) {
  const scheme = exam ? `<h2>Marking scheme</h2><p>For the ${exam.year} notice, each correct objective answer earns ${exam.positive} marks and each wrong answer loses ${formatPenalty(exam.negative)} marks. ${esc(exam.note)}</p>
    <p>For 10 correct and 3 wrong answers, the raw score is 10 × ${exam.positive} − 3 × ${formatPenalty(exam.negative)} = ${Number((10 * exam.positive - 3 * exam.negative).toFixed(2))}.</p>
    <p><a href="${esc(exam.source)}" rel="noopener">Read the official ${exam.year} notice</a> · <a href="${authorities[exam.authority].url}">Visit the official authority</a></p>` :
    '<p>Use a public DigiAlm response sheet with visible answer markers. When no verified rule matches, the calculator uses +1 per correct answer and 0 per wrong answer. Check your exam notice for the applicable rules.</p>';
  return `<section class="answer-key-guide">
    ${scheme}
    <p>Unattempted questions receive zero. The calculator shows raw marks. Normalised marks and official ranks depend on the examination authority.</p>
  </section>`;
}

export function renderAnswerKeyPage({ env, exam = null }) {
  const canonicalPath = exam ? calculatorPath(exam) : ROOT;
  const base = getCanonicalBase(env);
  const title = exam ? `${exam.name} ${exam.year} CBT Marks Calculator | GovtMatch` : 'CBT Marks Calculator for Government Exams | GovtMatch';
  const heading = exam ? `${exam.name} ${exam.year} CBT Marks Calculator` : 'CBT Marks Calculator';
  const description = exam
    ? `Calculate ${exam.name} marks using a supported response sheet. Review correct, wrong and unattempted answers using the ${exam.year} notice’s marking rules. No GovtMatch login required.`
    : 'Calculate exam marks from your official answer key link. Check correct, wrong and unattempted answers for supported SSC, RRB and government exams. Free, no login required.';
  const crumbs = [{ name: 'Home', url: '/' }, { name: 'Answer Key Calculator', url: ROOT }];
  if (exam) crumbs.push({ name: exam.name, url: canonicalPath });
  const sameAuthority = ANSWER_KEY_EXAMS.filter((item) => item !== exam && (!exam || item.authority === exam.authority));
  const related = sameAuthority.length ? sameAuthority : ANSWER_KEY_EXAMS.filter((item) => item !== exam);
  const bodyHtml = `<main id="main-content" class="cbt-calculator answer-key-page">
    <nav class="answer-key-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="${ROOT}">Answer Key Calculator</a>${exam ? ' / ' + esc(exam.name) : ''}</nav>
    <h1>${esc(heading)}</h1>${calculator(exam)}
    ${guide(exam)}
    <section class="answer-key-guide"><h2>${exam ? 'Related calculators' : 'Supported exam calculators'}</h2>${examLinks(related)}
    ${exam ? `<p><a href="${ROOT}">Open the general answer key calculator</a></p>` : ''}</section>
    <nav class="answer-key-guide" aria-label="Related pages"><p><a href="/jobs">Government job notifications</a> · <a href="/updates">Answer key and result updates</a>
    ${exam ? ` · <a href="/organisations/${authorities[exam.authority].slug}">Examination authority details</a>` : ''}</p></nav>
  </main>`;
  const schemas = [
    buildOrganizationSchema(env), ...(!exam ? [buildWebSiteSchema(env)] : []),
    { '@context': 'https://schema.org', '@type': 'WebPage', name: heading, url: base + canonicalPath, description },
    { '@context': 'https://schema.org', '@type': 'WebApplication', name: heading, url: base + canonicalPath,
      applicationCategory: 'EducationalApplication', operatingSystem: 'Any', isAccessibleForFree: true, description },
    buildBreadcrumbSchema(crumbs, env),
  ];
  return htmlResponse(renderDocument({ env, title, description, canonicalPath, bodyHtml, schemas,
    ogImage: base + '/assets/images/answer-key-social.png', imageAlt: 'GovtMatch Answer Key Marks Calculator', bootPage: 'answer-key-calculator', assetVersion: VERSION,
    scriptSrc: '/assets/js/answer-key-calculator.js?v=' + VERSION, staticShell: true, deferFonts: true }),
    200, { 'Cache-Control': 'public, max-age=600, stale-while-revalidate=1800' });
}

export function handleAnswerKeyPage({ request, env }) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const suffix = pathname.slice(ROOT.length).replace(/^\/+|\/+$/g, '').toLowerCase();
  const exam = suffix ? findCalculator(suffix) : null;
  if (suffix && !exam) return htmlResponse('<!doctype html><html lang="en"><head><meta name="robots" content="noindex"><title>Page not found | GovtMatch</title></head><body><main><h1>Calculator not found</h1><a href="/answer-key-calculator">Open the answer key calculator</a></main></body></html>', 404);
  const canonical = exam ? calculatorPath(exam) : ROOT;
  const base = new URL(getCanonicalBase(env));
  const host = url.hostname.toLowerCase();
  if (host !== base.hostname && (host.endsWith('.pages.dev') || host === 'www.' + base.hostname)) {
    return new Response(null, { status: 301, headers: { Location: base.origin + canonical } });
  }
  if (pathname !== canonical || url.search) return new Response(null, { status: 301, headers: { Location: canonical } });
  if(env.ASSETS) return staticCalculator(env,canonical,exam);
  return renderAnswerKeyPage({ request, env, exam });
}

async function staticCalculator(env,path,exam) {
  try {
    const file=await env.ASSETS.fetch(new URL('/_snapshots'+path+'/',getCanonicalBase(env)).href);
    if(file.ok) {
      const html=await file.text();
      if(html.includes('rel="canonical" href="'+getCanonicalBase(env)+path+'"'))
        return htmlResponse(html,200,{'Cache-Control':'public, max-age=600'});
    }
  } catch {}
  return renderAnswerKeyPage({env,exam});
}

export async function handleAnswerKeyHead(context) {
  const response = await handleAnswerKeyPage(context);
  return new Response(null, { status: response.status, headers: response.headers });
}
