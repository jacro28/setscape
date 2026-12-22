// SetScape for Hevy: Cloudflare Worker entry point.
//
// Static files in public/ are served by Cloudflare directly. Only /api/* and the pages reach
// this code (wrangler.jsonc, assets.run_worker_first): the pages only so that an old address
// (setscape.jacro.workers.dev, or a preview URL) forwards to APP_ORIGIN. The Worker swaps OAuth codes and refresh tokens
// with Hevy and keeps them in an encrypted cookie. It stores nothing and never sees workouts.
import { onRequestGet as login } from './auth/login.js';
import { onRequestGet as callback } from './auth/callback.js';
import { onRequestPost as token } from './auth/token.js';
import { onRequestPost as logout } from './auth/logout.js';
import { json } from './session.js';
import { withSecurityHeaders } from './headers.js';

const ROUTES = {
  'GET /api/auth/login': login,
  'GET /api/auth/callback': callback,
  'POST /api/auth/token': token,
  'POST /api/auth/logout': logout,
};

// One public address: sign-in cookies and Hevy's callback belong to APP_ORIGIN, so any other
// host (the old workers.dev name) forwards there, keeping the path and query.
export function redirectToAppOrigin(request, env) {
  if (!env.APP_ORIGIN) return null; // misconfigured: the auth routes report it as a server error
  const url = new URL(request.url);
  const app = new URL(env.APP_ORIGIN);
  if (url.host === app.host) return null;
  const status = request.method === 'GET' || request.method === 'HEAD' ? 301 : 308;
  return new Response(null, { status, headers: { Location: app.origin + url.pathname + url.search } });
}

export default {
  async fetch(request, env) {
    const moved = redirectToAppOrigin(request, env);
    if (moved) return moved;
    const { pathname } = new URL(request.url);
    // the pages that reach the Worker get the same security headers as public/_headers gives the rest
    if (!pathname.startsWith('/api/')) return withSecurityHeaders(await env.ASSETS.fetch(request));
    const handler = ROUTES[`${request.method} ${pathname}`];
    if (!handler) return withSecurityHeaders(json({ error: 'not_found' }, 404));
    try {
      return withSecurityHeaders(await handler({ request, env }));
    } catch (e) {
      // Never echo details: they could include configuration. Wrangler's tail shows the log.
      console.error('auth error', e?.message);
      return withSecurityHeaders(json({ error: 'server_error' }, 500));
    }
  },
};
