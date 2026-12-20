import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SOURCES, isOfficialHost, isAllowedHost } from '../scripts/job-collector/sources.mjs';
import { cleanUrl, publicIPv4, robotsAllows, robotsPolicy } from '../scripts/job-collector/network.mjs';
import { parseListing, officialLinks, applicationLinks, classifyNotice } from '../scripts/job-collector/parse.mjs';
import { extractFacts, readPdf } from '../scripts/job-collector/pdf.mjs';
import { validateDraft } from '../scripts/job-collector/validate.mjs';
import { collectJobs, markReviewed } from '../scripts/job-collector/collector.mjs';

function pdf(lines) {
  const escaped = s => s.replace(/([\\()])/g, '\\$1');
  const stream = 'BT /F1 12 Tf ' + lines.map((s, i) =>
    '1 0 0 1 40 ' + (760 - i * 20) + ' Tm (' + escaped(s) + ') Tj').join(' ') + ' ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let out = '%PDF-1.4\n', offsets = [0];
  for (const [i, obj] of objects.entries()) {
    offsets.push(Buffer.byteLength(out));
    out += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n';
  }
  const xref = Buffer.byteLength(out);
  out += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
  out += offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Buffer.from(out);
}

test('source registry and public URL boundary', () => {
  assert.equal(new Set(SOURCES.map(s => s.id)).size, SOURCES.length);
  for (const s of SOURCES) assert.ok(cleanUrl(s.url), s.id);
  assert.equal(SOURCES.filter(s => /^rrb-/.test(s.id) && s.id !== 'rrb-india').length, 21);
  assert.ok(isOfficialHost('bseidc.bihar.gov.in'));
  assert.ok(!isOfficialHost('gov.in.evil.example'));
  assert.ok(!isAllowedHost('127.0.0.1'));
  assert.equal(cleanUrl('https://ssc.gov.in/path?utm_source=x#part'), 'https://ssc.gov.in/path');
  for (const url of ['http://ssc.gov.in/', 'https://user:pw@ssc.gov.in/', 'https://ssc.gov.in:444/',
    'https://ssc.gov.in/?token=abc', 'https://localhost/', 'https://ssc.gov.in.evil.com/']) assert.equal(cleanUrl(url), null);
  for (const ip of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '192.168.1.1', '100.64.1.1', '::1']) assert.equal(publicIPv4(ip), false);
  assert.equal(publicIPv4('8.8.8.8'), true);
});

test('robots specificity, wildcards, allow precedence and crawl delay', () => {
  const robots = 'User-agent: *\nDisallow: /private\nAllow: /private/public\nDisallow: /*?secret=\n' +
    'User-agent: GovtMatchCollector\nDisallow: /blocked\nAllow: /blocked/ok\nCrawl-delay: 2\n' +
    'User-agent: OtherBot\nDisallow: /\n';
  assert.equal(robotsAllows(robots, '/private'), true);
  assert.equal(robotsAllows(robots, '/blocked/file'), false);
  assert.equal(robotsAllows(robots, '/blocked/ok'), true);
  assert.equal(robotsPolicy(robots, '/').delay, 2000);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /*?secret=\n', '/a?secret=x'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /a$\n', '/abc'), true);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /*secret$\n', '/a/secret'), false);
});

test('board listings, lifecycle update classification, official links and UPSC public page data', () => {
  const html = '<a href="/articles/ssc-cgl-recruitment-123456">SSC CGL recruitment 2026</a>' +
    '<a href="/articles/ssc-cgl-recruitment-123456?utm_source=x">Get Details</a>' +
    '<a href="/articles/ssc-cgl-result-123456">SSC CGL result 2026</a>' +
    '<a href="/articles/rrb-ntpc-admit-card-123456">RRB NTPC Tier 1 Admit Card 2026</a>' +
    '<a href="/articles/upsc-cse-exam-date-123456">UPSC CSE Prelims Exam Date 2026</a>' +
    '<a href="/articles/tender-notice-123456">Tender notice for housekeeping</a>';
  const parsed = parseListing(html, 'https://www.freejobalert.com/latest-notifications/', 'discovery');
  assert.equal(parsed.entries.length, 4);
  assert.equal(parsed.entries[0].type, 'recruitment');
  assert.equal(parsed.entries[1].update_type, 'Result');
  assert.equal(parsed.entries[2].update_type, 'Admit Card');
  assert.equal(parsed.entries[3].update_type, 'Examination Schedule');

  assert.equal(classifyNotice('Notice for Exam Postponement of CBT-2')?.update_type, 'Examination Postponement');
  assert.equal(classifyNotice('Provisional Answer Key for Junior Engineer 2026')?.update_type, 'Answer Key');
  assert.equal(classifyNotice('Document Verification Schedule for Constable')?.update_type, 'Document Verification');
  assert.equal(classifyNotice('Tender for office computers'), null);

  const links = '<a href="https://ssc.gov.in/a.pdf">Download notification PDF</a>' +
    '<a href="https://ssc.gov.in.evil.example/x.pdf">Notification PDF</a>' +
    '<a href="https://ssc.gov.in/admit-card">Download Admit Card</a>' +
    '<a href="https://ssc.gov.in/apply">Apply Online</a>';
  assert.equal(officialLinks(links, 'https://www.freejobalert.com/')[0].url, 'https://ssc.gov.in/a.pdf');
  assert.equal(officialLinks(links, 'https://www.freejobalert.com/', 'update', 'Admit Card')[0].url, 'https://ssc.gov.in/admit-card');
  assert.deepEqual(applicationLinks(links, 'https://www.freejobalert.com/'), ['https://ssc.gov.in/apply']);
  const payload = 'x:{"advertisementNumber":"15 - 2026","pdfEnglishUrl":"https://www.upsc.gov.in/a.pdf"}';
  const flight = '<script>self.__next_f.push(' + JSON.stringify([1, payload]) + ')</script>';
  assert.equal(parseListing(flight, 'https://www.upsc.gov.in/advertisements/', 'official').entries[0].url,
    'https://www.upsc.gov.in/a.pdf');
  const secondBoard = '<a href="https://www.indgovtjobs.in/2026/12/nhpc-trainee-engineer-recruitment.html">NHPC</a>' +
    '<a href="https://www.indgovtjobs.in/2026/12/ssc-je-admit-card.html">SSC JE</a>' +
    '<a href="https://www.indgovtjobs.in/2026/09/railway-jobs.html">Railway Jobs</a>';
  assert.equal(parseListing(secondBoard, 'https://www.indgovtjobs.in/', 'discovery').entries.length, 2);
});

test('PDF facts preserve source pages and keep horizontal reservations separate', () => {
  const extracted = extractFacts([{ page: 2, lines: [
    'Advertisement No. 15/2026', 'Dated: 10/12/2026', 'Closing date: 12th January 2027',
    'Examination Date: 15th March 2027', 'Age limit: 21 to 30',
    'Post name | UR | EWS | OBC-NCL | SC | ST | PwBD | Total',
    'MT Systems | 19 | 4 | 12 | 7 | 6 | 2 | 48',
    '(Vacancy No. 12345) Eight vacancies for the post of Engineer',
    'RESERVATION POSITION', '(UR-04, EWS-01, OBC-02, SC-01) (PwBD-01*)'
  ] }]);
  assert.equal(extracted.facts.application_end_date[0].value, '2027-01-12');
  assert.equal(extracted.facts.notification_date[0].value, '2026-12-10');
  assert.equal(extracted.facts.exam_date[0].value, '2027-03-15');
  assert.deepEqual(extracted.facts.age_range[0].value, { min: 21, max: 30 });
  assert.equal(extracted.vacancy_rows[0].category_vacancies['OBC-NCL'], 12);
  assert.equal(extracted.vacancy_rows[0].horizontal_vacancies.PwBD, 2);
  assert.equal(extracted.vacancy_rows[1].vacancy_number, '12345');
  assert.equal(extracted.vacancy_rows[1].total_vacancies, 8);
  assert.equal(extracted.vacancy_rows[1].horizontal_vacancies.PwBD, 1);
  assert.equal(extractFacts([{ page: 1, lines: ['Closing date: 31/02/2027'] }]).facts.application_end_date, undefined);
});

test('PDF reader extracts text without executing PDF scripts', async () => {
  const result = await readPdf(pdf(['Advertisement No. 01/2026', 'Closing date: 12/01/2027']));
  assert.equal(result.page_count, 1);
  assert.equal(result.has_text, true);
  assert.equal(result.facts.application_end_date[0].value, '2027-01-12');
});

test('local collection is repeatable, detects changed documents and keeps revisions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'govtmatch-test-'));
  const listing = 'https://www.freejobalert.com/latest-notifications/';
  const article = 'https://www.freejobalert.com/articles/ssc-recruitment-123456';
  const document = 'https://ssc.gov.in/notice.pdf';
  let version = 1;
  const client = { async get(url) {
    const bytes = url === listing ? Buffer.from('<a href="' + article + '">SSC recruitment 2026</a>') :
      url === article ? Buffer.from('<a href="' + document + '">Download notification PDF</a>') :
        url === document ? pdf(['Advertisement No. 01/2026', 'Closing date: ' + (version === 1 ? '12' : '13') + '/01/2027']) :
          (() => { throw new Error('Unexpected URL'); })();
    return { url, status: 200, headers: {}, bytes };
  } };
  try {
    const options = { root, sourceIds: ['freejobalert'], client, enrich: 2, now: new Date('2026-12-19T03:00:00Z') };
    const first = await collectJobs(options);
    assert.equal(first.new_items, 1);
    assert.equal(first.enriched[0].status, 'DOCUMENT_READ_NEEDS_REVIEW');
    assert.equal(first.review_queue_total, 1);
    await markReviewed(root, first.enriched[0].id);
    const again = await collectJobs(options);
    assert.equal(again.new_items, 0);
    assert.equal(again.enriched.length, 0);
    assert.equal(again.review_queue_total, 0);
    version = 2;
    const changed = await collectJobs({ ...options, refresh: true });
    assert.equal(changed.updated_documents, 1);
    assert.equal(changed.review_queue_total, 1);
    const revisionFolders = await readdir(join(root, 'revisions'));
    assert.equal(revisionFolders.length, 1);
    const revisionFiles = await readdir(join(root, 'revisions', revisionFolders[0]));
    const prior = JSON.parse(await readFile(join(root, 'revisions', revisionFolders[0], revisionFiles[0]), 'utf8'));
    assert.equal(prior.review_status, 'REVIEWED_LOCALLY');
    const state = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'));
    assert.equal(Object.keys(state.items).length, 1);
    const files = await readdir(join(root, 'drafts'));
    const draft = JSON.parse(await readFile(join(root, 'drafts', files[0]), 'utf8'));
    assert.equal(draft.notification.publication_status, 'DRAFT');
    assert.equal(draft.notification.application_end_date, '2027-01-13');
    assert.equal(validateDraft(draft).errors.length, 0);
    draft.notification.publication_status = 'PUBLISHED';
    assert.ok(validateDraft(draft).errors.length);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('unified RRB listings retain regional links without creating duplicate work', async () => {
  const root = await mkdtemp(join(tmpdir(), 'govtmatch-rrb-test-'));
  const client = { async get(url) {
    const location = new URL(url).pathname.slice(1);
    const href = '/getdata?loc=' + location + '&amp;cenum=06/2026&amp;category=Notification';
    const html = '<a href="' + href + '">(06/2026) Notification (12-12-2026)</a>';
    return { url, status: 200, headers: {}, bytes: Buffer.from(html) };
  } };
  try {
    const report = await collectJobs({ root, sourceIds: ['rrb-chandigarh', 'rrb-mumbai'], client, enrich: 5 });
    assert.equal(report.new_items, 1);
    assert.equal(report.enriched[0].status, 'PORTAL_REVIEW_NEEDED');
    const state = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'));
    const item = Object.values(state.items)[0];
    assert.equal(item.source_ids.length, 2);
    assert.equal(item.source_urls.length, 2);
    const path = join(root, 'drafts', item.id + '.json');
    const draft = JSON.parse(await readFile(path, 'utf8'));
    draft.review_notes.push('Administrator note');
    await writeFile(path, JSON.stringify(draft));
    await collectJobs({ root, sourceIds: ['rrb-chandigarh', 'rrb-mumbai'], client, enrich: 5, refresh: true });
    assert.ok(JSON.parse(await readFile(path, 'utf8')).review_notes.includes('Administrator note'));
  } finally { await rm(root, { recursive: true, force: true }); }
});
