import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  getTimeGreeting,
  computeDashboardSubtitle,
  renderDashboardWorkspace,
} from '../public/assets/js/dashboard.js';
import {
  getApplicationStage,
  renderApplicationsWorkspace,
} from '../public/assets/js/profile.js';

const sampleDash = {
  user: { full_name: 'Asha Devi', email: 'asha@example.org', is_premium: true },
  profile: { gender: 'Female', date_of_birth: '2000-05-10', domicile_state: 'Telangana', central_category: 'UR' },
  profile_completion: { percentage: 85, missing_fields: ['Job category preferences'] },
  stats: {
    eligible_jobs: 4,
    new_matching_jobs: 2,
    closing_soon: 1,
    saved_jobs: 1,
    applied_jobs: 3,
  },
  saved_jobs: [{ job_id: 'JOB_1' }],
  applications: [{ application_id: 'A1', job_id: 'JOB_1' }],
  recommended_jobs: [
    {
      job_id: 'JOB_1',
      slug: 'sbi-specialist-2026',
      organisation_name: 'State Bank of India',
      job_title: 'DGM, Incident Response',
      computed_application_status: 'OPEN',
      application_end_date: '2026-12-31',
      total_vacancies: 2,
      eligibility_status: 'ELIGIBLE',
    },
  ],
  closing_soon_jobs: [
    {
      job_id: 'JOB_2',
      slug: 'upsc-cms-2026',
      job_title: 'Combined Medical Services Examination 2026',
      application_end_date: '2026-12-24',
    },
  ],
  recent_updates: [
    {
      update_id: 'UPD_1',
      slug: 'rrb-je-admit-card',
      update_type: 'Admit Card',
      update_title: 'RRB Junior Engineer CBT-1 Admit Card Out',
      effective_date: '2026-12-25',
    },
  ],
};

test('time-of-day greeting handles morning, afternoon, evening and night reliably', () => {
  assert.equal(getTimeGreeting(new Date(2026, 11, 22, 5, 0)), 'Good morning');
  assert.equal(getTimeGreeting(new Date(2026, 11, 22, 11, 59)), 'Good morning');
  assert.equal(getTimeGreeting(new Date(2026, 11, 22, 12, 0)), 'Good afternoon');
  assert.equal(getTimeGreeting(new Date(2026, 11, 22, 16, 59)), 'Good afternoon');
  assert.equal(getTimeGreeting(new Date(2026, 11, 22, 17, 0)), 'Good evening');
  assert.equal(getTimeGreeting(new Date(2026, 11, 22, 20, 59)), 'Good evening');
  assert.equal(getTimeGreeting(new Date(2026, 11, 22, 21, 0)), 'Good night');
  assert.equal(getTimeGreeting(new Date(2026, 11, 22, 4, 59)), 'Good night');
});

test('dashboard workspace renders personalized greeting, 4 KPI metrics and canonical links', () => {
  const { html } = renderDashboardWorkspace(sampleDash, {
    sessionUser: sampleDash.user,
    date: new Date(2026, 11, 22, 22, 30),
    now: Date.parse('2026-12-22T12:00:00Z'),
  });

  assert.match(html, /Good night, Asha/);
  assert.match(html, /1 application closing within 7 days · 4 active eligible matches\./);
  assert.match(html, /Eligible matches/);
  assert.match(html, /Closing in 7 days/);
  assert.match(html, /Saved jobs/);
  assert.match(html, /Applications/);
  assert.match(html, /Profile 85% complete/);
  assert.match(html, /Next: Job category preferences/);
  assert.match(html, /class="dash-hero-card"/);
  assert.match(html, /class="dash-stats-strip"/);
  assert.match(html, /class="dash-view-tabs"/);
  assert.match(html, /class="dash-aside-tabs"/);
  assert.doesNotMatch(html, /dash-summary-banner|dash-completion-card|dashboard-links/);
  assert.match(html, /href="\/jobs\/upsc-cms-2026"/);
  assert.match(html, /<div class="job-feed" role="list" aria-label="Recommended jobs">/);
  assert.doesNotMatch(html, /<table class="jobs-table"/);
  assert.match(html, /<article class="job-item"[^>]*data-job-id=/);
  assert.match(html, /31-12-2026/);
  assert.match(html, /Detail<\/span>/);
  assert.match(html, /9 days left/);
  assert.match(html, /2 days left/);
  assert.match(html, /href="\/updates\/rrb-je-admit-card"/);
  assert.doesNotMatch(html, />Hi, Asha</);
});

test('dashboard subtitle adapts gracefully when there are no urgent deadlines or matches', () => {
  assert.equal(
    computeDashboardSubtitle({ stats: { closing_soon: 0, eligible_jobs: 0 }, profile_completion: { percentage: 60 } }),
    'Complete your profile to match against live recruitment notices.'
  );
  assert.equal(
    computeDashboardSubtitle({ stats: { closing_soon: 0, eligible_jobs: 0 }, profile_completion: { percentage: 100 } }),
    'Track openings, deadlines and official updates from your workspace.'
  );
});

test('application tracker hides complexity behind collapsible cards and stage filters', () => {
  assert.equal(getApplicationStage('Planning to apply'), 'plan');
  assert.equal(getApplicationStage('Admit card released'), 'active');
  assert.equal(getApplicationStage('Shortlisted'), 'success');
  assert.equal(getApplicationStage('Withdrawn'), 'closed');

  const emptyHtml = renderApplicationsWorkspace([]);
  assert.match(emptyHtml, /No applications tracked yet/);
  assert.match(emptyHtml, /href="\/jobs"/);

  const sampleApps = [
    {
      application_id: 'APP_1',
      job_id: 'JOB_1',
      application_status: 'Admit card released',
      applied_date: '2026-12-10',
      application_reference: 'REG-2026-108',
      notes: 'Centre in Hyderabad',
      job: {
        job_id: 'JOB_1',
        slug: 'sbi-dgm-2026',
        organisation_slug: 'sbi',
        organisation_abbr: 'SBI',
        organisation_name: 'State Bank of India',
        job_title: 'DGM, Incident Response',
        application_end_date: '2099-12-31',
        application_url: 'https://sbi.co.in/careers',
      },
    },
    {
      application_id: 'APP_2',
      job_id: 'JOB_2',
      application_status: 'Planning to apply',
      job: {
        job_id: 'JOB_2',
        slug: 'barc-scientific-2026',
        organisation_abbr: 'BARC',
        organisation_name: 'Bhabha Atomic Research Centre',
        job_title: 'Scientific Officer Training',
        application_end_date: '2099-11-15',
      },
    },
  ];

  const html = renderApplicationsWorkspace(sampleApps, {
    statuses: ['Planning to apply', 'Applied', 'Admit card released'],
  });
  assert.match(html, /class="tracker-list"/);
  assert.match(html, /src="\/assets\/images\/organisations\/sbi\.svg"/);
  assert.match(html, /Ref: REG-2026-108/);
  assert.match(html, /Centre in Hyderabad/);
  assert.match(html, /href="https:\/\/sbi\.co\.in\/careers"/);
  assert.match(html, /data-tracker-filter="plan"/);
  assert.match(html, /data-tracker-filter="active"/);
  assert.match(html, /<div class="tracker-editor" hidden>/);

  const filteredHtml = renderApplicationsWorkspace(sampleApps, {
    statuses: ['Planning to apply', 'Applied', 'Admit card released'],
    activeFilter: 'plan',
    expandedId: 'APP_2',
  });
  assert.doesNotMatch(filteredHtml, /REG-2026-108/);
  assert.match(filteredHtml, /Scientific Officer Training/);
  assert.match(filteredHtml, /class="tracker-card is-expanded"[^>]*data-app-id="APP_2"/);
  assert.match(filteredHtml, /<div class="tracker-editor" >/);

  const dashCss = readFileSync('public/assets/css/dashboard.css', 'utf8');
  assert.match(dashCss, /\.dash-hero-card\s*\{[^}]*linear-gradient/);
  assert.match(dashCss, /\.tracker-list\s*\{[^}]*linear-gradient/);
  assert.doesNotMatch(dashCss, /box-shadow/i);
});
