// Demo data (public/js/demo.js): made-up workouts whose dates follow today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData, zonedTime, PERSONA_NAMES, DEMO_PERSONAS } from '../public/js/demo.js';
import { buildRows, localClock } from '../public/js/pipeline.js';

const ZONES = ['Australia/Sydney', 'Europe/London', 'America/Los_Angeles', 'Asia/Kolkata'];
// Year end, a leap day, a Monday morning (week just begun), both daylight-saving changes
// (Sydney first Sun of Apr / Oct; London last Sun of Mar / Oct; LA second Sun of Mar / first of Nov),
// and a Sunday night.
const NOWS = ['2026-12-17T03:00:00Z', '2027-01-01T00:30:00Z', '2028-02-29T12:00:00Z', '2027-03-29T05:00:00Z',
  '2027-04-04T12:00:00Z', '2027-10-31T12:00:00Z', '2027-11-07T20:00:00Z', '2027-06-13T22:30:00Z'];

const DAY = 864e5;
const weekMonday = (tz, ms) => { // day number of the Monday of the local week holding ms
  const d = Date.parse(localClock(tz)(new Date(ms).toISOString()).date + 'T00:00:00Z') / DAY;
  return d - ((new Date(d * DAY).getUTCDay() + 6) % 7);
};
const rowsOf = (d, timeZone) => buildRows({ workouts: d.workouts, templates: d.templates, timeZone }).rows;

test('local wall time converts to the right instant, across daylight saving', () => {
  const tz = 'Australia/Sydney', at = (iso, min) => zonedTime(tz, Date.parse(iso) / DAY, min);
  assert.equal(new Date(at('2026-12-17T00:00:00Z', 6 * 60 + 30)).toISOString(), '2026-12-16T19:30:00.000Z'); // AEDT +11
  assert.equal(new Date(at('2027-06-17T00:00:00Z', 6 * 60 + 30)).toISOString(), '2027-06-16T20:30:00.000Z'); // AEST +10
  assert.equal(localClock(tz)(new Date(at('2027-04-04T00:00:00Z', 7 * 60 + 45)).toISOString()).datetime, '2027-04-04 07:45:00'); // change day
});

test('same now, same data; dates slide with now but the story keeps its shape', () => {
  const a = demoData({ now: NOWS[0], timeZone: 'Europe/London' });
  const b = demoData({ now: NOWS[0], timeZone: 'Europe/London' });
  assert.deepEqual(a.workouts, b.workouts);
  // four weeks later: the same story, shifted. Sets of the sessions both runs contain match.
  const c = demoData({ now: new Date(Date.parse(NOWS[0]) + 28 * DAY), timeZone: 'Europe/London' });
  const strip = w => JSON.stringify(w.exercises);
  const byId = new Map(c.workouts.map(w => [w.id, strip(w)]));
  const shared = a.workouts.filter(w => byId.has(w.id));
  assert.ok(shared.length > 150);
  for (const w of shared) assert.equal(byId.get(w.id), strip(w), w.id);
});

for (const persona of PERSONA_NAMES) {
  test(`${persona}: valid at any date and in any time zone`, () => {
    for (const now of NOWS) for (const tz of ZONES) {
      const nowMs = Date.parse(now);
      const d = demoData({ now, timeZone: tz, persona });
      assert.ok(d.workouts.length > 0, `${persona} ${now} ${tz}: no workouts`);
      const ids = new Set();
      let last = 0;
      for (const w of d.workouts) {
        assert.ok(!ids.has(w.id), 'unique ids'); ids.add(w.id);
        const s = Date.parse(w.start_time), e = Date.parse(w.end_time);
        assert.ok(e > s && e <= nowMs, `${w.id} ends after now (${w.end_time} > ${now})`);
        assert.ok(e - s > 10 * 60000 && e - s < 3 * 3600000, `${w.id} lasts ${(e - s) / 60000} min`);
        last = Math.max(last, e);
        for (const ex of w.exercises) for (const st of ex.sets) {
          assert.ok(['normal', 'warmup'].includes(st.type));
          for (const k of ['weight_kg', 'reps', 'duration_seconds', 'distance_meters']) assert.ok(st[k] === null || (Number.isFinite(st[k]) && st[k] >= 0), k);
        }
      }
      // newest first, as the API lists them
      assert.ok(d.workouts.every((w, i) => !i || w.start_time <= d.workouts[i - 1].start_time));
      // the data runs up to this week or last (a Monday-morning now may have nothing yet this week)
      if (persona !== 'new') assert.ok(nowMs - last < 9 * DAY, `${persona} ${now} ${tz}: last workout ${new Date(last).toISOString()}`);
      assert.ok(rowsOf(d, tz).length > 0);
    }
  });
}

test('story: sessions sit on fixed local weekdays and the history spans 60 weeks', () => {
  for (const tz of ZONES) {
    const d = demoData({ now: NOWS[0], timeZone: tz });
    const clock = localClock(tz);
    for (const w of d.workouts) {
      const t = clock(w.start_time).datetime, hour = +t.slice(11, 13);
      assert.ok(hour >= 6 && hour <= 19, `${w.id} starts ${t}`);
    }
    const first = d.workouts.at(-1).start_time;
    const weeks = (weekMonday(tz, Date.parse(NOWS[0])) - weekMonday(tz, Date.parse(first))) / 7;
    assert.ok(weeks >= 58 && weeks <= 59, `${tz}: ${weeks} weeks`);
  }
});

test('story beats: beginner PRs, a two-week break, a bench plateau, legs drift, then PRs again', () => {
  const tz = 'Europe/London', now = Date.parse(NOWS[0]);
  const d = demoData({ now, timeZone: tz });
  const rows = rowsOf(d, tz);
  const mon = weekMonday(tz, now);
  const wa = r => (mon - weekMonday(tz, Date.parse(r.workout_date + 'T12:00:00Z'))) / 7; // weeks ago
  const inWeeks = (a, b) => rows.filter(r => wa(r) <= a && wa(r) >= b);
  const sessions = rs => new Set(rs.map(r => r.workout_id)).size;

  // two weeks off, 44 and 43 weeks ago
  assert.equal(sessions(inWeeks(44, 43)), 0);
  // beginner phase: plenty of PRs
  assert.ok(inWeeks(59, 45).filter(r => r.is_pr_e1rm).length > 40);
  // bench plateau: no bench e1RM PR after the plateau's ceiling is set (25–14 weeks ago), then PRs in the last 2 weeks
  const benchPR = rs => rs.filter(r => r.exercise_name === 'Bench Press (Barbell)' && r.is_pr_e1rm).length;
  assert.equal(benchPR(inWeeks(25, 14)), 0);
  assert.ok(benchPR(inWeeks(1, 0)) >= 1);
  // legs drift: the share of Legs sessions drops in weeks 26–15, then comes back
  const legsShare = rs => {
    const ws = new Map(rs.map(r => [r.workout_id, r.workout_groups]));
    return [...ws.values()].filter(g => g.split('|').includes('Legs')).length / ws.size;
  };
  const drift = legsShare(inWeeks(26, 15)), back = legsShare(inWeeks(13, 1));
  assert.ok(drift < 0.2 && back > 0.3, `legs share ${drift.toFixed(2)} then ${back.toFixed(2)}`);
  // last 12 weeks: on target (3+) every complete week
  for (let k = 1; k <= 12; k++) assert.ok(sessions(inWeeks(k, k)) >= 3, `week ${k} ago`);
  // every focus group shows up
  const groups = new Set(rows.flatMap(r => r.workout_groups.split('|')));
  for (const g of ['Push', 'Pull', 'Legs', 'Core', 'Cardio']) assert.ok(groups.has(g), g);
  // some sets over 12 reps (the app marks their e1RM as rough)
  assert.ok(rows.some(r => r.is_working_set && r.reps > 12 && r.weight_kg > 0));
});

test('edge-case personas have the shape they exist to test', () => {
  const now = NOWS[0], tz = 'Europe/London';
  const groups = p => new Set(rowsOf(demoData({ now, timeZone: tz, persona: p }), tz).flatMap(r => r.workout_groups.split('|')));
  const count = p => demoData({ now, timeZone: tz, persona: p }).workouts.length;
  assert.ok(count('new') <= 6);
  assert.ok(count('veteran') >= 2000);
  // bodyweight only: the one weight logged is assisted dips' help, which isn't load (I-65)
  const bw = rowsOf(demoData({ now, timeZone: tz, persona: 'bodyweight' }), tz);
  assert.ok(bw.every(r => r.volume_kg === null && r.e1rm_kg === null && !r.is_pr_weight && !r.is_pr_e1rm));
  assert.ok(bw.every(r => r.weight_kg === null || r.exercise_type === 'bodyweight_assisted'));
  assert.ok(bw.some(r => r.exercise_type === 'bodyweight_assisted' && r.weight_kg > 0), 'assisted dips log their help');
  assert.ok(groups('cardio').has('Cardio'));
  const custom = demoData({ now, timeZone: tz, persona: 'custom' });
  const named = new Set(custom.workouts.flatMap(w => w.exercises.map(e => e.exercise_template_id)));
  assert.ok([...named].some(id => !custom.templates.has(id)), 'one deleted custom exercise');
  assert.ok([...custom.templates.values()].some(t => t.is_custom));
  // an unknown persona falls back to the story
  assert.equal(demoData({ now, timeZone: tz, persona: 'nope' }).persona, 'story');
});

test('the public sample lifters each have a name, a label and a line about them', () => {
  assert.deepEqual(DEMO_PERSONAS.map(p => p.key), ['story', 'new', 'bodyweight', 'cardio', 'veteran']);
  for (const p of DEMO_PERSONAS) {
    assert.ok(p.name && p.label && /\.$/.test(p.about), p.key);
    assert.equal(demoData({ now: NOWS[0], timeZone: 'Europe/London', persona: p.key }).about, p.about);
  }
  assert.equal(new Set(DEMO_PERSONAS.map(p => p.name)).size, DEMO_PERSONAS.length);
});

test('each public sample lifter has a "things to look for" tour (I-13)', () => {
  const VIEWS = ['overview', 'strength', 'consistency', 'balance', 'effort'];
  for (const p of DEMO_PERSONAS) {
    const { tour } = demoData({ now: NOWS[0], timeZone: ZONES[0], persona: p.key });
    assert.ok(Array.isArray(tour) && tour.length >= 3, `${p.key}: a tour of 3+ beats`);
    assert.equal(tour[0].view, undefined, `${p.key}: the first beat only introduces, it moves nothing`);
    for (const [i, b] of tour.entries()) {
      assert.ok(b.title && b.text, `${p.key} beat ${i + 1}: a title and a text`);
      if (i) assert.ok(VIEWS.includes(b.view) && b.find, `${p.key} beat ${i + 1}: a tab and a chart to point at`);
    }
  }
  assert.equal(demoData({ now: NOWS[0], timeZone: ZONES[0], persona: 'custom' }).tour, null, 'the test-only lifter has none');
});
