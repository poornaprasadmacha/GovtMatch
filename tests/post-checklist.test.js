import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCandidateForJob as evaluate,calculateNonOverlappingExperienceMonths as months } from '../functions/_shared/eligibility.js';
import { noticePosts,renderStreams,vacancyTables } from '../public/assets/js/streams.js';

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
