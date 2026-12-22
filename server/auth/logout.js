// POST /api/auth/logout: forget the session on this browser. To revoke the app's access
// entirely, the user disconnects it in Hevy (Profile settings > Apps and AI plugins).
import { SESSION_COOKIE, clearCookie, json, requireEnv, sameOrigin } from '../session.js';

export async function onRequestPost({ request, env }) {
  requireEnv(env);
  if (!sameOrigin(request, env)) return json({ error: 'forbidden' }, 403);
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie(SESSION_COOKIE) });
}
