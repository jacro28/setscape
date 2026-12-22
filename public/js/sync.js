// Incremental sync: bring a saved copy of the user's workouts up to date from Hevy's change
// feed (/v1/workouts/events), so a return visit costs one or two requests instead of a full
// read. Pure functions, no I/O; tested in product/test/sync.test.mjs.
//
// The cursor is the newest Hevy timestamp seen (a workout's updated_at or an event's
// deleted_at). It comes from Hevy's clock, not the browser's, so a wrong device clock can't
// make us skip changes. We ask for events from a minute before it; replaying an event twice
// is harmless.

export const CURSOR_OVERLAP_MS = 60_000;
export const TEMPLATE_MAX_AGE_MS = 7 * 24 * 3600_000; // re-read the exercise list weekly

const stamp = x => x?.updated_at || x?.deleted_at || null;
const later = (a, b) => (!a ? b : !b ? a : a > b ? a : b); // ISO strings compare in time order

export function cursorOf(workouts, prev = null) {
  let c = prev;
  for (const w of workouts) c = later(c, stamp(w));
  return c;
}

export function sinceFor(cursor) {
  return new Date(Date.parse(cursor) - CURSOR_OVERLAP_MS).toISOString();
}

// Apply change-feed events to a list of workouts. Events may come in any order: the newest
// change to each workout wins. Returns { workouts, cursor, changed } where changed counts the
// workouts added, edited or deleted.
export function applyEvents(workouts, events, cursor = null) {
  const byId = new Map(workouts.map(w => [w.id, w]));
  const latest = new Map(); // id -> newest event
  for (const e of events) {
    const id = e.type === 'deleted' ? e.id : e.workout?.id;
    if (!id) continue;
    const prev = latest.get(id);
    if (!prev || (stamp(e.workout || e) || '') >= (stamp(prev.workout || prev) || '')) latest.set(id, e);
    cursor = later(cursor, stamp(e.workout || e));
  }
  let changed = 0;
  for (const [id, e] of latest) {
    const have = byId.get(id);
    if (e.type === 'deleted') {
      if (have) { byId.delete(id); changed++; }
    } else if (!have || stamp(have) !== stamp(e.workout)) {
      byId.set(id, e.workout); changed++;
    }
  }
  return { workouts: [...byId.values()], cursor, changed };
}
