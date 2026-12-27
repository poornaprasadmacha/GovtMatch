import { apiRequest } from './api.js?v=20261231a';
import { esc, showToast } from './utils.js?v=20261231a';
const labels={NEW_JOB:'New jobs',DEADLINE:'Application deadlines',CORRECTION:'Correction windows',ADMIT_CARD:'Admit cards',EXAM_DATE:'Exam dates',ANSWER_KEY:'Answer keys',RESULT:'Results',SHORTLIST:'Shortlists',DOCUMENT_VERIFICATION:'Document verification',INTERVIEW:'Interviews',ANNOUNCEMENT:'Official announcements',OTHER:'Other updates'};
const parse=v=>{try{return JSON.parse(v || '[]');}catch{return [];}};
const api=body=>apiRequest('/api/admin/notification-system',{method:'POST',body:JSON.stringify(body)}).then(r=>r.data);
const qlabels={sendpulse_hour:'SendPulse / hour',sendpulse_day:'SendPulse / day',sendpulse_month:'SendPulse / month',mailrelay_month:'Mailrelay / month',mailrelay_unique:'Mailrelay unique / month',r2_gib:'R2 GB',r2_class_a:'R2 Class A / month',r2_class_b:'R2 Class B / month'};
function csv(rows) {
  const cell=v=>{let s=String(v ?? '');if (/^[\s]*[=+\-@]/.test(s)) s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  return '\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n');
}
function download(name,content,type) {
  const url=URL.createObjectURL(new Blob([content],{type})), a=document.createElement('a');
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function preview(html) {
  const dlg=document.createElement('dialog'), close=document.createElement('button'), frame=document.createElement('iframe');
  close.className='btn btn--secondary';close.textContent='Close';
  frame.setAttribute('sandbox','');frame.title='Digest preview';frame.className='notification-preview';frame.srcdoc=html;
  dlg.append(close,frame);document.body.append(dlg);close.onclick=()=>dlg.close();dlg.onclose=()=>dlg.remove();dlg.showModal();
}
export async function mountNotificationAdmin(root,offset=0) {
  let data;
  try { data=(await apiRequest('/api/admin/notification-system?offset='+offset)).data; } catch { return false; }
  const s=data.settings, cats=parse(s.enabled_categories_json), q=data.limits;
  const iso=new Date().toISOString();
  const used=(provider,period)=>Number(data.usage.find(x=>x.provider===provider && x.period_key===period)?.amount || 0);
  const remaining=[
    ['SendPulse this hour',q.sendpulse_hour-used('SENDPULSE','hour:'+iso.slice(0,13))],
    ['SendPulse today',q.sendpulse_day-used('SENDPULSE','day:'+iso.slice(0,10))],
    ['SendPulse this month',q.sendpulse_month-used('SENDPULSE','month:'+iso.slice(0,7))],
    ['Mailrelay this cycle',q.mailrelay_month-data.mailrelay_reserved],
    ['Mailrelay recipients',q.mailrelay_unique-data.mailrelay_unique],
    ['R2 storage (GB)',q.r2_gib-Number(data.storage.bytes)/1000000000],
    ['R2 Class A this month',q.r2_class_a-used('R2_A','month:'+iso.slice(0,7))],
    ['R2 Class B this month',q.r2_class_b-used('R2_B','month:'+iso.slice(0,7))]
  ].map(([label,n])=>label+' '+Math.max(0,Number(n)).toLocaleString('en-IN',{maximumFractionDigits:3})).join(' · ');
  const near=[];
  if (Number(data.storage.bytes)>=q.r2_gib*1000000000*.8) near.push('R2 storage');
  if (data.mailrelay_reserved>=q.mailrelay_month*.8) near.push('Mailrelay emails');
  if (data.mailrelay_unique>=q.mailrelay_unique*.8) near.push('Mailrelay recipients');
  if (data.mailrelay_stored>=q.mailrelay_unique*.8) near.push('Mailrelay stored contacts');
  for (const x of data.usage) {
    const key=x.provider==='SENDPULSE'?'sendpulse_'+x.period_key.split(':')[0]:
      x.provider==='R2_A'?'r2_class_a':x.provider==='R2_B'?'r2_class_b':'';
    if (key && Number(x.amount)>=q[key]*.8) near.push(qlabels[key]);
  }
  const stats=data.delivery_counts.map(x=>esc(x.kind+' '+x.status+': '+x.count)).join(' · ') || 'No deliveries yet';
  const digestStats=(data.digest_counts || []).map(x=>esc(x.status+': '+x.count)).join(' · ') || 'None';
  root.innerHTML='<section class="card notification-admin"><h2 class="card__title">Notification system</h2>'+
    '<p>Subscribers '+esc(data.counts.subscribers)+' · Email '+esc(data.counts.email_subscribers)+' · Active devices '+esc(data.counts.active_devices)+'</p>'+
    '<p>'+stats+'</p><p>Digest status · '+digestStats+'</p><p>Next digest '+esc(new Date(data.next_digest).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))+' IST · Last completed '+esc(data.last_completed?new Date(data.last_completed).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'None')+'</p>'+
    (near.length?'<p role="status">Approaching configured limits · '+esc([...new Set(near)].join(', '))+'</p>':'')+
    '<form id="na-settings"><label class="checkbox-label"><input id="na-paused" type="checkbox" '+(s.paused?'checked':'')+'> Pause alerts and digests</label>'+
    '<div class="form-group"><label class="form-label">Digest time, IST</label><input id="na-time" type="time" class="form-control" value="'+String(s.digest_hour).padStart(2,'0')+':'+String(s.digest_minute).padStart(2,'0')+'" required></div>'+
    '<div class="form-group"><label class="form-label">Enabled alert types</label><div class="np-grid">'+Object.entries(labels).map(([k,v])=>'<label class="checkbox-label"><input name="na-cat" type="checkbox" value="'+k+'" '+(cats.includes(k)?'checked':'')+'> '+v+'</label>').join('')+'</div></div>'+
    '<div class="form-group"><label class="form-label" for="na-attempts">Maximum attempts</label><input id="na-attempts" class="form-control" type="number" min="1" max="10" value="'+esc(s.max_attempts)+'"></div>'+
    '<div class="form-group"><label class="form-label" for="na-cycle">Mailrelay renewal day (UTC)</label><input id="na-cycle" type="number" min="1" max="31" class="form-control" value="'+esc(s.mailrelay_cycle_day)+'"></div><label class="checkbox-label"><input id="na-review-mode" type="checkbox" '+(s.mailrelay_review_mode?'checked':'')+'> Mailrelay account is in review</label>'+
    '<details><summary>Free-tier limits</summary><div class="np-grid">'+Object.entries(qlabels).map(([k,v])=>'<label class="form-label">'+v+'<input class="form-control" name="na-quota" data-key="'+k+'" type="number" min="1" max="'+data.max_limits[k]+'" value="'+q[k]+'"></label>').join('')+'</div></details>'+
    '<button class="btn btn--primary" type="submit">Save settings</button></form>'+
    '<div class="form-group"><p>Storage '+esc((Number(data.storage.bytes)/1000000000).toFixed(3))+' GB · '+esc(data.storage.files)+' files</p><p>Last scheduler run '+esc(s.last_tick_at?new Date(s.last_tick_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'Never')+(s.last_error?' · '+esc(s.last_error):'')+'</p><p>Mailrelay reserved credits this cycle '+esc(data.mailrelay_reserved)+' · Cycle recipients '+esc(data.mailrelay_unique)+' · Stored contacts '+esc(data.mailrelay_stored)+'</p>'+
    '<p>'+esc(data.usage.map(x=>x.provider+' '+x.period_key+' '+x.amount).join(' · ') || 'No recorded usage')+'</p>'+
    '<p>Estimated remaining in GovtMatch · '+esc(remaining)+'</p><p>Check CockroachDB and provider dashboards for actual account usage and billing.</p></div>'+
    '<button type="button" class="btn btn--secondary" data-test="PUSH">Test my push</button> <button type="button" class="btn btn--secondary" data-test="EMAIL">Test my email</button></section>'+
    '<section class="card notification-admin"><h2 class="card__title">Mailrelay review</h2><p>Review recipients and provider suppressions before sending. Confirm only after checking the campaign report.</p>'+
    '<button class="btn btn--secondary" id="na-export">Export selected</button>'+
    '<div class="na-review">'+data.review.map(d=>'<div class="na-row"><label class="checkbox-label"><input type="checkbox" name="na-digest" value="'+esc(d.digest_id)+'"> '+esc(d.user_id)+' · '+esc(new Date(d.window_end).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'}))+(d.exported_at?' · Exported':'')+'</label>'+
      '<button class="btn btn--sm btn--secondary" data-preview="'+esc(d.digest_id)+'">Preview</button> <button class="btn btn--sm btn--secondary" data-confirm="'+esc(d.digest_id)+'">Confirm sent</button> <button class="btn btn--sm btn--secondary" data-cancel="'+esc(d.digest_id)+'">Cancel</button></div>').join('')+'</div>'+
    '<div><button class="btn btn--sm btn--secondary" id="na-prev" '+(offset===0?'disabled':'')+'>Previous</button> <button class="btn btn--sm btn--secondary" id="na-next" '+(data.review.length<50?'disabled':'')+'>Next</button></div>'+
    '<details class="form-group"><summary>Import Mailrelay suppressions</summary><label class="form-label" for="na-suppressions">Unsubscribed email addresses</label><textarea id="na-suppressions" class="form-control" rows="4" placeholder="One address per line"></textarea><button class="btn btn--secondary" type="button" id="na-suppress">Apply suppressions</button></details></section>'+
    '<section class="card notification-admin"><h2 class="card__title">Delivery history</h2><button class="btn btn--secondary" id="na-history">Load history</button><div id="na-history-list"></div></section>';
  const reload=()=>mountNotificationAdmin(root,offset);
  const run=async fn=>{try{await fn();}catch(e){showToast(e.message,'error');}};
  root.querySelector('#na-settings').onsubmit=e=>{e.preventDefault();run(async()=>{
    const [hour,minute]=root.querySelector('#na-time').value.split(':').map(Number);
    const quotas=Object.fromEntries([...root.querySelectorAll('[name="na-quota"]')].map(x=>[x.dataset.key,Number(x.value)]));
    await api({action:'SETTINGS',paused:root.querySelector('#na-paused').checked,hour,minute,max_attempts:Number(root.querySelector('#na-attempts').value),
      categories:[...root.querySelectorAll('[name="na-cat"]:checked')].map(x=>x.value),quotas,mailrelay_cycle_day:Number(root.querySelector('#na-cycle').value),mailrelay_review_mode:root.querySelector('#na-review-mode').checked});
    showToast('Settings saved.','success');await reload();
  });};
  root.querySelectorAll('[data-test]').forEach(b=>b.onclick=()=>run(async()=>{await api({action:'TEST',kind:b.dataset.test});showToast('Test queued.','success');}));
  root.querySelectorAll('[data-preview]').forEach(b=>b.onclick=()=>run(async()=>preview((await api({action:'PREVIEW',id:b.dataset.preview})).html)));
  root.querySelectorAll('[data-confirm]').forEach(b=>b.onclick=()=>run(async()=>{
    const reference=prompt('Enter the verified Mailrelay campaign reference.');if(!reference)return;
    await api({action:'CONFIRM',id:b.dataset.confirm,reference});showToast('Delivery confirmed.','success');await reload();
  }));
  root.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>run(async()=>{
    if(!confirm('Cancel this digest review?'))return;await api({action:'CANCEL',id:b.dataset.cancel});await reload();
  }));
  root.querySelector('#na-export').onclick=()=>run(async()=>{
    const ids=[...root.querySelectorAll('[name="na-digest"]:checked')].map(x=>x.value);
    if(!ids.length) throw new Error('Select at least one digest.');
    const rows=[];
    for (const id of ids) rows.push(...await api({action:'EXPORT',ids:[id]}));
    download('govtmatch-mailrelay-review.csv',csv([['digest_id','email','name','subject','html'],...rows.map(x=>[x.digest_id,x.email,x.name,x.subject,x.html])]),'text/csv;charset=utf-8');
    showToast('Review file downloaded.','success');await reload();
  });
  root.querySelector('#na-suppress').onclick=()=>run(async()=>{
    const input=root.querySelector('#na-suppressions');
    const emails=input.value.split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean);
    if (!emails.length) throw new Error('Enter at least one email address.');
    const result=await api({action:'SUPPRESS',emails});
    input.value='';showToast('Suppressed '+result.suppressed+' subscribers.','success');await reload();
  });
  root.querySelector('#na-prev').onclick=()=>mountNotificationAdmin(root,Math.max(0,offset-50));
  root.querySelector('#na-next').onclick=()=>mountNotificationAdmin(root,offset+50);
  root.querySelector('#na-history').onclick=()=>run(async()=>{
    const list=(await apiRequest('/api/admin/notification-system?history=1')).data, el=root.querySelector('#na-history-list');
    el.innerHTML=list.map(x=>'<div class="na-row">'+esc(x.kind+' · '+x.status+' · '+x.attempts+' attempts · '+x.error_code)+
      (['FAILED','UNKNOWN'].includes(x.status)?' <button class="btn btn--sm btn--secondary" data-retry="'+esc(x.delivery_id)+'">Retry</button>':'')+'</div>').join('') || 'No history.';
    el.querySelectorAll('[data-retry]').forEach(b=>b.onclick=()=>run(async()=>{
      if(!confirm('Have you checked the provider log and confirmed this was not sent?'))return;
      await api({action:'RETRY',id:b.dataset.retry,providerChecked:true});showToast('Queued for retry.','success');await reload();
    }));
  });
  return true;
}
