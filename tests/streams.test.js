import test from 'node:test';
import assert from 'node:assert/strict';
import {matchStreams,validateStreams,renderStreams,streamsOf,vacancyTables} from '../public/assets/js/streams.js';
import {filterJobListings} from '../functions/_shared/jobFilters.js';
import {evaluateCandidateForJob} from '../functions/_shared/eligibility.js';

const pools=[{name:'Graduate',seats:8,source:'Page 1',categories:{UR:5,SC:3},horizontal:{PwBD:1},routes:[
  {name:'Computer',degrees:['B.Tech','B.E.'],branches:['Computer Science and Engineering'],min:60,since:'2022-04-01'},
  {name:'Mechanical',degrees:['B.Tech'],branches:['Mechanical Engineering']}
]},{name:'Technician',seats:2,source:'Page 2',routes:[{name:'Civil',degrees:['Diploma'],branches:['Civil Engineering']}]}];
const job={total_vacancies:10,category_vacancies_json:JSON.stringify({streams:pools})};
const q=(degree_name,specialisation,percentage=70)=>({degree_name,specialisation,percentage,completion_status:'Completed',completion_date:'2022-04-01'});
const match=(...qs)=>matchStreams(pools,qs).matches;
test('a single completed qualification must supply course, branch, marks and passing date',()=>{
  assert.equal(match(q('BTech','Civil'),q('Diploma','CSE')).length,0);
  assert.equal(match(q('BTech','IT'),q('BTech','CS')).length,0);
  assert.equal(match(q('BTech','Computer Engineering')).length,1);
  assert.equal(match(q('BTech','CSE',59),q('BTech','Civil',95)).length,0);
  assert.equal(match({...q('B.Tech','CSE'),completion_date:'2022-03-31'}).length,0);
  assert.deepEqual(match(q('Bachelor of Technology','Computer Science & Engg'),q('Polytechnic Diploma','Civil')).map(m=>m.name),['Computer','Civil']);
  assert.equal(match(q('B.Tech CSE',''))[0].seats,8);
  assert.equal(matchStreams(pools,[q('Diploma','')]).unknown,true);
  assert.deepEqual(match({...q('B.Tech','CSE'),completion_date:''})[0].check,['passing date']);
});
test('paired search filters cannot combine independent vacancy groups',()=>{
  const find=s=>filterJobListings([job],new URLSearchParams(s)).length;
  assert.equal(find('qualification=Diploma&specialisation=CSE'),0);
  assert.equal(find('qualification=B.Tech&specialisation=CSE'),1);
  assert.equal(find('q=B.Tech+Civil'),0);
  assert.equal(find('q=CS'),0);
  assert.equal(find('q=CSE'),1);
});
test('shared seats count once and horizontal reservations do not add seats',()=>{
  assert.equal(validateStreams(pools,10),10);
  assert.throws(()=>validateStreams(pools,9));
  assert.throws(()=>validateStreams([{...pools[0],categories:{UR:7}}],8));
  assert.throws(()=>validateStreams([{...pools[0],horizontal:{PwBD:9}}],8));
  assert.deepEqual(streamsOf(job),pools);
  const html=renderStreams(job,String);
  assert.equal(html.split('8 seats').length,2);
  assert.match(html,/Seats shared/);
  assert.equal(renderStreams({},String),'');
});
test('review-only posts never automatically qualify and private qualification indexes stay private',()=>{
  const evaluate=(education,qualifications)=>evaluateCandidateForJob({job,qualifications,eligibilityRules:[{rule_group_json:JSON.stringify({education})}]});
  const checked=evaluate({type:'MANUAL_VERIFICATION'},[q('B.Tech','CSE')]);
  assert.notEqual(checked.overall_status,'ELIGIBLE');
  assert.equal(checked.stream_matches.length,1);
  assert.equal('qualified' in checked.stream_matches[0],false);
  const rule={type:'QUALIFICATION',use_streams:true,min_percentage:80};
  const run=qs=>evaluate(rule,qs).rule_results.find(x=>x.criterion==='Educational Qualification').status;
  assert.equal(run([q('B.Tech','CSE',65),q('B.Tech','CSE',90)]),'PASSED');
  assert.equal(run([q('B.Tech','CSE',65),q('B.Tech','Civil',90)]),'FAILED');
});
test('stream tables preserve shared dates, source, reservations and personal highlights',()=>{
  const streams=pools.map(p=>({...p,source:'Page 6',routes:p.routes.map(r=>({...r,since:'2022-04-01',branches:['Civil','Mechanical','Electrical','Computer']}))}));
  const html=renderStreams({category_vacancies:{streams}},String,[{row:'0-1'}]);
  assert.equal(html.split('1 Apr 2022').length,2);
  assert.equal(html.split('Page 6').length,2);
  assert.match(html,/<th scope="col">PwBD<\/th>/);
  assert.match(html,/data-stream="0-1" class="stream-route is-match"/);
  assert.doesNotMatch(html,/<details|<summary|more branches/);
  assert.match(html,/<li>Computer<\/li>/);
});

test('hide unreported categories and empty columns, preserve real reservation counts',()=>{
  for(const data of [{total:50},{streams:pools},{UR:0,SC:0},{total:{UR:null,SC:''}},{fresh:{},backlog:{}}]){
    assert.equal(vacancyTables({category_vacancies:data},String),'');
  }
  const counts={UR:5,SC:3,ST:0};
  const one={category_vacancies:{total:counts,streams:[{...pools[0],categories:counts}]}};
  assert.equal(vacancyTables(one,String),'');
  assert.match(renderStreams(one,String),/ST 0/);
  assert.doesNotMatch(renderStreams(job,String),/>Experience<|more branches/);
  const text=renderStreams({category_vacancies:{streams:[{...pools[1],seats:null,note:'Interview only',routes:[]}]}},String);
  assert.match(text,/Interview only/);
  assert.doesNotMatch(text,/stream-counts|Count unconfirmed|Check the criteria/);
});
