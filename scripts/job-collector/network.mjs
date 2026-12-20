import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { gunzipSync, inflateSync, brotliDecompressSync } from 'node:zlib';
import { isAllowedHost } from './sources.mjs';

const AGENT = 'GovtMatchCollector/1.0';
const MAX_REDIRECTS = 4;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function publicIPv4(address) {
  if (isIP(address) !== 4) return false;
  const [a, b, c] = address.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

export function cleanUrl(value, base) {
  try {
    if (!value || String(value).length > 4096) return null;
    const url = new URL(value, base);
    if (url.href.length > 4096) return null;
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') ||
      !isAllowedHost(url.hostname) || url.hostname.endsWith('.')) return null;
    if ([...url.searchParams.keys()].some(k => /^(?:token|access_token|auth|authorization|session|password|otp|code|signature|sig)$/i.test(k))) return null;
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(key) || /^(?:fbclid|gclid|msclkid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.hash = '';
    return url.href;
  } catch { return null; }
}

function matchesRobotsPath(rule, target) {
  const end = rule.endsWith('$'), pattern = end ? rule.slice(0, -1) : rule;
  let p = 0, t = 0, star = -1, retry = 0;
  while (t < target.length) {
    if (p === pattern.length) {
      if (!end) return true;
      if (star >= 0) { p = star + 1; t = ++retry; continue; }
      return false;
    }
    if (pattern[p] === '*') { star = p++; retry = t; continue; }
    if (pattern[p] === target[t]) { p++; t++; continue; }
    if (star >= 0) { p = star + 1; t = ++retry; continue; }
    return false;
  }
  while (pattern[p] === '*') p++;
  return p === pattern.length;
}

// Read the most specific matching user-agent group and longest matching rule.
export function robotsPolicy(text, target) {
  const groups = [];
  let group = null, hasDirectives = false, ruleCount = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([^:]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].trim().toLowerCase(), value = m[2].trim();
    if (key === 'user-agent') {
      if (!group || hasDirectives) { group = { agents: [], rules: [], delay: 0 }; groups.push(group); hasDirectives = false; }
      group.agents.push(value.toLowerCase());
    } else if (group && (key === 'allow' || key === 'disallow') && value) {
      if (value.length > 4096 || ++ruleCount > 5000) throw new Error('robots.txt rules exceed safety limit');
      hasDirectives = true;
      group.rules.push({ allow: key === 'allow', path: value });
    } else if (group && (key === 'allow' || key === 'disallow' || key === 'crawl-delay')) {
      hasDirectives = true;
      if (key === 'crawl-delay' && /^\d+(?:\.\d+)?$/.test(value)) group.delay = Number(value) * 1000;
    }
  }
  const agent = AGENT.toLowerCase();
  const matches = groups.map(g => ({ ...g, score: Math.max(-1, ...g.agents.map(a =>
    a === '*' ? 0 : a && agent.includes(a) ? a.length : -1)) })).filter(g => g.score >= 0);
  if (!matches.length) return { allowed: true, delay: 0 };
  const best = Math.max(...matches.map(g => g.score));
  const delay = Math.max(0, ...matches.filter(g => g.score === best).map(g => g.delay));
  let winner = { length: -1, allow: true };
  for (const rule of matches.filter(g => g.score === best).flatMap(g => g.rules)) {
    if (matchesRobotsPath(rule.path, target)) {
      const length = rule.path.replace(/[*$]/g, '').length;
      if (length > winner.length || (length === winner.length && rule.allow)) winner = { length, allow: rule.allow };
    }
  }
  return { allowed: winner.allow, delay };
}

export const robotsAllows = (text, target) => robotsPolicy(text, target).allowed;

export function createClient({ delayMs = 1100, timeoutMs = 18000 } = {}) {
  const queues = new Map(), robots = new Map(), lastRequest = new Map(), hostDelay = new Map();

  async function once(raw, headers, maxBytes) {
    const url = new URL(raw);
    const previous = queues.get(url.host) || Promise.resolve();
    const operation = previous.catch(() => {}).then(async () => {
      const remaining = Math.max(delayMs, hostDelay.get(url.host) || 0) - (Date.now() - (lastRequest.get(url.host) || 0));
      if (remaining > 0) await wait(remaining);
      const addresses = await lookup(url.hostname, { family: 4, all: true });
      if (!addresses.length || addresses.some(a => !publicIPv4(a.address))) throw new Error('Non-public DNS address');
      const address = addresses[0].address;
      lastRequest.set(url.host, Date.now());
      const response = await new Promise((resolve, reject) => {
        const req = https.request(url, {
          method: 'GET', signal: AbortSignal.timeout(timeoutMs),
          headers: { 'User-Agent': AGENT, Accept: 'text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5',
            'Accept-Encoding': 'identity', ...headers },
          // Pin the checked address for this connection while retaining TLS hostname validation.
          lookup: (_host, options, callback) => options?.all
            ? callback(null, [{ address, family: 4 }]) : callback(null, address, 4)
        }, res => {
          const chunks = []; let size = 0;
          res.on('data', chunk => {
            size += chunk.length;
            if (size > maxBytes) res.destroy(new Error('Response exceeds size limit'));
            else chunks.push(chunk);
          });
          res.on('error', reject);
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(chunks) }));
        });
        req.on('error', reject); req.end();
      });
      const encoding = response.headers['content-encoding'];
      const options = { maxOutputLength: maxBytes };
      if (encoding === 'gzip') response.bytes = gunzipSync(response.bytes, options);
      else if (encoding === 'deflate') response.bytes = inflateSync(response.bytes, options);
      else if (encoding === 'br') response.bytes = brotliDecompressSync(response.bytes, options);
      else if (encoding && encoding !== 'identity') throw new Error('Unsupported response encoding');
      return response;
    });
    // Keep the next request on this host separated even after an error.
    queues.set(url.host, operation.then(() => {}, () => {}));
    return operation;
  }

  async function follow(raw, headers, maxBytes, checkRobots) {
    let url = cleanUrl(raw);
    if (!url) throw new Error('URL is outside the approved public sources');
    let requestHeaders = headers;
    for (let n = 0; n <= MAX_REDIRECTS; n++) {
      if (checkRobots) {
        const origin = new URL(url).origin;
        if (!robots.has(origin)) robots.set(origin, (async () => {
          const result = await follow(origin + '/robots.txt', {}, 512 * 1024, false);
          if (result.status === 404 || result.status === 410) return '';
          if (result.status !== 200) throw new Error('robots.txt unavailable (HTTP ' + result.status + ')');
          return result.bytes.toString('utf8');
        })());
        const policy = robotsPolicy(await robots.get(origin), new URL(url).pathname + new URL(url).search);
        if (!policy.allowed) {
          throw new Error('Blocked by robots.txt');
        }
        if (policy.delay > 60000) throw new Error('robots.txt crawl delay exceeds 60 seconds');
        hostDelay.set(new URL(url).host, policy.delay);
      }
      const result = await once(url, requestHeaders, maxBytes);
      if (![301, 302, 303, 307, 308].includes(result.status)) return { ...result, url };
      if (!result.headers.location) throw new Error('Redirect has no location');
      const next = cleanUrl(result.headers.location, url);
      if (!next) throw new Error('Redirect outside approved sources');
      if (new URL(next).origin !== new URL(url).origin) requestHeaders = {};
      url = next;
    }
    throw new Error('Too many redirects');
  }

  return {
    async get(url, { etag, modified, maxBytes = 6 * 1024 * 1024 } = {}) {
      const headers = {};
      if (etag) headers['If-None-Match'] = etag;
      if (modified) headers['If-Modified-Since'] = modified;
      const result = await follow(url, headers, maxBytes, true);
      if (result.status !== 200 && result.status !== 304) throw new Error('HTTP ' + result.status);
      if (result.status === 200 && /html/i.test(String(result.headers['content-type'] || ''))) {
        const head = result.bytes.subarray(0, 4096).toString('utf8');
        if (/<title[^>]*>\s*(?:request rejected|access denied|attention required|just a moment|security check)/i.test(head)) {
          throw new Error('Portal rejected automated access; browser review required');
        }
      }
      return result;
    }
  };
}
