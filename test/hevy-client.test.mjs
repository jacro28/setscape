// Browser-side Hevy client against fake responses. No network.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  RATE_LIMIT_WAITS_S, SignedOut, fetchTemplate, fetchWorkouts, getToken, hevyGet, signOut,
} from '../public/js/hevy-client.js';

// Fake fetch: our token endpoint hands out AT<n>; Hevy answers from `hevy(path, token)`.
let tokenCalls, hevy, logout;
beforeEach(async () => {
  tokenCalls = [];
  logout = () => new Response(null, { status: 204 });
  let n = 0;
  globalThis.fetch = async (url, init = {}) => {
    if (url.startsWith('/api/auth/token')) { tokenCalls.push(url); return Response.json({ access_token: 'AT' + ++n, expires_at: Date.now() + 3600000, user: { id: 'u1' } }); }
    if (url === '/api/auth/logout') return logout();
    const path = url.replace('https://api.hevyapp.com/v1', '');
    const r = hevy(path, init.headers.Authorization.slice(7));
    return r instanceof Response ? r : Response.json(r);
  };
  await signOut(); // forget the token kept from the last test
  tokenCalls = [];
});

test('a refused token is swapped once, with ?force=1', async () => {
  hevy = (path, at) => (at === 'AT1' ? new Response(null, { status: 401 }) : { ok: at });
  assert.deepEqual(await hevyGet('/user/info'), { ok: 'AT2' });
  assert.deepEqual(tokenCalls, ['/api/auth/token', '/api/auth/token?force=1']);
});

test('a token Hevy still refuses after the swap signs out', async () => {
  hevy = () => new Response(null, { status: 401 });
  await assert.rejects(hevyGet('/user/info'), SignedOut);
});

test('a forced swap is skipped when another call already got a new token', async () => {
  hevy = () => ({});
  const { access_token } = await getToken();
  await getToken({ force: true, stale: 'some-older-token' });
  assert.equal(tokenCalls.length, 1, 'kept ' + access_token);
});

test('workouts that come twice (pages shifted mid-read) are kept once', async () => {
  hevy = path => (path.includes('page=1')
    ? { page_count: 2, workouts: [{ id: 'a' }, { id: 'b' }] }
    : { page_count: 2, workouts: [{ id: 'b' }, { id: 'c' }] });
  assert.deepEqual((await fetchWorkouts()).map(w => w.id), ['a', 'b', 'c']);
});

test('fetchTemplate: null when Hevy says it does not exist, undefined when it could not ask', async () => {
  hevy = () => new Response(null, { status: 404 });
  assert.equal(await fetchTemplate('x'), null);
  hevy = () => new Response(null, { status: 403 });
  assert.equal(await fetchTemplate('x'), undefined);
});

test('signOut rejects when the server cannot be reached', async () => {
  logout = () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(signOut());
  logout = () => new Response(null, { status: 500 });
  await assert.rejects(signOut());
});

test('rate-limit waits outlast one 5-minute window', () => {
  assert.ok(RATE_LIMIT_WAITS_S.reduce((a, b) => a + b) > 300);
});
