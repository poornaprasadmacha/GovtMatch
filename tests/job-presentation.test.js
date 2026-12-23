import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boardColumns, deadlineHint, jobDisplayTitle, jobAge, jobPay } from '../public/assets/js/job-display.js';
import { renderJobCard, setBookmarkButtonState } from '../public/assets/js/components.js';
import { renderJobCardHtml, renderJobDetailSsrPage } from '../functions/_shared/ssr.js';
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
});
