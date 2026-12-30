/**
 * GovtMatch by CEERAS - Zero-Dependency Local Development & Pages Functions Emulator
 * Serves static files from ./public and executes ./functions Pages Functions locally.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const FUNCTIONS_DIR = path.join(ROOT, 'functions');
const HTML_CONTENT_SECURITY_POLICY = fs.readFileSync(path.join(PUBLIC_DIR, '_headers'), 'utf8')
  .match(/^[ \t]*Content-Security-Policy:[ \t]*(.+)$/mi)?.[1].trim();
if (!HTML_CONTENT_SECURITY_POLICY) throw new Error('Missing site content security policy.');

function loadEnvVars() {
  const env = { ...process.env };
  const devVarsPath = path.join(ROOT, '.dev.vars');
  if (fs.existsSync(devVarsPath)) {
    for (const line of fs.readFileSync(devVarsPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!(k in env)) env[k] = v;
    }
  }
  return env;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

/**
 * Match request pathname against ./functions routes, prioritizing literal segments over [param].
 */
function resolveFunctionRoute(pathname) {
  const lowerPath = pathname.toLowerCase();
  if (lowerPath === '/answer-key-calculator' || lowerPath === '/answer-key-calculator/') {
    return { file: path.join(FUNCTIONS_DIR, 'answer-key-calculator', 'index.js'), params: {} };
  }
  if (lowerPath.startsWith('/answer-key-calculator/')) {
    return { file: path.join(FUNCTIONS_DIR, 'answer-key-calculator', '[[path]].js'), params: {} };
  }
  if (lowerPath === '/') {
    const idx = path.join(FUNCTIONS_DIR, 'index.js');
    if (fs.existsSync(idx)) return { file: idx, params: {} };
  }
  if (lowerPath === '/sitemap.xml') {
    const sm = path.join(FUNCTIONS_DIR, 'sitemap.xml.js');
    if (fs.existsSync(sm)) return { file: sm, params: {} };
  }
  const subSm = /^\/sitemap-([a-z0-9-]+)\.xml$/i.exec(lowerPath);
  if (subSm) {
    const ssm = path.join(FUNCTIONS_DIR, 'sitemap-[name].xml.js');
    if (fs.existsSync(ssm)) return { file: ssm, params: { name: subSm[1] } };
  }
  if (lowerPath === '/indexnow.txt') {
    const inow = path.join(FUNCTIONS_DIR, 'indexnow.txt.js');
    if (fs.existsSync(inow)) return { file: inow, params: {} };
  }

  const ssrPrefixes = ['/api', '/job', '/jobs', '/organisations', '/tools', '/updates', '/guides', '/marks-calculator'];
  const matchesPrefix = ssrPrefixes.some((p) => lowerPath === p || lowerPath.startsWith(`${p}/`));
  if (!matchesPrefix) return null;

  const cleanSegments = pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const segsForWalk = cleanSegments.map((s, i) => (i === 0 || (i === 1 && cleanSegments[0].toLowerCase() === 'jobs' && ['qualification', 'branch', 'state'].includes(s.toLowerCase())) ? s.toLowerCase() : s));

  function walk(dir, idx, params) {
    if (!fs.existsSync(dir)) return null;
    if (idx === segsForWalk.length) {
      const idxFile = path.join(dir, 'index.js');
      if (fs.existsSync(idxFile)) return { file: idxFile, params };
      return null;
    }
    const seg = segsForWalk[idx];
    // 1. Exact file at final segment
    if (idx === segsForWalk.length - 1) {
      const exactFile = path.join(dir, `${seg}.js`);
      if (fs.existsSync(exactFile)) return { file: exactFile, params };
    }
    // 2. Exact directory
    const exactDir = path.join(dir, seg);
    if (fs.existsSync(exactDir) && fs.statSync(exactDir).isDirectory()) {
      const found = walk(exactDir, idx + 1, params);
      if (found) return found;
    }
    // 3. Dynamic [param] files/directories
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      const m = /^\[(.+)\]$/.exec(ent.name.replace(/\.js$/, ''));
      if (!m) continue;
      const paramName = m[1];
      if (ent.isFile() && ent.name.endsWith('.js') && idx === segsForWalk.length - 1) {
        return { file: path.join(dir, ent.name), params: { ...params, [paramName]: decodeURIComponent(seg) } };
      }
      if (ent.isDirectory()) {
        const found = walk(path.join(dir, ent.name), idx + 1, { ...params, [paramName]: decodeURIComponent(seg) });
        if (found) return found;
      }
    }
    return null;
  }
  return walk(FUNCTIONS_DIR, 0, {});
}

export function createAppServer(customEnv = {}) {
  const env = { ...loadEnvVars(), ...customEnv };

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost:8788'}`);
    const pathname = reqUrl.pathname;
    if (/(?:^|\/)_snapshots(?:\/|$)/i.test(decodeURIComponent(pathname))) {
      res.writeHead(404); res.end(); return;
    }
    if (/^\/marks-calculator\/?$/i.test(pathname) || /^\/(?:rank-predictor|answer-key-analyzer|exam-analysis)\/?$/i.test(pathname)) {
      res.writeHead(301, { Location: '/answer-key-calculator' });
      res.end();
      return;
    }

    // 1. Pages Function API / Sitemap
    const route = resolveFunctionRoute(pathname);
    if (route) {
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const bodyBuf = Buffer.concat(chunks);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
        }
        const webReq = new Request(reqUrl.toString(), {
          method: req.method,
          headers,
          body: ['GET', 'HEAD'].includes(req.method) ? undefined : bodyBuf,
        });

        const mod = await import(pathToFileURL(route.file).href);
        const methodName = `onRequest${req.method[0].toUpperCase()}${req.method.slice(1).toLowerCase()}`;
        const handler = mod[methodName] || mod.onRequest;
        if (!handler) {
          res.writeHead(405, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'METHOD_NOT_ALLOWED' }));
          return;
        }
        const mwPath = path.join(FUNCTIONS_DIR, '_middleware.js');
        let webRes;
        const devEnv = {
          ...env,
          ASSETS: env.ASSETS || {
            fetch: async (targetUrl) => {
              const p = new URL(targetUrl).pathname;
              const fp = path.join(PUBLIC_DIR, p);
              if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
                const ext = path.extname(fp).toLowerCase();
                return new Response(fs.readFileSync(fp), {
                  status: 200,
                  headers: { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' },
                });
              }
              return new Response('Not found', { status: 404 });
            },
          },
        };
        const ctx = {
          request: webReq,
          env: devEnv,
          params: route.params,
          waitUntil: (p) => Promise.resolve(p).catch(() => {}),
        };
        if (fs.existsSync(mwPath)) {
          const mw = await import(pathToFileURL(mwPath).href);
          webRes = await mw.onRequest({
            ...ctx,
            next: () => handler(ctx),
          });
        } else {
          webRes = await handler(ctx);
        }
        const outHeaders = {};
        const setCookies = [];
        webRes.headers.forEach((val, key) => {
          if (key.toLowerCase() === 'set-cookie') setCookies.push(val);
          else outHeaders[key] = val;
        });
        if (setCookies.length > 0) outHeaders['Set-Cookie'] = setCookies;
        res.writeHead(webRes.status, outHeaders);
        const ab = await webRes.arrayBuffer();
        res.end(Buffer.from(ab));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'INTERNAL_ERROR', message: err.message }));
      }
      return;
    }

    // 2. Clean URL redirects / static asset serving
    let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      if (fs.existsSync(path.join(filePath, 'index.html'))) {
        filePath = path.join(filePath, 'index.html');
      } else if (pathname.startsWith('/jobs/')) {
        filePath = path.join(PUBLIC_DIR, 'job.html');
      } else if (fs.existsSync(filePath + '.html')) {
        filePath = filePath + '.html';
      } else {
        filePath = path.join(PUBLIC_DIR, '404.html');
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(filePath).pipe(res);
        return;
      }
    }

    const ext = path.extname(filePath).toLowerCase();
    const resHeaders = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
    if (ext === '.html') {
      resHeaders['Content-Security-Policy'] = HTML_CONTENT_SECURITY_POLICY;
    }
    res.writeHead(200, resHeaders);
    fs.createReadStream(filePath).pipe(res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8788);
  const server = createAppServer();
  server.listen(port, () => {
    console.log(`GovtMatch by CEERAS dev server running at http://localhost:${port}`);
    console.log(`DEMO_MODE=${process.env.DEMO_MODE || 'false'}`);
  });
}
