import { evaluateCandidateForJob } from '../functions/_shared/eligibility.js';

const baseProfile = { date_of_birth: '1995-06-15', nationality: 'Indian', domicile_state: 'Karnataka', central_category: 'OBC', pwbd_status: 'NO' };
const ruleGroup = { education: { type: 'QUALIFICATION', degrees: ['B.Tech'], specialisations: ['CSE'], min_percentage: 60 }, experience: { min_experience_months: 0 } };
const job = {
  job_id: 'J1',
  minimum_age: 18,
  maximum_age: 40,
  age_cutoff_date: '2026-07-01',
  eligibility_rules: [{ mandatory: true, rule_group_json: ruleGroup }],
};

// CGPA without percentage
const eval1 = evaluateCandidateForJob({
  profile: baseProfile,
  qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', cgpa: 7.5, cgpa_scale: 10, completion_status: 'Completed' }],
  job,
  eligibilityRules: job.eligibility_rules,
});
console.log('CGPA only:', eval1.overall_status, '| unlock_questions:', eval1.unlock_questions.length, '| stage1_verdict:', eval1.stage1_verdict.length);

// Percentage provided
const eval2 = evaluateCandidateForJob({
  profile: { ...baseProfile },
  qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', percentage: 65, completion_status: 'Completed' }],
  job,
  eligibilityRules: job.eligibility_rules,
});
console.log('Percentage provided:', eval2.overall_status, '| unlock_questions:', eval2.unlock_questions.length, '| stage1_verdict:', eval2.stage1_verdict.length);

// Deputation gate test - government employee with deputation-required job
const depJob = {
  ...job,
  job_id: 'J2',
  eligibility_rules: [{ mandatory: true, rule_group_json: { ...ruleGroup, meta: { requires_deputation: true } } }],
};
const eval3 = evaluateCandidateForJob({
  profile: { ...baseProfile, government_employee: 'YES' },
  qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', percentage: 65, completion_status: 'Completed' }],
  job: depJob,
  eligibilityRules: depJob.eligibility_rules,
});
console.log('Deputation gate:', eval3.overall_status, '| unlock_questions:', eval3.unlock_questions.length, '| criteria:', eval3.rule_results.map(r => r.criterion).join(', '));