import { validateStreams } from './streams.js';

export function streamEditor(root,esc,initial=[]) {
  root.classList.add('stream-editor');
  root.innerHTML='<strong>Streams and seats</strong><p>Group branches together only when they share vacancies. Give a branch its own group when it has a separate quota.</p><div></div><button type="button" class="btn btn--secondary btn--sm">+ Add vacancy group</button>';
  const groups=root.querySelector('div');
  const field=(key,label,value='',hint='',type='text')=>'<label>'+label+'<input class="form-control" data-field="'+key+'" type="'+type+'" placeholder="'+esc(hint)+'" value="'+esc(value??'')+'"></label>';
  const button=(name)=>'<button type="button" class="btn btn--ghost btn--sm">'+name+'</button>';
  const format=counts=>Object.entries(counts||{}).map(([k,v])=>k+' '+v).join(', ');
  const csv=s=>s.split(',').map(v=>v.trim()).filter(Boolean);
  const options=s=>s.includes(';') ? s.split(';').map(v=>v.trim()).filter(Boolean) : csv(s);
  const formatOptions=values=>values?.some(v=>v.includes(',')) ? values.join('; ')+';' : (values||[]).join(', ');
  function counts(s){
    const data={};
    for (const pair of csv(s)) {
      const m=pair.match(/^(.+?)\s+(\d+)$/);
      if(!m||Object.hasOwn(data,m[1].toUpperCase())) throw Error('Use separate category counts such as UR 12, OBC 9.');
      data[m[1].toUpperCase()]=Number(m[2]);
    }
    return data;
  }
  function addGroup(p={}) {
    const box=document.createElement('fieldset');
    box.innerHTML='<legend>Vacancy group</legend><div class="stream-fields">'+
      field('name','Stream or post',p.name,'Diploma')+field('seats','Seats',p.seats,'30','number')+
      field('categories','Categories, if published',format(p.categories),'UR 12, OBC 9, SEBC 2, EWS 2, SC 3, ST 2')+
      field('horizontal','Horizontal seats, if published',format(p.horizontal),'PwBD 2')+
      field('source','Official page or clause',p.source,'Page 1 and Annexure I')+field('note','Other conditions for review',p.note)+
      field('minimum_age','Minimum age',p.minimum_age,'Use common limit','number')+
      field('maximum_age','Maximum age',p.maximum_age,'Use common limit','number')+
      field('age_cutoff_date','Age on',p.age_cutoff_date,'','date')+
      field('min_experience_months','Experience in months',p.min_experience_months,'Leave blank if unknown','number')+
      field('experience_domains','Accepted experience fields',(p.experience_domains||[]).join(', '),'Separate by commas')+
      field('experience_cutoff','Experience up to',p.experience_cutoff,'','date')+
      '<label><input type="checkbox" data-field="after" '+(p.post_qualification_only?'checked':'')+'> Count only work after the qualifying course</label>'+'</div><div class="routes"></div>'+button('+ Add course option')+button('Remove group');
    const dest=box.querySelector('.routes');
    function addRoute(r={}) {
      const row=document.createElement('fieldset');
      row.innerHTML='<legend>Course option</legend><div class="stream-fields">'+
        field('name','Discipline',r.name,'Computer Engineering')+field('degrees','Accepted courses',formatOptions(r.degrees),'B.Tech, B.E.')+
        field('branches','Branches, blank if unrestricted',formatOptions(r.branches),'CSE, IT')+field('min','Minimum percentage',r.min,'Optional','number')+
        field('since','Passed on or after',r.since,'','date')+'</div>'+button('Remove option');
      row.querySelector('[data-field=min]').step='any';
      row.querySelector('button').onclick=()=>row.remove();
      dest.append(row);
    }
    const buttons=box.querySelectorAll('button');
    buttons[0].onclick=()=>addRoute();
    buttons[1].onclick=()=>box.remove();
    (p.routes||[{}]).forEach(addRoute);
    groups.append(box);
  }
  root.querySelector('button').onclick=()=>addGroup();
  initial.forEach(addGroup);
  return total=>{
    const pools=Array.from(groups.children,box=>{
      const value=(k,el=box)=>el.querySelector('[data-field='+k+']').value.trim();
      return {name:value('name'),seats:value('seats')?Number(value('seats')):null,source:value('source'),note:value('note'),
        minimum_age:value('minimum_age')?Number(value('minimum_age')):null,
        maximum_age:value('maximum_age')?Number(value('maximum_age')):null,age_cutoff_date:value('age_cutoff_date'),
        min_experience_months:value('min_experience_months')?Number(value('min_experience_months')):null,
        experience_domains:csv(value('experience_domains')),experience_cutoff:value('experience_cutoff'),
        post_qualification_only:box.querySelector('[data-field=after]').checked,
        categories:counts(value('categories')),horizontal:counts(value('horizontal')),
        routes:Array.from(box.querySelector('.routes').children,row=>({
          name:value('name',row),degrees:options(value('degrees',row)),branches:options(value('branches',row)),
          min:value('min',row)?Number(value('min',row)):null,since:value('since',row)
        }))};
    });
    validateStreams(pools,total);
    return pools;
  };
}
