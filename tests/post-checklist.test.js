import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCandidateForJob as evaluate,calculateNonOverlappingExperienceMonths as months } from '../functions/_shared/eligibility.js';
import { noticePosts,renderStreams,vacancyTables, experienceHint } from '../public/assets/js/streams.js';
import { isJobVisibleToCandidate } from '../functions/_shared/departmental.js';

const profile={central_category:'OBC',obc_ncl_status:'YES',date_of_birth:'2000-01-02'};
const course={degree_name:'B.Tech',specialisation:'CSE',completion_status:'Completed',completion_date:'2023-01-01'};
const post={name:'Engineer',seats:3,categories:{UR:1,OBC_NCL:2},routes:[{name:'Computer',degrees:['B.Tech'],branches:['Computer Science and Engineering']}],source:'Page 1'};
const work={start_date:'2021-01-01',end_date:'2025-01-01',experience_domain:'Software'};
function check(pools,experience=[],education={type:'QUALIFICATION',use_streams:true},qualifications=[course]) {
  return evaluate({profile,qualifications,experience,
    job:{maximum_age:30,age_cutoff_date:'2026-01-01',category_vacancies:{streams:pools},total_vacancies:pools.reduce((a,p)=>a+p.seats,0)},
    eligibilityRules:[{rule_group_json:{education}}]});
}
test('preferred social science subjects do not give a generic engineering graduate a match or rejection',()=>{
  const result=check([{...post,name:'Social Worker',routes:[{name:'Graduate',degrees:["Bachelor's Degree"],branches:[]}],
    note:'Graduate preferably in Social Work/Sociology/Social Science. Check local residence requirements.'}],[],{type:'MANUAL_VERIFICATION'});
  assert.equal(result.overall_status,'NEEDS_VERIFICATION');
  assert.deepEqual(result.stream_matches,[]);
  assert.deepEqual(result.posts[0].rows,[]);
  assert.equal(result.posts[0].checks.find(r=>r.criterion==='Education').status,'NEEDS_VERIFICATION');
});
test('separate post results, UR access, exact category and relevant experience',()=>{
  const senior={...post,name:'Senior',min_experience_months:36,post_qualification_only:true,experience_domains:['Software']};
  const res=check([post,senior,{...post,name:'Restricted',categories:{SC:3}},{...post,name:'Junior',maximum_age:23}],[work]);
  assert.deepEqual(res.posts.map(p=>p.status),['ELIGIBLE','NOT_ELIGIBLE','NOT_ELIGIBLE','NOT_ELIGIBLE']);
  assert.deepEqual(res.posts[0].categories,['UR','OBC_NCL']);
  assert.equal(res.stream_matches.length,1);
  assert.equal(res.overall_status,'ELIGIBLE');
  assert.equal(check([senior]).posts[0].checks.find(c=>c.criterion==='Experience').status,'MISSING_INFO');
  assert.equal(check([senior],[work],undefined,[{...course,degree_name:'Diploma',completion_date:'2018-01-01'},course]).overall_status,'NOT_ELIGIBLE');
  assert.equal(check([{...senior,min_experience_months:24}],[work]).overall_status,'ELIGIBLE');
  assert.equal(check([{...senior,min_experience_months:24}],[{...work,experience_domain:'Sales'}]).overall_status,'NOT_ELIGIBLE');
});
test('partial category totals cannot exclude a candidate',()=>{
  const partial=check([{...post,categories:{SC:1}}]);
  assert.equal(partial.overall_status,'NEEDS_VERIFICATION');
  assert.deepEqual(partial.posts[0].categories,[]);
});
test('cut-off and overlapping jobs respect complete months',()=>{
  assert.equal(months([work,work],{referenceDateStr:'2023-01-01'}),24);
  assert.equal(months([work],{referenceDateStr:'2022-12-31'}),23);
});
test('each post and category table can be personalised without publishing anyone’s status',()=>{
  const job={notification_id:'N',category_vacancies:{streams:[post,{...post,name:'Second'}],total:{UR:5,SC:1}}};
  const html=renderStreams(job,String)+vacancyTables(job,String)+noticePosts(job,['one','two'].map(slug=>({...job,slug,job_title:slug,publication_status:'PUBLISHED'})),String);
  assert.match(html,/data-sibling="two"/);
  assert.match(html,/data-summary/);
  assert.match(html,/data-category="UR"/);
  assert.doesNotMatch(html,/Not eligible|>Eligible</);
});

test('inferred experience, missing age cut-off tolerance, and departmental filtering work cleanly', () => {
  assert.equal(experienceHint('15 years in information security including incident response.'), 180);
  assert.equal(experienceHint('Two years managing Linux systems. Maximum age 35.'), 24);
  assert.equal(experienceHint('Five years in qualifying accounts, finance, audit or budget work.'), 60);
  assert.equal(experienceHint('Up to 50 years. Two-year term.'), null);

  const sbiLike = {
    job_id: 'JOB_SBI_LIKE',
    maximum_age: 50,
    application_end_date: '2026-12-31',
    qualification_summary: 'Relevant computing degree.',
    experience_summary: 'See the role requirements above.',
    additional_conditions: 'Online portal application.',
    category_vacancies: {
      streams: [{
        name: 'DGM Incident Response',
        seats: 1,
        note: '15 years in information security including incident response.',
        routes: [{ name: 'Qualification', degrees: ['B.Tech'], branches: ['Computer Science and Engineering'] }],
        source: 'Page 2',
      }],
    },
    total_vacancies: 1,
  };
  const passExp = evaluate({
    profile: { date_of_birth: '1980-01-01', central_category: 'UR' },
    qualifications: [course],
    experience: [{ start_date: '2008-01-01', end_date: '2026-01-01', experience_domain: 'Information Security', employment_type: 'Regular' }],
    job: sbiLike,
    eligibilityRules: [{ rule_group_json: { education: { type: 'QUALIFICATION', use_streams: true } } }],
  });
  assert.equal(passExp.overall_status, 'ELIGIBLE');
  assert.equal(passExp.posts[0].checks.find((c) => c.criterion === 'Age').status, 'PASSED');
  assert.equal(passExp.posts[0].checks.find((c) => c.criterion === 'Experience').status, 'PASSED');
  assert.equal(passExp.posts[0].checks.some((c) => c.criterion === 'Other conditions'), false);

  const failExp = evaluate({
    profile: { date_of_birth: '1999-01-01', central_category: 'UR' },
    qualifications: [course],
    experience: [{ start_date: '2022-01-01', end_date: '2025-01-01', experience_domain: 'Cybersecurity', employment_type: 'Regular' }],
    job: sbiLike,
    eligibilityRules: [{ rule_group_json: { education: { type: 'QUALIFICATION', use_streams: true } } }],
  });
  assert.equal(failExp.overall_status, 'NOT_ELIGIBLE');
  assert.equal(failExp.posts[0].checks.find((c) => c.criterion === 'Experience').status, 'FAILED');

  // Departmental-only jobs stay hidden from outsiders and visible to matching department holders
  const cbiJob = {
    job_title: 'CBI DSP Departmental Examination',
    organisation_abbr: 'UPSC',
    organisation_name: 'Union Public Service Commission',
    qualification_summary: 'Limited departmental competitive exam for eligible CBI employees only.',
    additional_conditions: 'Submit through the prescribed departmental channel.',
  };
  const apscConcessionJob = {
    job_title: 'Assistant Accounts Officers',
    organisation_abbr: 'APSC',
    qualification_summary: 'Commerce degree with 55% marks, or 50% for eligible departmental candidates.',
  };
  assert.equal(isJobVisibleToCandidate(cbiJob, { departmental_candidate: 'NO' }, []), false);
  assert.equal(isJobVisibleToCandidate(cbiJob, { departmental_candidate: 'YES', other_conditions: { department: 'Railways' } }, []), false);
  assert.equal(isJobVisibleToCandidate(cbiJob, { departmental_candidate: 'YES', other_conditions: { department: 'CBI' } }, []), true);
  assert.equal(isJobVisibleToCandidate(cbiJob, {}, [{ organisation: 'Central Bureau of Investigation' }]), true);
  assert.equal(isJobVisibleToCandidate(apscConcessionJob, { departmental_candidate: 'NO' }, []), true);
});
