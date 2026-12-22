// GET /api/auth/callback?code=…&state=…: Hevy sends the user back here.
// Check state, swap the one-time code for tokens, keep them in the encrypted session cookie.
import {
  SESSION_COOKIE, SESSION_MAX_AGE, STATE_COOKIE, clearCookie, cookie, readCookie,
  requireEnv, sessionSecret, seal, sessionFrom, tokenRequest,
} from '../session.js';

function back(env, result, setCookies) {
  const headers = new Headers({ Location: env.APP_ORIGIN.replace(/\/$/, '') + '/?auth=' + result, 'Cache-Control': 'no-store' });
  for (const c of setCookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}

export async function onRequestGet({ request, env }) {
  requireEnv(env);
  const url = new URL(request.url);
  const clearState = clearCookie(STATE_COOKIE);

  if (url.searchParams.get('error')) return back(env, 'denied', [clearState]);

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const expected = readCookie(request, STATE_COOKIE);
  if (!code || !state || !expected || state !== expected) return back(env, 'state', [clearState]);

  let res;
  try {
    res = await tokenRequest(env, { grant_type: 'authorization_code', code });
  } catch {
    return back(env, 'unavailable', [clearState]);
  }
  if (!res.ok || !res.json.refresh_token) return back(env, 'failed', [clearState]);

  const session = sessionFrom(res.json);
  return back(env, 'ok', [clearState, cookie(SESSION_COOKIE, await seal(session, sessionSecret(env)), SESSION_MAX_AGE)]);
}
