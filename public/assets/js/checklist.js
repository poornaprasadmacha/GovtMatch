import { esc } from './utils.js?v=20261231a';

function verdict(status) {
  if(status==='ELIGIBLE') return '<span class="post-result pass">Eligible</span>';
  if(status==='NOT_ELIGIBLE') return '<span class="post-result fail">Not eligible</span>';
  return '';
}

function checkItem(check) {
  const {status,criterion,reason}=check;
  const missing=status==='MISSING_INFO';
  const tone=status==='PASSED'?'pass':status==='FAILED'?'fail':missing && criterion==='Experience'?'missing':'review';
  const path={pass:'M4 12l5 5L20 6',fail:'M6 6l12 12M18 6L6 18',missing:'M12 5v9m0 4v1',review:'M5 12h14'}[tone];
  const label={pass:'Meets requirement',fail:'Does not meet requirement',missing:'Add information',review:'Check'}[tone];
  const link=criterion==='Experience'?'/onboarding?step=2':'/profile';
  return `<li class="${tone}"><svg role="img" aria-label="${label}" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>
    <div><strong>${esc(criterion)}</strong><p>${esc(reason)}</p>
    ${missing?'<a href="'+link+'">Update profile</a>':''}</div></li>`;
}

export function mountChecklist(box,ev,root=document) {
  if(!ev?.posts?.length) return;
  const posts=ev.posts;
  for(const row of root.querySelectorAll('[data-sibling]')) {
    const sibling=ev.siblings?.find(s=>s.slug===row.dataset.sibling);
    row.querySelector('[data-verdict]').innerHTML=verdict(sibling?.status);
    row.classList.toggle('post-qualified',sibling?.status==='ELIGIBLE');
  }
  box.classList.add('profile-checks');
  box.innerHTML='<h2>Your checklist</h2>'+
    (posts.length>1?'<label>Post<select class="form-control">'+posts.map((p,i)=>'<option value="'+i+'">'+esc(p.name)+'</option>').join('')+'</select></label>':'')+
    '<div aria-live="polite"></div>';
  const picker=box.querySelector('select');
  function select(i) {
    const post=posts[i];
    if(!post) return;
    if(picker) picker.value=String(i);
    box.querySelector('[aria-live]').innerHTML=verdict(post.status)+'<ul>'+post.checks.map(checkItem).join('')+'</ul>';
  }
  if(picker) picker.onchange=()=>select(Number(picker.value));
  select(ev.selected_post||0);
  const matches=new Set(posts.flatMap(p=>p.rows||[]));
  for(const row of root.querySelectorAll('[data-stream]')) row.classList.toggle('is-match',matches.has(row.dataset.stream));
  for(const node of root.querySelectorAll('[data-post]')) {
    const i=Number(node.dataset.post);
    const post=posts[i];
    if(!post) continue;
    const label=node.querySelector('[data-verdict]');
    if(label) label.innerHTML=verdict(post.status);
    node.classList.toggle('post-qualified',post.status==='ELIGIBLE');
    for(const cell of node.querySelectorAll('[data-category]')) {
      const hit=Number(cell.textContent)>0 && post.categories.includes(cell.dataset.category);
      cell.classList.toggle('category-hit',hit);
      if(hit) cell.title='Open or matching category';
    }
    const exp=post.checks.find(c=>c.criterion==='Experience');
    const field=node.querySelector('[data-work]');
    if(field && exp) field.classList.add('work-'+exp.status);
    const action=node.querySelector('[data-check-post]');
    if(action) {
      action.hidden=false;
      action.onclick=()=>{select(i);box.tabIndex=-1;box.focus();box.scrollIntoView({block:'start'});};
    }
  }
}
