/**
 * GovtMatch Safe Service Worker (Cache v45)
 * Caches public app shell, CSS, public JS, icons, and public job feeds.
 * Strictly NEVER caches auth, private profiles, payments, eligibility evaluations, or admin APIs.
 */

const SHELL_CACHE = 'gm-shell-v45';
const PUBLIC_API_CACHE = 'gm-public-api-v45';

const PRECACHE_URLS = [
  '/assets/js/search-choices.js?v=1',
  '/assets/svg/choice-arrow.svg',
  '/',
  '/jobs',
  '/updates',
  '/organisations',
  '/tools',
  '/guides',
  '/answer-key-calculator',
  '/assets/js/answer-key-calculator.js',
  '/assets/js/answer-key-catalog.js',
  '/assets/js/response-sheet-providers.js',
  '/pricing',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/assets/css/app.min.css',
  '/assets/js/boot.js',
  '/assets/js/account.js',
  '/assets/js/account-navigation.js',
  '/assets/js/score-analyzer.js',
  '/assets/js/cbt-calculator.js',
  '/assets/js/cbt-scorecard.js',
  '/assets/js/cbt-scorecard-image.js',
  '/assets/js/cbt-marking.js',
  '/assets/js/cbt-profile-options.js',
  '/assets/js/offline-response-sheet.js',
  '/assets/js/api.js',
  '/assets/js/auth.js',
  '/assets/js/auth-provider.js',
  '/assets/js/components.js',
  '/assets/js/job-display.js',
  '/assets/js/organisations.js',
  '/assets/js/tools.js',
  '/assets/js/utils.js',
  '/assets/js/pwa.js',
  '/assets/images/shield.webp',
  '/assets/icons/icon-192.png',
  '/assets/svg/icons.svg',
];

const NEVER_CACHE_PREFIXES = [
  '/api/notifications/',
  '/api/files/',
  '/api/auth/',
  '/api/user/',
  '/api/dashboard',
  '/api/saved',
  '/api/applications',
  '/api/payments',
  '/api/exam-analysis/',
  '/api/webhooks',
  '/api/admin',
  '/api/subscription',
  '/api/cron',
  '/api/jobs/eligible',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== PUBLIC_API_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

function isSensitiveRequest(url) {
  const path = url.pathname;
  if (/^\/(?:admin|dashboard|eligible-jobs|onboarding|profile|saved-jobs|applications|calendar|preferences|membership|payments|payment-success|payment-failed|my-exam-scores|login|signup)(?:\/|\.html$|$)/i.test(path)) return true;
  if (path.startsWith('/api/') && !isCacheablePublicApi(url)) return true;
  return NEVER_CACHE_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function isCacheablePublicApi(url) {
  const path = url.pathname;
  return !url.search && ['/api/config', '/api/jobs', '/api/jobs/updates', '/api/plans'].includes(path);
}

function canStorePublicResponse(response) {
  const control = response.headers.get('Cache-Control') || '';
  return response.ok && !/(?:private|no-store|no-cache|must-revalidate)/i.test(control);
}

function isPublicNavigation(url) {
  return !url.search && /^\/(?:$|(?:jobs|organisations|tools|updates|guides|answer-key-calculator)(?:\/|$)|(?:about|contact|help|privacy|terms|refund|disclaimer|pricing)\/?$)/.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isSensitiveRequest(url)) return; // Strict Network-Only

  if (isCacheablePublicApi(url)) {
    event.respondWith(
      fetch(req)
        .then(async (netRes) => {
          if (canStorePublicResponse(netRes)) {
            const cache = await caches.open(PUBLIC_API_CACHE);
            const headers = new Headers(netRes.headers);
            headers.set('X-Sw-Cached-At', new Date().toISOString());
            const body = await netRes.clone().arrayBuffer();
            await cache.put(req, new Response(body, { status: netRes.status, statusText: netRes.statusText, headers }));
          }
          return netRes;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          return cached || new Response(JSON.stringify({ success: false, error: 'OFFLINE', message: 'You are offline.' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
        })
    );
    return;
  }

  // Static assets & public HTML pages: Network-first so Cloudflare deploys apply immediately, with offline cache fallback
  if (url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest' || url.pathname === '/favicon.ico') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (canStorePublicResponse(res)) {
            caches.open(SHELL_CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (isPublicNavigation(url) && canStorePublicResponse(res)) {
            caches.open(SHELL_CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
          }
          return res;
        })
        .catch(async () => (isPublicNavigation(url) && await caches.match(req)) ||
          new Response('This page is unavailable while offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } }))
    );
  }
});
