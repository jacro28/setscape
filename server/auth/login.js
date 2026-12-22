// GET /api/auth/login: send the user to Hevy to approve the app.
import { AUTHORIZE_URL, STATE_COOKIE, cookie, randomToken, requireEnv } from '../session.js';

export async function onRequestGet({ env }) {
  requireEnv(env);
  const state = randomToken();
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('client_id', env.HEVY_CLIENT_ID);
  url.searchParams.set('redirect_uri', env.APP_ORIGIN.replace(/\/$/, '') + '/api/auth/callback');
  url.searchParams.set('state', state);
  return new Response(null, {
    status: 302,
    headers: { Location: url.toString(), 'Set-Cookie': cookie(STATE_COOKIE, state, 600), 'Cache-Control': 'no-store' },
  });
}
