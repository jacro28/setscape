// SetScape settings: the user's own choices (weekly target, comparison period, week start, whether
// cardio-only workouts count, the date history counts from, which groups get gap warnings, kg or lb, the
// est. 1RM formula, the theme and whether the Strength lists group by muscle group). Kept in this browser's localStorage under one key. They are not Hevy
// data, but sign-out and disconnect clear them with the saved workouts (setscape.js), so nothing of
// the user's stays behind. Pure functions here; the controls are in settings-ui.js.

export const KEY = 'setscape-settings';
export const VERSION = 2;   // 2 (21 Dec): units unset (null) follow the user's Hevy settings
export const PERIODS = [4, 8, 12, 16, 26, 52];   // the comparison-period buttons; any other 1–52 is "Custom"
export const MAX_WEEKS = 52;
export const MAX_PER_WEEK = 7;
export const GAP_GROUPS = ['Push', 'Pull', 'Legs'];   // the groups a "no Legs since…" warning can be about
export const E1RM_KEYS = ['hevy', 'epley', 'brzycki', 'lombardi'];   // pipeline.js E1RM_FORMULAS; 'hevy' is the default (I-63)

// Weeks start on Monday for everyone by default (owner's call, 18 Dec 2026: following the browser's locale
// gave Sunday to anyone set to US English). Sunday is one tap away in the settings.
export function defaults() {
  return { v: VERSION, onboarded: false, target: 3, stretch: 4, weeks: 12, weekStart: 'mon', cardioCounts: true,
    historyFrom: null, gapGroups: GAP_GROUPS.slice(), units: null, dist: null, e1rm: 'hevy', theme: 'system', groupLadders: true };
}

// 'YYYY-MM-DD' that is a real date, else false
export function isDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const d = new Date(str + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === str;
}

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// Anything unreadable falls back to its default. A stretch target must sit above the target, and
// there is no stretch without a target.
export function normalise(raw) {
  const out = defaults();
  if (!raw || typeof raw !== 'object') return out;
  out.onboarded = raw.onboarded === true;
  if (raw.target === null) out.target = null; else if (isInt(raw.target, 1, MAX_PER_WEEK)) out.target = raw.target;
  if (raw.stretch === null) out.stretch = null; else if (isInt(raw.stretch, 2, MAX_PER_WEEK)) out.stretch = raw.stretch;
  if (out.target === null || (out.stretch !== null && out.stretch <= out.target)) out.stretch = null;
  if (isInt(raw.weeks, 1, MAX_WEEKS)) out.weeks = raw.weeks;
  if (raw.weekStart === 'mon' || raw.weekStart === 'sun') out.weekStart = raw.weekStart;
  if (typeof raw.cardioCounts === 'boolean') out.cardioCounts = raw.cardioCounts;
  // history from: null = every workout. Gap groups: any of GAP_GROUPS, kept in their usual order.
  if (raw.historyFrom === null || isDate(raw.historyFrom)) out.historyFrom = raw.historyFrom ?? null;
  if (Array.isArray(raw.gapGroups)) out.gapGroups = GAP_GROUPS.filter(g => raw.gapGroups.includes(g));
  // weights are stored in kg, as Hevy sends them; 'lb' only changes what the charts show. null (unset) follows
  // the user's Hevy setting (hevyUnits below). Before version 2, kg was simply the default, so a saved 'kg'
  // means unset rather than a choice.
  if (raw.units === null || raw.units === 'kg' || raw.units === 'lb') out.units = raw.units ?? null;
  if (out.units === 'kg' && !(raw.v >= 2)) out.units = null;
  // distances (I-09): null follows Hevy (then the weights); 'km' or 'mi' once picked. Stored in metres.
  if (raw.dist === null || raw.dist === 'km' || raw.dist === 'mi') out.dist = raw.dist ?? null;
  if (E1RM_KEYS.includes(raw.e1rm)) out.e1rm = raw.e1rm;
  if (raw.theme === 'system' || raw.theme === 'light' || raw.theme === 'dark') out.theme = raw.theme;
  if (typeof raw.groupLadders === 'boolean') out.groupLadders = raw.groupLadders;  // Strength lists by muscle group (I-76)
  return out;
}

// The units in the user's Hevy settings, from GET /v1/user/info ({ data: { weight_unit: 'kg' | 'lbs',
// distance_unit: 'kilometers' | 'miles' } }). null when the profile couldn't be read.
export function hevyUnits(profile) {
  const d = profile && typeof profile === 'object' ? (profile.data && typeof profile.data === 'object' ? profile.data : profile) : null;
  if (!d) return null;
  const units = d.weight_unit === 'lbs' || d.weight_unit === 'lb' ? 'lb' : d.weight_unit === 'kg' ? 'kg' : null;
  const dist = d.distance_unit === 'miles' ? 'mi' : d.distance_unit === 'kilometers' ? 'km' : null;
  return units || dist ? { units, dist } : null;
}

// The units the charts use: the user's pick, else their Hevy setting, else kg; distances likewise, then
// following the weights (km with kg, miles with lb) when Hevy didn't say.
export function effectiveUnits(s, hevy) {
  const units = s.units || hevy?.units || 'kg';
  return { units, dist: s.dist || hevy?.dist || (units === 'lb' ? 'mi' : 'km') };
}

// When the target moves up to or past the stretch target, the stretch moves up one step with it (or
// turns off at 7), so changing one control never leaves the other invalid.
export function withTarget(s, target) {
  const next = { ...s, target };
  if (target === null) next.stretch = null;
  else if (next.stretch !== null && next.stretch <= target) next.stretch = target < MAX_PER_WEEK ? target + 1 : null;
  return next;
}

// The header's light/dark button used to save its choice under its own key. Settings saved before the
// theme setting existed take it from there once; clear() removes it with the settings.
export const OLD_THEME_KEY = 'hevy-theme';
export function load(storage) {
  try {
    const raw = JSON.parse(storage.getItem(KEY));
    if (raw && typeof raw === 'object' && !('theme' in raw)) raw.theme = storage.getItem(OLD_THEME_KEY);
    return normalise(raw);
  } catch { return defaults(); }
}
export function save(storage, s) {
  try { storage.setItem(KEY, JSON.stringify(normalise(s))); return true; } catch { return false; }
}
export function clear(storage) {
  try { storage.removeItem(KEY); storage.removeItem(OLD_THEME_KEY); storage.removeItem(OWNER_KEY); } catch { /* storage blocked */ }
}

// Whose settings these are: the signed-in Hevy user ID, under its own key on this device only (never sent anywhere).
// When a different account signs in, the last one's settings go, whether or not it left a saved copy of its
// workouts (code review, 21 Dec). Settings saved before the ID was kept have no owner: the saved copy decides.
export const OWNER_KEY = 'setscape-account';
export function claimFor(storage, userId, removedOtherCopy = false) {
  try {
    const owner = storage.getItem(OWNER_KEY), id = String(userId);
    const other = owner !== null ? owner !== id : removedOtherCopy;
    if (other) clear(storage);
    storage.setItem(OWNER_KEY, id);
    return other;
  } catch { return false; /* storage blocked: nothing saved to clear */ }
}

// ---- dates as day numbers (days since 1970-01-01), as app.js counts them
export function dayNum(str) { return Math.round(Date.UTC(+str.slice(0, 4), +str.slice(5, 7) - 1, +str.slice(8, 10)) / 864e5); }
export function localToday(now = new Date()) { return dayNum(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`); }
// position in the user's week: 0 = their first day
export function dayOfWeek(n, weekStart) { const mon0 = (new Date(n * 864e5).getUTCDay() + 6) % 7; return weekStart === 'sun' ? (mon0 + 1) % 7 : mon0; }
export function startOfWeek(n, weekStart) { return n - dayOfWeek(n, weekStart); }

// The comparison the app opens on: the last `weeks` complete weeks (the week in progress is left out),
// and the same number of weeks before them. The app also trims both to the user's first full week.
export function periodDays(weeks, today, weekStart) {
  const end = startOfWeek(today, weekStart) - 1, start = end - weeks * 7 + 1;
  return { start, end, prevStart: start - weeks * 7, prevEnd: start - 1 };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fDay(n, withYear) { const d = new Date(n * 864e5); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + (withYear ? ' ' + d.getUTCFullYear() : ''); }
export function fSpan(a, b) { const ya = new Date(a * 864e5).getUTCFullYear(), yb = new Date(b * 864e5).getUTCFullYear(); return fDay(a, ya !== yb) + ' – ' + fDay(b, true); }

// Workouts per complete week over (up to) the last 12 weeks, counted as the target counts them.
// workouts: [{ d: day number, cardioOnly: bool }]. Weeks before the first full week of data don't count.
export const HISTORY_WEEKS = 12;
export function recentWeeks(workouts, today, s) {
  if (!workouts.length) return [];
  const first = Math.min(...workouts.map(w => w.d));
  const firstFull = startOfWeek(first, s.weekStart) === first ? first : startOfWeek(first, s.weekStart) + 7;
  const end = startOfWeek(today, s.weekStart) - 1;
  const counts = [];
  for (let k = end - 6; k >= firstFull && counts.length < HISTORY_WEEKS; k -= 7) {
    counts.unshift(workouts.filter(w => w.d >= k && w.d <= k + 6 && (s.cardioCounts || !w.cardioOnly)).length);
  }
  return counts;
}

// One line under the target controls, so people pick a target they can reach. Null with under 2 weeks.
export function suggestion(counts, target) {
  if (counts.length < 2) return null;
  const avg = counts.reduce((a, n) => a + n, 0) / counts.length;
  const avgTxt = (Math.round(avg * 10) / 10).toFixed(1).replace(/\.0$/, '');
  let line = `Over your last ${counts.length} complete weeks you averaged ${avgTxt} workout${avgTxt === '1' ? '' : 's'} a week`;
  if (target !== null) {
    const hit = counts.filter(n => n >= target).length;
    line += hit === counts.length ? `, and reached ${target} every week.` : hit === 0 ? `, and didn’t reach ${target} in any of them.` : `, and reached ${target} in ${hit} of them.`;
  } else line += '.';
  return line;
}

// "3 a week, stretch 4, last 12 weeks": the defaults in a few words, for the "Use defaults" button.
export function describe(s) {
  const t = s.target === null ? 'no weekly target' : `${s.target} workout${s.target === 1 ? '' : 's'} a week` + (s.stretch !== null ? `, stretch ${s.stretch}` : '');
  return `${t}, comparing your last ${s.weeks} week${s.weeks === 1 ? '' : 's'}, weeks starting ${s.weekStart === 'sun' ? 'Sunday' : 'Monday'}`;
}

// The line under "Count history from": how many workouts that leaves out. days: one day number per workout.
export function historyNote(from, days) {
  if (!from) return 'Every workout you have logged counts.';
  const n = dayNum(from), before = days.filter(d => d < n).length, after = days.length - before;
  if (!after) return `You have no workouts from ${fDay(n, true)} on, so SetScape will keep showing all of them until you do.`;
  return `Charts, streaks and PRs count from ${fDay(n, true)}` + (before ? `, leaving out ${before} earlier workout${before === 1 ? '' : 's'}. They stay in Hevy.` : '. No workouts are left out.');
}
