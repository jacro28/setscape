// Browser side of sign-in and data fetching.
//
// The page asks our server (/api/auth/token) for an access token, keeps it in memory only,
// and calls the Hevy API directly with it (the API allows cross-origin requests). No workout
// data passes through our server.

const API = 'https://api.hevyapp.com/v1';
const LOCK = 'hte-token';
let current = null; // { access_token, expires_at, user }

export class SignedOut extends Error {}

// A Hevy API error with its HTTP status, so callers can tell "not found" from "couldn't ask".
export class HevyError extends Error {
  constructor(path, status) { super('GET ' + path + ' -> HTTP ' + status); this.status = status; }
}

// Called with the seconds left while a rate-limit wait runs, so the page can say why it's paused.
let waitListener = null;
export function onRateLimitWait(fn) { waitListener = fn; }

// One token request at a time across all tabs: each Hevy refresh token works once.
async function withLock(fn) {
  if (navigator.locks?.request) return navigator.locks.request(LOCK, fn);
  return fn();
}

// force: Hevy refused the access token `stale`, so make the server swap it for a new one even if
// it hasn't expired. If another call (or tab) already swapped it while we waited for the lock, use that.
export async function getToken({ force = false, stale = null } = {}) {
  if (!force && current && current.expires_at - Date.now() > 60000) return current;
  return withLock(async () => {
    if (force && current && stale && current.access_token !== stale) return current;
    const res = await fetch('/api/auth/token' + (force ? '?force=1' : ''), { method: 'POST', credentials: 'same-origin' });
    if (res.status === 401) { current = null; throw new SignedOut(); }
    if (!res.ok) throw new Error('Sign-in service unavailable (' + res.status + ')');
    current = await res.json();
    return current;
  });
}

export async function signedInUser() {
  try { return (await getToken()).user; } catch (e) { if (e instanceof SignedOut) return null; throw e; }
}

export function signIn() { location.href = '/api/auth/login'; }

// Throws if the server couldn't be reached, so the page can say sign-out didn't finish: the
// session cookie is HttpOnly, so only the server can clear it.
export async function signOut() {
  current = null;
  const res = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  if (!res.ok) throw new Error('Sign-out failed (' + res.status + ')');
}

// Hevy rate-limits per IP in fixed 5-minute windows and sends no Retry-After, so 429 waits add up
// to a little over 5 minutes (5+15+30+60+90+120 s): one of them lands in a fresh window. 5xx backs
// off quickly instead.
export const RATE_LIMIT_WAITS_S = [5, 15, 30, 60, 90, 120];
const SERVER_ERROR_WAITS_S = [2, 4, 8, 16, 30];

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function rateLimitWait(seconds) {
  for (let left = seconds; left > 0; left--) { waitListener?.(left); await sleep(1000); }
  waitListener?.(0);
}

// GET from the Hevy API. A 401 gets one forced token swap; a second 401 means Hevy no longer
// accepts this sign-in (the user disconnected SetScape in Hevy), so it signs out.
export async function hevyGet(path) {
  let retried401 = false, limited = 0, failed = 0;
  for (;;) {
    const { access_token } = await getToken();
    const res = await fetch(API + path, { headers: { Authorization: 'Bearer ' + access_token, Accept: 'application/json' } });
    if (res.ok) return res.json();
    if (res.status === 401) {
      if (retried401) { current = null; throw new SignedOut(); }
      retried401 = true;
      await getToken({ force: true, stale: access_token });
      continue;
    }
    if (res.status === 429 && limited < RATE_LIMIT_WAITS_S.length) { await rateLimitWait(RATE_LIMIT_WAITS_S[limited++]); continue; }
    if (res.status >= 500 && failed < SERVER_ERROR_WAITS_S.length) { await sleep(SERVER_ERROR_WAITS_S[failed++] * 1000); continue; }
    throw new HevyError(path, res.status);
  }
}

// Every page of a paged endpoint. onPage(page, pageCount) reports progress.
// Paging is by offset, so a workout added or deleted mid-read shifts the pages: callers dedupe
// by id (fetchWorkouts) and check the total (setscape.js fullLoad).
async function allPages(path, key, pageSize, onPage, extra = '') {
  const out = [];
  for (let page = 1, count = 1; page <= count; page++) {
    const r = await hevyGet(`${path}?page=${page}&pageSize=${pageSize}${extra}`);
    count = r.page_count || 1;
    out.push(...(r[key] || []));
    onPage?.(page, count);
  }
  return out;
}

export async function fetchTemplates(onPage) {
  const list = await allPages('/exercise_templates', 'exercise_templates', 100, onPage);
  return new Map(list.map(t => [t.id, t]));
}

// One copy per workout id: if one was added mid-read, the pages shift and a workout comes twice.
export async function fetchWorkouts(onPage) {
  const list = await allPages('/workouts', 'workouts', 10, onPage);
  return [...new Map(list.map(w => [w.id, w])).values()];
}

// How many workouts Hevy holds, or null if it can't say.
export async function fetchWorkoutCount() {
  try { return (await hevyGet('/workouts/count')).workout_count ?? null; } catch (e) { if (e instanceof SignedOut) throw e; return null; }
}

// Workouts created, edited or deleted since an ISO time, newest first.
export function fetchWorkoutEvents(since, onPage) {
  return allPages('/workouts/events', 'events', 10, onPage, '&since=' + encodeURIComponent(since));
}

// One exercise template. null: Hevy says it doesn't exist (a deleted custom exercise), so the
// caller can stop asking. undefined: couldn't ask this time.
export async function fetchTemplate(id) {
  try { return await hevyGet('/exercise_templates/' + encodeURIComponent(id)); } catch (e) {
    if (e instanceof SignedOut) throw e;
    return e instanceof HevyError && e.status === 404 ? null : undefined;
  }
}

export function fetchProfile() {
  return hevyGet('/user/info');
}
