// Focus groups (product-plan.md, 17 Dec 2026): a session records every group it trained.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseGroup, groupFocus, buildRows } from '../public/js/pipeline.js';

const T = (id, primary_muscle_group, title = id) => ({ id, title, primary_muscle_group, type: 'weight_reps', secondary_muscle_groups: [] });
const templates = new Map([
  T('bench', 'chest', 'Bench Press (Barbell)'), T('pushdown', 'triceps'), T('ohp', 'shoulders', 'Overhead Press (Barbell)'),
  T('lat', 'shoulders', 'Lateral Raise (Dumbbell)'), T('rear', 'shoulders', 'Rear Delt Reverse Fly (Cable)'),
  T('row', 'upper_back'), T('curl', 'biceps'), T('squat', 'quadriceps'), T('rdl', 'hamstrings'),
  T('crunch', 'abdominals'), T('treadmill', 'cardio', 'Treadmill'), T('lsp', 'full_body', 'Landmine Squat and Press'),
  T('warm', 'full_body', 'Warm Up'), T('burpee', 'full_body', 'Burpee'),
].map(t => [t.id, t]));
const sets = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ index: i, type: 'normal', weight_kg: 50, reps: 8, ...extra }));
const workout = (...ex) => ({ id: 'w', title: 'Anything', start_time: '2026-12-01T08:00:00Z', end_time: '2026-12-01T09:00:00Z',
  exercises: ex.map(([id, s], index) => ({ index, title: id, exercise_template_id: id, sets: s })) });
const groupsOf = (...ex) => groupFocus(workout(...ex), templates).groups;

test('exercises map to base groups; raises are neutral', () => {
  assert.equal(exerciseGroup(templates.get('ohp')), 'Push');
  assert.equal(exerciseGroup(templates.get('lat')), 'Other');
  assert.equal(exerciseGroup(templates.get('rear')), 'Pull');
  assert.equal(exerciseGroup(templates.get('lsp')), 'Legs');
  assert.equal(exerciseGroup(templates.get('burpee')), 'Cardio');
  assert.equal(exerciseGroup(templates.get('warm')), 'Other');
  assert.equal(exerciseGroup(undefined), 'Other');
});

test('a push day with a few raises and curls stays Push', () => {
  assert.deepEqual(groupsOf(['bench', sets(8)], ['pushdown', sets(4)], ['lat', sets(3)], ['curl', sets(2)]), ['Push']);
});

test('a push day with real leg work counts as both, in a fixed order; focus has the most sets', () => {
  assert.deepEqual(groupsOf(['bench', sets(12)], ['squat', sets(6)]), ['Push', 'Legs']);
  assert.deepEqual(groupsOf(['bench', sets(9)], ['squat', sets(6)], ['rdl', sets(6)]), ['Push', 'Legs']);
  assert.equal(groupFocus(workout(['bench', sets(9)], ['squat', sets(6)], ['rdl', sets(6)]), templates).focus, 'Legs');
  assert.equal(groupFocus(workout(['crunch', sets(9)], ['bench', sets(4)], ['row', sets(4)]), templates).focus, 'Push');
});

test('fewer than 3 sets, or under 30% of lifting sets, is an accessory', () => {
  assert.deepEqual(groupsOf(['row', sets(12)], ['bench', sets(3)]), ['Pull']);       // 20%
  assert.deepEqual(groupsOf(['row', sets(4)], ['bench', sets(2)]), ['Pull']);        // only 2 sets
  assert.deepEqual(groupsOf(['row', sets(6)], ['bench', sets(6)], ['squat', sets(6)]), ['Push', 'Pull', 'Legs']);
});

test('core and cardio are add-ons with their own thresholds', () => {
  assert.deepEqual(groupsOf(['row', sets(10)], ['crunch', sets(3)]), ['Pull', 'Core']);   // 3 of 13 = 23%
  assert.deepEqual(groupsOf(['row', sets(12)], ['crunch', sets(2)]), ['Pull']);           // 2 sets only
  assert.deepEqual(groupsOf(['row', sets(15)], ['crunch', sets(3)]), ['Pull', 'Core']);   // 3 of 18 = 17%
  assert.deepEqual(groupsOf(['row', sets(20)], ['crunch', sets(3)]), ['Pull']);           // 3 of 23 = 13%: no
  assert.deepEqual(groupsOf(['squat', sets(12)], ['treadmill', [{ index: 0, type: 'normal', duration_seconds: 1500 }]]), ['Legs', 'Cardio']);
  assert.deepEqual(groupsOf(['squat', sets(12)], ['treadmill', [{ index: 0, type: 'normal', duration_seconds: 900 }]]), ['Legs']);  // a warm-up
  assert.deepEqual(groupsOf(['squat', sets(12)], ['treadmill', [{ index: 0, type: 'normal', duration_seconds: 300 }]]), ['Legs']);
  assert.deepEqual(groupsOf(['treadmill', [{ index: 0, type: 'normal', duration_seconds: 1800 }]]), ['Cardio']);
});

test('warm-up sets are ignored; nothing qualifying is Other', () => {
  assert.deepEqual(groupsOf(['bench', sets(6, { type: 'warmup' })], ['bench', sets(2)]), ['Other']);
  assert.equal(groupFocus(workout(['lat', sets(6)]), templates).focus, 'Other');
});

test('rows carry the session groups and each set\'s group', () => {
  const { rows } = buildRows({ workouts: [workout(['bench', sets(12)], ['squat', sets(6)], ['lat', sets(1)])], templates, timeZone: 'UTC' });
  assert.equal(rows[0].workout_groups, 'Push|Legs');
  assert.equal(rows[0].workout_focus, 'Push');
  assert.deepEqual([...new Set(rows.map(r => r.set_group))], ['Push', 'Legs', 'Other']);
});
