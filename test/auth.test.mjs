// Sign-in functions against a fake Hevy token endpoint. No network, no real secrets.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet as login } from '../server/auth/login.js';
import { onRequestGet as callback } from '../server/auth/callback.js';
import { onRequestPost as token } from '../server/auth/token.js';
import { onRequestPost as logout } from '../server/auth/logout.js';
import { redirectToAppOrigin } from '../server/worker.js';
import { SESSION_COOKIE, STATE_COOKIE, seal, unseal } from '../server/session.js';

const env = {
  HEVY_CLIENT_ID: 'test-client',
  HEVY_CLIENT_SECRET: 'test-secret',
  SESSION_SECRET: 'x'.repeat(40),
  APP_ORIGIN: 'https://app.example.test',
};
const ORIGIN = env.APP_ORIGIN;

// Fake token endpoint: records calls, answers from `next`.
let calls, next;
beforeEach(() => {
  calls = [];
  next = () => ({ status: 200, body: { access_token: 'AT1', token_type: 'Bearer', expires_in: 3600, refresh_token: 'RT1', user_id: 'u1', username: 'jane', profile_pic: null } });
  globalThis.fetch = async (url, init) => {
    const params = Object.fromEntries(new URLSearchParams(init.body.toString()));
    calls.push({ url, params });
    const { status, body } = next(params);
    return new Response(body ? JSON.stringify(body) : '', { status });
  };
});

const req = (path, { method = 'GET', cookies = {}, origin } = {}) => {
  const headers = new Headers();
  const c = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  if (c) headers.set('Cookie', c);
  if (origin) headers.set('Origin', origin);
  return new Request(ORIGIN + path, { method, headers });
};
const setCookies = res => res.headers.getSetCookie();
const cookieValue = (res, name) => {
  const c = setCookies(res).find(s => s.startsWith(name + '='));
  return c ? c.slice(name.length + 1).split(';')[0] : undefined;
};

test('login redirects to Hevy with state and sets the state cookie', async () => {
  const res = await login({ env });
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.get('Location'));
  assert.equal(loc.origin + loc.pathname, 'https://hevy.com/oauth/authorize');
  assert.equal(loc.searchParams.get('client_id'), 'test-client');
  assert.equal(loc.searchParams.get('redirect_uri'), ORIGIN + '/api/auth/callback');
  assert.equal(loc.searchParams.get('state'), cookieValue(res, STATE_COOKIE));
  assert.match(setCookies(res)[0], /HttpOnly; Secure; SameSite=Lax; Max-Age=600/);
});

test('callback rejects a wrong state without calling Hevy', async () => {
  const res = await callback({ env, request: req('/api/auth/callback?code=C&state=bad', { cookies: { [STATE_COOKIE]: 'good' } }) });
  assert.equal(res.headers.get('Location'), ORIGIN + '/?auth=state');
  assert.equal(calls.length, 0);
});

test('callback handles a declined consent', async () => {
  const res = await callback({ env, request: req('/api/auth/callback?error=access_denied&state=s', { cookies: { [STATE_COOKIE]: 's' } }) });
  assert.equal(res.headers.get('Location'), ORIGIN + '/?auth=denied');
});

test('callback swaps the code and stores an encrypted session', async () => {
  const res = await callback({ env, request: req('/api/auth/callback?code=C&state=s', { cookies: { [STATE_COOKIE]: 's' } }) });
  assert.equal(res.headers.get('Location'), ORIGIN + '/?auth=ok');
  assert.deepEqual(calls[0].params, { grant_type: 'authorization_code', code: 'C', client_id: 'test-client', client_secret: 'test-secret' });
  const sealed = cookieValue(res, SESSION_COOKIE);
  assert.ok(sealed && !sealed.includes('RT1'), 'cookie is encrypted');
  const s = await unseal(sealed, env.SESSION_SECRET);
  assert.equal(s.rt, 'RT1');
  assert.equal(s.un, 'jane');
  assert.equal(cookieValue(res, STATE_COOKIE), '', 'state cookie cleared');
});

test('callback reports a failed exchange', async () => {
  next = () => ({ status: 400, body: { error: 'invalid_grant' } });
  const res = await callback({ env, request: req('/api/auth/callback?code=C&state=s', { cookies: { [STATE_COOKIE]: 's' } }) });
  assert.equal(res.headers.get('Location'), ORIGIN + '/?auth=failed');
  assert.equal(cookieValue(res, SESSION_COOKIE), undefined);
});

test('token refuses other origins', async () => {
  const res = await token({ env, request: req('/api/auth/token', { method: 'POST', origin: 'https://evil.test' }) });
  assert.equal(res.status, 403);
});

test('token with no session is signed out', async () => {
  const res = await token({ env, request: req('/api/auth/token', { method: 'POST', origin: ORIGIN }) });
  assert.equal(res.status, 401);
});

test('token returns a fresh access token without calling Hevy', async () => {
  const s = await seal({ at: 'AT0', rt: 'RT0', exp: Date.now() + 30 * 60000, uid: 'u1', un: 'jane' }, env.SESSION_SECRET);
  const res = await token({ env, request: req('/api/auth/token', { method: 'POST', origin: ORIGIN, cookies: { [SESSION_COOKIE]: s } }) });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).access_token, 'AT0');
  assert.equal(calls.length, 0);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
});

test('token refreshes a nearly expired one and rotates the refresh token', async () => {
  next = () => ({ status: 200, body: { access_token: 'AT2', expires_in: 3600, refresh_token: 'RT2' } });
  const s = await seal({ at: 'AT0', rt: 'RT0', exp: Date.now() + 60000, uid: 'u1', un: 'jane' }, env.SESSION_SECRET);
  const res = await token({ env, request: req('/api/auth/token', { method: 'POST', origin: ORIGIN, cookies: { [SESSION_COOKIE]: s } }) });
  const body = await res.json();
  assert.equal(body.access_token, 'AT2');
  assert.equal(body.user.username, 'jane', 'username kept across refresh');
  assert.deepEqual(calls[0].params, { grant_type: 'refresh_token', refresh_token: 'RT0', client_id: 'test-client', client_secret: 'test-secret' });
  assert.equal((await unseal(cookieValue(res, SESSION_COOKIE), env.SESSION_SECRET)).rt, 'RT2');
});

test('token signs out when Hevy rejects the refresh token', async () => {
  next = () => ({ status: 400, body: { error: 'invalid_grant' } });
  const s = await seal({ at: 'AT0', rt: 'RT0', exp: Date.now() - 1, uid: 'u1' }, env.SESSION_SECRET);
  const res = await token({ env, request: req('/api/auth/token', { method: 'POST', origin: ORIGIN, cookies: { [SESSION_COOKIE]: s } }) });
  assert.equal(res.status, 401);
  assert.equal(cookieValue(res, SESSION_COOKIE), '');
});

test('token keeps the session when Hevy is down', async () => {
  next = () => ({ status: 503, body: null });
  const s = await seal({ at: 'AT0', rt: 'RT0', exp: Date.now() - 1, uid: 'u1' }, env.SESSION_SECRET);
  const res = await token({ env, request: req('/api/auth/token', { method: 'POST', origin: ORIGIN, cookies: { [SESSION_COOKIE]: s } }) });
  assert.equal(res.status, 502);
  assert.equal(cookieValue(res, SESSION_COOKIE), undefined);
});

test('token ?force=1 refreshes even an unexpired token (Hevy refused it)', async () => {
  next = () => ({ status: 200, body: { access_token: 'AT2', expires_in: 3600, refresh_token: 'RT2' } });
  const s = await seal({ at: 'AT0', rt: 'RT0', exp: Date.now() + 30 * 60000, uid: 'u1', un: 'jane' }, env.SESSION_SECRET);
  const res = await token({ env, request: req('/api/auth/token?force=1', { method: 'POST', origin: ORIGIN, cookies: { [SESSION_COOKIE]: s } }) });
  assert.equal((await res.json()).access_token, 'AT2');
  assert.equal(calls.length, 1);
});

test('token ?force=1 signs out when the grant is gone', async () => {
  next = () => ({ status: 401, body: { error: 'invalid_grant' } });
  const s = await seal({ at: 'AT0', rt: 'RT0', exp: Date.now() + 30 * 60000, uid: 'u1' }, env.SESSION_SECRET);
  const res = await token({ env, request: req('/api/auth/token?force=1', { method: 'POST', origin: ORIGIN, cookies: { [SESSION_COOKIE]: s } }) });
  assert.equal(res.status, 401);
  assert.equal(cookieValue(res, SESSION_COOKIE), '');
});

for (const [why, reply] of [
  ['a 403 from a bot check', { status: 403, body: null }],
  ['a 404', { status: 404, body: null }],
  ['a 200 with no access token', { status: 200, body: null }],
]) {
  test(`token keeps the session on ${why}`, async () => {
    next = () => reply;
    const s = await seal({ at: 'AT0', rt: 'RT0', exp: Date.now() - 1, uid: 'u1' }, env.SESSION_SECRET);
    const res = await token({ env, request: req('/api/auth/token', { method: 'POST', origin: ORIGIN, cookies: { [SESSION_COOKIE]: s } }) });
    assert.equal(res.status, 502);
    assert.equal(cookieValue(res, SESSION_COOKIE), undefined);
  });
}

test('a cookie sealed with another secret is ignored', async () => {
  const s = await seal({ at: 'AT0', rt: 'RT0', exp: Date.now() + 3600000 }, 'y'.repeat(40));
  const res = await token({ env, request: req('/api/auth/token', { method: 'POST', origin: ORIGIN, cookies: { [SESSION_COOKIE]: s } }) });
  assert.equal(res.status, 401);
});

test('logout clears the session', async () => {
  const res = await logout({ env, request: req('/api/auth/logout', { method: 'POST', origin: ORIGIN }) });
  assert.equal(cookieValue(res, SESSION_COOKIE), '');
});

// Worker routing: /api/* goes to the auth handlers, everything else to the static files.
import worker from '../server/worker.js';
const assetsEnv = { ...env, ASSETS: { fetch: async r => new Response('asset:' + new URL(r.url).pathname) } };

test('worker serves static files for non-API paths', async () => {
  const res = await worker.fetch(new Request(ORIGIN + '/index.html'), assetsEnv);
  assert.equal(await res.text(), 'asset:/index.html');
});

test('worker routes login and rejects unknown API paths and wrong methods', async () => {
  assert.equal((await worker.fetch(new Request(ORIGIN + '/api/auth/login'), assetsEnv)).status, 302);
  assert.equal((await worker.fetch(new Request(ORIGIN + '/api/nope'), assetsEnv)).status, 404);
  assert.equal((await worker.fetch(new Request(ORIGIN + '/api/auth/token'), assetsEnv)).status, 404, 'GET token is not a route');
});

test('worker hides configuration errors', async () => {
  const res = await worker.fetch(new Request(ORIGIN + '/api/auth/login'), { ASSETS: assetsEnv.ASSETS });
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: 'server_error' });
});

test('without SESSION_SECRET the session key comes from the client secret', async () => {
  const { SESSION_SECRET, ...noKey } = env;
  const res = await callback({ env: noKey, request: req('/api/auth/callback?code=C&state=s', { cookies: { [STATE_COOKIE]: 's' } }) });
  assert.equal(res.headers.get('Location'), ORIGIN + '/?auth=ok');
  const sealed = cookieValue(res, SESSION_COOKIE);
  assert.equal(await unseal(sealed, 'test-secret'), null, 'key is not the bare client secret');
  const t = await token({ env: noKey, request: req('/api/auth/token', { method: 'POST', origin: ORIGIN, cookies: { [SESSION_COOKIE]: sealed } }) });
  assert.equal((await t.json()).access_token, 'AT1');
});

test('an old address forwards to APP_ORIGIN with path and query; the app address does not', () => {
  const old = redirectToAppOrigin(new Request('https://setscape.jacro.workers.dev/privacy?x=1'), env);
  assert.equal(old.status, 301);
  assert.equal(old.headers.get('Location'), ORIGIN + '/privacy?x=1');
  const post = redirectToAppOrigin(new Request('https://old.example.test/api/auth/token', { method: 'POST' }), env);
  assert.equal(post.status, 308);
  assert.equal(redirectToAppOrigin(new Request(ORIGIN + '/'), env), null);
});

// I-133: every page and API response carries the security headers, and public/_headers matches them
import { SECURITY_HEADERS, CSP } from '../server/headers.js';
import { readFileSync as readHeadersFile } from 'node:fs';
test('pages and API responses carry the Content-Security-Policy', async () => {
  const page = await worker.fetch(new Request(ORIGIN + '/'), assetsEnv);
  assert.equal(page.headers.get('Content-Security-Policy'), CSP);
  assert.equal(page.headers.get('X-Content-Type-Options'), 'nosniff');
  const api = await worker.fetch(new Request(ORIGIN + '/api/nope'), assetsEnv);
  assert.equal(api.status, 404);
  assert.equal(api.headers.get('Content-Security-Policy'), CSP);
  assert.match(CSP, /script-src 'self'(;|$)/);
  assert.match(CSP, /connect-src 'self' https:\/\/api\.hevyapp\.com(;|$)/);
});
test('public/_headers gives the same headers as the Worker', () => {
  const file = readHeadersFile(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(file, /^\/\*$/m);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.ok(file.includes(`  ${k}: ${v}\n`), k);
});
test('index.html has no inline scripts, so script-src can stay self-only', () => {
  const html = readHeadersFile(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const tag of html.match(/<script\b[^>]*>/g)) assert.match(tag, /\ssrc=/, tag);
  assert.doesNotMatch(html, /\son[a-z]+="/);
});
