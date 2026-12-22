// A pool owns the seats. Routes within it are alternative ways to qualify.
const compact = value => String(value ?? '').toLowerCase().replace(/&/g,'and')
  .replace(/\bengg\b/g,'engineering').replace(/[^\p{L}\p{N}]/gu,'');
const aliases = groups => new Map(groups.flatMap(g => g.map(label => [compact(label),compact(g[0])])));
const courses = aliases([
  ['BTech','Bachelor of Technology'],['BE','Bachelor of Engineering'],
  ['MTech','Master of Technology'],['ME','Master of Engineering'],
  ['Diploma','Polytechnic Diploma','Diploma in Engineering','Engineering Diploma'],
  ['BSc','Bachelor of Science'],['MSc','Master of Science'],['BCom','Bachelor of Commerce'],
  ['BCA','Bachelor of Computer Applications','Bachelor of Computer Application'],
  ['BBA','Bachelor of Business Administration'],['BArch','Bachelor of Architecture'],
  ['MCA','Master of Computer Applications'],['ITI','ITI Trade Certificate'],
  ['8th','8th Pass','8th Standard'],['10th','10th / Matric','10th / SSC'],['12th','12th / HSC','12th / Intermediate']
]);
const disciplines = aliases([
  ['CSE','Computer Science and Engineering','Computer Science Engineering','Computer Science and Engg'],
  ['CS','Computer Science'],['IT','Information Technology'],['AI','Artificial Intelligence'],
  ['ECE','Electronics and Communication','Electronics and Communication Engineering'],
  ['EEE','Electrical and Electronics Engineering'],['EE','Electrical Engineering','Electrical'],
  ['Mechanical Engineering','Mechanical','Mech'],['Civil Engineering','Civil'],
  ['Instrumentation Engineering','Instrumentation'],['Chemical Engineering','Chemical']
]);
const key = (map,v) => map.get(compact(v)) || compact(v);
const degree = v => key(courses,v);
const branch = v => key(disciplines,v);
const types = {
  engineeringdegree:['btech','be'], polytechnicdiploma:['diploma'],
  bachelorsdegree:['btech','be','bsc','ba','bca','bba','bcom','barch','bms','bsw','bpharm','mbbs','llb'],
  mastersdegree:['mtech','me','msc','ma','mca','mba','mcom','llm']
};
export const knownBranch = value => disciplines.has(compact(value));
export function streamsOf(job) {
  try {
    const raw = job.category_vacancies_json ?? job.category_vacancies;
    const pools = (typeof raw === 'string' ? JSON.parse(raw) : raw)?.streams;
    return Array.isArray(pools) ? pools : [];
  } catch { return []; }
}

export function validateStreams(pools,total) {
  const fail = msg => { throw new Error(msg); };
  if (!Array.isArray(pools) || pools.length > 200) fail('Check the stream list.');
  const seen = new Set();
  let seats = 0;
  for (const p of pools) {
    const label = v => typeof v === 'string' && v.trim() && v.length <= 180;
    const count = v => Number.isSafeInteger(v) && v >= 0;
    if (!label(p.name) || seen.has(compact(p.name))) fail('Enter a unique name for each vacancy group.');
    seen.add(compact(p.name));
    if (!(p.seats===null && !total) && (!count(p.seats) || !p.seats)) fail('Enter the number of seats in '+p.name+'.');
    seats += p.seats;
    for (const [field,values] of [['categories',p.categories],['horizontal',p.horizontal]]) {
      if (values == null) continue;
      const counts = Object.values(values);
      if (typeof values !== 'object' || Array.isArray(values) || Object.keys(values).some(k=>!/^[A-Za-z][A-Za-z0-9 _/-]{0,35}$/.test(k)) ||
          counts.some(n=>!count(n)||n>p.seats) || (field==='categories' && counts.length && counts.reduce((a,b)=>a+b,0)!==p.seats))
        fail('Check the '+field+' counts for '+p.name+'.');
    }
    if (!Array.isArray(p.routes) || (!p.routes.length && !p.note) || p.routes.length>150) fail('Add an education route for '+p.name+'.');
    for (const r of p.routes) {
      if (!label(r.name) || !Array.isArray(r.degrees) || !r.degrees.length || !Array.isArray(r.branches) ||
          [...r.degrees,...r.branches].some(v=>!label(v)||/^(any|all|other)$/i.test(v.trim())))
        fail('Enter the exact course and accepted branches for '+p.name+'.');
      if (r.min != null && (!Number.isFinite(r.min)||r.min<0||r.min>100)) fail('Check the minimum marks.');
      if (r.since && (!/^\d{4}-\d{2}-\d{2}$/.test(r.since) || !Number.isFinite(Date.parse(r.since)) || new Date(r.since).toISOString().slice(0,10)!==r.since)) fail('Check the passing date.');
    }
    if (!label(p.source) || (p.note && (typeof p.note!=='string'||p.note.length>1200))) fail('Add a notice page or clause for '+p.name+' and keep notes brief.');
  }
  if (seats>total) fail('Stream seats exceed total vacancies. Count shared seats once.');
  return seats;
}

export function routeFits(r,course,specialisation,filter=false) {
  const d = degree(course);
  if (course && !d) return false;
  if (course && !r.degrees.some(v=>degree(v)===d || types[compact(v)]?.includes(d) || (filter && types[compact(course)]?.includes(degree(v))))) return false;
  if (!specialisation) return filter || !r.branches.length;
  if (!r.branches.length) return !filter;
  return !!branch(specialisation) && r.branches.some(v=>branch(v)===branch(specialisation));
}

export function filterStreams(pools,course,specialisation) {
  return pools.some(p=>p.routes.some(r=>routeFits(r,course,specialisation,true)));
}

export function matchStreams(pools,qualifications) {
  const matches = [];
  let unknown = !qualifications.length;
  for (const p of pools) for (const r of p.routes) {
    let best;
    const qualified = [];
    for (const [index,q] of qualifications.entries()) {
      let course = q.degree_name, subject = q.specialisation;
      const combined = String(course||'').match(/^(b\.?\s*tech|b\.?\s*e\.?|m\.?\s*tech|m\.?\s*e\.?|diploma)\s+(?:in\s+)?(.+)$/i);
      if (combined && (!subject || /^general$/i.test(subject))) [,course,subject] = combined;
      if (!course || /^other$/i.test(course)) { unknown=true; continue; }
      if (!routeFits(r,course,'',true)) continue;
      if (r.branches.length && (!subject || /^(general|other|general \/ all streams)$/i.test(subject))) { unknown=true; continue; }
      if (!routeFits(r,course,subject)) continue;
      const check = [];
      if (r.since && q.completion_date && q.completion_date<r.since) continue;
      if (r.since && !q.completion_date) check.push('passing date');
      if (r.min != null) {
        if (q.percentage == null || q.percentage==='' || !Number.isFinite(Number(q.percentage))) check.push('marks');
        else if (Number(q.percentage)<r.min) continue;
      }
      if (!/^(passed|completed)$/i.test(q.completion_status||'')) check.push('course completion');
      if (!check.length) qualified.push(index);
      if (!best || best.check.length>check.length) best={qualified,specific:!!r.branches.length,row:pools.indexOf(p)+'-'+p.routes.indexOf(r),pool:p.name,name:r.name,seats:p.seats,source:p.source,check};
    }
    if (best) matches.push(best);
  }
  return {matches,unknown};
}

// Shared markup for the server page and the legacy job detail view.
export function searchStreams(input) {
  const needle=input.value.trim().toLowerCase();
  const rows=Array.from(input.parentElement.querySelectorAll('article'));
  for (const row of rows) {
    row.hidden=!!needle && !row.textContent.toLowerCase().includes(needle) &&
      !row.dataset.subjects.split(' ').includes(branch(needle));
  }
  input.nextElementSibling.hidden=rows.some(row=>!row.hidden);
}

export function renderStreams(job,esc,matches=[]) {
  const pools=streamsOf(job);
  if(!pools.length) return '';
  const chips=values=>Object.entries(values||{}).map(([k,v])=>'<span>'+esc(k.replaceAll('_','-'))+' <b>'+esc(v)+'</b></span>').join('');
  const mapped=pools.reduce((sum,p)=>sum+p.seats,0);
  return '<section class="stream-list"><h2>Vacancies by stream</h2>'+
    (pools.length>=5?'<input class="form-control" type="search" data-find-stream aria-label="Find a stream or post" placeholder="Find a stream or post"><p hidden role="status">No matching group. Try another stream.</p>':'')+
    (mapped<Number(job.total_vacancies)?'<p>Branch details available for '+mapped+' of '+Number(job.total_vacancies)+' seats. Check the notice for the remaining posts.</p>':'')+
    pools.map((p,index)=>'<article data-subjects="'+esc(p.routes.flatMap(r=>r.branches.map(branch)).join(' '))+'"><header><strong>'+esc(p.name)+'</strong><b>'+(p.seats==null?'Count unconfirmed':esc(p.seats)+(p.seats===1?' seat':' seats'))+'</b></header>'+
      (p.routes.length>1 && p.seats?'<small>Seats shared across the options below</small>':'')+
      '<div class="stream-counts">'+chips(p.categories)+'</div>'+
      (Object.keys(p.horizontal||{}).length?'<small>Horizontal reservation within these seats</small><div class="stream-counts">'+chips(p.horizontal)+'</div>':'')+
      (!p.routes.length?'<small>Check the criteria in the notice</small>':'')+p.routes.map((r,j)=>'<div data-stream="'+index+'-'+j+'" class="stream-route'+(matches.some(m=>m.row===index+'-'+j)?' is-match':'')+'"><strong>'+esc(r.name)+'</strong> · '+esc(r.degrees.join(' / '))+
        (r.branches.length?'<div>'+esc(r.branches.join(' · '))+'</div>':'')+
        (r.min!=null?'<small>Minimum '+esc(r.min)+'% </small>':'')+(r.since?'<small>Passed on or after '+esc(r.since)+'</small>':'')+'</div>').join('')+
      (p.note?'<p>'+esc(p.note)+'</p>':'')+'<small>'+esc(p.source)+'</small></article>').join('')+'</section>';
}
