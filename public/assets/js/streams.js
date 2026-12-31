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
  ['CSE','Computer Science and Engineering','Computer Science Engineering','Computer Science and Engg','Computer Engineering','Computer Science and Technology','CST'],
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
    if (!Array.isArray(pools)) return [];
    return pools.map((p) => {
      const seats = p?.seats ?? p?.total ?? null;
      const categories = p?.categories || p?.vacancies || null;
      const routes = Array.isArray(p?.routes)
        ? p.routes.map((r) => ({
            ...r,
            name: r?.name || '',
            degrees: Array.isArray(r?.degrees) ? r.degrees : [],
            branches: Array.isArray(r?.branches) ? r.branches : [],
          }))
        : [];
      return {
        ...p,
        name: p?.name || 'Post',
        seats: seats != null && Number.isFinite(Number(seats)) ? Number(seats) : null,
        ...(categories ? { categories } : {}),
        routes,
      };
    });
  } catch { return []; }
}

const WORD_NUMS = {
  half: 0.5, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};

const EXP_EXCLUDED = /\b(?:age|contract|term|bond|probation|degree|diploma|course|study|training|relaxation|years?\s+(?:old|of\s+age))\b/i;

export function experienceHint(note = '') {
  const sentences = String(note || '').split(/[.;\n]+/).map((s) => s.trim()).filter(Boolean);
  for (const s of sentences) {
    if (EXP_EXCLUDED.test(s) && !/\b(?:experience|officer\s+service|managing)\b/i.test(s)) continue;
    const match = s.match(/(?:^|\b(?:at least|minimum(?: of)?|with|check|requiring)\s+)?(\d+|half|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(years?|yrs?|months?)\s+(?:(?:of\s+)?(?:[\w,&/-]+\s+){0,7}(?:experience|officer\s+service|service\s+experience)|(?:in|managing)\s+(?:[a-z][\w\s,&/-]{2,60}))/i);
    if (!match) continue;
    if (/^\d+\s+to\s+\d+\s+years?$/i.test(s)) continue;
    if (/\b(?:age|up to)\s+\d+\s+years?\b/i.test(s) && !/\bexperience\b/i.test(match[0])) continue;
    const n = Number(match[1]) || WORD_NUMS[match[1].toLowerCase()];
    if (!n || n > 35 && !/^month/i.test(match[2])) continue;
    return Math.round(n * (/^month/i.test(match[2]) ? 1 : 12));
  }
  return null;
}

const DOMAIN_HINTS = [
  { re: /\b(?:information security|cyber\s*security|infosec|incident response)\b/i, domains: ['Information Security', 'Cyber Security', 'Cybersecurity', 'Incident Response', 'IT Security'] },
  { re: /\b(?:linux(?:\s+systems?)?|systems?\s+admin|network(?:ing)?|cloud\s+infrastructure)\b/i, domains: ['Linux Administration', 'Systems Administration', 'Networking', 'IT Infrastructure', 'IT'] },
  { re: /\bandroid\b/i, domains: ['Android', 'Mobile Development', 'Software Development', 'IT'] },
  { re: /\b(?:software\s+(?:engineering|development)|programming|full[- ]stack)\b/i, domains: ['Software Engineering', 'Software Development', 'Software', 'IT'] },
  { re: /\b(?:accounts|finance|audit|taxation|budget\s+work)\b/i, domains: ['Accounts', 'Finance', 'Audit', 'Taxation'] },
  { re: /\b(?:banking|eligible bank|officer service)\b/i, domains: ['Banking', 'Finance'] },
  { re: /\bresearch\b/i, domains: ['Research'] },
  { re: /\b(?:defence manufacturing|warship)\b/i, domains: ['Defence Manufacturing'] },
  { re: /\b(?:child protection|counsel(?:l)?ing|child care)\b/i, domains: ['Social Work', 'Counselling'] },
];

export function inferExperienceSpec(text = '') {
  const raw = String(text || '').trim();
  const minMonths = experienceHint(raw) || 0;
  const freshers = /\b(?:freshers?\s+(?:are\s+)?eligible|no\s+(?:prior|previous)?\s*(?:work|experience)\s+(?:is\s+)?required|no\s+previous\s+work\s+required|experience\s*(?::|is)?\s*(?:nil|none|not required))\b/i.test(raw);
  const postQual = /\b(?:post[- ]qualification|after\s+graduation|after\s+obtaining)\b/i.test(raw);
  const allowedDomains = [];
  if (minMonths > 0) {
    for (const entry of DOMAIN_HINTS) {
      if (entry.re.test(raw)) {
        for (const d of entry.domains) {
          if (!allowedDomains.includes(d)) allowedDomains.push(d);
        }
      }
    }
  }
  return {
    min_experience_months: freshers ? 0 : minMonths,
    freshers_eligible: Boolean(freshers),
    post_qualification_only: postQual,
    allowed_domains: allowedDomains,
  };
}

const MONTHS_MAP = {
  jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
  apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
  aug: '08', august: '08', sep: '09', sept: '09', september: '09',
  oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
};

export function inferAgeSpec(text = '') {
  const raw = String(text || '').trim();
  let minAge = null;
  let maxAge = null;
  let cutoff = '';

  const rangeMatch = raw.match(/\b(?:age(?:\s+limit|\s+criteria)?\s*(?:[—–:-]|\bis)?\s*)(\d{2})\s*(?:to|[-–])\s*(\d{2})(?:\s+years?)?/i);
  if (rangeMatch) {
    minAge = Number(rangeMatch[1]);
    maxAge = Number(rangeMatch[2]);
  } else {
    const maxMatch = raw.match(/\b(?:maximum\s+age(?:\s+limit)?\s*(?:is|:)?\s*|up\s+to\s+)(\d{2})(?:\s+years?)?\b/i);
    if (maxMatch) maxAge = Number(maxMatch[1]);
    const minMatch = raw.match(/\bminimum\s+age(?:\s+limit)?\s*(?:is|:)?\s*(\d{2})(?:\s+years?)?\b/i);
    if (minMatch) minAge = Number(minMatch[1]);
  }

  const dateTextMatch = raw.match(/\b(?:eligibility|age(?:\s+limit)?)(?:\s+(?:reckoned|calculated))?\s+(?:as\s+)?on\s+(\d{1,2})\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+(20\d{2})\b/i);
  if (dateTextMatch) {
    const dd = dateTextMatch[1].padStart(2, '0');
    const mm = MONTHS_MAP[dateTextMatch[2].toLowerCase()];
    if (mm) cutoff = `${dateTextMatch[3]}-${mm}-${dd}`;
  } else {
    const numDateMatch = raw.match(/\b(?:eligibility|age(?:\s+limit)?)(?:\s+(?:reckoned|calculated))?\s+(?:as\s+)?on\s+(\d{2})[./-](\d{2})[./-](20\d{2})\b/i);
    if (numDateMatch) cutoff = `${numDateMatch[3]}-${numDateMatch[2]}-${numDateMatch[1]}`;
  }

  return { minimum_age: minAge, maximum_age: maxAge, age_cutoff_date: cutoff };
}

export function durationLabel(months) {
  return months%12 ? months+' month'+(months===1?'':'s') : months/12+' year'+(months===12?'':'s');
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
    for(const k of ['min_experience_months','minimum_age','maximum_age']) {
      if(p[k]!=null && (!count(p[k]) || p[k]>(k==='min_experience_months'?1200:120))) fail('Check age or experience for '+p.name+'.');
    }
    if(p.minimum_age!=null && p.maximum_age!=null && p.minimum_age>p.maximum_age) fail('Check the age range.');
    if(p.experience_domains!=null && (!Array.isArray(p.experience_domains)||p.experience_domains.some(v=>!label(v)))) fail('Check experience fields.');
    if(p.post_qualification_only!=null && typeof p.post_qualification_only!=='boolean') fail('Check the experience requirement.');
    for(const date of [p.experience_cutoff,p.age_cutoff_date]) {
      if(date && (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date)) fail('Check the cut-off date.');
    }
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
    // A preferred subject is not a ban on other graduates or an exact branch match.
    if (!r.branches.length && /\bprefer(?:ably|red|ence)\b/i.test(p.note||'') &&
        r.degrees.some(d=>types[compact(d)])) { unknown=true; continue; }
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
    const summary=input.parentElement.querySelector('[data-summary][data-post="'+row.dataset.post+'"]');
    if(summary) summary.hidden=row.hidden;
  }
  input.nextElementSibling.hidden=rows.some(row=>!row.hidden);
}

const dateLabel = value => {
  const date = new Date(value + 'T00:00:00Z');
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString('en-GB', {
    day:'numeric', month:'short', year:'numeric', timeZone:'UTC'
  });
};

function categoryTable(values, label, esc, horizontal=false) {
  const entries = Object.entries(values || {}).filter(([key,n])=>
    /^[a-z][a-z0-9 _/-]*$/i.test(key) && !/^(?:total|seats|vacancies|total_vacancies|count|streams|version)$/i.test(key) &&
    (typeof n==='number'||typeof n==='string') && /^\d+$/.test(String(n)));
  if (!entries.some(([,n])=>Number(n)>0)) return '';
  return `<table class="stream-counts" aria-label="${esc(label)}">
    <thead><tr>${entries.map(([key])=>`<th scope="col">${esc(key.replaceAll('_','-'))}</th>`).join('')}</tr></thead>
    <tbody><tr>${entries.map(([key,count])=>`<td aria-label="${esc(key.replaceAll('_','-')+' '+count)}"${horizontal?'':' data-category="'+esc(key)+'"'}>${esc(count)}</td>`).join('')}</tr></tbody>
  </table>`;
}

function branchList(branches, esc) {
  return '<ul>'+branches.map(b=>'<li>'+esc(b)+'</li>').join('')+'</ul>';
}

export function vacancyTables(job,esc) {
  let data=job.category_vacancies_json??job.category_vacancies;
  if(typeof data==='string') try {data=JSON.parse(data);} catch {return '';}
  if(!data) return '';
  const tables=[['Category totals',data.total||data],['Fresh vacancies',data.fresh],['Backlog',data.backlog],
    ['Horizontal reservation',data.horizontal],['PwBD suitability',Object.fromEntries((Array.isArray(data.pwbd_suitability)?data.pwbd_suitability:[]).map(v=>[v.category,v.count]))]];
  const pools=streamsOf(job);
  const html=tables.map(([name,map],i)=>{
    const counts=Object.fromEntries(Object.entries(map||{}).filter(([,n])=>/^\d+$/.test(String(n))));
    const same=pools.length===1 && (i===0?pools[0].categories:i===3?pools[0].horizontal:null);
    if(same && Object.keys(counts).every(key=>same[key]===counts[key])) return null;
    const table=categoryTable(counts,name,esc,i>=3);
    return table?{name,table}:null;
  }).filter(Boolean);
  if(!html.length) return '';
  const single=html.length===1;
  const title=single && html[0].name!=='Category totals'?html[0].name:'Vacancies by category';
  return '<section class="stream-list" '+(pools.length?'':'data-post="0"')+'><h2>'+title+'</h2>'+
    html.map(item=>(single?'':'<h3>'+item.name+'</h3>')+item.table).join('')+'</section>';
}

export function noticePosts(job,jobs,esc,title=p=>p.job_title) {
  if(!job.notification_id) return '';
  const posts=jobs.filter(j=>j.notification_id===job.notification_id && j.slug && j.publication_status==='PUBLISHED');
  if(posts.length<2) return '';
  return `<section class="stream-list"><h2>Posts in this notification</h2>
    <table class="notice-posts"><thead><tr><th scope="col">Post</th><th scope="col">Seats</th></tr></thead>
    <tbody>${posts.map(p=>`<tr data-sibling="${esc(p.slug)}"><th scope="row"><a href="/jobs/${esc(p.slug)}"${p.job_id===job.job_id?' aria-current="page"':''}>${esc(title(p))}</a><div data-verdict></div></th>
      <td>${Number(p.total_vacancies)>0?esc(p.total_vacancies):'—'}</td></tr>`).join('')}</tbody></table></section>`;
}

export function renderStreams(job,esc,matches=[]) {
  const pools=streamsOf(job);
  if (!pools.length) return '';
  const mapped=pools.reduce((sum,p)=>sum+p.seats,0);
  const all=pools.flatMap(p=>p.routes);
  const sharedDate=routes=>routes[0]?.since && routes.every(r=>r.since===routes[0].since) ? routes[0].since : '';
  const since=pools.every(p=>p.routes.length) && sharedDate(all);
  const passed=date=>`<small>Passed on or after ${esc(dateLabel(date))}</small>`;
  const commonSource=pools.length>1 && Boolean(pools[0].source) && pools.every(p=>p.source===pools[0].source);
  const work=p=>{
    const n=p.min_experience_months??experienceHint(p.note);
    return n==null?'—':n===0?'None':durationLabel(n)+(p.min_experience_months==null?' · check':'');
  };
  const hasWork=pools.some(p=>work(p)!=='—');
  const hasSeats=pools.some(p=>p.seats>0);
  const hasExtraDetail=p=>Boolean(
    p.routes?.length
    || categoryTable(p.categories,p.name+' seats by category',esc)
    || categoryTable(p.horizontal,p.name+' horizontal reservations',esc,true)
    || p.note
    || p.minimum_age!=null
    || p.maximum_age!=null
    || p.min_experience_months!=null
    || experienceHint(p.note)
  );
  const overview=pools.length>1 && (hasSeats || hasWork)?`<table class="post-summary" aria-label="Posts and vacancies">
    <thead><tr><th scope="col">Post</th>${hasSeats?'<th scope="col">Seats</th>':''}${hasWork?'<th scope="col">Experience</th>':''}</tr></thead>
    <tbody>${pools.map((p,i)=>`<tr data-post="${i}" data-summary>
      <th scope="row">${hasExtraDetail(p)?`<a href="#post-${i}">${esc(p.name)}</a>`:`<span>${esc(p.name)}</span>`}<div data-verdict></div></th>
      ${hasSeats?'<td>'+(p.seats==null?'—':esc(p.seats))+'</td>':''}${hasWork?'<td data-work>'+esc(work(p))+'</td>':''}</tr>`).join('')}</tbody></table>`:'';
  const detailPools=overview
    ? pools.map((p,i)=>({p,i})).filter(({p})=>hasExtraDetail(p))
    : pools.map((p,i)=>({p,i}));
  function group(p,index) {
    const date=sharedDate(p.routes);
    const branches=p.routes.some(r=>r.branches.length);
    const horizontal=categoryTable(p.horizontal,p.name+' horizontal reservations',esc,true);
    const rows=p.routes.map((r,j)=>{
      const id=index+'-'+j;
      return `<tr data-stream="${id}" class="stream-route${matches.some(m=>m.row===id)?' is-match':''}">
        <th scope="row">${esc(r.name)}</th>
        <td>${esc(r.degrees.join(' / '))}${r.min!=null?'<small>Minimum '+esc(r.min)+'%</small>':''}${r.since&&!date?passed(r.since):''}</td>
        ${branches?'<td class="accepted-branches">'+(r.branches.length?'<span aria-hidden="true">Accepted branches</span>'+branchList(r.branches,esc):'—')+'</td>':''}
      </tr>`;
    }).join('');
    return `<article id="post-${index}" data-post="${index}" data-subjects="${esc(p.routes.flatMap(r=>r.branches.map(branch)).join(' '))}">
      <div class="stream-heading"><div class="stream-heading__main"><h3>${esc(p.name)}</h3><span data-verdict></span></div>${p.seats==null?'':'<b>'+esc(p.seats)+(p.seats===1?' seat':' seats')+'</b>'}</div>
      ${p.minimum_age!=null || p.maximum_age!=null?'<small>Age '+esc(p.minimum_age??job.minimum_age??'—')+' to '+esc(p.maximum_age??job.maximum_age??'—')+(p.age_cutoff_date?' on '+esc(dateLabel(p.age_cutoff_date)):'')+'</small>':''}
      ${p.min_experience_months!=null || experienceHint(p.note)?'<p data-work>Experience · '+esc(work(p))+(p.post_qualification_only?' after qualification':'')+(p.experience_domains?.length?' · '+esc(p.experience_domains.join(', ')):'')+(p.experience_cutoff?' up to '+esc(dateLabel(p.experience_cutoff)):'')+'</p>':''}
      ${p.routes.length>1 && p.seats?'<small>Seats shared across the options below</small>':''}
      ${date&&!since?passed(date):''}
      ${categoryTable(p.categories,p.name+' seats by category',esc)}
      ${horizontal?'<small>Horizontal reservations within these seats</small>'+horizontal:''}
      ${rows?`<table class="stream-options" aria-label="${esc(p.name)} qualifications">
        <thead><tr><th scope="col">Discipline</th><th scope="col">Course</th>${branches?'<th scope="col">Accepted branches</th>':''}</tr></thead>
        <tbody>${rows}</tbody></table>`:''}
      ${p.note?'<p>'+esc(p.note)+'</p>':''}
      ${!commonSource && p.source?'<small>'+esc(p.source)+'</small>':''}
      <button type="button" class="btn btn--ghost btn--sm" data-check-post hidden>View analysis</button>
    </article>`;
  }
  return `<section class="stream-list"><h2>${!hasSeats?'Qualifications':pools.some(p=>p.routes.length>1)?'Vacancies by stream':'Post details'}</h2>
    ${since?passed(since):''}
    ${pools.length>=5?'<input class="form-control" type="search" data-find-stream aria-label="Find a stream or post" placeholder="Find a stream or post"><p hidden role="status">No matching group. Try another stream.</p>':''}
    ${mapped<Number(job.total_vacancies)?'<p>Details available for '+mapped+' of '+Number(job.total_vacancies)+' seats. Check the notice for the remaining posts.</p>':''}
    ${overview}${detailPools.map(({p,i})=>group(p,i)).join('')}
    ${commonSource?'<small>Official notice · '+esc(pools[0].source)+'</small>':''}
  </section>`;
}
