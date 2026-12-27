import { apiRequest } from './api.js?v=20261231a';
import { showToast } from './utils.js?v=20261231a';
const FLAG='gm_push_device_v1';
let clientPromise;
export async function requestPushPermission() {
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !window.isSecureContext) throw new Error('Push is unavailable in this browser.');
  if (Notification.permission==='denied') throw new Error('Notifications are blocked in browser settings.');
  if (Notification.permission!=='granted' && await Notification.requestPermission()!=='granted') throw new Error('Notification permission was not granted.');
}
async function client() {
  if (!clientPromise) clientPromise=(async()=>{
    const {config,vapidKey}=(await apiRequest('/api/notifications/push-config')).data;
    const [appSdk,msgSdk]=await Promise.all([
      import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging.js')
    ]);
    if (!await msgSdk.isSupported()) throw new Error('Push is unavailable in this browser.');
    const app=appSdk.getApps().find(a=>a.name==='govtmatch') || appSdk.initializeApp(config,'govtmatch');
    const messaging=msgSdk.getMessaging(app);
    const registration=await navigator.serviceWorker.register('/firebase-messaging-sw.js?config='+encodeURIComponent(btoa(JSON.stringify(config))),{scope:'/firebase-cloud-messaging-push-scope/'});
    if (!registration.active) await new Promise((resolve,reject)=>{
      const worker=registration.installing || registration.waiting;
      if (!worker) return reject(new Error('Push worker could not start.'));
      const timer=setTimeout(()=>reject(new Error('Push worker timed out.')),15000);
      worker.addEventListener('statechange',()=>{if(worker.state==='activated'){clearTimeout(timer);resolve();}});
    });
    return {messaging,registration,vapidKey,...msgSdk};
  })().catch(e=>{clientPromise=null;throw e;});
  return clientPromise;
}
export async function registerDevice(enableMatchingAlerts=false) {
  const c=await client();
  const token=await c.getToken(c.messaging,{vapidKey:c.vapidKey,serviceWorkerRegistration:c.registration});
  if (!token) throw new Error('The browser did not return a push token.');
  await apiRequest('/api/notifications/devices',{method:'POST',body:JSON.stringify({token,enableMatchingAlerts})});
  try { localStorage.setItem(FLAG,'1'); } catch {}
  listen(c);
}
let listening=false;
function listen(c) {
  if (listening) return; listening=true;
  c.onMessage(c.messaging,p=>{
    const data=p.data || {};
    showToast(data.title || 'GovtMatch update','info');
    if (Notification.permission==='granted' && data.path && /^\/(?:jobs|updates|marks-calculator)\/[a-zA-Z0-9/_-]+$/.test(data.path)) {
      c.registration.showNotification(data.title || 'GovtMatch update',{body:data.body || 'View the update in GovtMatch.',icon:'/assets/icons/icon-192.png',data}).catch(()=>{});
    }
  });
}
export function resumePush() {
  const url=new URL(location.href), id=url.searchParams.get('gm_delivery');
  if (id && /^[a-f0-9-]{36}$/.test(id)) {
    url.searchParams.delete('gm_delivery'); history.replaceState(null,'',url);
    apiRequest('/api/notifications/click',{method:'POST',body:JSON.stringify({delivery_id:id})}).catch(()=>{});
  }
  try { if (localStorage.getItem(FLAG)==='1' && 'Notification' in window && Notification.permission==='granted') client().then(listen).catch(()=>{}); } catch {}
}
export async function forgetLocalDevice() {
  let enabled=false; try { enabled=localStorage.getItem(FLAG)==='1'; localStorage.removeItem(FLAG); } catch {}
  if (!enabled) return;
  try {
    const c=await client();
    const token=await c.getToken(c.messaging,{vapidKey:c.vapidKey,serviceWorkerRegistration:c.registration});
    if (token) {
      await apiRequest('/api/notifications/devices',{method:'DELETE',body:JSON.stringify({token})}).catch(()=>{});
      await c.deleteToken(c.messaging);
    }
  } catch {}
}
