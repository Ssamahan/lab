const COOKIE = '__Host-lab_session';
const COOKIE_PATH = '/';
const LEGACY_COOKIE = 'lab_session';
const LEGACY_COOKIE_PATH = '/api/lab-auth';
import { feedCandidateHash, feedMonthHash, validateFeedCandidate } from './report-feed.mjs';

const enc = new TextEncoder();
const dec = new TextDecoder();
const dayMs = 24 * 60 * 60 * 1000;

function json(status, body, headers) {
  const out = new Headers(headers || {});
  out.set('content-type', 'application/json; charset=utf-8');
  out.set('cache-control', 'no-store, max-age=0');
  out.set('pragma', 'no-cache');
  return new Response(JSON.stringify(body), { status, headers: out });
}
function fail(status, code) {
  return json(status, { ok: false, error: code });
}
function b64url(bytes) {
  let binary = '';
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function fromB64url(value) {
  const raw = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(raw + '='.repeat((4 - raw.length % 4) % 4));
  return Uint8Array.from(binary, ch => ch.charCodeAt(0));
}
async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(value));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function aesKey(serviceKey) {
  const material = await crypto.subtle.digest('SHA-256', enc.encode('lab-auth-session-v1\0' + serviceKey));
  return crypto.subtle.importKey('raw', material, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function seal(value, serviceKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(serviceKey);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value)));
  const bytes = new Uint8Array(iv.length + cipher.byteLength);
  bytes.set(iv, 0);
  bytes.set(new Uint8Array(cipher), iv.length);
  return b64url(bytes);
}
async function open(value, serviceKey) {
  const bytes = fromB64url(value);
  if (bytes.length < 29) throw new Error('invalid_session');
  const key = await aesKey(serviceKey);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(dec.decode(plain));
}
function cookieValue(request) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    /* The opaque token is base64url and cookie serialization does not need percent
       decoding. Avoid throwing on a malformed client-controlled escape sequence. */
    if (part.slice(0, at).trim() === COOKIE) return part.slice(at + 1).trim();
  }
  return '';
}
function setCookie(token, maxAge) {
  const age = Number.isFinite(maxAge) ? `; Max-Age=${Math.max(0, Math.floor(maxAge))}` : '';
  return `${COOKIE}=${encodeURIComponent(token)}; Path=${COOKIE_PATH}; Secure; HttpOnly; SameSite=Lax${age}`;
}
function clearCookie() {
  return `${COOKIE}=; Path=${COOKIE_PATH}; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
}
function clearLegacyCookie() {
  return `${LEGACY_COOKIE}=; Path=${LEGACY_COOKIE_PATH}; Secure; HttpOnly; SameSite=None; Max-Age=0`;
}
function cookieResponse(status, body, cookies) {
  const out = new Headers();
  for (const cookie of Array.isArray(cookies) ? cookies : [cookies])
    if (cookie) out.append('set-cookie', cookie);
  return json(status, body, out);
}
function clearSessionCookies() {
  return [clearCookie(), clearLegacyCookie()];
}
function parseBearer(request) {
  const value = cookieValue(request);
  return /^[A-Za-z0-9_-]{40,64}$/.test(value) ? value : '';
}
function parseJsonText(text) {
  try { return JSON.parse(text); } catch (_) { return null; }
}
function errorCode(status, body) {
  return body && typeof body.code === 'string' ? body.code : `http_${status}`;
}
function requestError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}
async function readLimitedText(request, maxBytes) {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw requestError('request_too_large', 413, 'request_too_large');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      const chunk = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch (_) {}
        throw requestError('request_too_large', 413, 'request_too_large');
      }
      chunks.push(chunk);
    }
  } finally {
    try { reader.releaseLock(); } catch (_) {}
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return dec.decode(bytes);
}
function isJsonRequest(request) {
  return /^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '');
}
function refreshRejected(error) {
  const details = [error && error.code, error && error.detail, error && error.message]
    .filter(Boolean).join(' ').toLowerCase();
  return /refresh_token_(?:not_found|already_used|expired|revoked)|invalid_refresh_token|invalid_grant|refresh token.{0,40}(?:not found|already used|expired|revoked)|(?:not found|already used|expired|revoked).{0,40}refresh token|session_identity_mismatch/.test(details);
}
function stableJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function createHandler(config) {
  const env = config.env || {};
  const fetcher = config.fetch || fetch;
  const now = config.now || (() => Date.now());
  const random = config.random || (length => crypto.getRandomValues(new Uint8Array(length)));
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const anonKey = String(env.SUPABASE_ANON_KEY || '');
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  const reportFeedSecret = String(env.REPORT_FEED_IMPORT_SECRET || '');
  const reportWorkbookSourceApproved = String(env.REPORT_WORKBOOK_SOURCE_APPROVED || '') === 'true';
  if (!/^https:\/\//i.test(base) || !anonKey || !serviceKey) throw new Error('server_configuration');

  async function call(path, options) {
    options = options || {};
    const headers = new Headers(options.headers || {});
    headers.set('apikey', options.service ? serviceKey : anonKey);
    headers.set('content-type', 'application/json');
    if (options.token) headers.set('authorization', `Bearer ${options.token}`);
    else if (options.service) headers.set('authorization', `Bearer ${serviceKey}`);
    const response = await fetcher(base + path, {
      method: options.method || (options.body === undefined ? 'GET' : 'POST'),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error'
    });
    const text = await response.text();
    const body = text ? parseJsonText(text) : null;
    if (!response.ok) {
      const error = new Error('request_failed');
      error.status = response.status;
      error.code = errorCode(response.status, body);
      throw error;
    }
    return body;
  }
  async function sessionRows(hash) {
    const query = new URLSearchParams({
      session_hash: `eq.${hash}`,
      select: 'session_hash,user_id,username,token_ciphertext,access_expires_at,expires_at,remember_me,revoked_at',
      limit: '1'
    });
    const rows = await call(`/rest/v1/lab_auth_sessions?${query}`, { service: true });
    if (!Array.isArray(rows)) throw new Error('session_store_unavailable');
    return rows;
  }
  async function updateSession(hash, patch) {
    const query = new URLSearchParams({ session_hash: `eq.${hash}` });
    await call(`/rest/v1/lab_auth_sessions?${query}`, {
      service: true,
      method: 'PATCH',
      body: patch,
      headers: { Prefer: 'return=minimal' }
    });
  }
  async function resolveLogin(username) {
    const rows = await call('/rest/v1/rpc/lab_resolve_login', {
      service: true,
      body: { p_username: username }
    });
    return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  }
  async function roleFor(token) {
    return call('/rest/v1/rpc/lab_my_access_role', { token, body: {} });
  }
  async function profileFor(userId) {
    const query = new URLSearchParams({ id: `eq.${userId}`, select: 'username,full_name', limit: '1' });
    const rows = await call(`/rest/v1/profiles?${query}`, { service: true });
    return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  }
  async function authUserFor(userId) {
    const result = await call(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, { service: true });
    return result && result.user ? result.user : result;
  }
  async function authPassword(email, password) {
    const response = await fetcher(base + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: anonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error'
    });
    const text = await response.text();
    const result = text ? parseJsonText(text) : null;
    if (!response.ok || !result || !result.access_token || !result.refresh_token) {
      const error = new Error('invalid_credentials');
      error.status = response.status;
      throw error;
    }
    return result;
  }
  async function refreshAuth(refreshToken, userId) {
    const response = await fetcher(base + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: anonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error'
    });
    const text = await response.text();
    const result = text ? parseJsonText(text) : null;
    if (!response.ok) {
      const error = new Error('refresh_request_failed');
      error.status = response.status;
      error.code = result && (result.error_code || result.code || result.error) || '';
      error.detail = result && (result.msg || result.message || result.error_description) || '';
      throw error;
    }
    if (!result || !result.access_token || !result.refresh_token) {
      const error = new Error('auth_response_invalid');
      error.status = 502;
      error.code = 'auth_response_invalid';
      throw error;
    }
    if (!result.user || result.user.id !== userId || result.user.is_anonymous === true) {
      const error = new Error('session_identity_mismatch');
      error.status = 401;
      error.code = 'session_identity_mismatch';
      throw error;
    }
    return result;
  }
  async function registerVersion(token) {
    return call('/rest/v1/rpc/lab_admin_read_register_version', { token, body: {} });
  }
  async function registerRead(token) {
    return call('/rest/v1/rpc/lab_admin_read_register', { token, body: {} });
  }
  async function registerWrite(token, expectedRevision, data, clientId) {
    return call('/rest/v1/rpc/lab_admin_write_register', {
      token,
      body: { p_expected_revision: expectedRevision, p_data: data, p_client_id: clientId }
    });
  }
  async function revoke(hash) {
    try {
      await updateSession(hash, { revoked_at: new Date(now()).toISOString(), token_ciphertext: null });
      return true;
    } catch (_) { return false; }
  }
  async function authorize(request) {
    const opaque = parseBearer(request);
    if (!opaque) return { error: cookieResponse(401, { ok: false, error: 'signed_out' }, clearSessionCookies()) };
    const hash = await sha256(opaque);
    let rows;
    try { rows = await sessionRows(hash); }
    catch (_) { return { error: fail(503, 'session_storage_unavailable') }; }
    const row = rows[0];
    const timestamp = now();
    if (!row || row.revoked_at || !row.token_ciphertext) {
      return { error: cookieResponse(401, { ok: false, error: 'signed_out' }, clearSessionCookies()) };
    }
    const sessionExpires = Date.parse(row.expires_at);
    if (!Number.isFinite(sessionExpires) || sessionExpires <= timestamp) {
      await revoke(hash);
      return { error: cookieResponse(401, { ok: false, error: 'signed_out' }, clearSessionCookies()) };
    }
    let tokens;
    try { tokens = await open(row.token_ciphertext, serviceKey); }
    catch (_) {
      await revoke(hash);
      return { error: cookieResponse(401, { ok: false, error: 'signed_out' }, clearSessionCookies()) };
    }
    let accessExpiry = Date.parse(row.access_expires_at) || 0;
    if (accessExpiry <= timestamp + 60_000) {
      let fresh;
      try { fresh = await refreshAuth(tokens.refresh_token, row.user_id); }
      catch (error) {
        if (refreshRejected(error)) {
          await revoke(hash);
          return { error: cookieResponse(401, { ok: false, error: 'signed_out' }, clearSessionCookies()) };
        }
        if (Number(error && error.status) === 429) return { error: fail(429, 'try_later') };
        return { error: fail(503, 'auth_service_unavailable') };
      }
      tokens = { access_token: fresh.access_token, refresh_token: fresh.refresh_token };
      accessExpiry = timestamp + Math.max(60, Number(fresh.expires_in) || 3600) * 1000;
      const sessionExpiry = row.remember_me ? timestamp + 30 * dayMs : sessionExpires;
      try {
        await updateSession(hash, {
          token_ciphertext: await seal(tokens, serviceKey),
          access_expires_at: new Date(accessExpiry).toISOString(),
          expires_at: new Date(sessionExpiry).toISOString(),
          last_seen_at: new Date(timestamp).toISOString()
        });
      } catch (_) { return { error: fail(503, 'session_storage_unavailable') }; }
    }
    let currentRole;
    try { currentRole = await roleFor(tokens.access_token); }
    catch (error) {
      const status=Number(error&&error.status);
      if(status!==401&&status!==403&&!(error&&error.code==='42501'))
        return { error: fail(503,'auth_service_unavailable') };
      await revoke(hash);
      return { error: cookieResponse(401, { ok: false, error: 'access_revoked' }, clearSessionCookies()) };
    }
    if (typeof currentRole !== 'string' || !currentRole) {
      await revoke(hash);
      return { error: cookieResponse(401, { ok: false, error: 'access_revoked' }, clearSessionCookies()) };
    }
    let profile;
    try { profile = await profileFor(row.user_id); }
    catch (_) { return { error: fail(503,'auth_service_unavailable') }; }
    if (!profile || profile.username !== row.username) {
      await revoke(hash);
      return { error: cookieResponse(401, { ok: false, error: 'access_revoked' }, clearSessionCookies()) };
    }
    let resolved;
    try { resolved = await resolveLogin(profile.username); }
    catch (_) { return { error: fail(503,'auth_service_unavailable') }; }
    if (!resolved || resolved.user_id !== row.user_id || resolved.member_role !== currentRole) {
      await revoke(hash);
      return { error: cookieResponse(401, { ok: false, error: 'access_revoked' }, clearSessionCookies()) };
    }
    const sessionExpiry = row.remember_me ? timestamp + 30 * dayMs : Date.parse(row.expires_at);
    try {
      await updateSession(hash, {
        expires_at: new Date(sessionExpiry).toISOString(),
        last_seen_at: new Date(timestamp).toISOString()
      });
    } catch (_) { return { error: fail(503, 'session_storage_unavailable') }; }
    return {
      hash,
      userId: row.user_id,
      username: profile.username,
      displayName: profile.full_name,
      role: currentRole,
      token: tokens.access_token,
      expiresAt: sessionExpiry
    };
  }

  async function handleLogin(request) {
    if (!isJsonRequest(request)) return fail(415, 'invalid_request');
    let text;
    try { text = await readLimitedText(request, 4096); }
    catch (error) { return fail(Number(error && error.status) === 413 ? 413 : 400, 'invalid_request'); }
    let input;
    try { input = JSON.parse(text); }
    catch (_) { return fail(400, 'invalid_request'); }
    const username = String(input && input.username || '').trim().toLowerCase();
    const password = String(input && input.password || '');
    if (input && input.remember !== undefined && typeof input.remember !== 'boolean') return fail(400, 'invalid_request');
    const remember = !!(input && input.remember === true);
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(username) || password.length < 1 || password.length > 256) {
      return fail(400, 'invalid_request');
    }
    let member;
    let authUser;
    let tokens;
    try {
      member = await resolveLogin(username);
      if (!member || !member.user_id || member.username !== username || !member.member_role) {
        return fail(401, 'invalid_credentials');
      }
      authUser = await authUserFor(member.user_id);
      if (!authUser || authUser.id !== member.user_id || !authUser.email || authUser.is_anonymous === true) {
        return fail(401, 'invalid_credentials');
      }
      tokens = await authPassword(authUser.email, password);
      if (!tokens.user || tokens.user.id !== member.user_id || tokens.user.is_anonymous === true) {
        return fail(401, 'invalid_credentials');
      }
      const currentRole = await roleFor(tokens.access_token);
      if (currentRole !== member.member_role) return fail(401, 'invalid_credentials');
    } catch (error) {
      const status=Number(error&&error.status);
      if(status===429)return fail(429,'try_later');
      if(status===400||status===401||status===403)return fail(401,'invalid_credentials');
      // A service/database/network failure is not evidence that the password is wrong.
      // Keep credential refusals uniform, but let the browser show a retryable outage.
      return fail(503,'auth_service_unavailable');
    }
    const rawSession = b64url(random(32));
    const hash = await sha256(rawSession);
    const timestamp = now();
    const expiresAt = timestamp + (remember ? 30 * dayMs : 12 * 60 * 60 * 1000);
    const accessExpiresAt = timestamp + Math.max(60, Number(tokens.expires_in) || 3600) * 1000;
    let ciphertext;
    try { ciphertext = await seal({ access_token: tokens.access_token, refresh_token: tokens.refresh_token }, serviceKey); }
    catch (_) { return fail(503, 'session_storage_unavailable'); }
    try {
      await call('/rest/v1/lab_auth_sessions', {
        service: true,
        method: 'POST',
        body: [{
          session_hash: hash,
          user_id: member.user_id,
          username: member.username,
          token_ciphertext: ciphertext,
          access_expires_at: new Date(accessExpiresAt).toISOString(),
          expires_at: new Date(expiresAt).toISOString(),
          remember_me: remember,
          created_at: new Date(timestamp).toISOString(),
          last_seen_at: new Date(timestamp).toISOString()
        }],
        headers: { Prefer: 'return=minimal' }
      });
    } catch (_) { return fail(503, 'session_storage_unavailable'); }
    const age = remember ? Math.floor((expiresAt - timestamp) / 1000) : undefined;
    return cookieResponse(200, {
      ok: true,
      user: { username: member.username, name: member.display_name, role: member.member_role },
      expires_at: new Date(expiresAt).toISOString()
    }, [setCookie(rawSession, age), clearLegacyCookie()]);
  }

  async function handleSession(request) {
    const session = await authorize(request);
    if (session.error) return session.error;
    return json(200, {
      ok: true,
      user: { username: session.username, name: session.displayName, role: session.role },
      expires_at: new Date(session.expiresAt).toISOString()
    });
  }
  async function handleLogout(request) {
    if (!isJsonRequest(request)) return fail(415, 'invalid_request');
    const raw = parseBearer(request);
    if (raw && !(await revoke(await sha256(raw))))
      return cookieResponse(503, { ok: false, error: 'logout_unconfirmed' }, clearSessionCookies());
    return cookieResponse(200, { ok: true }, clearSessionCookies());
  }
  async function handleReportMonths(request, url) {
    if (request.method !== 'GET') return fail(405, 'method_not_allowed');
    const session = await authorize(request);
    if (session.error) return session.error;
    if (session.role !== 'Admin') return fail(403, 'not_authorized');
    const expected = { select: 'ym,data,updated_at,updated_by', order: 'ym.asc', limit: '100' };
    const params = [...url.searchParams.entries()];
    if (params.length !== Object.keys(expected).length ||
        Object.entries(expected).some(([key, value]) => url.searchParams.get(key) !== value))
      return fail(400, 'invalid_request');
    try {
      const query = new URLSearchParams(expected);
      const rows = await call(`/rest/v1/lab_report_months?${query}`, { token: session.token });
      if (!Array.isArray(rows) || rows.length > 100) return fail(502, 'report_read_failed');
      return json(200, rows);
    } catch (error) {
      return fail(Number(error && error.status) === 401 ? 401 : Number(error && error.status) === 403 ? 403 : 502,
        'report_read_failed');
    }
  }
  async function reportFeedSecretMatches(request) {
    const supplied = String(request.headers.get('x-report-feed-secret') || '');
    if (!reportFeedSecret || !supplied || supplied.length > 512) return false;
    const expectedHash = await sha256(reportFeedSecret);
    const suppliedHash = await sha256(supplied);
    let difference = expectedHash.length ^ suppliedHash.length;
    for (let index = 0; index < expectedHash.length; index++)
      difference |= expectedHash.charCodeAt(index) ^ (suppliedHash.charCodeAt(index) || 0);
    return difference === 0;
  }
  async function reportFeedMonthKeys() {
    const rows = await call('/rest/v1/lab_report_months?select=ym&order=ym.asc&limit=101', { service: true });
    if (!Array.isArray(rows) || rows.length > 100 ||
        !rows.every(row => row && typeof row.ym === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(row.ym)))
      throw new Error('report_feed_read_invalid');
    return rows.map(row => row.ym);
  }
  async function reportFeedRejectedHashes(monthKeys) {
    if (!Array.isArray(monthKeys) || !monthKeys.length) return new Set();
    const query = new URLSearchParams({
      select: 'ym,month_hash',
      ym: 'in.(' + monthKeys.join(',') + ')',
      limit: '1001'
    });
    const rows = await call('/rest/v1/lab_report_import_rejections?' + query, {service: true});
    if (!Array.isArray(rows) || rows.length > 1000 ||
        !rows.every(row => row && monthKeys.includes(row.ym) && /^[0-9a-f]{64}$/.test(row.month_hash || '')))
      throw new Error('report_rejection_read_invalid');
    return new Set(rows.map(row => row.ym + ':' + row.month_hash));
  }
  async function reportFeedMonthHashes(months, monthHashes) {
    if (!months || typeof months !== 'object' || Array.isArray(months) ||
        !monthHashes || typeof monthHashes !== 'object' || Array.isArray(monthHashes)) return false;
    const keys = Object.keys(months).sort();
    if (keys.length !== Object.keys(monthHashes).length ||
        keys.some(key => !Object.hasOwn(monthHashes, key))) return false;
    for (const key of keys) {
      if (!/^[0-9a-f]{64}$/.test(monthHashes[key] || '') ||
          await feedMonthHash(key, months[key]) !== monthHashes[key]) return false;
    }
    return true;
  }
  async function handleReportFeedStage(request, url) {
    if (!['GET', 'POST'].includes(request.method)) return fail(405, 'method_not_allowed');
    if (url.search) return fail(400, 'invalid_request');
    if (!(await reportFeedSecretMatches(request))) return fail(401, 'not_authorized');
    if (request.method === 'GET') {
      try { return json(200, { existingMonths: await reportFeedMonthKeys() }); }
      catch (_) { return fail(503, 'report_feed_unavailable'); }
    }
    if (!reportWorkbookSourceApproved) return fail(409, 'source_not_approved');
    if (!isJsonRequest(request)) return fail(415, 'invalid_request');
    let body;
    try { body = JSON.parse(await readLimitedText(request, 1_500_000)); }
    catch (error) { return fail(Number(error && error.status) === 413 ? 413 : 400, 'invalid_request'); }
    if (!validateFeedCandidate(body)) return fail(422, 'invalid_candidate');
    try {
      const existing = new Set(await reportFeedMonthKeys());
      const keys = Object.keys(body.months).sort();
      const conflicts = keys.filter(key => existing.has(key));
      if (conflicts.length === keys.length) return json(200, { status: 'no-new-months', monthKeys: [] });
      if (conflicts.length) return fail(409, 'report_feed_conflict');
      const rejectedHashes = await reportFeedRejectedHashes(keys);
      const eligibleKeys = [];
      const monthHashes = {};
      for (const key of keys) {
        const monthHash = await feedMonthHash(key, body.months[key]);
        if (rejectedHashes.has(key + ':' + monthHash)) continue;
        eligibleKeys.push(key);
        monthHashes[key] = monthHash;
      }
      if (!eligibleKeys.length) return json(200, {status: 'no-new-months', monthKeys: []});
      const months = Object.fromEntries(eligibleKeys.map(key => [key, body.months[key]]));
      const stagedCandidate = {fetchedAt: body.fetchedAt, months, privacy: body.privacy, quality: body.quality};
      if (!validateFeedCandidate(stagedCandidate)) return fail(422, 'invalid_candidate');
      const sourceHash = await feedCandidateHash(stagedCandidate);
      const inserted = await call('/rest/v1/lab_report_import_candidates?on_conflict=source_hash', {
        method: 'POST', service: true,
        headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: [{ source_hash: sourceHash, fetched_at: stagedCandidate.fetchedAt, months: stagedCandidate.months,
          month_hashes: monthHashes, quality: stagedCandidate.quality, privacy: stagedCandidate.privacy,
          status: 'pending', decisions: {} }]
      });
      let row = Array.isArray(inserted) ? inserted[0] : null;
      let status = row ? 'staged' : 'already-staged';
      if (!row) {
        const query = new URLSearchParams({source_hash: 'eq.' + sourceHash, select: 'id,source_hash,status', limit: '1'});
        const rows = await call('/rest/v1/lab_report_import_candidates?' + query, {service: true});
        row = Array.isArray(rows) ? rows[0] : null;
      }
      if (!row || typeof row.id !== 'string') return fail(503, 'report_feed_unavailable');
      return json(200, {status, candidateId: row.id, sourceHash, monthKeys: eligibleKeys});
    } catch (_) {
      return fail(503, 'report_feed_unavailable');
    }
  }
  async function handleReportImports(request, url) {
    if (!['GET', 'POST'].includes(request.method)) return fail(405, 'method_not_allowed');
    if (url.search) return fail(400, 'invalid_request');
    const session = await authorize(request);
    if (session.error) return session.error;
    if (session.role !== 'Admin') return fail(403, 'not_authorized');
    if (request.method === 'GET') {
      try {
        const query = new URLSearchParams({
          status: 'eq.pending',
          select: 'id,source_hash,fetched_at,staged_at,months,month_hashes,quality,privacy,decisions,status',
          order: 'staged_at.asc', limit: '20'
        });
        const rows = await call('/rest/v1/lab_report_import_candidates?' + query, {service: true});
        if (!Array.isArray(rows) || rows.length > 20) return fail(502, 'report_import_read_failed');
        const output = [];
        for (const row of rows) {
          const candidate = {fetchedAt: row && row.fetched_at, months: row && row.months,
            quality: row && row.quality, privacy: row && row.privacy};
          if (!row || typeof row.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(row.id) ||
              !/^[0-9a-f]{64}$/.test(row.source_hash || '') || row.status !== 'pending' ||
              !validateFeedCandidate(candidate) || await feedCandidateHash(candidate) !== row.source_hash ||
              !await reportFeedMonthHashes(row.months, row.month_hashes) ||
              !row.decisions || typeof row.decisions !== 'object' || Array.isArray(row.decisions))
            return fail(502, 'report_import_read_failed');
          output.push({id: row.id, sourceHash: row.source_hash, fetchedAt: row.fetched_at,
            stagedAt: row.staged_at, months: row.months, quality: row.quality,
            privacy: row.privacy, decisions: row.decisions, status: row.status});
        }
        return json(200, output);
      } catch (_) {
        return fail(502, 'report_import_read_failed');
      }
    }
    if (!isJsonRequest(request)) return fail(415, 'invalid_request');
    let body;
    try { body = JSON.parse(await readLimitedText(request, 12000)); }
    catch (error) { return fail(Number(error && error.status) === 413 ? 413 : 400, 'invalid_request'); }
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(key => !['action', 'candidateId', 'sourceHash', 'monthKeys'].includes(key)) ||
        !['approve', 'reject'].includes(body.action) || !/^[0-9a-f-]{36}$/i.test(body.candidateId || '') ||
        !/^[0-9a-f]{64}$/.test(body.sourceHash || '') ||
        !Array.isArray(body.monthKeys) || !body.monthKeys.length || body.monthKeys.length > 120 ||
        !body.monthKeys.every(key => typeof key === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(key)) ||
        new Set(body.monthKeys).size !== body.monthKeys.length)
      return fail(400, 'invalid_request');
    const reviewer = String(session.displayName || session.username || 'Admin').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) || 'Admin';
    try {
      const query = new URLSearchParams({
        id: 'eq.' + body.candidateId,
        select: 'id,source_hash,fetched_at,months,month_hashes,quality,privacy,status',
        limit: '1'
      });
      const rows = await call('/rest/v1/lab_report_import_candidates?' + query, {service: true});
      const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
      if (!row || row.status !== 'pending' || row.source_hash !== body.sourceHash) return fail(409, 'report_candidate_changed');
      const candidate = {fetchedAt: row.fetched_at, months: row.months, quality: row.quality, privacy: row.privacy};
      if (!validateFeedCandidate(candidate) || await feedCandidateHash(candidate) !== body.sourceHash ||
          !await reportFeedMonthHashes(row.months, row.month_hashes))
        return fail(409, 'report_candidate_changed');
      const result = await call('/rest/v1/rpc/lab_report_review_candidate', {service: true, body: {
        p_candidate_id: body.candidateId, p_source_hash: body.sourceHash,
        p_month_keys: body.monthKeys, p_decision: body.action, p_reviewed_by: reviewer
      }});
      if (!result || typeof result !== 'object' || Array.isArray(result)) return fail(502, 'report_review_failed');
      return json(200, result);
    } catch (error) {
      if (error && error.code === 'P0002') return fail(404, 'report_candidate_not_found');
      if (error && error.code === '22023') return fail(400, 'invalid_request');
      if (error && error.code === '40001') return fail(409, 'report_candidate_changed');
      if (error && error.code === '42501') return fail(403, 'not_authorized');
      return fail(502, 'report_review_failed');
    }
  }
  async function handleRegister(request, url) {
    const session = await authorize(request);
    if (session.error) return session.error;
    if (session.role !== 'Admin') return fail(403, 'not_authorized');
    if (request.method === 'GET') {
      const select = url.searchParams.get('select') || '';
      if (url.searchParams.get('id') !== 'eq.ruli-dh' || !select) return fail(400, 'invalid_request');
      try {
        const versionOnly = !/(^|,)data(,|$)/.test(select);
        const item = versionOnly ? await registerVersion(session.token) : await registerRead(session.token);
        return json(200, item ? [{ id: 'ruli-dh', ...item }] : []);
      } catch (error) {
        if (error && error.code === 'P0002') return fail(503, 'register_not_initialized');
        return fail(Number(error && error.status) === 401 ? 401 : Number(error && error.status) === 403 ? 403 : 502,
          error && error.code === '40001' ? 'conflict' : 'register_read_failed');
      }
    }
    if (request.method === 'POST') {
      const expected = Number(String(request.headers.get('if-match') || '').replace(/^W\//, '').replace(/^"|"$/g, ''));
      if (!Number.isSafeInteger(expected) || expected < 1) return fail(428, 'revision_required');
      if (!isJsonRequest(request)) return fail(415, 'invalid_request');
      let text;
      try { text = await readLimitedText(request, 2_000_000); }
      catch (error) { return fail(Number(error && error.status) === 413 ? 413 : 400, 'invalid_request'); }
      let body;
      try { body = JSON.parse(text); }
      catch (_) { return fail(400, 'invalid_request'); }
      if (!Array.isArray(body) || body.length !== 1 || !body[0] || body[0].id !== 'ruli-dh' ||
          !body[0].data || typeof body[0].data !== 'object' || Array.isArray(body[0].data) ||
          typeof body[0].client_id !== 'string' || body[0].client_id.length < 1 || body[0].client_id.length > 128) {
        return fail(400, 'invalid_request');
      }
      let revision;
      try {
        revision = await registerWrite(session.token, expected, body[0].data, body[0].client_id);
      } catch (error) {
        if (error && error.code === 'P0002') return fail(503, 'register_not_initialized');
        if (error && error.code === '40001') return fail(409, 'conflict');
        if (error && (error.status === 401 || error.status === 403)) return fail(error.status, 'not_authorized');
        // A dropped response does not prove the database rolled back. Read back and
        // acknowledge only if the exact sent document is now stored at a later revision.
        try {
          const observed = await registerRead(session.token);
          if (!observed || !Number.isSafeInteger(Number(observed.revision)) ||
              Number(observed.revision) <= expected || stableJson(observed.data) !== stableJson(body[0].data))
            return fail(502, 'register_write_uncertain');
          revision = observed.revision;
        } catch (_) { return fail(502, 'register_write_uncertain'); }
      }
      revision = Number(revision);
      if (!Number.isSafeInteger(revision) || revision <= expected)
        return fail(502, 'register_write_uncertain');
      return json(200, [{ id: 'ruli-dh', data: body[0].data, revision,
        client_id: body[0].client_id }]);
    }
    return fail(405, 'method_not_allowed');
  }

  return async function handler(request) {
    try {
      const url = new URL(request.url);
      const routeMatch=url.pathname.match(/(?:^|\/)(?:functions\/v1\/)?lab-auth(\/.*)?$/);
      const routePath=routeMatch?(routeMatch[1]||'/'):url.pathname;
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
      if (routePath === '/login' && request.method === 'POST') return handleLogin(request);
      if (routePath === '/session' && request.method === 'GET') return handleSession(request);
      if (routePath === '/logout' && request.method === 'POST') return handleLogout(request);
      if (routePath === '/rest/v1/lab_registers') return handleRegister(request, url);
      if (routePath === '/rest/v1/lab_report_months') return handleReportMonths(request, url);
      if (routePath === '/rest/v1/lab_report_imports') return handleReportImports(request, url);
      if (routePath === '/report-feed-stage') return handleReportFeedStage(request, url);
      return fail(404, 'not_found');
    } catch (_) {
      return fail(503, 'auth_service_unavailable');
    }
  };
}
