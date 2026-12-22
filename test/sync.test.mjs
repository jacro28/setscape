// Incremental sync (public/js/sync.js): applying Hevy's change feed to a saved copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEvents, cursorOf, sinceFor } from '../public/js/sync.js';

const w = (id, updated_at, title = id) => ({ id, title, updated_at, exercises: [] });
const saved = [w('a', '2026-12-01T10:00:00.000Z'), w('b', '2026-12-05T10:00:00.000Z')];

test('cursor is the newest Hevy timestamp', () => {
  assert.equal(cursorOf(saved), '2026-12-05T10:00:00.000Z');
  assert.equal(cursorOf([]), null);
  assert.equal(cursorOf(saved, '2026-12-09T00:00:00.000Z'), '2026-12-09T00:00:00.000Z');
});

test('asks from a minute before the cursor', () => {
  assert.equal(sinceFor('2026-12-05T10:00:00.000Z'), '2026-12-05T09:59:00.000Z');
});

test('adds, edits and deletes; newest change wins whatever the order', () => {
  const events = [ // newest first, as Hevy sends them
    { type: 'deleted', id: 'a', deleted_at: '2026-12-08T00:00:00.000Z' },
    { type: 'updated', workout: w('c', '2026-12-07T00:00:00.000Z') },
    { type: 'updated', workout: w('b', '2026-12-06T00:00:00.000Z', 'b edited') },
    { type: 'updated', workout: w('a', '2026-12-02T00:00:00.000Z', 'a edited before delete') },
  ];
  const r = applyEvents(saved, events, cursorOf(saved));
  assert.deepEqual(r.workouts.map(x => x.id).sort(), ['b', 'c']);
  assert.equal(r.workouts.find(x => x.id === 'b').title, 'b edited');
  assert.equal(r.cursor, '2026-12-08T00:00:00.000Z');
  assert.equal(r.changed, 3);
  // Same events in the opposite order give the same result.
  const r2 = applyEvents(saved, [...events].reverse(), cursorOf(saved));
  assert.deepEqual(r2.workouts.map(x => x.id).sort(), ['b', 'c']);
});

test('replaying events already applied changes nothing', () => {
  const r = applyEvents(saved, [{ type: 'updated', workout: saved[1] }, { type: 'deleted', id: 'zz', deleted_at: '2026-12-05T10:00:00.000Z' }], cursorOf(saved));
  assert.equal(r.changed, 0);
  assert.equal(r.workouts.length, 2);
});

test('no events: nothing changes', () => {
  const r = applyEvents(saved, [], cursorOf(saved));
  assert.equal(r.changed, 0);
  assert.equal(r.cursor, '2026-12-05T10:00:00.000Z');
});
