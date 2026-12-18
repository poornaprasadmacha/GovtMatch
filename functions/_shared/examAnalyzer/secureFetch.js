const MAX_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function looksLikeIp(host) {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

export function validateResponseSheetUrl(rawUrl, { allowedHostnames = [], allowedUrlPrefixes = [] } = {}) {
  let url;
  try { url = new URL(String(rawUrl || '')); } catch { throw Object.assign(new Error('Enter a valid response sheet URL.'), { status: 400, code: 'INVALID_URL' }); }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const allow = allowedHostnames.map((item) => String(item).toLowerCase().replace(/\.$/, ''));
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
    throw Object.assign(new Error('Only public HTTPS response sheet links are allowed.'), { status: 400, code: 'URL_NOT_ALLOWED' });
  }
  const nonPublicSuffix = ['.localhost', '.local', '.internal', '.test', '.invalid', '.example', '.lan'];
  if (looksLikeIp(host) || host === 'localhost' || nonPublicSuffix.some((suffix) => host.endsWith(suffix)) || !allow.includes(host)) {
    throw Object.assign(new Error('This response sheet provider has not been approved for automated analysis.'), { status: 403, code: 'HOST_NOT_ALLOWED' });
  }
  const pathAllowed = Array.isArray(allowedUrlPrefixes) && allowedUrlPrefixes.some((rawPrefix) => {
    const prefix = String(rawPrefix);
    return prefix.endsWith('/') ? url.pathname.startsWith(prefix) : url.pathname === prefix || url.pathname.startsWith(`${prefix}/`);
  });
  if (!pathAllowed) {
    throw Object.assign(new Error('This response sheet path is not approved.'), { status: 403, code: 'PATH_NOT_ALLOWED' });
  }
  return url;
}

async function readLimited(response, maxBytes) {
  const length = Number(response.headers.get('content-length') || 0);
  if (length > maxBytes) throw Object.assign(new Error('Response sheet exceeds the allowed size.'), { status: 413, code: 'SHEET_TOO_LARGE' });
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw Object.assign(new Error('Response sheet exceeds the allowed size.'), { status: 413, code: 'SHEET_TOO_LARGE' });
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export async function fetchApprovedResponseSheet(rawUrl, allowlist, fetchImpl = fetch) {
  let url = validateResponseSheetUrl(rawUrl, allowlist);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetchImpl(url.toString(), {
        method: 'GET', redirect: 'manual', signal: controller.signal,
        headers: { Accept: 'text/html,application/xhtml+xml;q=0.9' },
      });
    } catch (err) {
      throw Object.assign(new Error(err.name === 'AbortError' ? 'Response sheet request timed out.' : 'Could not retrieve the response sheet.'), { status: 502, code: err.name === 'AbortError' ? 'FETCH_TIMEOUT' : 'FETCH_FAILED' });
    } finally { clearTimeout(timeout); }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (redirects === MAX_REDIRECTS) throw Object.assign(new Error('Too many response sheet redirects.'), { status: 400, code: 'REDIRECT_LIMIT' });
      const location = response.headers.get('location');
      if (!location) throw Object.assign(new Error('Response sheet redirect is invalid.'), { status: 400, code: 'INVALID_REDIRECT' });
      url = validateResponseSheetUrl(new URL(location, url).toString(), allowlist);
      continue;
    }
    if (!response.ok) throw Object.assign(new Error('The response sheet is unavailable or has expired.'), { status: response.status === 401 || response.status === 403 ? 403 : 502, code: 'SHEET_UNAVAILABLE' });
    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      throw Object.assign(new Error('The provider did not return an HTML response sheet.'), { status: 415, code: 'INVALID_CONTENT_TYPE' });
    }
    return await readLimited(response, MAX_BYTES);
  }
  throw Object.assign(new Error('Response sheet redirect is invalid.'), { status: 400, code: 'INVALID_REDIRECT' });
}
