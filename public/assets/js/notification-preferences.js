import { apiRequest } from './api.js?v=20261231a';
import { esc, showToast } from './utils.js?v=20261231a';
const types={NEW_JOB:'New jobs',DEADLINE:'Application deadlines',CORRECTION:'Correction windows',ADMIT_CARD:'Admit cards',EXAM_DATE:'Exam dates',ANSWER_KEY:'Answer keys',RESULT:'Results',SHORTLIST:'Shortlists',DOCUMENT_VERIFICATION:'Document verification',INTERVIEW:'Interviews',ANNOUNCEMENT:'Official announcements',OTHER:'Other updates'};
const parse=v=>{try { const a=JSON.parse(v || '[]');return Array.isArray(a)?a:[]; } catch {return [];}};
const selected=name=>[...document.querySelectorAll('input[name="'+name+'"]:checked')].map(x=>x.value);
const checks=(name,values,chosen)=>values.map(v=>'<label class="checkbox-label"><input type="checkbox" name="'+name+'" value="'+esc(v)+'" '+(chosen.includes(v)?'checked':'')+'> '+esc(v)+'</label>').join('');
const labels=(name,chosen)=>Object.entries(types).map(([v,l])=>'<label class="checkbox-label"><input type="checkbox" name="'+name+'" value="'+v+'" '+(chosen.includes(v)?'checked':'')+'> '+l+'</label>').join('');
export async function mountNotificationPreferences(root,config,read=apiRequest) {
  let response;
  try { response=(await read('/api/user/notification-preferences')).data; } catch { return false; }
  const p=response.preferences || {}, profile=response.profile_preferences || {};
  root.innerHTML='<form id="notification-preferences-form" class="card"><h2 class="card__title">Notifications</h2>'+
    '<div class="form-group"><label class="checkbox-label"><input id="np-push" type="checkbox" '+((response.preferences?p.push_enabled:response.push_available)?'checked':'')+' '+(!response.push_available?'disabled':'')+'> Push notifications</label>'+
    (!response.push_available?'<p class="text-muted">Push is not configured yet.</p>':'<button type="button" id="np-device" class="btn btn--secondary">Enable on this device</button>')+
    '<label class="checkbox-label"><input id="np-email" type="checkbox" '+(p.email_enabled?'checked':'')+'> Three-day email digest</label></div>'+
    '<div class="form-group"><label class="form-label">Alert types</label><div class="np-grid">'+labels('np-type',response.preferences?parse(p.categories_json):['NEW_JOB','DEADLINE'])+'</div></div>'+
    '<div class="form-group"><label class="checkbox-label"><input id="np-all" type="checkbox" '+(p.all_notifications?'checked':'')+'> Receive all selected alert types</label>'+
    '<p class="text-muted">Otherwise, alerts use your profile and the preferences below.</p></div>'+
    '<div class="form-group"><label class="form-label">Recruitment categories</label><input type="search" class="form-control" aria-label="Search sectors" placeholder="Search sectors" data-choice-filter="np-sector"><div class="np-grid">'+checks('np-sector',config.masters?.recruitment_categories || [],parse(profile.recruitment_categories_json))+'</div></div>'+
    '<div class="form-group"><details><summary>Preferred states</summary><input type="search" class="form-control" aria-label="Search preferred states" placeholder="Search states or UTs" data-choice-filter="np-state"><div class="np-grid">'+checks('np-state',(config.masters?.locations || []).map(x=>typeof x==='string'?x:x.name).filter(Boolean),parse(profile.preferred_states_json))+'</div></details></div>'+
    '<div class="form-group"><label class="form-label">Recruitment scope</label><div class="np-grid">'+checks('np-scope',['CENTRAL','STATE','PSU','BANKING','RAILWAY','TECHNICAL','SSC','UPSC'],parse(p.scopes_json))+'</div></div>'+
    '<div class="form-group"><label class="form-label" for="np-dept">Preferred departments</label><input id="np-dept" class="form-control" value="'+esc(parse(p.departments_json).join(', '))+'" placeholder="Department names, separated by commas"></div>'+
    '<button type="submit" class="btn btn--primary">Save preferences</button></form>';
  const form=root.querySelector('form'), push=root.querySelector('#np-push');
  let savedPush=Boolean(p.push_enabled);
  const data=()=>({push:push.checked,email:root.querySelector('#np-email').checked,all:root.querySelector('#np-all').checked,
    categories:selected('np-type'),scopes:selected('np-scope'),departments:root.querySelector('#np-dept').value.split(',').map(x=>x.trim()).filter(Boolean),
    recruitment_categories:selected('np-sector'),preferred_states:selected('np-state')});
  async function connectDevice() {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !window.isSecureContext) throw new Error('Push is unavailable in this browser.');
    if (Notification.permission==='denied') throw new Error('Notifications are blocked in browser settings.');
    if (Notification.permission!=='granted' && await Notification.requestPermission()!=='granted') throw new Error('Notification permission was not granted.');
    return import('./push-notifications.js?v=20261231a');
  }
  root.querySelector('#np-device')?.addEventListener('click',async()=>{
    try {
      const values=data(); values.push=true;
      if (!values.categories.length) throw new Error('Select at least one alert type.');
      const mod=await connectDevice();
      await apiRequest('/api/user/notification-preferences',{method:'PUT',body:JSON.stringify(values)});
      await mod.registerDevice(); push.checked=true; savedPush=true;
      showToast('Push enabled on this device.','success');
    } catch(e) { showToast(e.message,'error'); }
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    try {
      const values=data();
      if ((values.push || values.email) && !values.categories.length) throw new Error('Select at least one alert type.');
      let mod;
      if (values.push && !savedPush) mod=await connectDevice();
      await apiRequest('/api/user/notification-preferences',{method:'PUT',body:JSON.stringify(values)});
      if (mod) await mod.registerDevice();
      if (!values.push) { const m=await import('./push-notifications.js?v=20261231a'); await m.forgetLocalDevice(); }
      savedPush=values.push; showToast('Preferences saved.','success');
    } catch(err) { showToast(err.message,'error'); }
  });
  return true;
}
