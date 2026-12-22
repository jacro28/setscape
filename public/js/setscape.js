// SetScape start-up: sign-in gate, data load, then the app.
//
// 1. Not signed in: show what SetScape does and the permissions it asks for (terms §7), then
//    "Connect with Hevy".
// 2. Signed in: read the user's exercises and workouts from the Hevy API in this tab, with
//    progress, and build one row per set (pipeline.js). Nothing is sent to our server.
//    A copy is saved in the browser (cache.js); on later visits only what changed since is
//    read (sync.js), usually one request.
// 3. First sign-in on this browser: welcome screens (settings-ui.js) run while step 2 loads, and set
//    the weekly target, comparison period, week start and cardio rule (settings.js).
// 4. Hand the rows and settings to the app (app/app.js) and add a slim account bar under it.
//
// Demo mode (?demo): made-up workouts from demo.js instead of a Hevy account. No sign-in, no Hevy
// requests and no saved copy, so it can never mix with a real account's data. ?demo=<persona> opens
// one of the sample lifters, picked from "Try it with sample data" (the landing page's dialog, js/landing.js) or the app's
// "Sample data" menu; on localhost, &asof=YYYY-MM-DD pretends today is that date.
//
// Local preview: dev/setscape.html sets window.__SETSCAPE_FIXTURE__ (saved API responses) and
// skips sign-in. Production pages never set it. ?demo wins over the fixture.
import { SignedOut, fetchProfile, fetchTemplate, fetchTemplates, fetchWorkoutCount, fetchWorkoutEvents, fetchWorkouts, onRateLimitWait, signIn, signOut, signedInUser } from './hevy-client.js';
import { buildRows, missingTemplateIds, E1RM_FORMULAS } from './pipeline.js';
import { clearCache, readCache, writeCache } from './cache.js';
import { TEMPLATE_MAX_AGE_MS, applyEvents, cursorOf, sinceFor } from './sync.js';
import { demoData, DEMO_PERSONAS, demoHref } from './demo.js';
import { load as loadSettings, save as saveSettings, clear as clearSettings, claimFor as claimSettings, defaults as defaultSettings, localToday, dayNum, hevyUnits } from './settings.js';
import { onboarding, settingsForm, workoutsFromRows } from './settings-ui.js';

const APP_JS = new URL('../app/app.js', import.meta.url).href;
const $ = id => document.getElementById(id);
const PARAMS = new URLSearchParams(location.search);
const DEMO = PARAMS.has('demo') ? PARAMS.get('demo') || 'story' : null;
const LOCALHOST = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const STORE = (() => { try { return window.localStorage; } catch { return null; } })();
let setup = null;  // the welcome screens, while they are up

const AUTH_MESSAGES = {
  denied: 'You declined access in Hevy. Nothing was shared.',
  state: 'Sign-in expired or came from another tab. Please try again.',
  failed: 'Hevy did not accept the sign-in. Please try again.',
  unavailable: 'Could not reach Hevy. Please try again shortly.',
};

// 'gate-out' is the landing page (#landing); loading and errors use the narrow gate (#gate).
// dev/setscape.html has no landing page: it never signs out.
function show(id) {
  const out = id === 'gate-out';
  if ($('landing')) $('landing').hidden = !out;
  $('gate').hidden = out;
  for (const s of ['gate-load', 'gate-error']) $(s).hidden = s !== id;
}
function progress(text, frac) {
  $('load-text').textContent = text;
  const bar = $('load-bar');
  if (frac == null) bar.removeAttribute('value'); else bar.value = Math.max(0.02, Math.min(1, frac));
}
// While Hevy's rate limit makes the load wait (up to about 5 minutes), say so, then put the step back.
let beforeWait = null;
onRateLimitWait(left => {
  const el = $('load-text');
  if (!el) return;
  if (left) {
    beforeWait ??= el.textContent;
    el.textContent = `Hevy is limiting how often apps can ask for data. Carrying on in ${left >= 60 ? Math.ceil(left / 60) + ' min' : left + ' s'}…`;
  } else if (beforeWait != null) { el.textContent = beforeWait; beforeWait = null; }
});
// A plain-words message for a failed load (I-121): the raw error ("GET /v1/workouts -> HTTP 503") goes to the
// console, not the screen.
function plainError(e, what) {
  console.warn('SetScape:', e);
  const m = String(e && e.message || '');
  const code = +(m.match(/\((\d{3})\)|HTTP (\d{3})/) || []).slice(1).find(Boolean) || 0;
  if (code === 429) return what + ': Hevy is limiting how often apps can ask for data. Wait a few minutes, then try again.';
  if (code >= 500) return what + ': Hevy, or SetScape’s sign-in, isn’t answering right now. Try again in a few minutes.';
  if (e instanceof TypeError || !navigator.onLine) return what + ': couldn’t reach Hevy. Check your connection, then try again.';
  return what + '. Try again, or try SetScape with sample data.';
}

function fail(message) {
  if (setup) { setup.remove(); setup = null; }
  $('error-text').textContent = message;
  show('gate-error');
}

async function loadData(user) {
  if (window.__SETSCAPE_FIXTURE__) return window.__SETSCAPE_FIXTURE__();
  const saved = await readCache(user.id);
  if (saved?.workouts && saved.cursor) {
    try { return await syncSaved(user, saved); } catch (e) {
      if (e instanceof SignedOut) throw e;
      // Couldn't reach Hevy: show the saved copy rather than nothing.
      return { units: saved.units || null, workouts: saved.workouts, templates: new Map(saved.templates.map(t => [t.id, t])), note: 'Offline copy: could not check Hevy for new workouts.' };
    }
  }
  return fullLoad(user);
}

// First visit (or nothing saved): read everything.
async function fullLoad(user) {
  progress('Reading your profile…', null);
  const profile = await fetchProfile().catch(() => null);
  // Exercises are ~5 pages, workouts 1 page per 10 workouts: weight the bar roughly by requests.
  let exPages = 5, woPages = 1;
  const templates = await fetchTemplates((p, n) => {
    exPages = n;
    progress(`Reading exercises… ${p} of ${n}`, p / (n + woPages));
  });
  const templatesAt = new Date().toISOString();
  const readAll = () => fetchWorkouts((p, n) => {
    woPages = n;
    progress(`Reading workouts… ${Math.min(p * 10, n * 10)} of about ${n * 10}`, (exPages + p) / (exPages + n));
  });
  // Pages are by offset, so a workout logged or deleted in Hevy during the read shifts them and one
  // can be missed for good (the change feed only brings back what changes after). If Hevy's total
  // moved during the read, or doesn't match what came back, read once more.
  const countBefore = await fetchWorkoutCount();
  let workouts = await readAll();
  const countAfter = await fetchWorkoutCount();
  if (countBefore != null && countAfter != null && (countBefore !== countAfter || workouts.length !== countAfter)) {
    workouts = await readAll();
  }
  const noTemplate = new Set();
  await addMissingTemplates(workouts, templates, noTemplate);
  const units = hevyUnits(profile);
  await writeCache({ userId: user.id, cursor: cursorOf(workouts), workouts, templates: [...templates.values()], templatesAt, noTemplate: [...noTemplate], units });
  return { units, workouts, templates };
}

// Return visit: only what changed since the saved copy.
async function syncSaved(user, saved) {
  progress('Checking Hevy for new workouts…', null);
  const profile = await fetchProfile().catch(() => null);
  let templates = new Map(saved.templates.map(t => [t.id, t]));
  let templatesAt = saved.templatesAt;
  // exercise ids Hevy says don't exist (deleted custom exercises): not asked for again until the weekly refresh
  let noTemplate = new Set(saved.noTemplate || []);
  if (!templatesAt || Date.now() - Date.parse(templatesAt) > TEMPLATE_MAX_AGE_MS) {
    templates = await fetchTemplates((p, n) => progress(`Refreshing exercises… ${p} of ${n}`, p / n));
    templatesAt = new Date().toISOString();
    noTemplate = new Set();
  }
  const events = await fetchWorkoutEvents(sinceFor(saved.cursor), (p, n) => {
    if (n > 1) progress(`Reading changes… ${p} of ${n}`, p / n);
  });
  const { workouts, cursor, changed } = applyEvents(saved.workouts, events, saved.cursor);
  const before = templates.size, noneBefore = noTemplate.size;
  await addMissingTemplates(workouts, templates, noTemplate);
  // the units in Hevy's settings; the saved copy keeps the last ones read, for when Hevy can't be reached
  const units = hevyUnits(profile) || saved.units || null;
  if (changed || templatesAt !== saved.templatesAt || templates.size !== before || noTemplate.size !== noneBefore || JSON.stringify(units) !== JSON.stringify(saved.units || null)) {
    await writeCache({ userId: user.id, cursor: cursorOf(workouts, cursor), workouts, templates: [...templates.values()], templatesAt, noTemplate: [...noTemplate], units });
  }
  return { units, workouts, templates, changed };
}

// Exercises the workouts use that aren't in the list (custom ones made since, or deleted ones).
// Ids Hevy says don't exist go in noTemplate so later visits don't ask again; ids it couldn't
// answer for this time are left to ask next visit.
async function addMissingTemplates(workouts, templates, noTemplate) {
  for (const id of missingTemplateIds(workouts, templates)) {
    if (noTemplate.has(id)) continue;
    const t = await fetchTemplate(id);
    if (t) templates.set(id, t); else if (t === null) noTemplate.add(id);
  }
}

function accountBar(user, status) {
  const bar = document.createElement('div');
  bar.className = 'account';
  const who = document.createElement('span');
  who.textContent = user ? 'Signed in as ' + (user.username || 'your Hevy account') : 'Local preview';
  const out = document.createElement('button');
  out.type = 'button';
  out.textContent = 'Sign out';
  out.onclick = async () => {
    out.disabled = true;
    await clearCache();
    if (STORE) clearSettings(STORE);
    // The session cookie only the server can clear; if it can't be reached, say so rather than
    // leave the user thinking they're signed out (the next visit would sign straight back in).
    try { await signOut(); } catch (e) {
      console.warn('SetScape:', e);
      out.disabled = false;
      out.textContent = 'Couldn’t finish signing out: check your connection, then try again';
      return;
    }
    location.replace(location.pathname + '?auth=signedout');
  };
  bar.append(who, ...(status ? [sep(), status] : []), ...(user ? [sep(), out] : []), ...footerLinks());
  return bar;
}

// " · " between footer items; phones hide it and stack the items, so no separator dangles at a line end (I-49)
const sep = () => { const s = document.createElement('span'); s.className = 'sep'; s.textContent = ' · '; return s; };

// The end of both bars: How it counts, Privacy, and the Hevy disclaimer every page must carry (compliance.md).
function footerLinks() {
  const link = (href, text) => { const a = document.createElement('a'); a.href = href; a.textContent = text; return a; };
  const note = document.createElement('span');
  note.className = 'indep';
  note.textContent = 'An independent add-on, not made or endorsed by Hevy.';
  return [sep(), link('numbers.html', 'How it counts'), sep(), link('privacy.html', 'Privacy'), sep(), note];
}

// The demo's bar says plainly that the data is made up, and offers the real thing.
function demoBar(name) {
  const bar = document.createElement('div');
  bar.className = 'account demo';
  const what = document.createElement('span');
  what.textContent = `Sample data: ${name} is a fictional lifter. These workouts were made up in your browser.`;
  const connect = document.createElement('button');
  connect.type = 'button';
  connect.textContent = 'Connect with Hevy to see yours';
  connect.onclick = signIn;
  const leave = document.createElement('a');
  leave.href = location.pathname;
  leave.textContent = 'Leave sample data';
  bar.append(what, sep(), connect, sep(), leave, ...footerLinks());
  return bar;
}


// "Try it with sample data" opens the sample lifters dialog: js/landing.js.

function syncStatus(changed) {
  return changed ? `Up to date · ${changed} workout${changed === 1 ? '' : 's'} updated` : 'Up to date';
}

// Rows to the app: set the globals app.js reads, hide the gate, add the bar and load app.js.
// window.__SETSCAPE__ hands app.js the settings, a way to save them (demo: this tab only) and the
// shared controls for its Settings panel.
function launch(rows, meta, bar, settings, persist, units) {
  window.HEVY_META = { ...meta, data_start: meta.first_workout_date };
  window.__SETSCAPE_ROWS__ = rows;
  window.__SETSCAPE__ = {
    settings,
    hevyUnits: units || null,   // the units in the user's Hevy settings; app.js uses them until they pick their own
    save(next) { this.settings = next; if (persist) saveSettings(STORE, next); },
    settingsForm,
    e1rm: E1RM_FORMULAS,   // the est. 1RM formulas Settings offers; app.js prepRows applies the chosen one
    defaults: defaultSettings,
    // "Show the welcome again": forget that setup was done and reload (the saved workouts make it quick)
    rerunWelcome() { if (persist) { saveSettings(STORE, { ...this.settings, onboarded: false }); location.reload(); } else location.search = '?demo=' + (DEMO || 'story') + '&onboard'; },
  };
  $('gate').hidden = true;
  if ($('landing')) $('landing').hidden = true;
  document.body.appendChild(bar);
  const s = document.createElement('script');
  s.src = APP_JS;
  document.body.appendChild(s);
}

async function startDemo() {
  show('gate-load');
  progress('Making sample workouts…', 1);
  const asof = LOCALHOST && /^\d{4}-\d{2}-\d{2}$/.test(PARAMS.get('asof') || '') ? PARAMS.get('asof') : null;
  // asof: noon local time on that date, so the week in progress has a session or two
  const now = asof ? new Date(asof + 'T12:00:00') : new Date();
  const data = demoData({ now, persona: DEMO });
  const { rows, meta } = buildRows({ workouts: data.workouts, templates: data.templates });
  if (!rows.length) return fail('The sample data came out empty. Please try again later.');
  if (asof) meta.data_as_of_local = asof + ' 12:00:00';
  // the demo saves nothing: its settings start at the defaults and last as long as the tab.
  // ?demo&onboard shows the welcome screens with the sample's history.
  let settings = defaultSettings();
  if (data.openWeeks) settings = { ...settings, weeks: data.openWeeks };  // each sample lifter opens on the range that shows their story
  if (PARAMS.has('onboard')) {
    setup = onboarding($('gate'), settings, { name: null, today: localToday(now), save: () => {} });
    setup.setWorkouts(workoutsFromRows(rows, dayNum));
    progress('Sample workouts ready.', 1);
    settings = await setup.done;
    setup = null;
  }
  // local preview only: ?demo&imperial gives the sample lifter lb and miles in their Hevy settings, to check that
  // unset units follow Hevy's
  const demoProfile = LOCALHOST && PARAMS.has('imperial') ? { data: { weight_unit: 'lbs', distance_unit: 'miles' } } : data.profile;
  // app.js gets the sample lifters too, for its "Sample data" menu
  const personas = DEMO_PERSONAS.map(p => ({ ...p, href: demoHref(p.key) }));
  launch(rows, { ...meta, demo: { name: data.name, label: data.label, about: data.about, persona: data.persona, personas, tour: data.tour, connect: signIn } }, demoBar(data.name), settings, false, hevyUnits(demoProfile));
}

async function start() {
  if (DEMO) return startDemo();
  const auth = PARAMS.get('auth');
  if (auth) history.replaceState(null, '', location.pathname);

  let user = null;
  if (!window.__SETSCAPE_FIXTURE__) {
    try { user = await signedInUser(); } catch (e) { return fail(plainError(e, 'Could not check your sign-in')); }
    if (!user) {
      // Signed out, the session expired or the user disconnected SetScape in Hevy: drop any saved copy.
      await clearCache();
      if (STORE) clearSettings(STORE);
      if (AUTH_MESSAGES[auth]) $('out-msg').textContent = AUTH_MESSAGES[auth];
      if (auth === 'signedout') $('out-msg').textContent = 'Signed out on this browser. To remove access fully, disconnect SetScape in Hevy: Profile settings > Apps and AI plugins.';
      return show('gate-out');
    }
  }

  // keep only the signed-in account's copy; if another account's was there, its settings go too (they were
  // that person's target, units and so on; terms §9, compliance.md)
  if (user) { const removed = await clearCache(user.id); if (STORE) claimSettings(STORE, user.id, removed); }

  show('gate-load');
  // First sign-in on this browser: the welcome screens run while the workouts load.
  let settings = STORE ? loadSettings(STORE) : defaultSettings();
  if (!settings.onboarded || PARAMS.has('onboard')) {
    setup = onboarding($('gate'), settings, { name: user?.username || null, today: localToday(), save: s => { if (STORE) saveSettings(STORE, s); } });
  }
  let data;
  try { data = await loadData(user); } catch (e) {
    if (e instanceof SignedOut) { await clearCache(); if (STORE) clearSettings(STORE); return location.replace(location.pathname + '?auth=signedout'); }
    return fail(plainError(e, 'Could not load your workouts'));
  }

  progress('Building your charts…', 1);
  const { rows, meta } = buildRows({ workouts: data.workouts, templates: data.templates, timeZone: data.timeZone });
  if (!rows.length) return fail('No workouts in your Hevy account yet. Log one in Hevy, then come back.');

  if (setup) {
    setup.setWorkouts(workoutsFromRows(rows, dayNum));
    progress('Your workouts are ready.', 1);
    settings = await setup.done;
    setup = null;
  }
  launch(rows, meta, accountBar(user, data.note || (data.changed != null ? syncStatus(data.changed) : '')), settings, !!STORE, data.units);
}

if ($('connect')) $('connect').onclick = signIn;
$('retry').onclick = () => location.reload();
start();
