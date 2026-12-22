// POST /api/auth/token: give the page an access token it can use for the next few minutes.
// Refreshes with Hevy only when the current one has under 5 minutes left, or when the page says Hevy
// refused it (?force=1). Each Hevy refresh token works once, so the new one goes straight back
// into the cookie. The browser serialises calls across tabs (navigator.locks) so two tabs never spend the same one.
import {
  REFRESH_MARGIN_MS, SESSION_COOKIE, SESSION_MAX_AGE, clearCookie, cookie, json, readCookie,
  requireEnv, sessionSecret, sameOrigin, seal, sessionFrom, tokenRequest, unseal,
} from '../session.js';

const reply = s => ({ access_token: s.at, expires_at: s.exp, user: { id: s.uid, username: s.un } });

export async function onRequestPost({ request, env }) {
  requireEnv(env);
  if (!sameOrigin(request, env)) return json({ error: 'forbidden' }, 403);

  const session = await unseal(readCookie(request, SESSION_COOKIE), sessionSecret(env));
  if (!session?.rt) return json({ error: 'signed_out' }, 401, { 'Set-Cookie': clearCookie(SESSION_COOKIE) });

  // ?force=1: Hevy just refused this access token although it hasn't expired (the user may have
  // disconnected SetScape in Hevy), so ask Hevy for a new one; if the grant is gone that signs out.
  const force = new URL(request.url).searchParams.has('force');
  if (!force && session.exp - Date.now() > REFRESH_MARGIN_MS) return json(reply(session));

  let res;
  try {
    res = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: session.rt });
  } catch {
    return json({ error: 'unavailable' }, 502); // keep the cookie: Hevy may be briefly down
  }
  // 400/401: Hevy rejected the refresh token: revoked (user disconnected the app in Hevy) or already used.
  if (res.status === 400 || res.status === 401) return json({ error: 'signed_out' }, 401, { 'Set-Cookie': clearCookie(SESSION_COOKIE) });
  // Anything else that isn't a usable token (5xx, 429, a 403 from a bot check, an HTML page, an
  // empty body) says nothing about the grant: keep the cookie and let the page try again later.
  if (!res.ok) return json({ error: 'unavailable' }, 502);

  const next = sessionFrom(res.json, session);
  return json(reply(next), 200, { 'Set-Cookie': cookie(SESSION_COOKIE, await seal(next, sessionSecret(env)), SESSION_MAX_AGE) });
}
