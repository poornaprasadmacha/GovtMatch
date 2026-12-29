import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCandidateForJob,
  calculateNonOverlappingExperienceMonths,
  OVERALL_STATUS,
  COND_STATUS,
} from '../functions/_shared/eligibility.js';

const baseProfile = {
  date_of_birth: '2000-06-10',
  nationality: 'Indian',
  domicile_state: 'Karnataka',
  central_category: 'UR',
};

test('multiple qualifications and alternative pathways (Diploma vs B.Tech)', () => {
  const diplomaOnlyJob = {
    job_id: 'J1',
    minimum_age: 18,
    maximum_age: 30,
    age_cutoff_date: '2026-07-01',
    eligibility_rules: [{
      mandatory: true,
      rule_group_json: {
        education: { type: 'QUALIFICATION', degrees: ['Diploma'], specialisations: ['Civil Engineering'] },
        experience: { min_experience_months: 0 },
      },
    }],
  };

  // Higher degree B.Tech Civil must NOT automatically substitute for Diploma-only post
  const btechOnly = evaluateCandidateForJob({
    profile: baseProfile,
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Civil Engineering', completion_status: 'Completed' }],
    job: diplomaOnlyJob,
    eligibilityRules: diplomaOnlyJob.eligibility_rules,
  });
  assert.equal(btechOnly.overall_status, OVERALL_STATUS.NOT_ELIGIBLE);

  // User having BOTH Diploma and B.Tech qualifies for Diploma post
  const bothQuals = evaluateCandidateForJob({
    profile: baseProfile,
    qualifications: [
      { degree_name: 'Diploma', specialisation: 'Civil Engineering', completion_status: 'Completed' },
      { degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', completion_status: 'Completed' },
    ],
    job: diplomaOnlyJob,
    eligibilityRules: diplomaOnlyJob.eligibility_rules,
  });
  assert.equal(bothQuals.overall_status, OVERALL_STATUS.ELIGIBLE);
});

test('mandatory AND combination (10th + ITI) and NOT exclusion', () => {
  const comboJob = {
    job_id: 'J2',
    minimum_age: 18,
    maximum_age: 30,
    age_cutoff_date: '2026-07-01',
    eligibility_rules: [{
      mandatory: true,
      rule_group_json: {
        education: {
          operator: 'AND',
          rules: [
            { type: 'QUALIFICATION', degrees: ['10th / Matric'] },
            { type: 'QUALIFICATION', degrees: ['ITI Trade Certificate'] },
          ],
        },
        experience: { min_experience_months: 0 },
      },
    }],
  };

  const only10th = evaluateCandidateForJob({
    profile: baseProfile,
    qualifications: [{ degree_name: '10th / Matric', completion_status: 'Completed' }],
    job: comboJob,
    eligibilityRules: comboJob.eligibility_rules,
  });
  assert.equal(only10th.overall_status, OVERALL_STATUS.NOT_ELIGIBLE);

  const both = evaluateCandidateForJob({
    profile: baseProfile,
    qualifications: [
      { degree_name: '10th / Matric', completion_status: 'Completed' },
      { degree_name: 'ITI Trade Certificate', completion_status: 'Completed' },
    ],
    job: comboJob,
    eligibilityRules: comboJob.eligibility_rules,
  });
  assert.equal(both.overall_status, OVERALL_STATUS.ELIGIBLE);
});

test('unknown CGPA conversion triggers NEEDS_VERIFICATION instead of guessed %', () => {
  const job = {
    job_id: 'J3',
    minimum_age: 18,
    maximum_age: 30,
    age_cutoff_date: '2026-07-01',
    eligibility_rules: [{
      mandatory: true,
      rule_group_json: {
        education: { type: 'QUALIFICATION', degrees: ['B.Tech'], specialisations: ['CSE'], min_percentage: 60 },
        experience: { min_experience_months: 0 },
      },
    }],
  };

  const cgpaOnly = evaluateCandidateForJob({
    profile: baseProfile,
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', cgpa: 7.5, cgpa_scale: 10, completion_status: 'Completed' }],
    job,
    eligibilityRules: job.eligibility_rules,
  });
  assert.equal(cgpaOnly.overall_status, OVERALL_STATUS.NEEDS_VERIFICATION);
});

test('unaccepted branch fails and qualification cut-off date is enforced', () => {
  const job = {
    job_id: 'J4',
    minimum_age: 18,
    maximum_age: 30,
    age_cutoff_date: '2026-07-01',
    eligibility_rules: [{
      mandatory: true,
      rule_group_json: {
        education: { type: 'QUALIFICATION', degrees: ['B.Tech'], specialisations: ['Computer Science and Engineering'], completion_cutoff_date: '2025-07-01' },
        experience: { min_experience_months: 0 },
      },
    }],
  };

  const wrongBranch = evaluateCandidateForJob({
    profile: baseProfile,
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Mechanical Engineering', completion_date: '2024-06-01', completion_status: 'Completed' }],
    job,
    eligibilityRules: job.eligibility_rules,
  });
  assert.equal(wrongBranch.overall_status, OVERALL_STATUS.NOT_ELIGIBLE);

  const lateGrad = evaluateCandidateForJob({
    profile: baseProfile,
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', completion_date: '2025-08-15', completion_status: 'Completed' }],
    job,
    eligibilityRules: job.eligibility_rules,
  });
  assert.equal(lateGrad.overall_status, OVERALL_STATUS.NOT_ELIGIBLE);
});

test('overlapping employment intervals are merged and post-qualification experience enforced', () => {
  const experiences = [
    { start_date: '2023-01-01', end_date: '2024-01-01', employment_sector: 'Private', employment_type: 'Regular' },
    { start_date: '2023-06-01', end_date: '2024-06-01', employment_sector: 'Private', employment_type: 'Regular' },
  ];
  // Jan 2023 -> Jun 2024 merged is ~17 months, NOT 24 months
  const months = calculateNonOverlappingExperienceMonths(experiences, { referenceDateStr: '2026-01-01' });
  assert.ok(months >= 16 && months <= 18, `Expected ~17 months, got ${months}`);

  // Post-qualification after 2024-01-01 -> only 5 months
  const postQualMonths = calculateNonOverlappingExperienceMonths(experiences, {
    postQualificationAfterDate: '2024-01-01',
    referenceDateStr: '2026-01-01',
  });
  assert.ok(postQualMonths >= 4 && postQualMonths <= 6, `Expected ~5 months, got ${postQualMonths}`);
});

test('domicile check and missing profile info never return ELIGIBLE', () => {
  const stateJob = {
    job_id: 'J5',
    minimum_age: 18,
    maximum_age: 35,
    age_cutoff_date: '2026-07-01',
    eligibility_rules: [{
      mandatory: true,
      rule_group_json: {
        education: { type: 'QUALIFICATION', degrees: ['B.Tech'] },
        meta: { required_domicile_states: ['Maharashtra'] },
      },
    }],
  };

  const wrongDomicile = evaluateCandidateForJob({
    profile: baseProfile, // Karnataka
    qualifications: [{ degree_name: 'B.Tech', completion_status: 'Completed' }],
    job: stateJob,
    eligibilityRules: stateJob.eligibility_rules,
  });
  assert.equal(wrongDomicile.overall_status, OVERALL_STATUS.NOT_ELIGIBLE);

  const missingDob = evaluateCandidateForJob({
    profile: { domicile_state: 'Maharashtra', central_category: 'UR' },
    qualifications: [{ degree_name: 'B.Tech', completion_status: 'Completed' }],
    job: stateJob,
    eligibilityRules: stateJob.eligibility_rules,
  });
  assert.equal(missingDob.overall_status, OVERALL_STATUS.POTENTIALLY_ELIGIBLE);
});

test('manual verification rule condition sets NEEDS_VERIFICATION', () => {
  const job = {
    job_id: 'J6',
    minimum_age: 18,
    maximum_age: 30,
    age_cutoff_date: '2026-07-01',
    eligibility_rules: [{
      mandatory: true,
      rule_group_json: {
        education: { type: 'MANUAL_VERIFICATION', description: 'Check equivalence certificate.' },
      },
    }],
  };
  const res = evaluateCandidateForJob({
    profile: baseProfile,
    qualifications: [{ degree_name: 'B.Tech', completion_status: 'Completed' }],
    job,
    eligibilityRules: job.eligibility_rules,
  });
  assert.equal(res.overall_status, OVERALL_STATUS.NEEDS_VERIFICATION);
  const eduItem = res.rule_results.find((r) => r.criterion === 'Educational Qualification');
  assert.equal(eduItem.status, COND_STATUS.NEEDS_VERIFICATION);
});

test('stream requiring GATE marks candidate without GATE as NOT_ELIGIBLE', () => {
  const job = {
    job_id: 'J_GATE_STREAM',
    job_title: 'Junior Research Fellows',
    minimum_age: 18,
    maximum_age: 28,
    age_cutoff_date: '2026-12-31',
    total_vacancies: 18,
    eligibility_rules: [{ mandatory: true, rule_group_json: { education: { type: 'QUALIFICATION', use_streams: true } } }],
    category_vacancies_json: JSON.stringify({
      streams: [{
        name: 'Computer Science',
        seats: 18,
        routes: [{
          name: 'Computer Science - Graduate with GATE',
          degrees: ['B.Tech', 'B.E.'],
          branches: ['Computer Science and Engineering'],
        }],
      }],
    }),
  };
  const noGate = evaluateCandidateForJob({
    profile: { ...baseProfile, date_of_birth: '2003-07-07' },
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', completion_status: 'Completed' }],
    certifications: [],
    job,
    eligibilityRules: job.eligibility_rules,
  });
  assert.equal(noGate.overall_status, OVERALL_STATUS.NOT_ELIGIBLE);
  assert.equal(noGate.rule_results.find((r) => r.criterion === 'GATE Qualification')?.status, COND_STATUS.FAILED);

  const withGate = evaluateCandidateForJob({
    profile: { ...baseProfile, date_of_birth: '2003-07-07' },
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', completion_status: 'Completed' }],
    certifications: [{ certification_type: 'GATE', paper: 'CS', score: 650 }],
    job,
    eligibilityRules: job.eligibility_rules,
  });
  assert.equal(withGate.overall_status, OVERALL_STATUS.ELIGIBLE);
});

test('JRF requiring GATE/UGC-NET (GATE 2027 allowed) never marks candidate without GATE or NET as ELIGIBLE', () => {
  const job = {
    job_id: 'JOB-IITJ-JRF',
    job_title: 'Junior Research Fellow (JRF)',
    minimum_age: 18,
    maximum_age: 28,
    age_cutoff_date: '2026-12-30',
    qualification_summary: 'B.Tech/M.Tech in CSE with valid GATE/UGC-NET (GATE 2027 allowed)',
    category_vacancies_json: {
      streams: [{
        name: 'Junior Research Fellow - Option B',
        routes: [{
          name: 'B.Tech / M.Tech CSE',
          degrees: ['B.Tech', 'M.Tech'],
          branches: ['Computer Science and Engineering'],
        }],
      }],
    },
    eligibility_rules: [{
      rule_id: 'R-JRF',
      minimum_age: 18,
      maximum_age: 28,
      age_cutoff_date: '2026-12-30',
      rule_group_json: {
        education: { use_streams: true },
      },
    }],
  };
  const withoutExam = evaluateCandidateForJob({
    profile: { ...baseProfile, date_of_birth: '2003-07-07' },
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', completion_status: 'Completed' }],
    certifications: [],
    job,
    eligibilityRules: job.eligibility_rules,
  });
  assert.notEqual(withoutExam.overall_status, OVERALL_STATUS.ELIGIBLE);
  const check = withoutExam.rule_results.find((r) => r.criterion === 'GATE / NET Qualification');
  assert.equal(check?.status, COND_STATUS.MISSING_INFO);
  assert.equal(check?.cert_prompt?.allows_2027, true);

  const withNet = evaluateCandidateForJob({
    profile: { ...baseProfile, date_of_birth: '2003-07-07' },
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', completion_status: 'Completed' }],
    certifications: [{ certification_type: 'UGC-NET', certification_name: 'Computer Science', score: 'Qualified' }],
    job,
    eligibilityRules: job.eligibility_rules,
  });
  assert.equal(withNet.overall_status, OVERALL_STATUS.ELIGIBLE);

  const declaredNo = evaluateCandidateForJob({
    profile: {
      ...baseProfile,
      date_of_birth: '2003-07-07',
      other_conditions: { declared_missing: { GATE: true, 'UGC-NET': true, 'CSIR-NET': true } },
    },
    qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', completion_status: 'Completed' }],
    certifications: [],
    job,
    eligibilityRules: job.eligibility_rules,
  });
  assert.equal(declaredNo.overall_status, OVERALL_STATUS.NOT_ELIGIBLE);
  assert.equal(declaredNo.rule_results.find((r) => r.criterion === 'GATE / NET Qualification')?.status, COND_STATUS.FAILED);
});
