/**
 * GovtMatch — Exact-Second IST Expiry Rewriter
 * Uses Cloudflare's zero-buffering HTMLRewriter at runtime (with a pure-JS fallback
 * for Node unit tests) to strip JobPosting JSON-LD, inject noindex/follow, and
 * flip the status badge to Closed the exact millisecond an application closes.
 */

export function isJobExpired(entry, nowMs = Date.now()) {
  if (!entry) return false;
  if (String(entry.status || '').toUpperCase() === 'CLOSED' || String(entry.status || '').toUpperCase() === 'CANCELLED') {
    return true;
  }
  const cutoff = Number(entry.closes_at_utc_ms);
  return Number.isFinite(cutoff) && cutoff > 0 && nowMs >= cutoff;
}

export async function applyExactIstExpiry(response, entry, nowMs = Date.now()) {
  if (!response?.ok || !isJobExpired(entry, nowMs)) return response;

  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex, follow');
  headers.set('Cache-Control', 'public, max-age=60, must-revalidate');

  if (typeof globalThis.HTMLRewriter === 'function') {
    const rewritten = new globalThis.HTMLRewriter()
      .on('script[type="application/ld+json"]', {
        element(el) { el.remove(); },
      })
      .on('meta[name="robots"]', {
        element(el) { el.setAttribute('content', 'noindex, follow'); },
      })
      .on('.status-badge', {
        element(el) {
          el.setAttribute('class', 'status-badge status-badge--closed');
          el.setInnerContent('<span>Closed</span>', { html: true });
        },
      })
      .on('.sj-cta-row .btn--primary', {
        element(el) {
          el.setAttribute('aria-disabled', 'true');
          el.setAttribute('class', 'btn btn--secondary');
          el.removeAttribute('href');
          el.setInnerContent('<span>Applications closed</span>', { html: true });
        },
      })
      .transform(response);
    return new Response(rewritten.body, { status: response.status, headers });
  }

  // Node test fallback (when globalThis.HTMLRewriter is not present)
  let html = await response.text();
  html = html.replace(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');
  html = html.replace(/(<meta\b[^>]*name=["']robots["'][^>]*content=["'])[^"']*(["'][^>]*>)/i, '$1noindex, follow$2');
  html = html.replace(/(<span\b[^>]*class=["']status-badge[^"']*["'][^>]*>)[\s\S]*?(<\/span>)/i, '<span class="status-badge status-badge--closed"><span>Closed</span>$2');
  return new Response(html, { status: response.status, headers });
}
