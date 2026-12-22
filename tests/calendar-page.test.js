import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renderCalendarWorkspace } from '../public/assets/js/calendar.js';

const sampleData = {
  saved_jobs: [{ job_id: 'JOB_SAVED' }],
  applications: [{ job_id: 'JOB_APPLIED', application_status: 'Applied' }],
  tracked_jobs: [
    {
      job_id: 'JOB_SAVED',
      slug: 'sbi-specialist-2026',
      job_title: 'DGM, Incident Response',
      organisation_name: 'State Bank of India',
      organisation_abbr: 'SBI',
      application_start_date: '2026-12-10',
      application_end_date: '2026-12-24',
      application_end_time: '17:00',
    },
    {
      job_id: 'JOB_APPLIED',
      slug: 'upsc-cms-2027',
      job_title: 'Combined Medical Services Examination 2027',
      organisation_name: 'Union Public Service Commission',
      organisation_abbr: 'UPSC',
      application_start_date: '2027-01-05',
      application_end_date: '2027-01-25',
    },
  ],
  recommended_jobs: [
    {
      job_id: 'JOB_REC',
      slug: 'rrb-je-2026',
      job_title: 'Junior Engineer Recruitment 2026',
      organisation_name: 'Railway Recruitment Board',
      organisation_abbr: 'RRB',
      application_start_date: '2026-12-22',
      application_end_date: '2026-12-29',
    },
  ],
  recent_updates: [
    {
      update_id: 'UPD_1',
      job_id: 'JOB_SAVED',
      slug: 'sbi-admit-card-release',
      update_type: 'Admit Card',
      update_title: 'SBI Interview Call Letter Out',
      effective_date: '2026-12-26',
    },
  ],
  subscription: {
    is_active: true,
    expiry_date: '2027-02-15',
  },
};

test('personal calendar renders timezone-free split view with urgency grouping and clean links', () => {
  const { html, indexedEvents, exportable } = renderCalendarWorkspace(sampleData, {
    todayIso: '2026-12-22',
    viewMonth: '2026-12',
  });

  assert.doesNotMatch(html, /Timezone|Asia\/Kolkata|\(IST\)|\bIST\b/);
  assert.match(html, /Today &amp; next 7 days/);
  assert.match(html, /January 2027/);
  assert.match(html, /Past dates \(1\)/);
  assert.match(html, /href="\/jobs\/sbi-specialist-2026"/);
  assert.match(html, /href="\/updates\/sbi-admit-card-release"/);
  assert.match(html, /href="\/membership"/);
  assert.match(html, />Saved</);
  assert.match(html, />Applied</);
  assert.match(html, />In 2 days</);
  assert.match(html, />Today</);
  assert.match(html, /Closes 17:00/);

  // Every rendered event button index must resolve cleanly in indexedEvents (prevents broken .ics exports).
  const indices = [...html.matchAll(/data-idx="(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(indices.length >= 6);
  for (const idx of indices) {
    assert.ok(indexedEvents[idx]?.date, `Missing indexed event for data-idx=${idx}`);
  }
  assert.equal(exportable.every((ev) => ev.date >= '2026-12-22'), true);
});

test('personal calendar filters by tracked jobs, category and clicked calendar date', () => {
  const trackedOnly = renderCalendarWorkspace(sampleData, {
    todayIso: '2026-12-22',
    viewMonth: '2026-12',
    filter: 'tracked',
  });
  assert.doesNotMatch(trackedOnly.html, /Junior Engineer Recruitment 2026/);
  assert.match(trackedOnly.html, /DGM, Incident Response/);
  assert.match(trackedOnly.html, /Combined Medical Services Examination 2027/);

  const singleDate = renderCalendarWorkspace(sampleData, {
    todayIso: '2026-12-22',
    viewMonth: '2026-12',
    selectedDate: '2026-12-24',
  });
  assert.match(singleDate.html, /Showing dates on <strong>24 Dec 2026<\/strong> \(1\)/);
  assert.match(singleDate.html, /DGM, Incident Response/);
  assert.doesNotMatch(singleDate.html, /SBI Interview Call Letter Out/);

  const emptyDate = renderCalendarWorkspace(sampleData, {
    todayIso: '2026-12-22',
    viewMonth: '2026-12',
    selectedDate: '2026-12-25',
  });
  assert.match(emptyDate.html, /No events on 25 Dec 2026/);
});

test('dashboard CSS defines responsive calendar split layout without hiding mobile calendar grid', () => {
  const dashCss = fs.readFileSync('public/assets/css/dashboard.css', 'utf8');
  const respCss = fs.readFileSync('public/assets/css/responsive.css', 'utf8');
  assert.match(dashCss, /\.cal-workspace\s*\{/);
  assert.doesNotMatch(respCss, /\.calendar-grid\s*\{\s*display:\s*none/);
});
