const API_PREFIX = '/api/lab-auth';
const FUNCTION_ORIGIN = 'https://lkjwztvhmzhasclmlocx.supabase.co';
const FUNCTION_PATH = '/functions/v1/lab-auth';
const FIXED_ORIGINS = new Set([
  'https://lab.smhnklvn.workers.dev',
  'https://ssamahan.github.io'
]);
const ALLOWED_METHODS = 'GET, POST, OPTIONS';
const ALLOWED_HEADERS = 'apikey, content-type, if-match';
const RETIRED_STATIC_PATHS = new Set([
  '/email-login', '/email-login.html',
  '/invite', '/invite.html',
  '/staff-access', '/staff-access.html',
  '/staff-catalog', '/staff-catalog.html',
  '/staff-password-reset', '/staff-password-reset.html',
  '/sysadmin-preview', '/sysadmin-preview.html'
]);

function normalizedStaticPath(pathname) {
  let decoded = String(pathname || '/');
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch (_) { return null; }
  }
  return '/' + decoded.split('/').filter(Boolean).join('/').toLowerCase();
}
function isRetiredStaticPath(pathname) {
  const normalized = normalizedStaticPath(pathname);
  return !!normalized && RETIRED_STATIC_PATHS.has(normalized);
}
function isPrivateVisitorRoute(pathname) {
  const normalized = normalizedStaticPath(pathname);
  return normalized === '/visitor-view' || normalized === '/visitor-view.html';
}

function corsHeaders(origin) {
  const headers = new Headers({
    'cache-control': 'no-store, max-age=0',
    'pragma': 'no-cache',
    'vary': 'Origin'
  });
  if (origin) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-credentials', 'true');
    headers.set('access-control-allow-methods', ALLOWED_METHODS);
    headers.set('access-control-allow-headers', ALLOWED_HEADERS);
  }
  return headers;
}
function allowedOrigin(origin, requestOrigin) {
  if (!origin) return true;
  return origin === requestOrigin || FIXED_ORIGINS.has(origin);
}
function setCookieValues(headers) {
  if (headers && typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  if (headers && typeof headers.getAll === 'function') {
    try { return headers.getAll('set-cookie'); } catch (_) {}
  }
  const value = headers && headers.get('set-cookie');
  return value ? [value] : [];
}

export function createWorkerHandler(config) {
  const fetcher = config && config.fetch || fetch;
  const functionOrigin = config && config.functionOrigin || FUNCTION_ORIGIN;
  const functionPath = config && config.functionPath || FUNCTION_PATH;
  return async function handle(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== API_PREFIX && !url.pathname.startsWith(API_PREFIX + '/')) {
      if (isPrivateVisitorRoute(url.pathname)) {
        return new Response(null, { status: 302, headers: {
          'location': new URL('./#/signin', url).toString(),
          'cache-control': 'no-store, max-age=0',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer'
        } });
      }
      if (isRetiredStaticPath(url.pathname)) {
        return new Response('Not found', { status: 404, headers: {
          'cache-control': 'no-store, max-age=0',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer'
        } });
      }
      if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') return env.ASSETS.fetch(request);
      return new Response('Not found', { status: 404 });
    }
    const origin = request.headers.get('origin') || '';
    if (!allowedOrigin(origin, url.origin)) {
      return new Response('Forbidden', { status: 403, headers: corsHeaders('') });
    }
    if (request.method === 'OPTIONS') {
      if (!origin) return new Response(null, { status: 204, headers: corsHeaders('') });
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (!['GET', 'POST'].includes(request.method)) {
      return new Response('Method not allowed', { status: 405, headers: corsHeaders(origin) });
    }
    const route = url.pathname.slice(API_PREFIX.length) || '/';
    if (!['/login', '/session', '/logout', '/rest/v1/lab_registers', '/rest/v1/lab_report_months'].includes(route)) {
      return new Response(JSON.stringify({ ok: false, error: 'not_found' }), {
        status: 404,
        headers: new Headers({ ...Object.fromEntries(corsHeaders(origin)), 'content-type': 'application/json; charset=utf-8' })
      });
    }
    const upstream = new URL(functionOrigin + functionPath + route);
    upstream.search = url.search;
    const headers = new Headers();
    const apiKey = request.headers.get('apikey');
    if (apiKey) headers.set('apikey', apiKey);
    const contentType = request.headers.get('content-type');
    if (contentType) headers.set('content-type', contentType);
    const ifMatch = request.headers.get('if-match');
    if (ifMatch) headers.set('if-match', ifMatch);
    const cookie = request.headers.get('cookie');
    if (cookie) headers.set('cookie', cookie);
    let response;
    try {
      response = await fetcher(upstream.toString(), {
        method: request.method,
        headers,
        body: request.method === 'POST' ? request.body : undefined,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'manual'
      });
    } catch (_) {
      return new Response(JSON.stringify({ ok: false, error: 'service_unavailable' }), {
        status: 503,
        headers: new Headers({ ...Object.fromEntries(corsHeaders(origin)), 'content-type': 'application/json; charset=utf-8' })
      });
    }
    const responseHeaders = new Headers();
    for (const name of ['content-type', 'retry-after']) {
      const value = response.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    for (const cookie of setCookieValues(response.headers)) responseHeaders.append('set-cookie', cookie);
    for (const [name, value] of corsHeaders(origin)) responseHeaders.set(name, value);
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  };
}

const handler = createWorkerHandler();
export default { fetch(request, env) { return handler(request, env); } };
