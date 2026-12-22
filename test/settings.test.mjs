// Settings and the welcome screens' helpers (product-plan.md: onboarding, 18 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, normalise, withTarget, load, save, clear, claimFor, OWNER_KEY, KEY, periodDays, recentWeeks, suggestion, dayNum, dayOfWeek, startOfWeek, describe, historyNote, isDate, hevyUnits, effectiveUnits } from '../public/js/settings.js';

const memStore = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };

test('defaults: 3 a week, stretch 4, 12 weeks, Monday weeks, cardio counts, all history, every gap warning, units follow Hevy, theme follows the device, not yet onboarded', () => {
  assert.deepEqual(defaults(), { v: 2, onboarded: false, target: 3, stretch: 4, weeks: 12, weekStart: 'mon', cardioCounts: true,
    historyFrom: null, gapGroups: ['Push', 'Pull', 'Legs'], units: null, dist: null, e1rm: 'hevy', theme: 'system', groupLadders: true });
});

test('groupLadders: a saved true or false is kept; anything else is the default, grouped', () => {
  assert.equal(normalise({ groupLadders: false }).groupLadders, false);
  assert.equal(normalise({ groupLadders: true }).groupLadders, true);
  assert.equal(normalise({ groupLadders: 'no' }).groupLadders, true);
  assert.equal(normalise({}).groupLadders, true);
});

test('est. 1RM formula: Hevy by default, any known formula kept, anything else back to Hevy', () => {
  assert.equal(normalise({}).e1rm, 'hevy');
  for (const k of ['hevy', 'epley', 'brzycki', 'lombardi']) assert.equal(normalise({ e1rm: k }).e1rm, k);
  assert.equal(normalise({ e1rm: 'wathan' }).e1rm, 'hevy');
});

test('normalise drops bad values and keeps the stretch above the target', () => {
  assert.deepEqual(normalise({ target: 9, stretch: 'x', weeks: 0, weekStart: 'tue', cardioCounts: 'no' }), defaults());
  assert.equal(normalise({ target: 5, stretch: 4 }).stretch, null);
  assert.equal(normalise({ target: 5, stretch: 6 }).stretch, 6);
  assert.deepEqual([normalise({ target: null, stretch: 6 }).target, normalise({ target: null, stretch: 6 }).stretch], [null, null]);
  assert.equal(normalise({ weeks: 52 }).weeks, 52);
  assert.equal(normalise({ weeks: 53 }).weeks, 12);
  assert.equal(normalise({ weeks: 10.5 }).weeks, 12);
  assert.equal(normalise(null).target, 3);
});

test('raising the target past the stretch moves the stretch up, or off at 7', () => {
  const s = defaults();
  assert.equal(withTarget(s, 4).stretch, 5);
  assert.equal(withTarget(s, 2).stretch, 4);
  assert.equal(withTarget(s, 7).stretch, null);
  assert.equal(withTarget(s, null).stretch, null);
});

test('save, load and clear round-trip; broken JSON falls back to defaults', () => {
  const st = memStore();
  assert.equal(load(st).onboarded, false);
  save(st, { ...defaults(), onboarded: true, target: 4, stretch: 5, weeks: 10 });
  const back = load(st);
  assert.deepEqual([back.onboarded, back.target, back.stretch, back.weeks], [true, 4, 5, 10]);
  st.setItem(KEY, '{nope');
  assert.equal(load(st).target, 3);
  clear(st);
  assert.equal(st.getItem(KEY), null);
  // storage that throws (blocked) never breaks the app
  const bad = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(load(bad).target, 3);
  assert.equal(save(bad, defaults()), false);
  clear(bad);
});

test('weeks start on Monday or Sunday', () => {
  const wed = dayNum('2026-12-16');  // a Wednesday
  assert.equal(dayOfWeek(wed, 'mon'), 2);
  assert.equal(dayOfWeek(wed, 'sun'), 3);
  assert.equal(startOfWeek(wed, 'mon'), dayNum('2026-12-14'));
  assert.equal(startOfWeek(wed, 'sun'), dayNum('2026-12-13'));
  assert.equal(startOfWeek(dayNum('2026-12-13'), 'sun'), dayNum('2026-12-13'));
});

test('the comparison period is complete weeks before the one in progress', () => {
  const today = dayNum('2026-12-18');  // a Friday
  const p = periodDays(12, today, 'mon');
  assert.equal(p.end, dayNum('2026-12-13'));        // last Sunday
  assert.equal(p.start, dayNum('2026-09-21'));      // a Monday, 12 weeks earlier
  assert.equal(p.prevEnd, p.start - 1);
  assert.equal(p.start - p.prevStart, 84);
  const q = periodDays(4, today, 'sun');
  assert.equal(q.end, dayNum('2026-12-12'));        // last Saturday
  assert.equal(q.start, dayNum('2026-11-15'));      // a Sunday
});

test('recent weeks count what the target counts, and skip the partial first week', () => {
  const today = dayNum('2026-12-18');
  const w = (date, cardioOnly = false) => ({ d: dayNum(date), cardioOnly });
  // first workout Wed 25 Nov: that week is partial, so the full weeks are 30 Nov and 7 Dec
  const list = [w('2026-11-25'), w('2026-12-01'), w('2026-12-02'), w('2026-12-03', true), w('2026-12-08'), w('2026-12-17')];
  assert.deepEqual(recentWeeks(list, today, { weekStart: 'mon', cardioCounts: true }), [3, 1]);
  assert.deepEqual(recentWeeks(list, today, { weekStart: 'mon', cardioCounts: false }), [2, 1]);
  assert.deepEqual(recentWeeks([], today, { weekStart: 'mon', cardioCounts: true }), []);
  // never more than 12 weeks
  const many = Array.from({ length: 200 }, (_, i) => ({ d: today - 7 - i, cardioOnly: false }));
  assert.equal(recentWeeks(many, today, { weekStart: 'mon', cardioCounts: true }).length, 12);
});

test('the suggestion line reads naturally', () => {
  assert.equal(suggestion([3], 3), null);
  assert.equal(suggestion([3, 4, 2, 3], 3), 'Over your last 4 complete weeks you averaged 3 workouts a week, and reached 3 in 3 of them.');
  assert.equal(suggestion([4, 4], 3), 'Over your last 2 complete weeks you averaged 4 workouts a week, and reached 3 every week.');
  assert.equal(suggestion([1, 0], 3), "Over your last 2 complete weeks you averaged 0.5 workouts a week, and didn’t reach 3 in any of them.");
  assert.equal(suggestion([1, 1], null), 'Over your last 2 complete weeks you averaged 1 workout a week.');
});

test('describe() says the defaults in a few words', () => {
  assert.equal(describe({ ...defaults(), weekStart: 'mon' }), '3 workouts a week, stretch 4, comparing your last 12 weeks, weeks starting Monday');
  assert.equal(describe({ target: null, stretch: null, weeks: 1, weekStart: 'sun' }), 'no weekly target, comparing your last 1 week, weeks starting Sunday');
});

test('history from a date: real dates only; null means every workout', () => {
  assert.equal(normalise({ historyFrom: '2026-03-02' }).historyFrom, '2026-03-02');
  assert.equal(normalise({ historyFrom: '2026-02-30' }).historyFrom, null);
  assert.equal(normalise({ historyFrom: '2 March' }).historyFrom, null);
  assert.equal(normalise({ historyFrom: null }).historyFrom, null);
  assert.equal(normalise({}).historyFrom, null);
  assert.equal(isDate('2024-02-29'), true);
  assert.equal(isDate('2025-02-29'), false);
});

test('gap warnings: any of Push, Pull and Legs, in that order; settings saved before they existed get all three', () => {
  assert.deepEqual(normalise({ gapGroups: ['Legs', 'Push', 'Core', 'x'] }).gapGroups, ['Push', 'Legs']);
  assert.deepEqual(normalise({ gapGroups: [] }).gapGroups, []);
  assert.deepEqual(normalise({ gapGroups: 'Legs' }).gapGroups, ['Push', 'Pull', 'Legs']);
  assert.deepEqual(normalise({ target: 3 }).gapGroups, ['Push', 'Pull', 'Legs']);
});

test('the history note says how many workouts a date leaves out', () => {
  const days = [dayNum('2026-01-05'), dayNum('2026-01-07'), dayNum('2026-03-02'), dayNum('2026-03-04')];
  assert.equal(historyNote(null, days), 'Every workout you have logged counts.');
  assert.equal(historyNote('2026-03-01', days), 'Charts, streaks and PRs count from 1 Mar 2026, leaving out 2 earlier workouts. They stay in Hevy.');
  assert.equal(historyNote('2026-01-07', days), 'Charts, streaks and PRs count from 7 Jan 2026, leaving out 1 earlier workout. They stay in Hevy.');
  assert.equal(historyNote('2026-01-01', days), 'Charts, streaks and PRs count from 1 Jan 2026. No workouts are left out.');
  assert.match(historyNote('2026-04-01', days), /no workouts from 1 Apr 2026 on/);
});

test('units are kg, lb or unset (follow Hevy), and the theme is system, light or dark', () => {
  assert.equal(normalise({ units: 'lb' }).units, 'lb');
  assert.equal(normalise({ v: 2, units: 'kg' }).units, 'kg');
  assert.equal(normalise({ units: 'stone' }).units, null);
  assert.equal(normalise({ v: 2, units: null }).units, null);
  assert.equal(normalise({ theme: 'dark' }).theme, 'dark');
  assert.equal(normalise({ theme: 'sepia' }).theme, 'system');
});

test('distances (I-09): km or mi once picked; unset or anything else follows the weights (null)', () => {
  assert.equal(normalise({ dist: 'mi' }).dist, 'mi');
  assert.equal(normalise({ dist: 'km' }).dist, 'km');
  assert.equal(normalise({ dist: 'leagues' }).dist, null);
  assert.equal(normalise({ units: 'lb' }).dist, null);
});

test('settings saved before version 2: a stored kg was only the default, so it becomes unset; lb stays', () => {
  assert.equal(normalise({ v: 1, units: 'kg' }).units, null);
  assert.equal(normalise({ units: 'kg' }).units, null);
  assert.equal(normalise({ v: 1, units: 'lb' }).units, 'lb');
  // and once saved again it is version 2, so a picked kg sticks
  const st = memStore(); save(st, { ...normalise({ v: 1 }), units: 'kg' });
  assert.equal(load(st).units, 'kg');
});

test("Hevy's units (/v1/user/info): lbs and miles map to lb and mi; missing or unknown fields give null", () => {
  assert.deepEqual(hevyUnits({ data: { weight_unit: 'lbs', distance_unit: 'miles' } }), { units: 'lb', dist: 'mi' });
  assert.deepEqual(hevyUnits({ data: { weight_unit: 'kg', distance_unit: 'kilometers' } }), { units: 'kg', dist: 'km' });
  assert.deepEqual(hevyUnits({ weight_unit: 'lbs' }), { units: 'lb', dist: null });
  assert.equal(hevyUnits({ data: { username: 'x' } }), null);
  assert.equal(hevyUnits(null), null);
});

test('the units in use: a pick wins, then Hevy, then kg; distance then follows the weights', () => {
  const hv = { units: 'lb', dist: 'mi' };
  assert.deepEqual(effectiveUnits(defaults(), hv), { units: 'lb', dist: 'mi' });
  assert.deepEqual(effectiveUnits({ ...defaults(), units: 'kg' }, hv), { units: 'kg', dist: 'mi' });
  assert.deepEqual(effectiveUnits({ ...defaults(), dist: 'km' }, hv), { units: 'lb', dist: 'km' });
  assert.deepEqual(effectiveUnits(defaults(), null), { units: 'kg', dist: 'km' });
  assert.deepEqual(effectiveUnits(defaults(), { units: 'lb', dist: null }), { units: 'lb', dist: 'mi' });
  assert.deepEqual(effectiveUnits({ ...defaults(), units: 'lb' }, null), { units: 'lb', dist: 'mi' });
});

test("settings saved before the theme setting take the header button's old choice once; clear removes it", () => {
  const st = memStore();
  st.setItem('hevy-theme', 'dark');
  st.setItem(KEY, JSON.stringify({ v: 1, onboarded: true, target: 4 }));
  assert.equal(load(st).theme, 'dark');
  st.setItem(KEY, JSON.stringify({ v: 1, onboarded: true, theme: 'system' }));
  assert.equal(load(st).theme, 'system');
  clear(st);
  assert.equal(st.getItem('hevy-theme'), null);
  assert.equal(load(st).theme, 'system');
});

test('claimFor: a different account signing in clears the last one\'s settings, with or without a saved copy', () => {
  const st = memStore();
  save(st, { ...defaults(), target: 5, onboarded: true });
  assert.equal(claimFor(st, 'a'), false);            // no owner yet and no other copy removed: kept, now A's
  assert.equal(load(st).target, 5);
  assert.equal(claimFor(st, 'a'), false);            // same account again: kept
  assert.equal(load(st).target, 5);
  assert.equal(claimFor(st, 'b'), true);             // B on A's browser, no saved copy needed: cleared
  assert.equal(load(st).onboarded, false);
  assert.equal(st.getItem(OWNER_KEY), 'b');
  save(st, { ...defaults(), target: 2 });
  st.removeItem(OWNER_KEY);                          // settings from before the owner was kept
  assert.equal(claimFor(st, 'c', true), true);       // another account's copy was removed: cleared
  assert.equal(load(st).target, 3);
  clear(st);
  assert.equal(st.getItem(OWNER_KEY), null);         // sign-out removes the owner too
});
