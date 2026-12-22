// Sign-in helpers shared by the sign-in routes in server/auth/ (routed by server/worker.js).
//
// The session (Hevy access token, refresh token, expiry, user id) lives only in an
// encrypted, HttpOnly cookie on the user's browser. The server keeps nothing: no database,
// no workout data. Encryption is AES-GCM with a key derived from SESSION_SECRET (or, when that
// isn't set, from the Hevy client secret under its own label), so the cookie can't be read or
// altered without it.

export const SESSION_COOKIE = '__Host-hte_session';
export const STATE_COOKIE = '__Host-hte_state';
export const SESSION_MAX_AGE = 60 * 60 * 24 * 90; // 90 days; Hevy doesn't publish a refresh-token lifetime
export const AUTHORIZE_URL = 'https://hevy.com/oauth/authorize';
export const TOKEN_URL = 'https://hevy.com/api/token';
export const REFRESH_MARGIN_MS = 5 * 60 * 1000; // refresh when under 5 minutes are left

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
export function randomToken(n = 24) {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}

export function requireEnv(env) {
  const missing = ['HEVY_CLIENT_ID', 'HEVY_CLIENT_SECRET', 'APP_ORIGIN'].filter(k => !env[k]);
  if (missing.length) throw new Error('Missing environment variables: ' + missing.join(', '));
  if (env.SESSION_SECRET && env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
}

// Key material for the session cookie. SESSION_SECRET is optional so the app can be set up
// from a phone with one secret. Without it the key comes from the client secret, labelled so
// it is never the client secret itself. Rotating the client secret then also signs everyone
// out, which is what a leak needs anyway (compliance.md).
export function sessionSecret(env) {
  return env.SESSION_SECRET || 'setscape-session-key-v1:' + env.HEVY_CLIENT_SECRET;
}

async function aesKey(secret) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function seal(obj, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(JSON.stringify(obj))));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv); out.set(ct, iv.length);
  return b64url(out);
}

// Returns null for a missing, tampered or undecryptable cookie (e.g. after SESSION_SECRET rotates).
export async function unseal(str, secret) {
  if (!str) return null;
  try {
    const buf = unb64url(str);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, await aesKey(secret), buf.slice(12));
    return JSON.parse(dec.decode(pt));
  } catch {
    return null;
  }
}

export function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// __Host- cookies must be Secure, Path=/ and have no Domain. Browsers accept Secure on http://localhost.
export function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
export const clearCookie = name => cookie(name, '', 0);

// Hevy's token endpoint: form-encoded POST, client secret in the body (developers.hevy.com/authentication).
export async function tokenRequest(env, params) {
  const body = new URLSearchParams({ ...params, client_id: env.HEVY_CLIENT_ID, client_secret: env.HEVY_CLIENT_SECRET });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
    signal: AbortSignal.timeout(10000),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty or non-JSON body */ }
  return { status: res.status, ok: res.ok && !!json?.access_token, json };
}

// Session from a token response. username only comes with the first exchange, so a refresh keeps the
// earlier one (prev). Hevy also sends profile_pic; SetScape never shows it, so it isn't kept (release QA, 21 Dec).
export function sessionFrom(json, prev = {}) {
  return {
    at: json.access_token,
    rt: json.refresh_token || prev.rt,
    exp: Date.now() + (Number(json.expires_in) || 3600) * 1000,
    uid: json.user_id || prev.uid,
    un: json.username ?? prev.un ?? null,
  };
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

// The token and logout endpoints only answer same-origin requests. SameSite=Lax already keeps
// the cookie off cross-site POSTs; this check is a second lock on the door.
export function sameOrigin(request, env) {
  const origin = request.headers.get('Origin');
  return origin === env.APP_ORIGIN.replace(/\/$/, '');
}
