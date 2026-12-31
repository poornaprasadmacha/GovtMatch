import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boardColumns, deadlineHint, jobDisplayTitle, jobAge, jobPay, getOrgLogoPath, ORG_LOGO_MAP } from '../public/assets/js/job-display.js';
import { renderJobCard, setBookmarkButtonState } from '../public/assets/js/components.js';
import { mountChecklist, readLocalAnalysis, clearAllLocalAnalyses } from '../public/assets/js/checklist.js';
import { renderJobCardHtml, renderJobDetailSsrPage } from '../functions/_shared/ssr.js';
import { PRIORITY_ORGANISATIONS } from '../functions/_shared/seoCatalog.js';
import { enrichJobForSeo, matchesSearchTerms } from '../functions/_shared/jobMatcher.js';
import { filterJobListings } from '../functions/_shared/jobFilters.js';

const coal = {
  job_id: 'coal', slug: 'coal-2026', organisation_abbr: 'CIL', organisation_name: 'Coal India Limited',
  job_title: 'Recruitment of Management Trainees (MT) through Computer Based Test 2026',
  advertisement_number: 'CIL/03/2026', recruitment_scope: 'PSU', recruitment_category: 'PSU',
  publication_status: 'PUBLISHED', application_end_date: '2099-09-01',
  selection_process_json: ['CBT'], interview_required: false, experience_summary: 'Fresher eligible',
  eligibility_rules: [{ rule_group_json: JSON.stringify({ education: { degrees: ['B.Tech'], specialisations: ['CSE'] } }) }],
  locations_json: ['New Delhi'], salary_min: 50000, minimum_age: 18, maximum_age: 30,
  employment_type: 'Trainee', notification_pdf_url: 'https://example.gov.in/job.pdf',
};
const rail = {
  job_id: 'rail', slug: 'rail-apprentice', organisation_name: 'RRCER',
  job_title: 'Notification for Engagement of Act Apprentices for Training Slot in Eastern Railway Units, Notice No. RRC/ER/Act Apprentices/2026-27.',
  publication_status: 'PUBLISHED', application_start_date: '2099-10-01', additional_conditions: 'Source reference: Official PDF',
  notification_pdf_url: 'https://example.gov.in/rail.pdf', official_source_url: 'https://example.gov.in/rail.pdf',
};
const sports = { ...rail, job_id: 'sports', slug: 'sports', application_start_date: '', application_end_date: '2099-02-03',
  job_title: '09/12/2026 RRC Eastern Railway Sports Quota Group C (Level-4/5, Level-2/3) and Erstwhile Group D (Level-1) Posts – 60 Posts ITI, 12TH, 10TH RRC/ER/Sports Quota/(Open Advertisement)',
  total_vacancies: 60, qualification_summary: '10 Marks' };
const enrich = job => enrichJobForSeo(job);
const select = (jobs, values) => filterJobListings(jobs.map(enrich), new URLSearchParams(values)).map(j => j.job_id);

test('concise vacancy titles work in the source HTML and keep role distinctions and original search terms', () => {
  assert.equal(jobDisplayTitle(coal), 'Coal India MT Recruitment 2026');
  assert.equal(jobDisplayTitle({ ...coal, job_title: 'MT Civil', recruitment_year: 2026 }), 'Coal India MT Civil Recruitment 2026');
  assert.equal(jobDisplayTitle({ ...coal, job_title: 'Management Trainee (System)' }), 'Coal India MT System Recruitment');
  assert.equal(jobDisplayTitle(rail), 'Eastern Railway Apprentice Recruitment 2026');
  assert.equal(jobDisplayTitle(sports), 'Eastern Railway Sports Quota Recruitment');
  assert.ok(matchesSearchTerms(enrich(sports), 'Erstwhile Group D'));
  assert.ok(matchesSearchTerms(enrich(rail), 'RRC/ER/Act Apprentices/2026-27'));
  for (const value of ['Coal India MT Recruitment 2026', 'CIL/03/2026', 'MT', 'CSE', 'management trainee', 'CIL computer science']) {
    assert.ok(matchesSearchTerms(enrich(coal), value), value);
  }
  assert.ok(!matchesSearchTerms(enrich(rail), 'IT'));
  assert.equal(enrich(rail).job_title, rail.job_title);
});

test('missing facts and duplicate links stay out of the page, even when the notice is sparse', () => {
  const html = renderJobDetailSsrPage({job:enrich(rail),relatedJobs:[enrich(sports)]});
  assert.match(html, /<h1>Eastern Railway Apprentice Recruitment 2026<\/h1>/);
  assert.match(html, /<header class="notice-heading">[\s\S]*?<div class="notice-bar">[\s\S]*?<a class="notice-back" href="\/jobs">[\s\S]*?>All jobs<\/a>[\s\S]*?<div class="notice-bar-actions">[\s\S]*?data-bookmark-job="rail"[\s\S]*?data-share-job aria-label="Share job"[\s\S]*?#icon-share[\s\S]*?<\/header>/);
  assert.doesNotMatch(html, /<nav class="seo-breadcrumbs"/);
  assert.match(html, /"@type":"BreadcrumbList"/);
  assert.match(html, /data-hero-verdict/);
  assert.equal(html.match(/Eastern Railway Apprentice Recruitment 2026/g)?.length > 0, true);
  assert.equal(html.match(/href="https:\/\/example.gov.in\/rail.pdf"/g)?.length,1);
  assert.equal(html.match(/<h1/g)?.length, 1);
  assert.doesNotMatch(html, /sticky-bottom-actions|Check official notification|Not specified in notification|Source reference:|10 Marks|See Official Site|Fresher|18 years/);
  assert.doesNotMatch(renderJobCardHtml(enrich(rail)), /Notification for Engagement|Check experience|Not specified/);
  assert.match(html,/60 posts/);
  assert.equal(jobAge({maximum_age: 30}), 'Up to 30 years');
  assert.equal(jobPay({}), '');
  const detailed = renderJobDetailSsrPage({ job:enrich({ ...coal, category_vacancies_json:{fresh:{UR:19,ST:0},backlog:{SC:2},horizontal:{PwBD:1}} }) });
  for (const text of ['UR 19', 'ST 0', 'SC 2', 'PwBD 1']) assert.ok(detailed.includes(text));
});

test('follow-up notices are accessible separately and never treated as vacancies', () => {
  for(const job_title of [
    'Block date for candidates who missed their DV and candidates who received a show-cause notice against CEN No. 08/2024',
    'Notice regarding Rejection and Provisional Eligibility of candidates for Cultural Recruitment for the year 2026-27',
    'Final Answer Key for the recruitment of Engineers',
  ]) {
    const record = {...coal,job_title, application_url:'https://example.gov.in/apply'};
    assert.deepEqual(select([record],{}),[]);
    const html = renderJobDetailSsrPage({job:enrich(record)});
    assert.doesNotMatch(html, /Apply online|JobPosting|>Open</);
    assert.match(html,/noindex, follow/);
  }
});

test('filters combine structured qualifications, branch aliases and explicit role facts', () => {
  const jobs = [coal, rail, sports];
  const filters = {q:'CIL MT',scope:'PSU',org:'CIL',category:'PSU',qualification:'Engineering Degree',
    specialisation:'Computer Science and Engineering',employment_type:'Trainee',age:30,state:'Delhi',
    min_salary:49000,cbt_only:true,no_interview:true,selection_process:'CBT',fresher:true,status:'OPEN'};
  assert.deepEqual(select(jobs, filters),['coal']);
  for (const override of [{qualification:'ITI'}, {specialisation:'Information Technology'}, {age:31}, {state:'Odisha'},
    {status:'CLOSED'}, {min_salary:51000}, {gate_required:true}, {eligible_only:true}]) {
    assert.deepEqual(select(jobs, {...filters,...override}),[],JSON.stringify(override));
  }
  assert.deepEqual(select([{...coal,selection_process_json:['CBT','Interview'], cbt_only:true}], {cbt_only:true}),[]);
  assert.deepEqual(select([{...coal,experience_summary:'10 years'}], {fresher:true}),[]);
  assert.deepEqual(select([sports], {qualification:'10th / SSC'}),[]);
  assert.deepEqual(select(jobs, {sort:'closing_soon'}),['sports','coal','rail']);
  assert.deepEqual(select([{...coal,application_end_date:'2020-03-01'}], {status:'CLOSED'}),['coal']);
});

test('job board groups locations and counts deadlines by the calendar date in India', () => {
  const now = Date.parse('2026-12-20T18:31:00Z');
  const post = { computed_application_status: 'OPEN', application_end_date: '2026-12-21',
    locations_list: ['Delhi', 'Mumbai', 'Lucknow'], total_vacancies: 2300 };
  assert.equal(deadlineHint(post, now), 'Closes today');
  assert.equal(deadlineHint({...post, application_end_date:'2026-12-22'}, now), 'Closes tomorrow');
  assert.equal(deadlineHint({...post, computed_application_status:'CLOSED'}, now), '');
  assert.match(boardColumns(post, String), /Delhi, Mumbai \+1.*2,300.*21 Dec 2026/);
});

test('saved bookmark fills only the bookmark icon without a filled button background', () => {
  const savedHtml = renderJobCard(coal, { isSaved: true });
  assert.match(savedHtml, /class="bookmark-btn save-job-btn is-saved"/);
  assert.match(savedHtml, /aria-pressed="true"/);
  assert.match(savedHtml, /<svg\b[^>]*><path d="/);

  const classes = new Set();
  const attrs = {};
  const fakeBtn = {
    classList: {
      toggle(name, force) { force ? classes.add(name) : classes.delete(name); },
    },
    setAttribute(name, val) { attrs[name] = val; },
  };
  setBookmarkButtonState(fakeBtn, true);
  assert.equal(classes.has('is-saved'), true);
  assert.equal(attrs['aria-pressed'], 'true');
  assert.equal(attrs['aria-label'], 'Remove bookmark');
  setBookmarkButtonState(fakeBtn, false);
  assert.equal(classes.has('is-saved'), false);
  assert.equal(attrs['aria-pressed'], 'false');
  assert.equal(attrs['aria-label'], 'Save job');

  const layoutCss = fs.readFileSync('public/assets/css/layout.css', 'utf8');
  assert.match(layoutCss, /\.bookmark-btn\.is-saved[\s\S]*?background-color:\s*transparent/);
  assert.match(layoutCss, /\.bookmark-btn\.is-saved svg[\s\S]*?fill:\s*currentColor/);

  const jobsCss = fs.readFileSync('public/assets/css/jobs.css', 'utf8');
  assert.doesNotMatch(jobsCss, /\.stream-options:has\(\.accepted-branches\) tr\s*\{\s*display:\s*grid/);
  assert.match(jobsCss, /@container \(max-width:540px\)[\s\S]*?\.stream-list \.stream-options/);
  assert.match(jobsCss, /\.notice-action-btn\s*\{[^}]*border:\s*none;[^}]*background:\s*transparent/);
  assert.match(jobsCss, /\.analysis-card\s*\{[^}]*var\(--gradient-primary\)/);
});

test('inline eligibility verdicts and local Analysis card follow strict clarity rules', () => {
  const makeNode = (text = '') => ({
    innerHTML: '',
    hidden: false,
    textContent: text,
    previousSibling: text ? { textContent: text } : null,
    parentElement: { hidden: false },
    classList: { toggle() {}, add() {} },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    addEventListener() {},
    setAttribute() {},
  });
  const memStore = new Map();
  const prevLs = globalThis.localStorage;
  globalThis.localStorage = {
    get length() { return memStore.size; },
    key(i) { return [...memStore.keys()][i] ?? null; },
    getItem(k) { return memStore.get(k) ?? null; },
    setItem(k, v) { memStore.set(k, String(v)); },
    removeItem(k) { memStore.delete(k); },
  };
  try {
    const heroVerdict = makeNode('Banking · Contractual');
    const ageLink = makeNode('Calculate age');
    const postVerdict0 = makeNode();
    const postVerdict1 = makeNode();
    const listEl = makeNode();
    const toggleBtn = makeNode();
    const bodyEl = makeNode();
    const box = {
      dataset: { jobId: 'JOB_1' },
      innerHTML: '',
      classList: { add() {} },
      querySelector(sel) {
        if (sel === '.analysis-card__header') return toggleBtn;
        if (sel === '.analysis-card__body') return bodyEl;
        if (sel === '.analysis-card__list') return listEl;
        return null;
      },
      querySelectorAll() { return []; },
    };
    const root = {
      querySelector(sel) { return sel === '[data-hero-verdict]' ? heroVerdict : null; },
      querySelectorAll(sel) {
        if (sel === '[data-age-calc-link]') return [ageLink];
        if (sel === '[data-post]') {
          return [
            { dataset: { post: '0' }, querySelector: () => postVerdict0, querySelectorAll: () => [], classList: { toggle() {} } },
            { dataset: { post: '1' }, querySelector: () => postVerdict1, querySelectorAll: () => [], classList: { toggle() {} } },
          ];
        }
        return [];
      },
    };
    mountChecklist(box, {
      overall_status: 'ELIGIBLE',
      applicable_qualification_pathway: 'B.Tech CSE',
      selected_post: 0,
      posts: [
        { name: 'Engineer CSE', status: 'ELIGIBLE', rows: [], categories: [], checks: [{ criterion: 'Education', status: 'PASSED', reason: 'B.Tech CSE matches.' }] },
        { name: 'Engineer ECE', status: 'NOT_ELIGIBLE', rows: [], categories: [], checks: [{ criterion: 'Education', status: 'FAILED', reason: 'ECE required.' }] },
      ],
    }, root, { userId: 'U_1', jobId: 'JOB_1' });

    assert.match(heroVerdict.innerHTML, /verdict-inline--eligible">Eligible<\/span>/);
    assert.match(postVerdict0.innerHTML, /post-result pass">Eligible<\/span>/);
    assert.match(postVerdict1.innerHTML, /post-result fail">Not eligible<\/span>/);
    assert.equal(ageLink.hidden, true);
    assert.match(box.innerHTML, /class="analysis-card__select-wrap"/);
    assert.match(box.innerHTML, /<span class="analysis-card__title">Eligibility Analysis<\/span>/);
    assert.doesNotMatch(box.innerHTML, /<h[1-6]|Your checklist|AI generated|AI Powered|Did this analysis help|<\/footer>/i);
    assert.match(listEl.innerHTML, /class="pass"[\s\S]*<strong>Qualification:<\/strong>[\s\S]*B\.Tech CSE/);
    assert.doesNotMatch(listEl.innerHTML, /Other conditions|Check the official notice/i);
    assert.ok(readLocalAnalysis('U_1', 'JOB_1'));

    // Checks compact card shows green ticks for PASSED Age/Qualification/Experience, red cross for FAILED, and strips Other conditions
    const box2 = {
      dataset: { jobId: 'JOB_2' },
      innerHTML: '',
      classList: { add() { throw new Error('must not add profile-checks'); } },
      querySelector(sel) {
        if (sel === '.analysis-card__header') return toggleBtn;
        if (sel === '.analysis-card__body') return bodyEl;
        if (sel === '.analysis-card__list') return listEl;
        return null;
      },
      querySelectorAll() { return []; },
    };
    mountChecklist(box2, {
      overall_status: 'NOT_ELIGIBLE',
      selected_post: 0,
      posts: [{
        name: 'DGM Incident Response',
        status: 'NOT_ELIGIBLE',
        rows: [],
        categories: [],
        checks: [
          { criterion: 'Age', status: 'PASSED', reason: 'Age on 2026-11-30 is 40y.' },
          { criterion: 'Education', status: 'PASSED', reason: 'B.Tech · CSE' },
          { criterion: 'Experience', status: 'FAILED', reason: '15 years required · 24 qualifying months in your profile.' },
          { criterion: 'Other conditions', status: 'NEEDS_VERIFICATION', reason: 'Check the official notice.' },
        ],
      }],
    }, root, { userId: 'U_1', jobId: 'JOB_2' });
    assert.match(listEl.innerHTML, /<li class="pass">.*<strong>Age:<\/strong>/);
    assert.match(listEl.innerHTML, /<li class="pass">.*<strong>Qualification:<\/strong>/);
    assert.match(listEl.innerHTML, /<li class="fail">.*<strong>Experience:<\/strong>/);
    assert.doesNotMatch(listEl.innerHTML, /Other conditions|Check the official notice/);
    assert.match(fs.readFileSync('public/assets/css/jobs.css', 'utf8'), /\.analysis-card__list\s*\{[^}]*gap:\s*4px/);
    const jobsCssContent = fs.readFileSync('public/assets/css/jobs.css', 'utf8');
    assert.match(jobsCssContent, /#ssr-job-eligibility-box[\s\S]*?flex:\s*1 1 100%;\s*width:\s*100%/);
    assert.match(jobsCssContent, /\.analysis-card__select\s*\{[^}]*border-radius:\s*var\(--radius-pill\)/);
    assert.match(jobsCssContent, /\.verdict-inline\s*\{[^}]*font-weight:\s*inherit/);
    assert.match(jobsCssContent, /\.job-feed\s*\{[^}]*linear-gradient/);
    assert.match(jobsCssContent, /\.job-item:hover\s*\{[^}]*linear-gradient/);
    assert.match(jobsCssContent, /@container \(max-width:\s*579px\)[\s\S]*?\.job-item__side/);
    const ssrWithSimilar = renderJobDetailSsrPage({
      job: enrich(rail),
      relatedJobs: [enrich(coal)],
    });
    const ssrWithAgeLink = renderJobDetailSsrPage({
      job: { ...enrich(coal), age_cutoff_date: '2027-03-01' },
      relatedJobs: [],
    });
    assert.match(ssrWithAgeLink, /data-age-calc-link>Calculate age<\/a>/);
    assert.doesNotMatch(ssrWithSimilar, /<table class="jobs-table"/);
    assert.match(ssrWithSimilar, /<aside class="notice-related"><h2>Similar jobs<\/h2><div class="job-feed job-feed--compact" role="list" aria-label="Similar jobs">[\s\S]*?<article class="job-item"/);
    assert.match(ssrWithSimilar, /src="\/assets\/images\/organisations\/coal-india\.png"/);
    const ssrWithMonoFallback = renderJobDetailSsrPage({
      job: enrich(rail),
      relatedJobs: [enrich({ ...coal, job_id: 'nab1', slug: 'nabard-2026', organisation_abbr: 'NABARD', organisation_name: 'NABARD' })],
    });
    assert.match(ssrWithMonoFallback, /job-item__logo--mono/);
    assert.match(ssrWithSimilar, /B\.Tech/);
    assert.match(ssrWithSimilar, /1 Sep 2099/);
    const sbiJob = { ...rail, job_id: 'sbi1', slug: 'sbi-dgm-2026', organisation_slug: 'sbi', organisation_abbr: 'SBI', organisation_name: 'State Bank of India', application_end_date: '2099-12-31', computed_application_status: 'OPEN' };
    const sbiHtml = renderJobCard(sbiJob, { isSaved: true });
    assert.match(sbiHtml, /src="\/assets\/images\/organisations\/sbi\.svg"/);
    assert.match(sbiHtml, /31 Dec 2099/);

    // When status is uncertain, show nothing near Contractual or post headers
    mountChecklist(box, {
      overall_status: 'NEEDS_VERIFICATION',
      selected_post: 0,
      posts: [
        { name: 'Engineer CSE', status: 'NEEDS_VERIFICATION', rows: [], categories: [], checks: [{ criterion: 'Experience', status: 'MISSING_INFO', reason: 'Add work dates.' }] },
      ],
    }, root, { userId: 'U_1', jobId: 'JOB_1' });
    assert.equal(heroVerdict.innerHTML, '');
    assert.equal(heroVerdict.hidden, true);
    assert.equal(postVerdict0.innerHTML, '');

    clearAllLocalAnalyses();
    assert.equal(readLocalAnalysis('U_1', 'JOB_1'), null);
  } finally {
    if (prevLs === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLs;
  }
});

test('organisation logo catalog maps every local asset cleanly and handles collector slugs', () => {
  const logoDir = 'public/assets/images/organisations';
  const diskFiles = new Set(fs.readdirSync(logoDir).filter((f) => !f.endsWith('.md')));
  assert.ok(diskFiles.size >= 106, `expected >= 106 logo files, found ${diskFiles.size}`);

  const mappedFiles = new Set();
  for (const [key, logoPath] of Object.entries(ORG_LOGO_MAP)) {
    assert.ok(logoPath.startsWith('/assets/images/organisations/'), key);
    const filePath = `public${logoPath}`;
    assert.ok(fs.existsSync(filePath), `missing logo asset for ${key}: ${filePath}`);
    assert.ok(fs.statSync(filePath).size > 500, `suspiciously empty logo for ${key}`);
    mappedFiles.add(logoPath.slice('/assets/images/organisations/'.length));
  }
  for (const f of diskFiles) {
    assert.ok(mappedFiles.has(f), `unmapped logo file in organisations directory: ${f}`);
  }

  for (const slug of ['ssc', 'upsc', 'drdo', 'barc', 'coal-india', 'pgcil', 'avnl', 'esic', 'epfo', 'fci']) {
    const entry = PRIORITY_ORGANISATIONS.find((o) => o.slug === slug);
    assert.ok(entry?.logo && fs.existsSync(`public${entry.logo}`), `expected logo for priority org ${slug}`);
  }

  assert.equal(getOrgLogoPath('iit-jammu-ca939c8c', 'IIT Jammu'), '/assets/images/organisations/iit-jammu.png');
  assert.equal(getOrgLogoPath('nhpc-d4df2179', 'NHPC'), '/assets/images/organisations/nhpc.png');
  assert.equal(getOrgLogoPath('sbi-b6b77c7c', 'SBI'), '/assets/images/organisations/sbi.svg');
  assert.equal(getOrgLogoPath('aiims-jammu-431c7780', 'AIIMS Jammu'), '/assets/images/organisations/aiims.webp');
  assert.equal(getOrgLogoPath('csir-ampri-be4fee74', 'CSIR-AMPRI'), '/assets/images/organisations/csir.webp');
  assert.equal(getOrgLogoPath('icar-iari-ffde24f9', 'ICAR-IARI'), '/assets/images/organisations/icar.svg');
  assert.equal(getOrgLogoPath('rrc-er-acd26994', 'RRC ER'), '/assets/images/organisations/rrb.svg');
  assert.equal(getOrgLogoPath('arde-ea4b947f', 'ARDE'), '/assets/images/organisations/drdo.png');
  assert.equal(getOrgLogoPath('goa-psc', 'GPSC', 'Goa Public Service Commission'), null);
  assert.equal(getOrgLogoPath('arunachal-psc', 'APPSC', 'Arunachal Pradesh PSC'), null);
  assert.equal(getOrgLogoPath('manipur-psc', 'MPSC', 'Manipur Public Service Commission'), '/assets/images/organisations/manipur-psc.svg');
});
