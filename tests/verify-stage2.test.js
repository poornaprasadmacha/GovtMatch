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

const eval1 = evaluateCandidateForJob({
  profile: baseProfile,
  qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', cgpa: 7.5, cgpa_scale: 10, completion_status: 'Completed' }],
  job,
  eligibilityRules: job.eligibility_rules,
});

console.log('Test 1 - CGPA without percentage:', eval1.overall_status, 'status_label:', eval1.status_label);
console.log('unlock_questions count:', eval1.unlock_questions.length);
console.log('stage1_verdict count:', eval1.stage1_verdict.length);
console.log('stage2_relevance_score:', eval1.stage2_relevance_score);
console.log('unlock_questions:', JSON.stringify(eval1.unlock_questions, null, 2));

const eval2 = evaluateCandidateForJob({
  profile: { ...baseProfile },
  qualifications: [{ degree_name: 'B.Tech', specialisation: 'Computer Science and Engineering', percentage: 65, completion_status: 'Completed' }],
  job,
  eligibilityRules: job.eligibility_rules,
});

console.log('Test 2 - Percentage provided:', eval2.overall_status, 'status_label:', eval2.status_label);
console.log('unlock_questions count:', eval2.unlock_questions.length);
console.log('stage1_verdict count:', eval2.stage1_verdict.length);
console.log('stage2_relevance_score:', eval2.stage2_relevance_score);