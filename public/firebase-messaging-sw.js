/* Separate FCM worker scope keeps the existing GovtMatch PWA worker intact. */
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const data=event.notification.data || {};
  const path=/^\/(?:jobs|updates|marks-calculator)\/[a-zA-Z0-9/_-]+$/.test(data.path || '')?data.path:'/updates';
  const url=new URL(path,self.location.origin);
  if (/^[a-f0-9-]{36}$/.test(data.delivery_id || '')) url.searchParams.set('gm_delivery',data.delivery_id);
  event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(async list=>{
    const tab=list.find(c=>new URL(c.url).origin===self.location.origin);
    if (tab) { await tab.navigate(url.href); return tab.focus(); }
    return clients.openWindow(url.href);
  }));
});
const encoded=new URL(self.location.href).searchParams.get('config');
if (encoded) {
  const config=JSON.parse(atob(encoded));
  importScripts('https://www.gstatic.com/firebasejs/11.10.0/firebase-app-compat.js','https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging-compat.js');
  firebase.initializeApp(config);
  firebase.messaging().onBackgroundMessage(payload=>{
    const data=payload.data || {};
    return self.registration.showNotification(data.title || 'GovtMatch update',{
      body:data.body || 'View the update in GovtMatch.',icon:'/assets/icons/icon-192.png',
      tag:data.delivery_id || undefined,data
    });
  });
}
