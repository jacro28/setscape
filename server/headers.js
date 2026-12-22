// Security headers for every page and API response (I-133, 22 Dec 2026). The Content-Security-Policy lets the
// pages load scripts, styles, images and the manifest only from setscape.app itself, and call only our own
// /api/ and Hevy's API, so nothing like the Cloudflare analytics beacon found on 21 Dec can run or report
// anywhere (compliance.md rule 3 and §6d/8). Styles allow inline: the charts set style attributes as they
// draw. public/_headers carries the same lines for files Cloudflare serves without the Worker; a test keeps
// the two in step, and dev/serve.mjs applies _headers locally so the smoke test runs under the policy.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' https://api.hevyapp.com",
  "font-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

// A copy of the response with the headers set (asset responses can have immutable headers).
export function withSecurityHeaders(res) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}
