/**
 * GovtMatch Autonomous Engine — SSRF Guard, Robots Policy, Safe Fetch,
 * HTML Noise Stripper & Prompt-Injection Protection (Sections 3, 5, 11, 12, 19).
 * Works cleanly in Cloudflare Workers, Pages Functions, and Node.js >=20.
 */

const USER_AGENT = 'GovtMatchBot/2.0 (+https://govtmatch.ceeras.in)';
const MAX_REDIRECTS = 4;
const ROBOTS_TTL_MS = 30 * 60 * 1000;
const ROBOTS_CACHE = new Map();

const BASE_APPROVED_HOSTS = [
  'ssc.gov.in', 'sscer.org', 'sscmpr.org', 'sscner.org.in', 'sscnwr.org', 'sscwr.net',
  'upsc.gov.in', 'rrb.indianrailways.gov.in', 'rrcer.org', 'rrcnr.org', 'rrc-wr.com',
  'rrcmas.in', 'rrcser.in', 'rrcjaipur.in', 'rrcpryj.org', 'rrchubli.in',
  'ibps.in', 'sbi.co.in', 'sbi.bank.in', 'bank.sbi', 'rbi.org.in', 'nabard.org',
  'sebi.gov.in', 'sidbi.in', 'eximbankindia.in', 'licindia.in',
  'canarabank.com', 'canarabank.bank.in', 'bankofbaroda.in', 'bankofbaroda.bank.in',
  'pnbindia.in', 'unionbankofindia.co.in', 'indianbank.in',
  'coalindia.in', 'easterncoal.nic.in', 'bcclweb.in', 'centralcoalfields.in',
  'nclcil.in', 'secl-cil.in', 'westerncoal.in', 'mahanadicoal.in', 'cmpdi.co.in',
  'ntpc.co.in', 'careers.ntpc.co.in', 'ongcindia.com', 'iocl.com',
  'bharatpetroleum.in', 'hindustanpetroleum.com', 'gailonline.com', 'bhel.com',
  'bel-india.in', 'hal-india.co.in', 'sail.co.in', 'sailcareers.com',
  'nlcindia.in', 'powergrid.in', 'nhpcindia.com', 'npcil.co.in', 'npcilcareers.co.in',
  'railtel.in', 'ecil.co.in', 'oil-india.com', 'nmdc.co.in', 'nalcoindia.com',
  'drdo.gov.in', 'rac.gov.in', 'isro.gov.in', 'barc.gov.in', 'csir.res.in',
  'icar.org.in', 'asrb.org.in', 'icmr.gov.in', 'aiimsexams.ac.in', 'jipmer.edu.in', 'pgimer.edu.in',
  'iisc.ac.in', 'iitd.ac.in', 'iitb.ac.in', 'iitm.ac.in', 'iitk.ac.in', 'iitkgp.ac.in',
  'nitrkl.ac.in', 'nta.ac.in', 'curec.samarth.ac.in', 'esic.gov.in', 'epfindia.gov.in',
  'apprenticeshipindia.gov.in', 'apprenticeshipindia.org', 'nats.education.gov.in', 'employmentnews.gov.in', 'ncs.gov.in',
  'freejobalert.com', 'indgovtjobs.in',
];

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /disregard\s+(?:all\s+)?(?:previous|system)\s+(?:instructions|prompts?)/i,
  /you\s+are\s+now\s+(?:a|an|in)\s+(?:developer|admin|unrestricted)/i,
  /reveal\s+(?:your|the)\s+(?:system\s+prompt|api\s+key|secret|credentials?|database)/i,
  /execute\s+(?:shell|command|sql|fetch|code)\b/i,
  /<\|(?:im_start|im_end|system|assistant)\|>/i,
  /override\s+output\s+schema/i,
];

export function isPrivateOrUnsafeHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.invalid')) {
    return true;
  }
  if (h === 'metadata.google.internal' || h === '169.254.169.254' || h === '::1' || h === '0:0:0:0:0:0:0:1') {
    return true;
  }
  if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) return true; // Integer/hex IP tricks
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [, a, b, c, d] = ipv4.map(Number);
    if ([a, b, c, d].some((n) => n > 255)) return true;
    if (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    ) {
      return true;
    }
  }
  if (/^(?:fc|fd|fe8|fe9|fea|feb)/i.test(h) || h.includes('::ffff:')) return true;
  return false;
}

export function isOfficialIndianHost(hostname, extraHosts = []) {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host || isPrivateOrUnsafeHost(host)) return false;
  if (
    host.endsWith('.gov.in') ||
    host.endsWith('.nic.in') ||
    host.endsWith('.ac.in') ||
    host.endsWith('.res.in') ||
    host.endsWith('.edu.in')
  ) {
    return true;
  }
  const pool = [...BASE_APPROVED_HOSTS.filter((h) => !/(?:freejobalert|indgovtjobs)/i.test(h)), ...extraHosts];
  return pool.some((base) => {
    const clean = String(base || '').toLowerCase().trim();
    return clean && (host === clean || host.endsWith('.' + clean));
  });
}

export function isAllowedSourceHost(hostname, extraHosts = [], includeDiscoveryBoards = true) {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (isOfficialIndianHost(host, extraHosts)) return true;
  if (!includeDiscoveryBoards) return false;
  return ['freejobalert.com', 'www.freejobalert.com', 'indgovtjobs.in', 'www.indgovtjobs.in'].includes(host);
}

export function sanitizePublicUrl(rawUrl, baseUrl = undefined, { allowlistHosts = [], includeDiscoveryBoards = true } = {}) {
  try {
    if (!rawUrl || String(rawUrl).length > 4096) return null;
    const url = baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    if (!url.hostname || url.hostname.endsWith('.')) return null;
    if (!isAllowedSourceHost(url.hostname, allowlistHosts, includeDiscoveryBoards)) return null;
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:token|access_token|auth|authorization|session|password|otp|code|signature|sig)$/i.test(key)) return null;
      if (/^utm_/i.test(key) || /^(?:fbclid|gclid|msclkid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

export function parseRobotsTxt(text, targetPath) {
  const groups = [];
  let current = null;
  let seenRule = false;
  let count = 0;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const match = /^([^:]+):\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1].trim().toLowerCase();
    const val = match[2].trim();
    if (key === 'user-agent') {
      if (!current || seenRule) {
        current = { agents: [], rules: [], delayMs: 0 };
        groups.push(current);
        seenRule = false;
      }
      current.agents.push(val.toLowerCase());
    } else if (current && (key === 'allow' || key === 'disallow') && val) {
      if (val.length > 4096 || ++count > 5000) return { allowed: false, delayMs: 0, reason: 'ROBOTS_LIMIT' };
      seenRule = true;
      current.rules.push({ allow: key === 'allow', path: val });
    } else if (current && key === 'crawl-delay' && /^\d+(?:\.\d+)?$/.test(val)) {
      seenRule = true;
      current.delayMs = Math.min(60000, Number(val) * 1000);
    }
  }
  const matches = groups
    .map((g) => ({
      ...g,
      score: Math.max(-1, ...g.agents.map((a) => (a === '*' ? 0 : USER_AGENT.toLowerCase().includes(a) ? a.length : -1))),
    }))
    .filter((g) => g.score >= 0);
  if (!matches.length) return { allowed: true, delayMs: 0 };
  const bestScore = Math.max(...matches.map((g) => g.score));
  const activeGroups = matches.filter((g) => g.score === bestScore);
  const delayMs = Math.max(0, ...activeGroups.map((g) => g.delayMs));
  let winner = { length: -1, allow: true };
  for (const rule of activeGroups.flatMap((g) => g.rules)) {
    const end = rule.path.endsWith('$');
    const pattern = end ? rule.path.slice(0, -1) : rule.path;
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const re = new RegExp(`^${escaped}${end ? '$' : ''}`);
    if (re.test(targetPath)) {
      const specificity = rule.path.replace(/[*$]/g, '').length;
      if (specificity > winner.length || (specificity === winner.length && rule.allow)) {
        winner = { length: specificity, allow: rule.allow };
      }
    }
  }
  return { allowed: winner.allow, delayMs };
}

async function readBoundedBytes(response, maxBytes) {
  const lenHeader = Number(response.headers.get('content-length') || 0);
  if (lenHeader > maxBytes) throw new Error('RESPONSE_TOO_LARGE');
  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error('RESPONSE_TOO_LARGE');
    return buf;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('RESPONSE_TOO_LARGE');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

/**
 * Fetch a public URL safely inside Workers / Node with SSRF validation,
 * manual redirect checks, optional robots check, and bounded payload size.
 */
export async function safeFetchPublicResource(
  rawUrl,
  {
    fetcher = fetch,
    allowlistHosts = [],
    includeDiscoveryBoards = true,
    etag = '',
    modified = '',
    maxBytes = 8 * 1024 * 1024,
    timeoutMs = 15000,
    checkRobots = true,
    robotsCache = null,
  } = {}
) {
  let url = sanitizePublicUrl(rawUrl, undefined, { allowlistHosts, includeDiscoveryBoards });
  if (!url) throw Object.assign(new Error('URL outside approved public recruitment sources.'), { code: 'UNAPPROVED_URL' });

  let headers = {
    'User-Agent': USER_AGENT,
    Accept: 'text/html,application/pdf,application/xml,text/plain;q=0.9,*/*;q=0.5',
    ...(etag ? { 'If-None-Match': etag } : {}),
    ...(modified ? { 'If-Modified-Since': modified } : {}),
  };

  const cacheStore = robotsCache instanceof Map ? robotsCache : (fetcher === fetch ? ROBOTS_CACHE : null);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const parsed = new URL(url);
    if (checkRobots) {
      const cachedRobots = cacheStore?.get(parsed.origin);
      if (cachedRobots && cachedRobots.expiresAt > Date.now()) {
        if (cachedRobots.body) {
          const policy = parseRobotsTxt(cachedRobots.body, parsed.pathname + parsed.search);
          if (!policy.allowed) {
            throw Object.assign(new Error('Blocked by robots.txt policy.'), { code: 'ROBOTS_DISALLOWED' });
          }
        }
      } else {
        try {
          const robotsResp = await fetcher(`${parsed.origin}/robots.txt`, {
            method: 'GET',
            redirect: 'manual',
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(2500),
          });
          if (robotsResp.status === 200) {
            const robotsBytes = await readBoundedBytes(robotsResp, 256 * 1024);
            const robotsBody = new TextDecoder().decode(robotsBytes);
            if (cacheStore) {
              if (cacheStore.size > 300) cacheStore.clear();
              cacheStore.set(parsed.origin, { body: robotsBody, expiresAt: Date.now() + ROBOTS_TTL_MS });
            }
            const policy = parseRobotsTxt(robotsBody, parsed.pathname + parsed.search);
            if (!policy.allowed) {
              throw Object.assign(new Error('Blocked by robots.txt policy.'), { code: 'ROBOTS_DISALLOWED' });
            }
          } else if (cacheStore && [404, 410].includes(robotsResp.status)) {
            if (cacheStore.size > 300) cacheStore.clear();
            cacheStore.set(parsed.origin, { body: '', expiresAt: Date.now() + ROBOTS_TTL_MS });
          }
        } catch (err) {
          if (err?.code === 'ROBOTS_DISALLOWED') throw err;
        }
      }
    }

    const resp = await fetcher(url, {
      method: 'GET',
      redirect: 'manual',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if ([301, 302, 303, 307, 308].includes(resp.status)) {
      const location = resp.headers.get('location');
      if (!location) throw Object.assign(new Error('Redirect without location.'), { code: 'BAD_REDIRECT' });
      const next = sanitizePublicUrl(location, url, { allowlistHosts, includeDiscoveryBoards });
      if (!next) throw Object.assign(new Error('Redirect to unapproved or private host.'), { code: 'UNSAFE_REDIRECT' });
      if (new URL(next).origin !== parsed.origin) {
        headers = { 'User-Agent': USER_AGENT, Accept: headers.Accept };
      }
      url = next;
      continue;
    }

    if (resp.status === 304) {
      return { status: 304, url, bytes: new Uint8Array(0), contentType: '', etag: resp.headers.get('etag') || etag, modified: resp.headers.get('last-modified') || modified };
    }

    if (resp.status < 200 || resp.status >= 300) {
      throw Object.assign(new Error(`Source returned HTTP ${resp.status}.`), { code: `HTTP_${resp.status}`, httpStatus: resp.status });
    }

    const bytes = await readBoundedBytes(resp, maxBytes);
    const contentType = String(resp.headers.get('content-type') || '');
    if (/html/i.test(contentType) || bytes.subarray(0, 5).toString?.() !== '%PDF-') {
      const head = new TextDecoder().decode(bytes.subarray(0, 4096));
      if (/<title[^>]*>\s*(?:request rejected|access denied|attention required|just a moment|security check|verify you are human)/i.test(head)) {
        throw Object.assign(new Error('Access gate or anti-bot challenge detected; cannot bypass automatically.'), { code: 'ACCESS_GATED' });
      }
    }

    return {
      status: resp.status,
      url,
      bytes,
      contentType,
      etag: String(resp.headers.get('etag') || '').slice(0, 400),
      modified: String(resp.headers.get('last-modified') || '').slice(0, 120),
    };
  }

  throw Object.assign(new Error('Too many redirects.'), { code: 'TOO_MANY_REDIRECTS' });
}

export async function sha256HexBytes(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Strip menus, headers, footers, scripts, and comments before AI processing (Section 12),
 * and flag potential prompt injection strings (Section 11 & 19).
 */
export function stripHtmlNoise(html) {
  const raw = String(html || '');
  const cleaned = raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])>/gi, '\n')
    .replace(/<\/td>|<\/th>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned;
}

export function detectPromptInjectionSignals(text) {
  const sample = String(text || '').slice(0, 200000);
  const matched = [];
  for (const re of INJECTION_PATTERNS) {
    const m = re.exec(sample);
    if (m) matched.push(m[0].slice(0, 80));
  }
  return matched;
}
