import { sqlQuery } from './databaseClient.js';
import { evaluateCandidateForJob, OVERALL_STATUS } from './eligibility.js';
import { parseList, cleanCategories } from './notificationPolicy.js';

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g,'');
const json = (v,fallback) => { try { return typeof v==='string'?JSON.parse(v):v || fallback; } catch { return fallback; } };
function profile(c) {
  return { date_of_birth:c.date_of_birth || '', gender:c.gender || '', nationality:c.nationality || 'Indian',
    domicile_state:c.domicile_state || '', central_category:c.central_category || '', state_category:c.state_category || '',
    obc_ncl_status:c.obc_ncl_status || '', pwbd_status:c.pwbd_status || 'NO', disability_category:c.disability_category || '',
    ex_serviceman:c.ex_serviceman || 'NO', government_employee:c.government_employee || 'NO',
    departmental_candidate:c.departmental_candidate || 'NO', other_conditions:json(c.other_conditions_json,{}) };
}
export async function targetContext(env, users, events) {
  const ids=users.map(x=>x.user_id), jobs=[...new Set(events.map(x=>x.job_id).filter(Boolean))];
  const notices=[...new Set(events.filter(x=>!x.job_id).map(x=>x.notification_id).filter(Boolean))];
  const exams=[...new Set(events.map(x=>x.exam_instance_id).filter(Boolean))];
  const empty = {rows:[]};
  const jobRows=jobs.length || notices.length?await sqlQuery(env,"SELECT j.*,o.organisation_name,o.abbreviation FROM job_posts j LEFT JOIN organisations o ON o.organisation_id=j.organisation_id WHERE j.publication_status='PUBLISHED' AND (j.job_id=ANY($1::text[]) OR j.notification_id=ANY($2::text[]))",[jobs,notices]):empty;
  const jobIds=jobRows.rows.map(x=>x.job_id);
  const [quals,exp,certs,rules,relax,subscriptions] = await Promise.all([
    ids.length?sqlQuery(env,'SELECT * FROM user_qualifications WHERE user_id=ANY($1::text[])',[ids]):empty,
    ids.length?sqlQuery(env,'SELECT * FROM user_experience WHERE user_id=ANY($1::text[])',[ids]):empty,
    ids.length?sqlQuery(env,'SELECT * FROM user_certifications WHERE user_id=ANY($1::text[])',[ids]):empty,
    jobIds.length?sqlQuery(env,'SELECT * FROM eligibility_rules WHERE job_id=ANY($1::text[]) ORDER BY rule_version DESC',[jobIds]):empty,
    jobIds.length?sqlQuery(env,'SELECT * FROM age_relaxations WHERE job_id=ANY($1::text[])',[jobIds]):empty,
    exams.length&&ids.length?sqlQuery(env,'SELECT user_id,exam_instance_id FROM exam_update_subscriptions WHERE active=TRUE AND user_id=ANY($1::text[]) AND exam_instance_id=ANY($2::text[])',[ids,exams]):empty
  ]);
  const jobsMap=new Map(jobRows.rows.map(x=>[x.job_id,x]));
  const by=(rows,key,id)=>rows.filter(x=>x[key]===id);
  const subSet=new Set(subscriptions.rows.map(x=>x.user_id+':'+x.exam_instance_id));
  function matchesJob(user,event,job) {
    if (['NEW_JOB','DEADLINE'].includes(event.category) && job.application_end_date && job.application_end_date < new Date(Date.now()+330*60000).toISOString().slice(0,10)) return false;
    if (user.all_notifications) return true;
    const intersects=(prefs,values)=>!prefs.length || prefs.some(p=>values.some(v=>norm(v)===norm(p)));
    if (!intersects(parseList(user.recruitment_categories_json),[job.recruitment_category,job.recruitment_scope])) return false;
    const states=parseList(user.preferred_states_json), locations=parseList(job.locations_json);
    if (states.length && !states.some(x=>norm(x)==='allindia') &&
      (!locations.length || (!locations.some(x=>norm(x)==='allindia') && !intersects(states,locations)))) return false;
    if (!intersects(parseList(user.departments_json),[job.department])) return false;
    const scopes=[job.recruitment_scope,job.recruitment_category,job.department];
    const text=[...scopes,job.organisation_name,job.abbreviation,job.job_title].join(' ').toLowerCase();
    if (/railway|\brrb\b/.test(text)) scopes.push('RAILWAY');
    if (/bank|\bibps\b|\bsbi\b/.test(text)) scopes.push('BANKING');
    if (/technical|engineering|engineer/.test(text) || parseList(job.accepted_branches_json).length) scopes.push('TECHNICAL');
    if (/\bssc\b|staff selection commission/.test(text)) scopes.push('SSC');
    if (/\bupsc\b|union public service commission/.test(text)) scopes.push('UPSC');
    if (!intersects(parseList(user.scopes_json),scopes)) return false;
    const selection=parseList(user.selection_process_json), process=parseList(job.selection_process_json);
    if (selection.length && process.length && !intersects(selection,process)) return false;
    if (!intersects(parseList(user.employment_types_json),[job.employment_type])) return false;
    try {
      const result=evaluateCandidateForJob({userId:user.user_id,profile:profile(user),
        qualifications:by(quals.rows,'user_id',user.user_id),experience:by(exp.rows,'user_id',user.user_id),
        certifications:by(certs.rows,'user_id',user.user_id),job,
        eligibilityRules:by(rules.rows,'job_id',job.job_id),ageRelaxations:by(relax.rows,'job_id',job.job_id)});
      return result.overall_status===OVERALL_STATUS.ELIGIBLE;
    } catch { return false; }
  }
  return (user,event) => {
    if (!cleanCategories(user.categories_json).includes(event.category)) return false;
    if (event.exam_instance_id && !subSet.has(user.user_id+':'+event.exam_instance_id)) return false;
    if (event.job_id) {
      const job=jobsMap.get(event.job_id);
      return Boolean(job && matchesJob(user,event,job));
    }
    if (event.notification_id) {
      const related=jobRows.rows.filter(j=>j.notification_id===event.notification_id);
      if (related.length) return related.some(j=>matchesJob(user,event,j));
    }
    return Boolean(user.all_notifications || event.exam_instance_id);
  };
}
export const targetUserSelect = `SELECT u.user_id,u.email,u.full_name,p.push_enabled,p.email_enabled,p.all_notifications,
  p.categories_json,p.departments_json,p.scopes_json,p.consent_at,p.push_consent_at,p.email_consent_at,p.digest_checked_at,
  up.date_of_birth,up.gender,up.nationality,up.domicile_state,up.central_category,up.state_category,
  up.obc_ncl_status,up.pwbd_status,up.disability_category,up.ex_serviceman,up.government_employee,
  up.departmental_candidate,up.other_conditions_json,
  pref.preferred_states_json,pref.recruitment_categories_json,pref.selection_process_json,pref.employment_types_json
  FROM users u JOIN notification_preferences p ON p.user_id=u.user_id
  LEFT JOIN user_profiles up ON up.user_id=u.user_id LEFT JOIN user_preferences pref ON pref.user_id=u.user_id`;

// Publication and deadlines may change after an event was queued.
export async function visibleEvents(env,events) {
  const ids=key=>[...new Set(events.map(e=>e[key]).filter(Boolean))];
  const jobIds=ids('job_id'), noticeIds=ids('notification_id'), examIds=ids('exam_instance_id');
  const slugs=[...new Set(events.filter(e=>e.path.startsWith('/updates/')).map(e=>e.path.slice(9)))];
  const empty={rows:[]};
  const [jobs,notices,exams,updates]=await Promise.all([
    jobIds.length?sqlQuery(env,"SELECT job_id,application_end_date FROM job_posts WHERE publication_status='PUBLISHED' AND job_id=ANY($1::text[])",[jobIds]):empty,
    noticeIds.length?sqlQuery(env,"SELECT notification_id FROM notifications WHERE publication_status='PUBLISHED' AND notification_id=ANY($1::text[])",[noticeIds]):empty,
    examIds.length?sqlQuery(env,"SELECT i.exam_instance_id FROM exam_instances i JOIN exams e ON e.exam_id=i.exam_id WHERE e.publication_status='PUBLISHED' AND i.exam_instance_id=ANY($1::text[])",[examIds]):empty,
    slugs.length?sqlQuery(env,'SELECT slug FROM job_updates WHERE slug=ANY($1::text[])',[slugs]):empty
  ]);
  const jobMap=new Map(jobs.rows.map(j=>[j.job_id,j]));
  const noticeSet=new Set(notices.rows.map(n=>n.notification_id)), examSet=new Set(exams.rows.map(e=>e.exam_instance_id));
  const updateSet=new Set(updates.rows.map(u=>u.slug));
  const today=new Date(Date.now()+330*60000).toISOString().slice(0,10);
  return events.filter(e=>{
    if (e.job_id && !jobMap.has(e.job_id)) return false;
    if (e.notification_id && !noticeSet.has(e.notification_id)) return false;
    if (e.exam_instance_id && !examSet.has(e.exam_instance_id)) return false;
    if (e.path.startsWith('/updates/') && !updateSet.has(e.path.slice(9))) return false;
    const end=jobMap.get(e.job_id)?.application_end_date;
    if (['NEW_JOB','DEADLINE'].includes(e.category) && end && end<today) return false;
    if (e.category==='DEADLINE' && end && e.relevant_date!==end) return false;
    return true;
  });
}
