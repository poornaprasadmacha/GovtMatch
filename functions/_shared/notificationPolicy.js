import { hmacSha256Hex, timingSafeEqual } from './security.js';

export const CATEGORIES = Object.freeze(['NEW_JOB','DEADLINE','CORRECTION','ADMIT_CARD','EXAM_DATE','ANSWER_KEY','RESULT','SHORTLIST','DOCUMENT_VERIFICATION','INTERVIEW','ANNOUNCEMENT','OTHER']);
export const DEFAULT_QUOTAS = Object.freeze({ sendpulse_hour:50, sendpulse_day:400, sendpulse_month:12000, mailrelay_month:80000, mailrelay_unique:20000, r2_gib:10, r2_class_a:1000000, r2_class_b:10000000 });
export function parseList(value) {
  try { const a = typeof value === 'string' ? JSON.parse(value) : value; return Array.isArray(a) ? a.map(String) : []; } catch { return []; }
}
export function cleanCategories(value) { return [...new Set(parseList(value).filter(x => CATEGORIES.includes(x)))]; }
export function updateCategory(value) {
  const s = String(value || '').toLowerCase().replace(/[^a-z]/g,'');
  if (/corrig|correction|editwindow|reopen|vacancyrevision|eligibilityrevision/.test(s)) return 'CORRECTION';
  if (/admit|hallticket|callletter/.test(s)) return 'ADMIT_CARD';
  if (/answer|responsekey/.test(s)) return 'ANSWER_KEY';
  if (/shortlist|meritlist/.test(s)) return 'SHORTLIST';
  if (/document|verification|dv/.test(s)) return 'DOCUMENT_VERIFICATION';
  if (/interview|viva/.test(s)) return 'INTERVIEW';
  if (/examdate|examcalendar|schedule|examcity|examnotification|examinationpostponement|exampostponement/.test(s)) return 'EXAM_DATE';
  if (/result|scorecard|finalselection/.test(s)) return 'RESULT';
  if (/deadline|lastdate|closing/.test(s)) return 'DEADLINE';
  if (/announcement|official|notice/.test(s)) return 'ANNOUNCEMENT';
  return 'OTHER';
}
export function safePath(path) {
  const p = String(path || '');
  return /^\/(?:jobs|updates|marks-calculator|answer-key-calculator)(?:\/[a-zA-Z0-9/_-]+)?$/.test(p) && !p.includes('//') ? p : '/updates';
}
export function quotas(value) {
  let obj = {}; try { obj = typeof value === 'string' ? JSON.parse(value) : value || {}; } catch {}
  return Object.fromEntries(Object.entries(DEFAULT_QUOTAS).map(([k,max]) => {
    const n = Number(obj[k]); return [k, Number.isFinite(n) && n > 0 ? Math.min(max,Math.floor(n)) : max];
  }));
}
export function retryDelay(attempt, retryAfter = 0) {
  return Math.max(Number(retryAfter) || 0, Math.min(3600, 30 * 2 ** Math.max(0,attempt-1)));
}
const DAY = 86400000, IST = 330 * 60000;
// Fixed three-day cadence anchored in the Indian calendar.
export function digestBoundary(now = new Date(), hour = 7, minute = 0) {
  const anchor = Date.UTC(2026,0,1, hour,minute) - IST;
  return new Date(anchor + Math.floor((now.getTime() - anchor) / (3*DAY)) * 3*DAY);
}
export function nextDigest(now = new Date(), hour = 7, minute = 0) {
  return new Date(digestBoundary(now,hour,minute).getTime() + 3*DAY);
}
export function quotaPeriods(now = new Date()) {
  const iso = now.toISOString();
  return { hour:iso.slice(0,13), day:iso.slice(0,10), month:iso.slice(0,7) };
}
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
export function appOrigin(env) {
  try {
    const u = new URL(env.APP_URL || 'https://govtmatch.ceeras.in');
    if (u.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(u.hostname)) throw new Error();
    return u.origin;
  } catch { throw new Error('APP_URL must be a valid HTTPS origin.'); }
}
function linkSecret(env) {
  const s = String(env.NOTIFICATION_LINK_SECRET || '');
  if (s.length < 32) throw new Error('Configure NOTIFICATION_LINK_SECRET.');
  return s;
}
export async function unsubscribeToken(env, userId) {
  const id = encodeURIComponent(userId);
  return id + '.' + await hmacSha256Hex(linkSecret(env), 'unsubscribe:' + id);
}
export async function verifyUnsubscribeToken(env, token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !/^[a-zA-Z0-9_%~-]{1,150}$/.test(parts[0]) || !/^[a-f0-9]{64}$/.test(parts[1])) return null;
  const expected = await hmacSha256Hex(linkSecret(env), 'unsubscribe:' + parts[0]);
  if (!timingSafeEqual(expected,parts[1])) return null;
  try { return decodeURIComponent(parts[0]); } catch { return null; }
}
export function renderDigest({ name, start, end, events, origin, token }) {
  const labels = { NEW_JOB:'New government jobs', DEADLINE:'Applications closing soon', CORRECTION:'Correction windows', ADMIT_CARD:'Admit cards', EXAM_DATE:'Examination announcements', ANSWER_KEY:'Answer keys', RESULT:'Results', SHORTLIST:'Shortlists', DOCUMENT_VERIFICATION:'Document verification', INTERVIEW:'Interviews', ANNOUNCEMENT:'Official announcements', OTHER:'Other updates' };
  const e = escapeHtml;
  const fmt = d => new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'}).format(new Date(d));
  const groups = new Map();
  for (const item of events) { const k = CATEGORIES.includes(item.category) ? item.category : 'OTHER'; (groups.get(k) || groups.set(k,[]).get(k)).push(item); }
  const sections = [...groups].map(([k,items]) => '<h2 style="font-size:17px;color:#102a43">' + e(labels[k]) + '</h2>' + items.map(item => {
    const details = [item.organisation, item.relevant_date ? 'Date: ' + item.relevant_date : '', Number(item.vacancies)>0 ? item.vacancies + ' vacancies' : ''].filter(Boolean).join(' · ');
    return '<p><a style="color:#027f81;font-weight:600;text-decoration:none" href="' + e(origin + safePath(item.path)) + '">' + e(item.title) + '</a>' + (details ? '<br><span style="color:#526779">' + e(details) + '</span>' : '') + '</p>';
  }).join('')).join('');
  const unsub = origin + '/api/notifications/unsubscribe?token=' + encodeURIComponent(token);
  return '<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#102a43;background:#f5f8fa;padding:16px"><div style="max-width:580px;margin:auto;background:#fff;padding:24px"><div style="background:#102a43;padding:12px;color:#fff;font-size:20px;font-weight:bold"><img alt="" width="25" height="28" src="' + e(origin) + '/assets/images/shield-email.png"> GovtMatch</div><p>Hello ' + e(name || 'Candidate') + ',</p><p>Your updates from ' + e(fmt(start)) + ' to ' + e(fmt(end)) + '.</p>' + sections + '<p><a href="' + e(origin) + '/updates" style="background:#027f81;color:white;padding:10px 16px;text-decoration:none">View all updates</a></p><p><a href="' + e(origin) + '/preferences">Notification preferences</a> · <a href="' + e(unsub) + '">Unsubscribe</a></p></div></body></html>';
}
export function normalizePreferences(body) {
  const categories = cleanCategories(body.categories);
  const strings = (v, max = 30) => [...new Set(parseList(v).map(s=>s.trim().slice(0,80)).filter(Boolean))].slice(0,max);
  return { push:body.push === true, email:body.email === true, all:body.all === true, categories,
    departments:strings(body.departments), scopes:strings(body.scopes).filter(x=>['CENTRAL','STATE','PSU','BANKING','RAILWAY','TECHNICAL','SSC','UPSC'].includes(x)) };
}

export function mailrelayCycleKey(now=new Date(),day=1) {
  const d=Math.min(31,Math.max(1,Number(day)||1)), y=now.getUTCFullYear(), m=now.getUTCMonth();
  const boundary=(year,month)=>{ const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();return new Date(Date.UTC(year,month,Math.min(d,last))); };
  const current=boundary(y,m);return (now>=current?current:boundary(y,m-1)).toISOString().slice(0,10);
}

// Mailrelay counts each additional 100 kB block as another credit.
// Include a conservative allowance for MIME encoding and message headers.
export function mailrelayCredits(html) {
  const bytes=new TextEncoder().encode(String(html || '')).byteLength;
  return Math.max(1,Math.ceil((bytes*1.4+4096)/100000));
}
