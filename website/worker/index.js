import { LATEST_JSON_URL, RELEASES_URL, assetUrl } from './downloads.js';
import { createLatest } from './latest.js';

const CANONICAL_HOST = 'sysradio.org';
const PLACEHOLDER = '<span data-version>latest version</span>';
const HTML_CACHE_CONTROL = 'public, max-age=300';
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);
const CONDITIONAL_HEADERS = [
  'If-None-Match',
  'If-Modified-Since',
  'If-Match',
  'If-Unmodified-Since',
  'If-Range',
  'Range',
];
// A path no asset uses: with `not_found_handling: "404-page"` the platform answers it with the 404 page.
const NOT_FOUND_PROBE = '/__not-found__';

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

const isDownloadPath = (path) => path === '/download' || path.startsWith('/download/');

function withHeaders(response, changes = {}, status = response.status) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries({ ...changes, ...SECURITY_HEADERS })) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  return new Response(response.body, { status, headers });
}

function redirect(location, status, extra = {}) {
  return withHeaders(new Response(null, { status, headers: { Location: location, ...extra } }));
}

function releaseRedirect(location) {
  return redirect(location, 302, { 'Cache-Control': 'no-store' });
}

/** Request router: canonical host, download redirects, security headers, version in HTML. */
export function createHandler({ latest }) {
  function lookup(ctx) {
    const pending = Promise.resolve().then(() => latest.version());
    // The lookup is shared between requests; keep it alive if this request ends early.
    ctx?.waitUntil?.(pending.catch(() => {}));
    return pending.catch(() => null);
  }

  async function download(target, ctx) {
    const url = assetUrl(target, await lookup(ctx));
    return releaseRedirect(url ?? RELEASES_URL);
  }

  async function page(response, ctx, status = response.status) {
    const type = response.headers.get('content-type') ?? '';
    const isHtml = type.toLowerCase().startsWith('text/html');
    // Null-body statuses (101, 204, 205, 304) have nothing to rewrite.
    if (!isHtml || NULL_BODY_STATUSES.has(response.status))
      return withHeaders(response, {}, status);
    const version = await lookup(ctx);
    const text = await response.text();
    const body = version
      ? text.replaceAll(PLACEHOLDER, `<span data-version>${version}</span>`)
      : text;
    return withHeaders(
      new Response(body, { status, headers: response.headers }),
      {
        'Cache-Control': HTML_CACHE_CONTROL,
        'Content-Length': null,
        // The validators belong to the file without the version; revalidating on them could pin an old number.
        ETag: null,
        'Last-Modified': null,
      },
      status,
    );
  }

  /**
   * Asks ASSETS for the request. Conditional requests stay intact for normal assets (304 for images, CSS).
   * HTML must always come back in full with the current version, so a 304 or 206 for HTML is repeated unconditionally.
   */
  async function fetchAsset(request, env) {
    const response = await env.ASSETS.fetch(request);
    const isHtml = (response.headers.get('content-type') ?? '')
      .toLowerCase()
      .startsWith('text/html');
    if (!isHtml || (response.status !== 304 && response.status !== 206)) return response;
    const headers = new Headers(request.headers);
    for (const name of CONDITIONAL_HEADERS) headers.delete(name);
    return env.ASSETS.fetch(new Request(request, { headers }));
  }

  async function route(request, env, ctx) {
    const url = new URL(request.url);

    const isWww = url.hostname === `www.${CANONICAL_HOST}`;
    const isPlain = url.hostname === CANONICAL_HOST && url.protocol === 'http:';
    if (isWww || isPlain) {
      return redirect(`https://${CANONICAL_HOST}${url.pathname}${url.search}`, 301);
    }

    const path = url.pathname.toLowerCase().replace(/\/$/, '');
    if (isDownloadPath(path)) {
      const target = path.slice('/download/'.length);
      if (assetUrl(target, '0.0.0') !== null) return download(target, ctx);
      const missing = await env.ASSETS.fetch(new Request(new URL(NOT_FOUND_PROBE, url)));
      return page(missing, ctx, 404);
    }

    return page(await fetchAsset(request, env), ctx);
  }

  return async function handle(request, env, ctx) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return withHeaders(
        new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } }),
      );
    }
    const head = request.method === 'HEAD';
    // Always route as GET so HEAD sees exactly what GET would; the body is dropped at the end.
    const incoming = head ? new Request(request, { method: 'GET' }) : request;
    let response;
    try {
      response = await route(incoming, env, ctx);
    } catch {
      const path = new URL(request.url).pathname.toLowerCase().replace(/\/$/, '');
      response = isDownloadPath(path)
        ? releaseRedirect(RELEASES_URL)
        : withHeaders(
            new Response('Service unavailable', { status: 503, headers: { 'Retry-After': '60' } }),
          );
    }
    return head
      ? new Response(null, { status: response.status, headers: response.headers })
      : response;
  };
}

const instances = new Map();

function latestFor(url) {
  if (!instances.has(url)) {
    instances.set(url, createLatest({ fetch: (...args) => fetch(...args), now: Date.now, url }));
  }
  return instances.get(url);
}

export default {
  fetch(request, env, ctx) {
    const latest = latestFor(env.LATEST_JSON_URL ?? LATEST_JSON_URL);
    return createHandler({ latest })(request, env, ctx);
  },
};
