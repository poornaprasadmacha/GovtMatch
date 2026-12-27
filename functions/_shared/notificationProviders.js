import { escapeHtml } from './notificationPolicy.js';

const enc = new TextEncoder();
export function bytesToBase64(bytes) {
  let s = ''; for (let i=0;i<bytes.length;i+=8192) s += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
}
function base64url(bytes) { return bytesToBase64(bytes).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_'); }
const json64 = v => base64url(enc.encode(JSON.stringify(v)));
function pemBytes(pem) {
  const raw = String(pem || '').replace(/\\n/g,'\n').replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
  return Uint8Array.from(atob(raw), c => c.charCodeAt(0));
}
const tokens = new Map();
async function cachedToken(key, get) {
  const item = tokens.get(key); if (item && item.expires > Date.now()+60000) return item.token;
  const result = await get();
  if (!result.token) throw new Error('Provider authentication failed.');
  tokens.set(key,{token:result.token,expires:Date.now()+Math.min(3600,Number(result.expires || 3000))*1000});
  return result.token;
}
export class ProviderError extends Error {
  constructor(code, status = 0, retryAfter = 0, ambiguous = false) {
    super(code); this.code=code; this.status=status; this.retryAfter=retryAfter; this.ambiguous=ambiguous;
  }
}
async function providerFetch(url, options, sending = false) {
  let response;
  try { response = await fetch(url, {...options, signal:AbortSignal.timeout(15000)}); }
  catch { throw new ProviderError('NETWORK_ERROR',0,0,sending); }
  const body = await response.json().catch(()=>({}));
  if (!response.ok) {
    const retry = Number(response.headers.get('Retry-After')) || 0;
    const unregistered = JSON.stringify(body).includes('UNREGISTERED');
    throw new ProviderError(unregistered?'UNREGISTERED':'PROVIDER_HTTP_'+response.status,response.status,retry,sending && response.status>=500);
  }
  return body;
}
export function sendPulseConfigured(env) {
  return Boolean(env.SENDPULSE_CLIENT_ID && env.SENDPULSE_CLIENT_SECRET && env.SENDPULSE_FROM_EMAIL);
}
async function sendPulseToken(env) {
  return cachedToken('sp:'+env.SENDPULSE_CLIENT_ID,async()=>{
    const body = await providerFetch('https://api.sendpulse.com/oauth/access_token',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        grant_type:'client_credentials',client_id:env.SENDPULSE_CLIENT_ID,client_secret:env.SENDPULSE_CLIENT_SECRET
      })
    });
    return {token:body.access_token,expires:body.expires_in};
  });
}
export async function sendTransactional(env, {to,subject,html}) {
  if (!sendPulseConfigured(env)) throw new ProviderError('SENDPULSE_UNCONFIGURED');
  const token = await sendPulseToken(env);
  const body = await providerFetch('https://api.sendpulse.com/smtp/emails',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({email:{from:{name:'GovtMatch',email:env.SENDPULSE_FROM_EMAIL},
      to:[{email:to}],subject:String(subject).replace(/[\r\n]/g,' ').slice(0,200),
      html:bytesToBase64(enc.encode(html))}})
  },true);
  if (body === false || body.result === false) throw new ProviderError('SENDPULSE_REJECTED',400);
  return String(body.id || body.message_id || 'accepted');
}
export function firebaseConfigured(env) {
  return Boolean(env.FCM_PROJECT_ID && env.FCM_CLIENT_EMAIL && env.FCM_PRIVATE_KEY);
}
async function firebaseToken(env) {
  return cachedToken('fcm:'+env.FCM_CLIENT_EMAIL, async()=>{
    const now = Math.floor(Date.now()/1000);
    const data = json64({alg:'RS256',typ:'JWT'})+'.'+json64({
      iss:env.FCM_CLIENT_EMAIL,scope:'https://www.googleapis.com/auth/firebase.messaging',
      aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600
    });
    const key = await crypto.subtle.importKey('pkcs8',pemBytes(env.FCM_PRIVATE_KEY),
      {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,enc.encode(data)));
    const response = await providerFetch('https://oauth2.googleapis.com/token',{
      method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:data+'.'+base64url(sig)})
    });
    return {token:response.access_token,expires:response.expires_in};
  });
}
export async function sendPush(env, token, data) {
  if (!firebaseConfigured(env) || !/^[a-z0-9-]+$/.test(env.FCM_PROJECT_ID)) throw new ProviderError('FCM_UNCONFIGURED');
  const access = await firebaseToken(env);
  const result = await providerFetch('https://fcm.googleapis.com/v1/projects/'+env.FCM_PROJECT_ID+'/messages:send',{
    method:'POST',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
    body:JSON.stringify({message:{token,data:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,String(v).slice(0,1500)]))}})
  },true);
  return result.name || 'accepted';
}
function tokenKey(env) {
  const hex = String(env.PUSH_TOKEN_ENCRYPTION_KEY || '');
  if (!/^[a-fA-F0-9]{64}$/.test(hex)) throw new Error('Configure a 32-byte hexadecimal push encryption key.');
  return crypto.subtle.importKey('raw',Uint8Array.from(hex.match(/../g),x=>parseInt(x,16)),'AES-GCM',false,['encrypt','decrypt']);
}
export async function encryptPushToken(env, token) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await tokenKey(env),enc.encode(token)));
  return bytesToBase64(iv)+'.'+bytesToBase64(encrypted);
}
export async function decryptPushToken(env, value) {
  const [iv,body] = String(value).split('.');
  const decode = s => Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv)},await tokenKey(env),decode(body));
  return new TextDecoder().decode(plain);
}
export function publicFirebaseConfig(env) {
  const config = { apiKey:env.FCM_WEB_API_KEY, authDomain:env.FCM_AUTH_DOMAIN, projectId:env.FCM_PROJECT_ID,
    messagingSenderId:env.FCM_SENDER_ID, appId:env.FCM_APP_ID };
  if (!Object.values(config).every(Boolean) || !env.FCM_VAPID_KEY || !firebaseConfigured(env)) return null;
  return {config,vapidKey:env.FCM_VAPID_KEY};
}
export const safeMailSubject = value => escapeHtml(String(value || '').replace(/[\r\n]/g,' '));
